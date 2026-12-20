"use client";

import { useCallback, useState } from "react";
import { CodeDiffPane } from "@/components/ide/CodeDiffPane";
import { PRAuditVerdictPane, type AuditMessage } from "@/components/ide/PRAuditVerdictPane";
import { ProbeTestRunner } from "@/components/ide/ProbeTestRunner";
import { extractCode } from "@/lib/code";
import type { Verdict } from "@/lib/audit";

export interface AuditView {
  stage: 1 | 2 | "done";
  verdict: Verdict | null;
  verdictAt: string | null;
  baseCode: string;
  proposedCode: string;
  probeScaffold: string;
  probes: Array<{ at: string; test: string; output: string }>;
}

interface Props {
  token: string;
  title: string;
  language: string;
  brief: string;
  canaryToken: string;
  watermarkSeed: number;
  audit: AuditView;
  maxTurns: number;
  turnsUsed: number;
  initialTurns: Array<{ turnNumber: number; candidatePrompt: string; responseText?: string | null; generatedCode: string | null }>;
  code: string;
  setCode: (c: string) => void;
  disabled: boolean;
  telemetry: {
    onPaste: (e: React.ClipboardEvent<HTMLTextAreaElement>) => string | null;
    onKeyDown: () => void;
    onInternalCopy: (e: React.ClipboardEvent) => void;
    registerInternalCopy: (t: string) => void;
    onEditorPaste: (t: string) => void;
  };
  markActivity: () => void;
  onStage: (s: 1 | 2 | "done") => void;
  onStrikes: (n: number) => void;
  onBlocked: (message: string) => void;
  /** Called after a verdict that ends the module (approval, or no patch stage). */
  onModuleEnded: (finished: boolean) => void;
}

export function PRAuditWorkspace(p: Props) {
  const [stage, setStage] = useState(p.audit.stage);
  const [verdict, setVerdict] = useState(p.audit.verdict);
  const [verdictAt, setVerdictAt] = useState(p.audit.verdictAt);
  const [messages, setMessages] = useState<AuditMessage[]>(
    p.initialTurns.map((t) => ({ turnNumber: t.turnNumber, prompt: t.candidatePrompt, response: t.responseText ?? (t.generatedCode ? "(patch applied to the editor)" : "") })),
  );
  const [turnsUsed, setTurnsUsed] = useState(p.turnsUsed);
  const [busy, setBusy] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [runs, setRuns] = useState(p.audit.probes.length);
  const [probeOutput, setProbeOutput] = useState<string | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);
  const lastProbe = p.audit.probes[p.audit.probes.length - 1];

  const ask = useCallback(
    async (prompt: string) => {
      setChatError(null);
      setBusy(true);
      try {
        const res = await fetch(`/api/interview/${p.token}/prompt`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ prompt, code: stage === 2 ? p.code : undefined }),
        });
        if (!res.ok || !res.body) {
          const body = await res.json().catch(() => ({}));
          setChatError(body.error ? `${body.error}${body.detail ? ` [${body.detail}]` : ""}` : "Request failed.");
          if (typeof body.strikesRemaining === "number") p.onStrikes(body.strikesRemaining);
          if (body.terminated) p.onBlocked(body.error);
          return;
        }
        const turnNumber = Number(res.headers.get("X-Turn-Number") ?? messages.length + 1);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let raw = "";
        if (stage === 1) setMessages((m) => [...m, { turnNumber, prompt, response: "" }]);
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          raw += decoder.decode(value, { stream: true });
          if (stage === 1) setMessages((m) => m.map((x) => (x.turnNumber === turnNumber ? { ...x, response: raw } : x)));
          else p.setCode(raw);
        }
        if (stage === 2) {
          p.setCode(extractCode(raw));
          setMessages((m) => [...m, { turnNumber, prompt, response: "(patch applied to the editor)" }]);
        }
        setTurnsUsed(turnNumber);
      } catch {
        setChatError("Connection lost. Reload the page to resume.");
      } finally {
        setBusy(false);
      }
    },
    [p, stage, messages.length],
  );

  const lock = useCallback(
    async (payload: { verdict: Verdict; rootCause?: string; blastRadius?: string; rationale?: string }): Promise<string | null> => {
      const res = await fetch(`/api/interview/${p.token}/verdict`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return body.error ?? "Could not lock your verdict.";
      setVerdict(payload.verdict);
      setVerdictAt(body.verdictAt ?? new Date().toISOString());
      if (body.stage === "done") {
        p.onStage("done");
        p.onModuleEnded(!!body.finished);
      } else {
        setStage(2);
        p.onStage(2);
      }
      return null;
    },
    [p],
  );

  const runProbe = useCallback(
    async (tests: string) => {
      setProbing(true);
      setProbeError(null);
      try {
        const res = await fetch(`/api/interview/${p.token}/probe`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ tests, code: stage === 2 ? p.code : undefined }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) return setProbeError(body.error ?? "Could not run the probe.");
        setProbeOutput(body.output);
        setRuns((n) => n + 1);
      } finally {
        setProbing(false);
      }
    },
    [p, stage],
  );

  return (
    <main className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(340px,1fr)_minmax(380px,1.3fr)_minmax(320px,1fr)]">
      <section className="min-h-0 border-r border-border">
        <PRAuditVerdictPane
          brief={p.brief}
          canaryToken={p.canaryToken}
          watermarkSeed={p.watermarkSeed}
          stage={stage}
          verdict={verdict}
          verdictAt={verdictAt}
          messages={messages}
          busy={busy}
          disabled={p.disabled}
          error={chatError}
          turnsLeft={Math.max(0, p.maxTurns - turnsUsed)}
          telemetry={p.telemetry}
          onAsk={ask}
          onLock={lock}
        />
      </section>
      <section className="min-h-0 border-r border-border">
        <CodeDiffPane
          key={stage === 2 ? "patch" : "review"}
          language={p.language}
          previousCode={p.audit.baseCode}
          currentCode={p.code}
          streaming={busy && stage === 2}
          registerInternalCopy={p.telemetry.registerInternalCopy}
          editable={stage === 2}
          onChange={p.setCode}
          onEditorPaste={stage === 2 ? p.telemetry.onEditorPaste : undefined}
          onActivity={p.markActivity}
          initialDiff={stage !== 2}
          diffLabel="Diff vs original stub"
          fileName="solution.py (PR)"
        />
      </section>
      <section className="min-h-0">
        <ProbeTestRunner
          initialTests={lastProbe?.test ?? p.audit.probeScaffold}
          initialOutput={lastProbe?.output ?? null}
          runCount={runs}
          disabled={p.disabled}
          running={probing}
          error={probeError}
          output={probeOutput}
          onActivity={p.markActivity}
          onPaste={(e) => p.telemetry.onEditorPaste(e.clipboardData.getData("text/plain"))}
          onRun={runProbe}
        />
      </section>
    </main>
  );
}
