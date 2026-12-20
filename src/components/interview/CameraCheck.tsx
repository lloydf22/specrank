"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Circle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { HoldTimer, alignment, faceBox, frameStats, isBlackFrame, isTooDark } from "@/lib/proctor/cameraCheck";
import { yawFromMatrix } from "@/lib/proctor/headpose";
import { loadFaceLandmarker, withoutMediapipeInfoNoise, type Landmarker } from "@/lib/proctor/faceLandmarker";

const HOLD_MS = 1500;
const TICK_MS = 200;
/** After this long without the face model loading we offer a manual confirmation instead of blocking the candidate. */
const MODEL_TIMEOUT_MS = 20_000;

type Phase = "starting" | "no-picture" | "dark" | "no-face" | "adjust" | "holding" | "done";

/**
 * Lobby camera check, in the style of an exam-proctoring "line up your face" step. It proves the camera is delivering a
 * real picture (not black, covered or frozen), that exactly one face is inside the oval, a sensible size and facing the
 * screen, then keeps the frame it passed on as the baseline snapshot. If the face model cannot load (blocked CDN) the
 * candidate can confirm the picture by hand once the picture itself passes, so nobody is locked out by our tooling.
 */
export function CameraCheck({ stream, videoRef, onVerified, onReset }: { stream: MediaStream; videoRef: React.RefObject<HTMLVideoElement | null>; onVerified: (snapshot: string) => void; onReset: () => void }) {
  const [phase, setPhase] = useState<Phase>("starting");
  const [hint, setHint] = useState("Starting the camera...");
  const [progress, setProgress] = useState(0);
  const [manual, setManual] = useState(false);
  const [mic, setMic] = useState(0);
  const [micHeard, setMicHeard] = useState(false);
  const [runId, setRunId] = useState(0);
  const doneRef = useRef(false);
  const picturePassing = useRef(false);

  // Microphone meter (informational): lets the candidate see the mic is live.
  useEffect(() => {
    if (stream.getAudioTracks().length === 0) return;
    let raf = 0;
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Uint8Array(analyser.fftSize);
      const loop = () => {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += ((v - 128) / 128) ** 2;
        const rms = Math.sqrt(sum / buf.length);
        setMic(Math.min(1, rms * 6));
        if (rms > 0.015) setMicHeard(true);
        raf = requestAnimationFrame(loop);
      };
      loop();
    } catch { /* no audio context: the meter just stays empty */ }
    return () => { cancelAnimationFrame(raf); void ctx?.close().catch(() => undefined); };
  }, [stream]);

  useEffect(() => {
    let cancelled = false;
    let landmarker: Landmarker | null = null;
    let modelFailed = false;
    const started = Date.now();
    const hold = new HoldTimer(HOLD_MS);
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 36;
    const snap = document.createElement("canvas");
    snap.width = 640;
    snap.height = 360;
    doneRef.current = false;
    picturePassing.current = false;
    setPhase("starting");
    setManual(false);
    setProgress(0);

    loadFaceLandmarker().then((l) => { if (cancelled) l.close(); else landmarker = l; }).catch(() => { modelFailed = true; });

    const fail = (p: Phase, text: string) => {
      picturePassing.current = p !== "no-picture" && p !== "dark" && p !== "starting";
      hold.reset();
      setProgress(0);
      setPhase(p);
      setHint(text);
    };

    const tick = () => {
      const v = videoRef.current;
      const track = stream.getVideoTracks()[0];
      if (!v || doneRef.current) return;
      if (!track || track.readyState !== "live" || track.muted || v.videoWidth === 0 || v.readyState < 2) {
        return Date.now() - started > 3000
          ? fail("no-picture", "No picture from your camera. Check that it is not covered or in use by another app.")
          : fail("starting", "Starting the camera...");
      }
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(v, 0, 0, 64, 36);
      const stats = frameStats(ctx.getImageData(0, 0, 64, 36).data, 1);
      if (isBlackFrame(stats)) return fail("no-picture", "Your camera picture is black or blank. Uncover the lens, check you are using the right camera, and close any other app that uses it.");
      if (isTooDark(stats)) return fail("dark", "It is too dark. Turn on a light in front of you, not behind you.");
      picturePassing.current = true;
      if (!landmarker) {
        const waited = Date.now() - started > MODEL_TIMEOUT_MS || modelFailed;
        setPhase("no-face");
        setHint(waited ? "We could not load the automatic face check. If you can see yourself clearly in the picture, confirm below." : "Loading the face check...");
        setManual(waited);
        return;
      }
      const res = withoutMediapipeInfoNoise(() => landmarker!.detectForVideo(v, performance.now()));
      const faces = res.faceLandmarks ?? [];
      if (faces.length > 1) return fail("adjust", "We can see more than one face. Only you should be in the picture.");
      picturePassing.current = true;
      const m = res.facialTransformationMatrixes?.[0]?.data;
      const a = alignment(faces[0] ? faceBox(faces[0]) : null, m ? yawFromMatrix(m) : null);
      const now = performance.now();
      const passed = hold.update(a.ok, now);
      setProgress(hold.progress(now));
      if (!a.ok) { setPhase(faces.length === 0 ? "no-face" : "adjust"); setHint(a.hint); return; }
      if (!passed) { setPhase("holding"); setHint(a.hint); return; }
      snap.getContext("2d")?.drawImage(v, 0, 0, 640, 360);
      doneRef.current = true;
      setPhase("done");
      setHint("Camera verified.");
      onVerified(snap.toDataURL("image/jpeg", 0.8));
    };
    const id = window.setInterval(tick, TICK_MS);
    return () => { cancelled = true; window.clearInterval(id); landmarker?.close(); };
    // onVerified is a one-shot callback; re-running the check on its identity would restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stream, videoRef, runId]);

  function confirmManually() {
    const v = videoRef.current;
    if (!v || !picturePassing.current || v.videoWidth === 0) return;
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 360;
    c.getContext("2d")?.drawImage(v, 0, 0, 640, 360);
    doneRef.current = true;
    setPhase("done");
    setHint("Camera confirmed.");
    onVerified(c.toDataURL("image/jpeg", 0.8));
  }

  function recheck() {
    onReset();
    setRunId((n) => n + 1);
  }

  const bad = phase === "no-picture" || phase === "dark";
  const ring = phase === "done" ? "stroke-emerald-400" : phase === "holding" ? "stroke-primary" : bad ? "stroke-red-400" : "stroke-white/70";
  return (
    <div className="space-y-3">
      <div className="relative aspect-video w-full max-w-md overflow-hidden rounded-lg border border-border bg-black">
        <video ref={videoRef as React.RefObject<HTMLVideoElement>} autoPlay muted playsInline className="h-full w-full -scale-x-100 object-cover" />
        {/* Oval guide: outside the oval is dimmed. The preview is mirrored like a mirror; the check uses the unmirrored frame. */}
        <svg viewBox="0 0 160 90" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
          <defs>
            <mask id="oval-mask">
              <rect width="160" height="90" fill="white" />
              <ellipse cx="80" cy="45" rx="19" ry="30" fill="black" />
            </mask>
          </defs>
          <rect width="160" height="90" fill="black" opacity="0.45" mask="url(#oval-mask)" />
          <ellipse cx="80" cy="45" rx="19" ry="30" fill="none" strokeWidth="1.2" className={ring} strokeDasharray={phase === "holding" ? `${progress * 150} 200` : undefined} />
        </svg>
        {phase === "done" && <div className="absolute inset-0 flex items-center justify-center"><CheckCircle2 className="h-14 w-14 text-emerald-400 drop-shadow" /></div>}
      </div>
      <p role="status" aria-live="polite" className={`text-sm ${phase === "done" ? "text-emerald-300" : bad ? "text-red-300" : "text-muted-foreground"}`}>
        {phase === "starting" && <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" />}{hint}
      </p>
      <ul className="space-y-1 text-xs text-muted-foreground">
        <li className="flex items-center gap-2">{bad && phase === "no-picture" || phase === "starting" ? <Circle className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}Camera is sending a picture</li>
        <li className="flex items-center gap-2">{bad || phase === "starting" ? <Circle className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}Enough light</li>
        <li className="flex items-center gap-2">{phase === "done" ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> : <Circle className="h-3.5 w-3.5" />}One face inside the oval, looking at the screen</li>
        <li className="flex items-center gap-2">
          {micHeard ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> : <Circle className="h-3.5 w-3.5" />}Microphone {micHeard ? "is picking up sound" : "(say a few words to see the bar move)"}
          <span className="ml-1 inline-block h-1.5 w-24 overflow-hidden rounded bg-muted"><span className="block h-full bg-primary transition-[width]" style={{ width: `${Math.round(mic * 100)}%` }} /></span>
        </li>
      </ul>
      {manual && phase !== "done" && <Button size="sm" variant="outline" onClick={confirmManually}>I can see myself clearly, confirm</Button>}
      {phase === "done" && <Button size="sm" variant="ghost" onClick={recheck}>Check again</Button>}
    </div>
  );
}
