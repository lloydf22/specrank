"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, CheckCircle2, Circle, Maximize, Monitor } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CameraCheck } from "@/components/interview/CameraCheck";
import { DeviceBlocked } from "@/components/interview/DeviceBlocked";
import { useDeviceCheck } from "@/hooks/useDeviceCheck";
import { clearProctorMedia, setProctorMedia } from "@/lib/proctorMedia";

interface Lobby {
  status: string;
  candidateName: string;
  title: string;
  description: string | null;
  totalTimeLimitMinutes: number;
  proctoringEnabled: boolean;
  introMessage: string | null;
  modules: Array<{ index: number; title: string; mode: string; timeLimitSec: number; aiAssistant: boolean; codeEditable: boolean }>;
}

const MODE_LABEL: Record<string, string> = {
  STEERING_ONLY: "AI supervision: direct an AI coder with prompts",
  ALGORITHMIC_DSA: "Algorithmic coding: write the code yourself (AI disabled)",
  HYBRID: "Hybrid: prompt the AI and edit the code by hand",
  TEST_AUTHORING: "Test authoring",
  CODE_AUDIT: "Code audit",
  PR_AUDIT: "PR review: audit a junior engineer's AI-assisted pull request, give a verdict, and optionally patch it",
};

const MIN_W = 1280;
const MIN_H = 720;

export default function LobbyPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();
  const [lobby, setLobby] = useState<Lobby | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [camera, setCamera] = useState<MediaStream | null>(null);
  const [screen, setScreen] = useState<MediaStream | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [consent, setConsent] = useState(false);
  // The frame the camera check passed on; becomes the baseline snapshot. null = camera not verified yet.
  const [verifiedSnapshot, setVerifiedSnapshot] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const previewRef = useRef<HTMLVideoElement>(null);
  // Phones, tablets, unsupported browsers and tiny windows get a notice instead of the lobby. Proctored until the lobby says otherwise.
  const deviceProblems = useDeviceCheck(lobby?.proctoringEnabled !== false, true);
  const handedOff = useRef(false);

  // Remember ?proctorDebug across the lobby -> assessment navigation (which drops the query string).
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("proctorDebug")) {
      try { sessionStorage.setItem("proctorDebug", "1"); } catch { /* storage unavailable */ }
    }
  }, []);

  useEffect(() => {
    fetch(`/api/interview/${token}/lobby`, { method: "POST" })
      .then(async (r) => (r.ok ? setLobby(await r.json()) : setError((await r.json()).error ?? "Invalid link.")))
      .catch(() => setError("Network error."));
  }, [token]);

  // Release devices only when the candidate leaves without starting. This must be an unmount-only effect:
  // depending on the streams here would stop the other stream's tracks every time one of them changes.
  const cameraRef = useRef<MediaStream | null>(null);
  const screenRef = useRef<MediaStream | null>(null);
  useEffect(() => {
    cameraRef.current = camera;
    screenRef.current = screen;
  }, [camera, screen]);
  useEffect(
    () => () => {
      if (!handedOff.current) {
        cameraRef.current?.getTracks().forEach((t) => t.stop());
        screenRef.current?.getTracks().forEach((t) => t.stop());
      }
    },
    [],
  );

  useEffect(() => {
    if (previewRef.current && camera) previewRef.current.srcObject = camera;
    setVerifiedSnapshot(null);
  }, [camera]);

  const resolutionOk = typeof window !== "undefined" && window.screen.width >= MIN_W && window.screen.height >= MIN_H;

  async function enableCamera() {
    setWarning(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: true });
      stream.getVideoTracks()[0].addEventListener("ended", () => setCamera((c) => (c === stream ? null : c)));
      cameraRef.current?.getTracks().forEach((t) => t.stop());
      setCamera(stream);
    } catch {
      setWarning("Camera and microphone access is required. Allow access in your browser and try again.");
    }
  }

  async function shareScreen() {
    setWarning(null);
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: "monitor" } as MediaTrackConstraints, audio: false });
      const track = stream.getVideoTracks()[0];
      const surface = (track.getSettings() as MediaTrackSettings & { displaySurface?: string }).displaySurface;
      if (surface !== "monitor") {
        stream.getTracks().forEach((t) => t.stop());
        setWarning(
          surface
            ? `You shared a ${surface === "browser" ? "browser tab" : "window"}. Please share your ENTIRE SCREEN.`
            : "Your browser did not confirm an entire-screen share. Please use a recent Chrome or Edge and share your entire screen.",
        );
        return;
      }
      track.addEventListener("ended", () => setScreen((c) => (c === stream ? null : c)));
      screenRef.current?.getTracks().forEach((t) => t.stop());
      setScreen(stream);
    } catch {
      setWarning("Screen sharing is required. Choose \"Entire Screen\" in the browser prompt.");
    }
  }

  const captureSnapshot = useCallback((): string | null => {
    const v = previewRef.current;
    if (!v || v.videoWidth === 0) return null;
    const c = document.createElement("canvas");
    c.width = 640;
    c.height = 360;
    c.getContext("2d")?.drawImage(v, 0, 0, 640, 360);
    return c.toDataURL("image/jpeg", 0.8);
  }, []);

  const resuming = lobby?.status === "IN_PROGRESS";
  // Unrecorded (example) exams skip every device check: nothing is captured.
  const unrecorded = lobby?.proctoringEnabled === false;
  const ready = unrecorded ? consent : !!camera && !!verifiedSnapshot && !!screen && resolutionOk && consent;

  async function begin() {
    if (deviceProblems?.length) return;
    setStarting(true);
    setWarning(null);
    if (!unrecorded) {
      if (!camera || !screen) return setStarting(false);
      // Must happen inside the click gesture, before any await.
      const fullscreen = document.documentElement.requestFullscreen?.().catch(() => undefined);
      await fullscreen;
      if (!document.fullscreenElement) {
        setWarning("Full-screen mode is required. Allow full screen and try again.");
        setStarting(false);
        return;
      }
    }
    const res = await fetch(`/api/interview/${token}/begin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ snapshot: unrecorded || resuming ? undefined : (verifiedSnapshot ?? captureSnapshot()), consent }),
    });
    if (!res.ok) {
      setWarning((await res.json().catch(() => ({}))).error ?? "Could not start the assessment.");
      if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
      setStarting(false);
      return;
    }
    handedOff.current = true;
    clearProctorMedia();
    if (!unrecorded && camera && screen) setProctorMedia({ camera, screen });
    router.push(`/screen/${token}`);
  }

  if (error) return <Centered>{error}</Centered>;
  if (!lobby) return <Centered>Loading…</Centered>;
  if (!["LOBBY", "PENDING", "IN_PROGRESS"].includes(lobby.status)) {
    return <Centered>{lobby.status === "COMPLETED" || lobby.status === "REVIEW" ? "This assessment has been submitted. Thank you." : "This assessment is no longer available."}</Centered>;
  }

  if (deviceProblems?.length) return <DeviceBlocked problems={deviceProblems} />;

  return (
    <main className="mx-auto max-w-3xl space-y-5 p-6">
      <div>
        <div className="text-xs font-semibold uppercase tracking-widest text-primary">SpecRank</div>
        <h1 className="mt-1 text-2xl font-semibold">{lobby.title}</h1>
        <p className="text-sm text-muted-foreground">Welcome, {lobby.candidateName}. Complete the checks below before you begin. The clock has not started.</p>
        {lobby.description && <p className="mt-2 text-sm">{lobby.description}</p>}
      </div>

      {lobby.introMessage && (
        <Card className="border-primary/40">
          <CardContent className="space-y-1 text-sm">
            <div className="text-xs font-semibold uppercase tracking-wide text-primary">{unrecorded ? "Example exam" : "Before you start"}</div>
            <p className="whitespace-pre-wrap leading-relaxed">{lobby.introMessage}</p>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>Structure · {lobby.totalTimeLimitMinutes} minutes total</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          {lobby.modules.map((m) => (
            <div key={m.index} className="flex items-start justify-between gap-4 rounded-md bg-muted/50 px-3 py-2">
              <div>
                <div className="font-medium">Question {m.index + 1}: {m.title}</div>
                <div className="text-xs text-muted-foreground">{MODE_LABEL[m.mode] ?? m.mode}</div>
              </div>
              <div className="shrink-0 text-xs text-muted-foreground">{Math.round(m.timeLimitSec / 60)} min</div>
            </div>
          ))}
          <p className="pt-1 text-xs text-muted-foreground">Submitting a question moves you to the next one; you cannot go back. Each question has its own timer inside the overall time limit.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>{unrecorded ? "How this example works" : "Rules & what we record"}</CardTitle></CardHeader>
        <CardContent className="space-y-2 text-sm">
          {unrecorded ? (
            <ul className="list-disc space-y-1 pl-5">
              <li><strong>Nothing is recorded:</strong> no camera, microphone or screen capture, and no device permissions are requested.</li>
              <li>Clipboard activity (copy and paste) and tab switches are still logged so you can see what the integrity timeline looks like in a report.</li>
              <li>Work in this single browser window. You may use the example as you like; nothing here affects a real candidate.</li>
              <li>Each question has its own timer inside the overall limit. Submitting a question moves you on and you cannot go back.</li>
            </ul>
          ) : (
            <ul className="list-disc space-y-1 pl-5">
              <li>Work alone, in this single browser window, in full-screen mode. No phones, notes, second devices or other people.</li>
              <li>Do not use outside AI tools. Pasted text from outside this window is detected and recorded.</li>
              <li>Your <strong>camera and microphone</strong> and your <strong>entire screen</strong> are recorded for the whole assessment.</li>
              <li>We also log clipboard activity (copy/paste), tab switches, typing activity and full-screen exits.</li>
              <li>Automated checks look at webcam frames (for example whether you are present and facing the screen). Unusual frames may be reviewed by an AI system and flagged to the hiring team, who make the final decision.</li>
              <li>Recordings are visible only to the hiring team and are used solely to assess this assessment. We do not identify you from your face or voice. Flags never reject you automatically; a person decides.</li>
              <li>The company that invited you decides how long recordings are kept and can delete them at any time. Your prompts and code are processed by AI and hosting providers to run the assessment.</li>
              <li>You do not have to take a recorded assessment. If you need an alternative or an adjustment, contact the hiring team <strong>before you begin</strong>. Read the full <a href="/candidate-privacy" target="_blank" rel="noopener noreferrer" className="text-primary underline">candidate privacy notice</a>.</li>
            </ul>
          )}
          <label className="flex items-start gap-2 pt-2">
            <input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>
              {unrecorded
                ? "I understand this is an unrecorded example exam and that clipboard and tab activity is logged."
                : "I have read the rules and consent to the recording and monitoring described above."}
            </span>
          </label>
        </CardContent>
      </Card>

      {!unrecorded && (
      <Card>
        <CardHeader><CardTitle>System check</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm">
          <Check ok={!!camera} label="Camera & microphone" action={<Button size="sm" variant="outline" onClick={enableCamera}><Camera className="h-3.5 w-3.5" />{camera ? "Re-enable" : "Enable"}</Button>} />
          <Check ok={!!screen} label="Entire screen shared" action={<Button size="sm" variant="outline" onClick={shareScreen}><Monitor className="h-3.5 w-3.5" />{screen ? "Re-share" : "Share screen"}</Button>} />
          <Check ok={resolutionOk} label={`Display at least ${MIN_W}×${MIN_H}${resolutionOk ? "" : ` (yours is ${typeof window !== "undefined" ? `${window.screen.width}×${window.screen.height}` : "unknown"})`}`} />
          <Check ok={false} neutral label="Full screen: requested when you press Begin" action={<Maximize className="h-4 w-4 text-muted-foreground" />} />
          {camera && (
            <div className="space-y-2 pt-1">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Camera check: line your face up with the oval</div>
              <CameraCheck stream={camera} videoRef={previewRef} onVerified={setVerifiedSnapshot} onReset={() => setVerifiedSnapshot(null)} />
            </div>
          )}
          {warning && <p className="rounded bg-destructive/15 px-3 py-2 text-xs text-red-300">{warning}</p>}
        </CardContent>
      </Card>
      )}

      <Button size="default" disabled={!ready || starting} onClick={begin}>
        {starting ? "Starting…" : resuming ? "Resume assessment" : "Begin assessment"}
      </Button>
      {resuming && <p className="text-xs text-muted-foreground">Your assessment is already in progress and the clock is running. {unrecorded ? "Press resume to continue." : "Re-enable the checks to continue."}</p>}
    </main>
  );
}

function Check({ ok, label, action, neutral }: { ok: boolean; label: string; action?: React.ReactNode; neutral?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        {ok ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <Circle className={`h-4 w-4 ${neutral ? "text-muted-foreground" : "text-amber-400"}`} />}
        <span>{label}</span>
      </div>
      {action}
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex h-screen items-center justify-center p-8 text-center text-muted-foreground">{children}</div>;
}
