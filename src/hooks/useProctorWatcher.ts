"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getProctorMedia } from "@/lib/proctorMedia";
import { MOTION_H, MOTION_W, changedFraction, toGray } from "@/lib/proctor/motion";
import {
  BASELINE_SAMPLES,
  IDLE_MS,
  MOTION_TRIGGER,
  OFF_SCREEN_MS,
  PITCH_LIMIT_DEG,
  WINDOW_AWAY_FRACTION,
  WINDOW_MIN_SAMPLES,
  WINDOW_SAMPLES,
} from "@/lib/proctor/config";
import { median, pitchFromMatrix } from "@/lib/proctor/headpose";
import { loadFaceLandmarker, withoutMediapipeInfoNoise, type Landmarker } from "@/lib/proctor/faceLandmarker";

const CHUNK_MS = 30_000;
const SAMPLE_MS = 1_000;
const FRAME_W = 640;
const FRAME_H = 360;
const FLAG_COOLDOWN_MS = 20_000;
// Frames the server's local (free) detector inspects for people/phones. Frequent enough to catch a phone held up
// for a few seconds; the server only pays for the LLM reviewer when Tier 1 trips.
const HEARTBEAT_MS = 5_000;
// A scene-change trigger (MOTION_TRIGGER) sends that frame right away, so short events can't fall between heartbeats.
const MOTION_MIN_GAP_MS = 1_000;
// Scene changes are checked 4x/second, each look compared with the one ~1s earlier (the calibration above is for a 1s
// gap). A phone raised for under a second still lands inside one of these looks; one look per second would miss it.
const FAST_MS = 250;
const FAST_LOOKBACK = Math.round(1_000 / FAST_MS);

export interface ProctorDebug {
  pitch: number | null;
  baseline: number | null;
  deviation: number | null;
  awayFraction: number;
  offScreenSec: number;
  idleSec: number;
  headPose: "loading" | "ready" | "unavailable";
  lastServer: string;
  motion: number;
}

export interface ProctorStatus {
  cameraLost: boolean;
  screenLost: boolean;
  /** true if head-pose tracking could not load (recording and Tier-1 sampling still run) */
  headPoseUnavailable: boolean;
}

function postTelemetry(token: string, eventType: string, severity: string, metadata: Record<string, unknown> = {}) {
  fetch(`/api/interview/${token}/telemetry`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ eventType, severity, metadata }),
    keepalive: true,
  }).catch(() => undefined);
}

function pickMime() {
  return ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find((m) => MediaRecorder.isTypeSupported(m));
}

/**
 * Tiered proctoring client:
 *  - archives camera and screen as self-contained 30s WebM chunks,
 *  - every 2s grabs a 640x360 webcam frame and estimates head pitch (MediaPipe) against the candidate's own
 *    baseline; sustained off-screen attention with no typing sends the frame for server verification,
 *  - sends a low-rate heartbeat frame so the server's local detector can count people/phones.
 * The server decides whether anything is escalated to the (paid) multimodal reviewer.
 */
export function useProctorWatcher(token: string, enabled: boolean, debugEnabled = false) {
  const lastActivity = useRef(Date.now());
  const [debug, setDebug] = useState<ProctorDebug | null>(null);
  const [status, setStatus] = useState<ProctorStatus>({ cameraLost: false, screenLost: false, headPoseUnavailable: false });

  /** Call on any IDE input (typing in Monaco counts as activity; document keydown is captured automatically). */
  const markActivity = useCallback(() => {
    lastActivity.current = Date.now();
  }, []);

  useEffect(() => {
    const media = getProctorMedia();
    if (!enabled || !media) return;
    let stopped = false;
    const cleanups: Array<() => void> = [];

    // ── activity ──
    const onKey = () => (lastActivity.current = Date.now());
    document.addEventListener("keydown", onKey, true);
    cleanups.push(() => document.removeEventListener("keydown", onKey, true));

    // ── stream loss ──
    const camTrack = media.camera.getVideoTracks()[0];
    const scrTrack = media.screen.getVideoTracks()[0];
    const onCamEnd = () => {
      setStatus((s) => ({ ...s, cameraLost: true }));
      postTelemetry(token, "CAMERA_STOPPED", "HIGH");
    };
    const onScrEnd = () => {
      setStatus((s) => ({ ...s, screenLost: true }));
      postTelemetry(token, "SCREEN_SHARE_STOPPED", "HIGH");
    };
    camTrack?.addEventListener("ended", onCamEnd);
    scrTrack?.addEventListener("ended", onScrEnd);
    cleanups.push(() => {
      camTrack?.removeEventListener("ended", onCamEnd);
      scrTrack?.removeEventListener("ended", onScrEnd);
    });

    // ── archival: restart the recorder every 30s so each file is independently playable ──
    const mimeType = pickMime();
    const startArchiver = (stream: MediaStream, kind: "webcam" | "screen", bitrate: number) => {
      let seq = 0;
      let recorder: MediaRecorder | null = null;
      let timer: ReturnType<typeof setTimeout>;
      const begin = () => {
        if (stopped || stream.getTracks().every((t) => t.readyState === "ended")) return;
        const parts: Blob[] = [];
        recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: bitrate, audioBitsPerSecond: 32_000 });
        recorder.ondataavailable = (e) => e.data.size > 0 && parts.push(e.data);
        recorder.onstop = () => {
          const blob = new Blob(parts, { type: "video/webm" });
          if (blob.size > 0) {
            const form = new FormData();
            form.append("token", token);
            form.append("kind", kind);
            form.append("seq", String(seq++));
            form.append("file", blob, `${kind}.webm`);
            fetch("/api/proctor/chunk", { method: "POST", body: form, keepalive: blob.size < 60_000 }).catch(() => undefined);
          }
          if (!stopped) begin();
        };
        recorder.start();
        timer = setTimeout(() => recorder?.state === "recording" && recorder.stop(), CHUNK_MS);
      };
      begin();
      cleanups.push(() => {
        clearTimeout(timer);
        if (recorder?.state === "recording") recorder.stop();
      });
    };
    if (typeof MediaRecorder !== "undefined") {
      startArchiver(media.camera, "webcam", 350_000);
      startArchiver(media.screen, "screen", 500_000);
    }

    // ── sampling ──
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = media.camera;
    void video.play().catch(() => undefined);
    const canvas = document.createElement("canvas");
    canvas.width = FRAME_W;
    canvas.height = FRAME_H;
    const ctx = canvas.getContext("2d");

    let landmarker: Landmarker | null = null;
    loadFaceLandmarker()
      .then((lm) => {
        if (stopped) lm.close();
        else landmarker = lm;
      })
      .catch((e) => {
        console.warn("[proctor] head-pose model unavailable; continuing without it:", e);
        setStatus((s) => ({ ...s, headPoseUnavailable: true }));
      });
    cleanups.push(() => landmarker?.close());

    const baseline: number[] = [];
    const window: boolean[] = []; // true = head away from screen at that sample
    let offScreenSince: number | null = null;
    let lastFlagAt = 0;
    let lastHeartbeatAt = 0;
    let lastServer = "-";

    const small = document.createElement("canvas");
    small.width = MOTION_W;
    small.height = MOTION_H;
    const smallCtx = small.getContext("2d", { willReadFrequently: true });
    let lastMotionAt = 0;
    let motion = 0;

    const sendFrame = (signal: "HEARTBEAT" | "MOTION" | "OFF_SCREEN_ATTENTION", extra: Record<string, number | string> = {}) => {
      const image = canvas.toDataURL("image/jpeg", 0.7);
      fetch("/api/proctor/verify-frame", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, image, signal, ...extra }),
      })
        .then(async (r) => {
          if (!debugEnabled) return;
          const d = (await r.json().catch(() => null))?.debug;
          lastServer = r.ok ? (d ? JSON.stringify(d) : "ok") : `HTTP ${r.status}`;
        })
        .catch(() => {
          lastServer = "request failed";
        });
    };

    const tick = () => {
      if (!ctx || video.readyState < 2) return;
      ctx.drawImage(video, 0, 0, FRAME_W, FRAME_H);
      const now = Date.now();
      const idleMs = now - lastActivity.current;

      // Head pitch = elevation of the face's forward axis in camera space. The sign convention does not
      // matter: we compare against the candidate's own baseline (which also absorbs a screen below the camera).
      let pitch: number | null = null;
      try {
        const m = landmarker && withoutMediapipeInfoNoise(() => landmarker!.detectForVideo(video, performance.now())).facialTransformationMatrixes?.[0]?.data;
        if (m) pitch = pitchFromMatrix(m);
      } catch {
        /* transient detector error */
      }

      let base: number | null = null;
      let deviation: number | null = null;
      let flagged = false;
      if (pitch !== null) {
        if (baseline.length < BASELINE_SAMPLES) {
          baseline.push(pitch);
        } else {
          base = median(baseline);
          deviation = Math.abs(pitch - base);
          const away = deviation > PITCH_LIMIT_DEG;
          offScreenSince = away ? (offScreenSince ?? now) : null;
          window.push(away);
          if (window.length > WINDOW_SAMPLES) window.shift();

          const awayCount = window.filter(Boolean).length;
          const sustained = !!offScreenSince && now - offScreenSince >= OFF_SCREEN_MS && idleMs >= IDLE_MS;
          // Repeated glances (e.g. reading from a phone on the desk while typing) never form a long idle stare.
          const repeated = window.length >= WINDOW_MIN_SAMPLES && awayCount / window.length >= WINDOW_AWAY_FRACTION;
          if ((sustained || repeated) && now - lastFlagAt >= FLAG_COOLDOWN_MS) {
            lastFlagAt = now;
            flagged = true;
            sendFrame("OFF_SCREEN_ATTENTION", {
              pattern: sustained ? "SUSTAINED" : "REPEATED",
              offScreenSeconds: sustained ? (now - offScreenSince!) / 1000 : awayCount * (SAMPLE_MS / 1000),
              idleSeconds: idleMs / 1000,
            });
          }
        }
      }
      if (!flagged && now - lastHeartbeatAt >= HEARTBEAT_MS) {
        lastHeartbeatAt = now;
        sendFrame("HEARTBEAT");
      }
      if (debugEnabled) {
        setDebug({
          pitch,
          baseline: base,
          deviation,
          awayFraction: window.length ? window.filter(Boolean).length / window.length : 0,
          offScreenSec: offScreenSince ? (now - offScreenSince) / 1000 : 0,
          idleSec: idleMs / 1000,
          headPose: landmarker ? "ready" : "loading",
          lastServer,
          motion,
        });
      }
    };
    const interval = setInterval(tick, SAMPLE_MS);
    cleanups.push(() => clearInterval(interval));

    // Fast scene-change loop (cheap: a 32x18 grayscale thumbnail). Sends the CURRENT frame the moment something big
    // enters or leaves the picture.
    const ring: Uint8Array[] = [];
    const fastTick = () => {
      if (!smallCtx || !ctx || video.readyState < 2) return;
      smallCtx.drawImage(video, 0, 0, MOTION_W, MOTION_H);
      const gray = toGray(smallCtx.getImageData(0, 0, MOTION_W, MOTION_H).data);
      ring.push(gray);
      if (ring.length > FAST_LOOKBACK + 1) ring.shift();
      if (ring.length <= FAST_LOOKBACK) return;
      motion = changedFraction(ring[0], gray);
      const now = Date.now();
      if (motion > MOTION_TRIGGER && now - lastMotionAt >= MOTION_MIN_GAP_MS) {
        lastMotionAt = now;
        lastHeartbeatAt = now;
        ctx.drawImage(video, 0, 0, FRAME_W, FRAME_H);
        sendFrame("MOTION");
      }
    };
    const fastInterval = setInterval(fastTick, FAST_MS);
    cleanups.push(() => clearInterval(fastInterval));

    return () => {
      stopped = true;
      cleanups.forEach((fn) => fn());
      video.srcObject = null;
    };
  }, [token, enabled, debugEnabled]);

  return { status, markActivity, debug };
}
