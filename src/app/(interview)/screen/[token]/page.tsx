"use client";

import { use, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, Flag, Maximize, Send, VideoOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PromptStreamPane, type TurnView } from "@/components/ide/PromptStreamPane";
import { ProblemPane } from "@/components/ide/ProblemPane";
import { CodeDiffPane } from "@/components/ide/CodeDiffPane";
import { TestRunnerPane, type CandidateTestSummary } from "@/components/ide/TestRunnerPane";
import { usePromptTelemetry } from "@/hooks/usePromptTelemetry";
import { useProctorWatcher } from "@/hooks/useProctorWatcher";
import { useDeviceCheck } from "@/hooks/useDeviceCheck";
import { DeviceBlocked } from "@/components/interview/DeviceBlocked";
import { ConfirmDialog } from "@/components/interview/ConfirmDialog";
import { clearProctorMedia, getProctorMedia } from "@/lib/proctorMedia";
import { extractCode } from "@/lib/code";
import { languageInfo } from "@/lib/languages";
import { PRAuditWorkspace, type AuditView } from "@/components/ide/PRAuditWorkspace";

interface ModuleView {
  id: string;
  title: string;
  description: string | null;
  mode: string;
  language: string;
  problemMarkdown: string;
  canaryToken: string;
  starterCode: string;
  latestCode: string;
  allowCodeEdit: boolean;
  allowModelChat: boolean;
  hasPublicTests: boolean;
  audit: AuditView | null;
  maxTurns: number;
  turnsUsed: number;
  timeLimitSec: number;
  expiresAt: string | null;
}

interface InitData {
  status: string;
  needsLobby?: boolean;
  candidateName: string;
  assessmentTitle: string;
  proctoringEnabled: boolean;
  introMessage: string | null;
  expiresAt: string | null;
  strikesRemaining: number;
  moduleCount: number;
  moduleIndex: number;
  module: ModuleView | null;
  turns: Array<{ turnNumber: number; candidatePrompt: string; responseText?: string | null; generatedCode: string | null; previousCode: string | null; testResults: CandidateTestSummary | null }>;
}

type Phase = "loading" | "active" | "done" | "blocked";

function fmt(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export default function CandidateScreen({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("loading");
  const [message, setMessage] = useState<string | null>(null);
  const [data, setData] = useState<InitData | null>(null);
  const [turns, setTurns] = useState<TurnView[]>([]);
  const [previousCode, setPreviousCode] = useState("");
  const [currentCode, setCurrentCode] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [tests, setTests] = useState<CandidateTestSummary | null>(null);
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [promptError, setPromptError] = useState<string | null>(null);
  const [turnsUsed, setTurnsUsed] = useState(0);
  const [strikes, setStrikes] = useState(3);
  const [now, setNow] = useState(() => Date.now());
  const [scoring, setScoring] = useState(false);
  const [prStage, setPrStage] = useState<1 | 2 | "done">(1);
  const [fullscreenLost, setFullscreenLost] = useState(false);
  const submitting = useRef(false);
  const autoSubmittedModule = useRef<string | null>(null);

  const mod = data?.module ?? null;
  // Unrecorded (example) exams: no camera/screen streams, no frame checks, no fullscreen requirement.
  const proctoringOn = data?.proctoringEnabled !== false;
  const chat = !!mod?.allowModelChat;
  const editable = !!mod?.allowCodeEdit;
  const strict = mod?.mode === "ALGORITHMIC_DSA";

  const telemetry = usePromptTelemetry(token, phase === "active", {
    referenceTexts: mod ? [mod.problemMarkdown] : [],
    canaryToken: mod?.canaryToken,
  });
  const proctorDebugOn =
    typeof window !== "undefined" &&
    (new URLSearchParams(window.location.search).has("proctorDebug") ||
      (() => {
        try { return sessionStorage.getItem("proctorDebug") === "1"; } catch { return false; }
      })());
  const { status: proctor, markActivity, debug: proctorDebug } = useProctorWatcher(token, phase === "active" && proctoringOn, proctorDebugOn);

  // Load module state into the workspace (initial load and after each module transition).
  const applyView = useCallback((d: InitData) => {
    setData(d);
    if (!d.module) return;
    setTurns(d.turns.map((t) => ({ turnNumber: t.turnNumber, candidatePrompt: t.candidatePrompt, testResults: t.testResults })));
    setCurrentCode(d.module.latestCode);
    const last = d.turns[d.turns.length - 1];
    // PR review diffs the junior's implementation against the original stub.
    setPreviousCode(d.module.audit ? d.module.audit.baseCode : (last?.previousCode ?? d.module.starterCode));
    if (d.module.audit) setPrStage(d.module.audit.stage);
    setTests(last?.testResults ?? null);
    setTestError(null);
    setPromptError(null);
    setTurnsUsed(d.module.turnsUsed);
    setStrikes(d.strikesRemaining);
    autoSubmittedModule.current = null;
  }, []);

  // Initial load. The clock is only started from the lobby, never here.
  useEffect(() => {
    (async () => {
      const res = await fetch(`/api/interview/${token}/init`, { method: "POST" });
      const body = await res.json();
      if (!res.ok) {
        setMessage(body.error ?? "Unable to open this assessment.");
        return setPhase("blocked");
      }
      if (body.needsLobby) return router.replace(`/screen/${token}/start`);
      const d = body as InitData;
      if (d.status === "IN_PROGRESS") {
        // Camera/screen streams only live in memory; after a reload the candidate re-grants them in the lobby.
        if (d.proctoringEnabled !== false && !getProctorMedia()) return router.replace(`/screen/${token}/start`);
        applyView(d);
        return setPhase("active");
      }
      setMessage(
        d.status === "COMPLETED" || d.status === "REVIEW"
          ? "This assessment has been submitted. Thank you."
          : `This assessment is ${d.status.toLowerCase().replace(/_/g, " ")}.`,
      );
      setPhase(d.status === "COMPLETED" || d.status === "REVIEW" ? "done" : "blocked");
    })().catch(() => {
      setMessage("Network error while opening the assessment.");
      setPhase("blocked");
    });
  }, [token, router, applyView]);

  // Release camera/screen/fullscreen whenever the candidate is finished.
  useEffect(() => {
    if (phase === "done" || phase === "blocked") {
      clearProctorMedia();
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    }
  }, [phase]);

  // Full-screen enforcement.
  useEffect(() => {
    if (phase !== "active" || !proctoringOn) return;
    const onChange = () => {
      const lost = !document.fullscreenElement;
      setFullscreenLost(lost);
      if (lost) {
        fetch(`/api/interview/${token}/telemetry`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ eventType: "FULLSCREEN_EXIT", severity: "LOW", metadata: {} }),
          keepalive: true,
        }).catch(() => undefined);
      }
    };
    setFullscreenLost(!document.fullscreenElement);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, [phase, token, proctoringOn]);

  /** After a module ends (submit or verdict): finish the assessment, or load the next module with clean state. */
  const afterModule = useCallback(
    async (finished: boolean) => {
      if (finished) {
        setMessage("Thank you. Your assessment has been submitted. You may close this window.");
        return setPhase("done");
      }
      const next = await fetch(`/api/interview/${token}/init`, { method: "POST" }).then((r) => r.json());
      applyView(next as InitData);
    },
    [token, applyView],
  );

  const submitModule = useCallback(
    async (auto = false) => {
      if (submitting.current || !data) return;
      submitting.current = true;
      setScoring(true);
      try {
        const res = await fetch(`/api/interview/${token}/submit`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ code: editable ? currentCode : undefined }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          setPromptError(body.error ?? "Submission failed. Please try again.");
          if (auto) autoSubmittedModule.current = null;
          return;
        }
        await afterModule(!!body.finished);
      } finally {
        submitting.current = false;
        setScoring(false);
      }
    },
    [data, token, editable, currentCode, afterModule],
  );

  // Clock tick + automatic submission on module / overall timeout.
  useEffect(() => {
    if (phase !== "active") return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [phase]);

  const moduleLeft = mod?.expiresAt ? new Date(mod.expiresAt).getTime() - now : null;
  const totalLeft = data?.expiresAt ? new Date(data.expiresAt).getTime() - now : null;
  // Time warnings: a dismissible banner at 5 and 1 minutes left on whichever clock runs out first.
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [dismissedWarn, setDismissedWarn] = useState<string[]>([]);
  const clocks = [
    moduleLeft !== null ? { left: moduleLeft, what: "this question" } : null,
    totalLeft !== null ? { left: totalLeft, what: "the whole assessment" } : null,
  ].filter((c): c is { left: number; what: string } => c !== null && c.left > 0);
  const soonest = clocks.sort((a, b) => a.left - b.left)[0];
  const warnLevel = soonest ? (soonest.left <= 60_000 ? 1 : soonest.left <= 300_000 ? 5 : 0) : 0;
  const warnKey = mod && warnLevel ? `${mod.id}:${soonest!.what}:${warnLevel}` : null;

  useEffect(() => {
    if (phase !== "active" || !mod || scoring) return;
    const expired = (moduleLeft !== null && moduleLeft <= 0) || (totalLeft !== null && totalLeft <= 0);
    if (expired && autoSubmittedModule.current !== mod.id) {
      autoSubmittedModule.current = mod.id;
      void submitModule(true);
    }
  }, [phase, mod, moduleLeft, totalLeft, scoring, submitModule]);

  // Autosave editable code (debounced).
  const lastSaved = useRef("");
  useEffect(() => {
    if (phase !== "active" || !editable || streaming || currentCode === lastSaved.current) return;
    const id = setTimeout(() => {
      lastSaved.current = currentCode;
      fetch(`/api/interview/${token}/save`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: currentCode }),
      }).catch(() => undefined);
    }, 5000);
    return () => clearTimeout(id);
  }, [phase, editable, streaming, currentCode, token]);

  const runTests = useCallback(async () => {
    setTesting(true);
    setTestError(null);
    try {
      const res = await fetch(`/api/interview/${token}/execute`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: editable ? currentCode : undefined }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Test execution failed.");
      setTests(body);
      setTurns((ts) => ts.map((t, i) => (i === ts.length - 1 ? { ...t, testResults: body } : t)));
    } catch (e) {
      setTestError((e as Error).message);
    } finally {
      setTesting(false);
    }
  }, [token, editable, currentCode]);

  const sendPrompt = useCallback(
    async (prompt: string) => {
      setPromptError(null);
      telemetry.onPromptSubmitted(prompt);
      setStreaming(true);
      const before = currentCode;
      try {
        const res = await fetch(`/api/interview/${token}/prompt`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt, code: editable ? currentCode : undefined }),
        });
        if (!res.ok || !res.body) {
          const body = await res.json().catch(() => ({}));
          setPromptError(body.error ? `${body.error}${body.detail ? ` [${body.detail}]` : ""}` : "Request failed.");
          if (typeof body.strikesRemaining === "number") setStrikes(body.strikesRemaining);
          if (body.terminated) {
            setMessage(body.error);
            setPhase("blocked");
          }
          return;
        }
        const turnNumber = Number(res.headers.get("X-Turn-Number") ?? turns.length + 1);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let raw = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          raw += decoder.decode(value, { stream: true });
          setCurrentCode(raw);
        }
        setPreviousCode(before);
        setCurrentCode(extractCode(raw));
        setTurns((ts) => [...ts, { turnNumber, candidatePrompt: prompt }]);
        setTurnsUsed(turnNumber);
        setStreaming(false);
        await runTests();
      } catch {
        setPromptError("Connection lost while generating. Reload the page to resume.");
      } finally {
        setStreaming(false);
      }
    },
    [token, currentCode, editable, turns.length, telemetry, runTests],
  );

  // Resuming on a phone or tablet: show the notice instead of the workspace (the window-size check only applies in the lobby).
  const deviceProblems = useDeviceCheck(proctoringOn, false);

  const watermarkSeed = useMemo(() => [...token].reduce((a, c) => a + c.charCodeAt(0), 0), [token]);

  if (deviceProblems?.length) return <DeviceBlocked problems={deviceProblems} />;
  if (phase === "loading") return <Centered>Loading assessment…</Centered>;
  if (phase === "blocked" || phase === "done") return <Centered>{message}</Centered>;
  if (!data || !mod) return null;

  const isLast = data.moduleIndex >= data.moduleCount - 1;
  const outOfTurns = chat && turnsUsed >= mod.maxTurns;
  const mediaLost = proctoringOn && (proctor.cameraLost || proctor.screenLost);

  return (
    <div className="flex h-screen flex-col">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-widest text-primary">SpecRank · {data.assessmentTitle}</div>
          <div className="text-sm font-semibold">
            Question {data.moduleIndex + 1} of {data.moduleCount}: {mod.title}
          </div>
        </div>
        <div className="flex items-center gap-3">
          {!proctoringOn && <Badge tone="warn">Example exam · not recorded</Badge>}
          {chat && <Badge>Turns {turnsUsed}/{mod.maxTurns}</Badge>}
          {chat && strikes < 3 && <Badge tone="danger"><Flag className="mr-1 h-3 w-3" />{strikes} warning{strikes === 1 ? "" : "s"} left</Badge>}
          {moduleLeft !== null && (
            <Badge tone={moduleLeft < 120_000 ? "warn" : "default"}><Clock className="mr-1 h-3 w-3" />Question {fmt(moduleLeft)}</Badge>
          )}
          {totalLeft !== null && (
            <Badge tone={totalLeft < 300_000 ? "warn" : "default"}>Total {fmt(totalLeft)}</Badge>
          )}
          {(mod.mode !== "PR_AUDIT" || prStage === 2) && (
          <Button size="sm" disabled={scoring} onClick={() => setConfirmSubmit(true)}>
            <Send className="h-3.5 w-3.5" /> {mod.mode === "PR_AUDIT" ? "Submit patch" : isLast ? "Submit and end assessment" : "Submit question"}
          </Button>
          )}
        </div>
      </header>

      {warnKey && !dismissedWarn.includes(warnKey) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm text-amber-200">
          <span>
            <Clock className="mr-1.5 inline h-4 w-4" />
            {warnLevel === 1 ? "Less than 1 minute" : "About 5 minutes"} left on {soonest!.what}.{" "}
            {soonest!.what === "this question" && !isLast ? "When time runs out your work is submitted automatically and you move on." : "When time runs out your work is submitted automatically and the assessment ends."}
          </span>
          <Button size="sm" variant="outline" onClick={() => setDismissedWarn((d) => [...d, warnKey])}>Dismiss</Button>
        </div>
      )}

      {confirmSubmit && (
        <ConfirmDialog
          title={mod.mode === "PR_AUDIT" ? "Submit your patch?" : isLast ? "End the assessment?" : "Submit this question?"}
          confirmLabel={isLast ? "Yes, submit and end" : "Yes, submit and move on"}
          onCancel={() => setConfirmSubmit(false)}
          onConfirm={() => { setConfirmSubmit(false); void submitModule(); }}
        >
          {isLast ? (
            <p><strong className="text-foreground">This is your final submission.</strong> It ends the assessment and you cannot come back to change anything.</p>
          ) : (
            <p><strong className="text-foreground">You cannot return to this question.</strong> Your current work is submitted and the next question starts.</p>
          )}
          {mod.mode !== "PR_AUDIT" && <p>This is not a way to check your work. To see how your code does, close this and use the test button instead.</p>}
          {moduleLeft !== null && moduleLeft > 0 && <p>You still have {fmt(moduleLeft)} on this question.</p>}
        </ConfirmDialog>
      )}

      {(mediaLost || (proctoringOn && fullscreenLost)) && (
        <div className="flex flex-wrap items-center gap-3 border-b border-red-500/40 bg-red-500/10 px-4 py-2 text-sm text-red-200">
          {mediaLost ? <VideoOff className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
          {mediaLost
            ? `${proctor.cameraLost ? "Camera" : "Screen sharing"} stopped. This is recorded. Re-enable it to continue; your timer is still running.`
            : "You left full-screen mode. This is recorded. Please return to full screen."}
          {mediaLost ? (
            <Button size="sm" variant="outline" onClick={() => router.push(`/screen/${token}/start`)}>Re-enable</Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => void document.documentElement.requestFullscreen().catch(() => undefined)}>Return to full screen</Button>
          )}
        </div>
      )}

      {mod.mode === "PR_AUDIT" && mod.audit ? (
        <PRAuditWorkspace
          key={mod.id}
          token={token}
          title={mod.title}
          language={mod.language}
          brief={mod.problemMarkdown}
          canaryToken={mod.canaryToken}
          watermarkSeed={watermarkSeed}
          audit={mod.audit}
          maxTurns={mod.maxTurns}
          turnsUsed={turnsUsed}
          initialTurns={data.turns}
          code={currentCode}
          setCode={setCurrentCode}
          disabled={scoring}
          telemetry={telemetry}
          markActivity={markActivity}
          onStage={setPrStage}
          onStrikes={setStrikes}
          onBlocked={(m) => {
            setMessage(m);
            setPhase("blocked");
          }}
          onModuleEnded={(finished) => void afterModule(finished)}
        />
      ) : (
      <main className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(320px,1fr)_minmax(380px,1.3fr)_minmax(300px,1fr)]">
        <section className="min-h-0 border-r border-border">
          {chat ? (
            <PromptStreamPane
              scenarioMarkdown={mod.problemMarkdown}
              canaryToken={mod.canaryToken}
              watermarkSeed={watermarkSeed}
              turns={turns}
              busy={streaming}
              disabled={outOfTurns || testing || scoring}
              error={outOfTurns ? "You have used all turns. Submit when ready." : promptError}
              telemetry={telemetry}
              onSubmit={sendPrompt}
              aiOptional={editable}
            />
          ) : (
            <div className="flex h-full min-h-0 flex-col">
              <div className="min-h-0 flex-1">
                <ProblemPane
                  title={mod.title}
                  problemMarkdown={mod.problemMarkdown}
                  canaryToken={mod.canaryToken}
                  watermarkSeed={watermarkSeed}
                  onInternalCopy={telemetry.onInternalCopy}
                />
              </div>
              {promptError && <p className="border-t border-border bg-destructive/15 px-3 py-2 text-xs text-red-300">{promptError}</p>}
            </div>
          )}
        </section>
        <section className="min-h-0 border-r border-border">
          <CodeDiffPane
            language={mod.language}
            fileName={languageInfo(mod.language).solutionFile}
            previousCode={previousCode}
            currentCode={currentCode}
            streaming={streaming}
            registerInternalCopy={telemetry.registerInternalCopy}
            editable={editable}
            onChange={setCurrentCode}
            onEditorPaste={strict ? telemetry.onEditorPaste : undefined}
            onActivity={markActivity}
            showDiffToggle={!strict}
          />
        </section>
        <section className="min-h-0">
          <TestRunnerPane
            results={tests}
            running={testing}
            canRun={!streaming && !scoring && (editable ? currentCode.trim().length > 0 : turns.length > 0)}
            error={testError}
            onRun={runTests}
            runLabel={strict ? (mod.hasPublicTests ? "Run public tests" : "Run code") : "Re-run tests"}
            idleHint={
              strict
                ? "Run your code against the example tests. A larger hidden suite (including performance cases) scores your submission."
                : "Tests run automatically after each generation. Failures and tracebacks appear here."
            }
          />
        </section>
      </main>
      )}

      {proctorDebugOn && proctorDebug && (
        <pre className="pointer-events-none fixed bottom-2 left-2 z-50 max-w-[46rem] whitespace-pre-wrap rounded bg-black/80 p-2 font-mono text-[10px] leading-tight text-green-300">
          {`proctor debug (remove ?proctorDebug from the URL to hide)
head-pose: ${proctor.headPoseUnavailable ? "UNAVAILABLE" : proctorDebug.headPose}
pitch ${proctorDebug.pitch?.toFixed(1) ?? "-"}  baseline ${proctorDebug.baseline?.toFixed(1) ?? "calibrating"}  deviation ${proctorDebug.deviation?.toFixed(1) ?? "-"} (limit 22)
scene change: ${(proctorDebug.motion * 100).toFixed(0)}% of pixels (frame sent at >12%)
away last 30s: ${(proctorDebug.awayFraction * 100).toFixed(0)}% (flag at 50%)  continuous: ${proctorDebug.offScreenSec.toFixed(0)}s  idle: ${proctorDebug.idleSec.toFixed(0)}s
last server reply: ${proctorDebug.lastServer}`}
        </pre>
      )}

      {scoring && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 text-sm text-muted-foreground">
          Scoring your submission… this can take up to a minute.
        </div>
      )}
    </div>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex h-screen items-center justify-center p-8 text-center text-muted-foreground">{children}</div>;
}
