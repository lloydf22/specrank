"use client";

import { useEffect, useReducer, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { median, pitchFromMatrix, rollFromMatrix, yawFromMatrix } from "@/lib/proctor/headpose";
import { loadFaceLandmarker, withoutMediapipeInfoNoise, type Landmarker } from "@/lib/proctor/faceLandmarker";
import { MOTION_H, MOTION_W, changedFraction, toGray } from "@/lib/proctor/motion";

const FRAME_W = 640;
const FRAME_H = 360;
const HISTORY = 90;
const MOTION_FAST_MS = 250;
const MOTION_LOOKBACK = Math.round(1_000 / MOTION_FAST_MS);

interface Box { x1: number; y1: number; x2: number; y2: number; score: number }
interface Detection { available: boolean; phoneBest: number; persons: Box[]; phones: Box[]; inferenceMs: number; frame: { width: number; height: number } | null }
interface Thresholds { person: number; phone: number; nmsIou: number }

/** Everything the screen shows, kept in a ref and re-rendered ~5x/s so the per-frame loops stay cheap. */
interface Live {
  detection: Detection | null;
  thresholds: Thresholds | null;
  roundTripMs: number | null;
  serverError: string | null;
  detectorFps: number;
  phoneHistory: number[];
  pitch: number | null;
  yaw: number | null;
  roll: number | null;
  baseline: number | null;
  baselineCount: number;
  deviation: number | null;
  away: boolean;
  awayCount: number;
  windowLen: number;
  offScreenSec: number;
  idleSec: number;
  deviationHistory: number[];
  motion: number;
  motionHistory: number[];
  headPose: "loading" | "ready" | "unavailable";
}

const initialLive = (): Live => ({
  detection: null, thresholds: null, roundTripMs: null, serverError: null, detectorFps: 0, phoneHistory: [],
  pitch: null, yaw: null, roll: null, baseline: null, baselineCount: 0, deviation: null, away: false, awayCount: 0, windowLen: 0,
  offScreenSec: 0, idleSec: 0, deviationHistory: [], motion: 0, motionHistory: [], headPose: "loading",
});

function push(arr: number[], v: number) {
  arr.push(v);
  if (arr.length > HISTORY) arr.shift();
}

function Spark({ data, max, line, label }: { data: number[]; max: number; line?: number; label: string }) {
  const W = 240;
  const H = 40;
  const pts = data.map((v, i) => `${((i / (HISTORY - 1)) * W).toFixed(1)},${(H - Math.min(1, Math.max(0, v / max)) * H).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-10 w-full" role="img" aria-label={label}>
      <rect x="0" y="0" width={W} height={H} className="fill-muted/40" />
      {line !== undefined && <line x1="0" x2={W} y1={H - Math.min(1, line / max) * H} y2={H - Math.min(1, line / max) * H} className="stroke-amber-400" strokeDasharray="3 3" strokeWidth="1" />}
      {data.length > 1 && <polyline points={pts} fill="none" className="stroke-primary" strokeWidth="1.5" />}
    </svg>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "ok" | "warn" | "bad" }) {
  const color = tone === "bad" ? "text-red-300" : tone === "warn" ? "text-amber-300" : tone === "ok" ? "text-emerald-300" : "text-foreground";
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`font-mono text-base font-semibold ${color}`}>{value}</div>
    </div>
  );
}

const f = (v: number | null, d = 1) => (v === null ? "—" : v.toFixed(d));

export function ProctorDebugScreen() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const live = useRef<Live>(initialLive());
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, rerender] = useReducer((x: number) => x + 1, 0);

  // Adjustable cutoffs (display and "would escalate" only; the real thresholds are shown next to them).
  const [phoneCutoff, setPhoneCutoff] = useState(0.25);
  const [personCutoff, setPersonCutoff] = useState(0.4);
  const [pitchLimit, setPitchLimit] = useState(PITCH_LIMIT_DEG);
  const cutoffs = useRef({ phone: 0.25, person: 0.4, pitch: PITCH_LIMIT_DEG });
  cutoffs.current = { phone: phoneCutoff, person: personCutoff, pitch: pitchLimit };

  const recalibrate = useRef<() => void>(() => undefined);
  const lastKeyAt = useRef(Date.now());

  useEffect(() => {
    const onKey = () => (lastKeyAt.current = Date.now());
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);

  useEffect(() => {
    if (!running) return;
    let stopped = false;
    const cleanups: Array<() => void> = [];
    live.current = initialLive();
    const L = live.current;

    (async () => {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      } catch (e) {
        setError(e instanceof Error ? `Camera unavailable: ${e.message}` : "Camera unavailable.");
        setRunning(false);
        return;
      }
      if (stopped) return stream.getTracks().forEach((t) => t.stop());
      cleanups.push(() => stream.getTracks().forEach((t) => t.stop()));
      const video = videoRef.current!;
      video.srcObject = stream;
      await video.play().catch(() => undefined);

      const capture = document.createElement("canvas");
      capture.width = FRAME_W;
      capture.height = FRAME_H;
      const cctx = capture.getContext("2d")!;

      // ── Tier-1 detector loop (sequential: never more than one request in flight) ──
      (async () => {
        let frames = 0;
        let windowStart = Date.now();
        while (!stopped) {
          if (video.readyState >= 2) {
            cctx.drawImage(video, 0, 0, FRAME_W, FRAME_H);
            const t0 = performance.now();
            try {
              const res = await fetch("/api/admin/debug/proctor-frame", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ image: capture.toDataURL("image/jpeg", 0.7) }),
              });
              const body = await res.json().catch(() => null);
              if (!res.ok || !body?.detection) {
                L.serverError = body?.error ?? `HTTP ${res.status}`;
              } else {
                L.serverError = null;
                L.detection = body.detection as Detection;
                L.thresholds = body.thresholds as Thresholds;
                push(L.phoneHistory, (body.detection as Detection).phoneBest);
                L.roundTripMs = performance.now() - t0;
                frames++;
              }
            } catch {
              L.serverError = "Request failed";
            }
            const now = Date.now();
            if (now - windowStart >= 2_000) {
              L.detectorFps = frames / ((now - windowStart) / 1000);
              frames = 0;
              windowStart = now;
            }
          }
          await new Promise((r) => setTimeout(r, 150));
        }
      })();

      // ── Head pose: MediaPipe in the browser, same matrix math as the exam ──
      let landmarker: Landmarker | null = null;
      loadFaceLandmarker()
        .then((lm) => {
          if (stopped) lm.close();
          else {
            landmarker = lm;
            L.headPose = "ready";
          }
        })
        .catch(() => (L.headPose = "unavailable"));
      cleanups.push(() => landmarker?.close());

      const baselineSamples: number[] = [];
      const windowAway: boolean[] = [];
      let offScreenSince: number | null = null;
      recalibrate.current = () => {
        baselineSamples.length = 0;
        windowAway.length = 0;
        offScreenSince = null;
        L.baseline = null;
        L.baselineCount = 0;
        L.deviation = null;
        L.deviationHistory.length = 0;
      };

      // Live readout ~10 Hz.
      const poseInterval = setInterval(() => {
        if (!landmarker || video.readyState < 2) return;
        try {
          const m = withoutMediapipeInfoNoise(() => landmarker!.detectForVideo(video, performance.now())).facialTransformationMatrixes?.[0]?.data;
          if (m) {
            L.pitch = pitchFromMatrix(m);
            L.yaw = yawFromMatrix(m);
            L.roll = rollFromMatrix(m);
          } else {
            L.pitch = L.yaw = L.roll = null;
          }
        } catch {
          /* transient detector error */
        }
      }, 100);
      cleanups.push(() => clearInterval(poseInterval));

      // The exam's rules sample once per second: baseline = median of the first 5, then away / sustained / repeated.
      const ruleInterval = setInterval(() => {
        const now = Date.now();
        L.idleSec = (now - lastKeyAt.current) / 1000;
        if (L.pitch === null) return;
        if (baselineSamples.length < BASELINE_SAMPLES) {
          baselineSamples.push(L.pitch);
          L.baselineCount = baselineSamples.length;
          if (baselineSamples.length === BASELINE_SAMPLES) L.baseline = median(baselineSamples);
          return;
        }
        const base = L.baseline ?? median(baselineSamples);
        L.baseline = base;
        L.deviation = Math.abs(L.pitch - base);
        push(L.deviationHistory, L.deviation);
        L.away = L.deviation > cutoffs.current.pitch;
        offScreenSince = L.away ? (offScreenSince ?? now) : null;
        L.offScreenSec = offScreenSince ? (now - offScreenSince) / 1000 : 0;
        windowAway.push(L.away);
        if (windowAway.length > WINDOW_SAMPLES) windowAway.shift();
        L.windowLen = windowAway.length;
        L.awayCount = windowAway.filter(Boolean).length;
      }, 1_000);
      cleanups.push(() => clearInterval(ruleInterval));

      // ── Scene-change (motion) at 4x/s vs ~1s earlier, as the exam does ──
      const small = document.createElement("canvas");
      small.width = MOTION_W;
      small.height = MOTION_H;
      const sctx = small.getContext("2d", { willReadFrequently: true })!;
      const ring: Uint8Array[] = [];
      const motionInterval = setInterval(() => {
        if (video.readyState < 2) return;
        sctx.drawImage(video, 0, 0, MOTION_W, MOTION_H);
        ring.push(toGray(sctx.getImageData(0, 0, MOTION_W, MOTION_H).data));
        if (ring.length > MOTION_LOOKBACK + 1) ring.shift();
        if (ring.length <= MOTION_LOOKBACK) return;
        L.motion = changedFraction(ring[0], ring[ring.length - 1]);
        push(L.motionHistory, L.motion);
      }, MOTION_FAST_MS);
      cleanups.push(() => clearInterval(motionInterval));

      // ── Overlay drawing, once per animation frame ──
      let raf = 0;
      const draw = () => {
        const canvas = overlayRef.current;
        if (canvas && video.videoWidth) {
          const w = (canvas.width = video.clientWidth);
          const h = (canvas.height = video.clientHeight);
          const ctx = canvas.getContext("2d")!;
          ctx.clearRect(0, 0, w, h);
          const det = L.detection;
          if (det) {
            ctx.font = "12px ui-monospace, monospace";
            ctx.lineWidth = 2;
            const drawBox = (b: Box, color: string, label: string, dashed: boolean) => {
              ctx.strokeStyle = color;
              ctx.fillStyle = color;
              ctx.setLineDash(dashed ? [5, 4] : []);
              ctx.strokeRect(b.x1 * w, b.y1 * h, (b.x2 - b.x1) * w, (b.y2 - b.y1) * h);
              ctx.setLineDash([]);
              ctx.fillText(label, b.x1 * w + 3, Math.max(12, b.y1 * h - 4));
            };
            for (const b of det.persons) {
              const ok = b.score >= cutoffs.current.person;
              drawBox(b, ok ? "#34d399" : "#6b7280", `person ${b.score.toFixed(2)}`, !ok);
            }
            for (const b of det.phones) {
              const ok = b.score >= cutoffs.current.phone;
              drawBox(b, ok ? "#f87171" : "#fbbf24", `phone ${b.score.toFixed(2)}`, !ok);
            }
          }
        }
        raf = requestAnimationFrame(draw);
      };
      raf = requestAnimationFrame(draw);
      cleanups.push(() => cancelAnimationFrame(raf));
    })();

    const ui = setInterval(rerender, 200);
    cleanups.push(() => clearInterval(ui));

    return () => {
      stopped = true;
      cleanups.forEach((fn) => fn());
      if (videoRef.current) videoRef.current.srcObject = null;
    };
  }, [running]);

  const L = live.current;
  const det = L.detection;
  const phonesAbove = det ? det.phones.filter((b) => b.score >= phoneCutoff) : [];
  const personsAbove = det ? det.persons.filter((b) => b.score >= personCutoff) : [];
  // Mirrors verify-frame's Tier-1 reasons: any of these sends the frame to the Tier-2 reviewer.
  const reasons: string[] = [];
  if (det?.available) {
    if (personsAbove.length === 0) reasons.push("NO_PERSON");
    if (personsAbove.length >= 2) reasons.push("MULTIPLE_PEOPLE");
    if (phonesAbove.length > 0) reasons.push("PHONE");
  }
  const sustained = L.offScreenSec * 1000 >= OFF_SCREEN_MS && L.idleSec * 1000 >= IDLE_MS;
  const repeated = L.windowLen >= WINDOW_MIN_SAMPLES && L.awayCount / Math.max(1, L.windowLen) >= WINDOW_AWAY_FRACTION;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => { setError(null); setRunning((r) => !r); }}>{running ? "Stop camera" : "Start camera"}</Button>
        {running && <Button variant="outline" onClick={() => recalibrate.current()}>Recalibrate head baseline</Button>}
        {running && L.serverError && <Badge tone="danger">Detector: {L.serverError}</Badge>}
        {running && det && !det.available && <Badge tone="danger">YOLO model not loaded on the server (see server log)</Badge>}
        {error && <span className="text-sm text-red-300">{error}</span>}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <div className="relative overflow-hidden rounded-lg border border-border bg-black">
            <video ref={videoRef} muted playsInline className="block w-full" />
            <canvas ref={overlayRef} className="pointer-events-none absolute inset-0 h-full w-full" />
            {!running && <div className="absolute inset-0 flex items-center justify-center text-sm text-muted-foreground">Camera off</div>}
          </div>
          <p className="text-xs text-muted-foreground">
            Solid red = a phone the exam would count. Dashed amber = a phone the model thought it saw but below the cutoff. Green = person counted, dashed grey = below the person cutoff.
          </p>
          <Card>
            <CardHeader><CardTitle>Cutoffs (display only)</CardTitle></CardHeader>
            <CardContent className="grid gap-3 md:grid-cols-3">
              <label className="space-y-1 text-xs text-muted-foreground">Phone cutoff {phoneCutoff.toFixed(2)} (live {L.thresholds?.phone ?? 0.25})
                <input type="range" min={0.05} max={0.9} step={0.01} value={phoneCutoff} onChange={(e) => setPhoneCutoff(Number(e.target.value))} className="w-full" />
              </label>
              <label className="space-y-1 text-xs text-muted-foreground">Person cutoff {personCutoff.toFixed(2)} (live {L.thresholds?.person ?? 0.4})
                <input type="range" min={0.1} max={0.9} step={0.01} value={personCutoff} onChange={(e) => setPersonCutoff(Number(e.target.value))} className="w-full" />
              </label>
              <label className="space-y-1 text-xs text-muted-foreground">Head pitch limit {pitchLimit}° (live {PITCH_LIMIT_DEG}°)
                <input type="range" min={5} max={45} step={1} value={pitchLimit} onChange={(e) => setPitchLimit(Number(e.target.value))} className="w-full" />
              </label>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader className="flex items-center justify-between">
              <CardTitle>Phone detection (Tier 1, YOLOv8n)</CardTitle>
              {phonesAbove.length > 0 ? <Badge tone="danger">PHONE counted</Badge> : <Badge>no phone</Badge>}
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-3 gap-3">
                <Stat label="Best raw phone score" value={det ? det.phoneBest.toFixed(3) : "—"} tone={det && det.phoneBest >= phoneCutoff ? "bad" : det && det.phoneBest >= 0.1 ? "warn" : undefined} />
                <Stat label={`Phones ≥ ${phoneCutoff.toFixed(2)}`} value={String(phonesAbove.length)} tone={phonesAbove.length ? "bad" : undefined} />
                <Stat label={`People ≥ ${personCutoff.toFixed(2)}`} value={String(personsAbove.length)} tone={personsAbove.length === 1 ? "ok" : "warn"} />
              </div>
              <Spark data={L.phoneHistory} max={1} line={phoneCutoff} label="Best raw phone score over the last frames" />
              <div className="text-xs text-muted-foreground">Dashed line = phone cutoff. Last {HISTORY} frames of the best raw phone score on any anchor.</div>
              <div className="text-xs">
                Tier-1 would send this frame to the reviewer: {reasons.length ? <span className="font-semibold text-amber-300">YES ({reasons.join(", ")})</span> : <span className="font-semibold text-emerald-300">no</span>}
              </div>
              <div className="grid grid-cols-3 gap-3">
                <Stat label="Inference" value={det ? `${det.inferenceMs} ms` : "—"} />
                <Stat label="Round trip" value={L.roundTripMs === null ? "—" : `${Math.round(L.roundTripMs)} ms`} />
                <Stat label="Detector rate" value={`${L.detectorFps.toFixed(1)}/s`} />
              </div>
              {det && det.phones.length > 0 && (
                <div className="font-mono text-xs text-muted-foreground">
                  {det.phones.slice(0, 4).map((b, i) => (
                    <div key={i}>phone #{i + 1} score {b.score.toFixed(3)} · box {(b.x1 * 100).toFixed(0)},{(b.y1 * 100).toFixed(0)} → {(b.x2 * 100).toFixed(0)},{(b.y2 * 100).toFixed(0)} %</div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex items-center justify-between">
              <CardTitle>Head position (MediaPipe, in browser)</CardTitle>
              <Badge tone={L.headPose === "ready" ? "success" : L.headPose === "loading" ? "default" : "danger"}>{L.headPose}</Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-3 gap-3">
                <Stat label="Pitch (exam metric)" value={`${f(L.pitch)}°`} />
                <Stat label="Yaw (info)" value={`${f(L.yaw)}°`} />
                <Stat label="Roll (info)" value={`${f(L.roll)}°`} />
              </div>
              <div className="grid grid-cols-3 gap-3">
                <Stat label={L.baseline === null ? `Baseline (${L.baselineCount}/${BASELINE_SAMPLES})` : "Baseline"} value={L.baseline === null ? "calibrating…" : `${f(L.baseline)}°`} />
                <Stat label={`Deviation (limit ${pitchLimit}°)`} value={`${f(L.deviation)}°`} tone={L.away ? "bad" : L.deviation !== null ? "ok" : undefined} />
                <Stat label="Away now" value={L.deviation === null ? "—" : L.away ? "YES" : "no"} tone={L.away ? "bad" : undefined} />
              </div>
              <Spark data={L.deviationHistory} max={Math.max(40, pitchLimit + 10)} line={pitchLimit} label="Head pitch deviation from baseline over the last seconds" />
              <div className="text-xs text-muted-foreground">One point per second, like the exam. Dashed line = pitch limit. Look down at your desk to see it cross.</div>
              <div className="grid grid-cols-2 gap-3">
                <Stat label={`Sustained: away ${L.offScreenSec.toFixed(0)}s of ${OFF_SCREEN_MS / 1000}s, idle ${L.idleSec.toFixed(0)}s of ${IDLE_MS / 1000}s`} value={sustained ? "WOULD FLAG" : "no"} tone={sustained ? "bad" : undefined} />
                <Stat label={`Repeated: away ${L.awayCount}/${L.windowLen} of last ${WINDOW_SAMPLES}s (needs ≥${Math.round(WINDOW_AWAY_FRACTION * 100)}% over ≥${WINDOW_MIN_SAMPLES}s)`} value={repeated ? "WOULD FLAG" : "no"} tone={repeated ? "bad" : undefined} />
              </div>
              <div className="text-xs text-muted-foreground">Idle time counts key presses on this page. The exam also counts typing in the editor.</div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex items-center justify-between">
              <CardTitle>Scene change (motion trigger)</CardTitle>
              {L.motion > MOTION_TRIGGER ? <Badge tone="warn">would send frame</Badge> : <Badge>quiet</Badge>}
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <Stat label="Pixels changed vs ~1s ago" value={`${(L.motion * 100).toFixed(1)}%`} tone={L.motion > MOTION_TRIGGER ? "warn" : undefined} />
                <Stat label="Trigger" value={`${MOTION_TRIGGER * 100}%`} />
              </div>
              <Spark data={L.motionHistory} max={0.5} line={MOTION_TRIGGER} label="Fraction of pixels changed over the last frames" />
            </CardContent>
          </Card>

          <details className="rounded-lg border border-border p-3 text-xs">
            <summary className="cursor-pointer text-muted-foreground">Raw detector response</summary>
            <pre className="mt-2 max-h-64 overflow-auto font-mono">{det ? JSON.stringify(det, null, 2) : "—"}</pre>
          </details>
        </div>
      </div>
    </div>
  );
}
