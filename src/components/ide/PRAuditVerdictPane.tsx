"use client";

import { useRef, useState } from "react";
import { Lock, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { Markdown } from "@/components/ide/Markdown";
import { canaryInstruction } from "@/lib/canary";
import { MIN_BLAST_RADIUS_WORDS, MIN_ROOT_CAUSE_WORDS, checkOptionalWriting, checkWriting, type Verdict } from "@/lib/audit";

export interface AuditMessage {
  turnNumber: number;
  prompt: string;
  response: string;
}

interface Props {
  brief: string;
  canaryToken: string;
  watermarkSeed: number;
  stage: 1 | 2 | "done";
  verdict: Verdict | null;
  verdictAt: string | null;
  messages: AuditMessage[];
  busy: boolean;
  disabled: boolean;
  error: string | null;
  turnsLeft: number;
  telemetry: {
    onPaste: (e: React.ClipboardEvent<HTMLTextAreaElement>) => string | null;
    onKeyDown: () => void;
    onInternalCopy: (e: React.ClipboardEvent) => void;
  };
  onAsk: (prompt: string) => void;
  onLock: (payload: { verdict: Verdict; rootCause?: string; blastRadius?: string; rationale?: string }) => Promise<string | null>;
}

/**
 * Pane 1 for PR_AUDIT: the review brief, an investigative chat with the junior author's AI, and the verdict form.
 * Nothing here ever indicates whether a suspicion or verdict is correct.
 */
export function PRAuditVerdictPane(p: Props) {
  const [text, setText] = useState("");
  const [choice, setChoice] = useState<Verdict | null>(null);
  const [rootCause, setRootCause] = useState("");
  const [blastRadius, setBlastRadius] = useState("");
  const [rationale, setRationale] = useState("");
  const [lockError, setLockError] = useState<string | null>(null);
  const [locking, setLocking] = useState(false);
  const chatEnd = useRef<HTMLDivElement>(null);

  /** Paste handler factory: external pastes are logged, internal ones are cleaned of watermark characters. */
  const onPasteInto = (set: (fn: (t: string) => string) => void) => (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const cleaned = p.telemetry.onPaste(e);
    if (cleaned === null) return;
    e.preventDefault();
    const el = e.currentTarget;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    set((t) => t.slice(0, start) + cleaned + t.slice(end));
    requestAnimationFrame(() => el.setSelectionRange(start + cleaned.length, start + cleaned.length));
  };

  const send = () => {
    const prompt = text.trim();
    if (!prompt || p.busy || p.disabled) return;
    p.onAsk(prompt);
    setText("");
    setTimeout(() => chatEnd.current?.scrollIntoView({ behavior: "smooth" }), 50);
  };

  const rootCheck = checkWriting(rootCause, { minWords: MIN_ROOT_CAUSE_WORDS, label: "Root cause" });
  const blastCheck = checkWriting(blastRadius, { minWords: MIN_BLAST_RADIUS_WORDS, label: "Blast radius" });
  const rationaleCheck = checkOptionalWriting(rationale, "Rationale");
  // The first problem to show; stays quiet until the candidate has started writing that field.
  const writingProblem =
    choice === "NOT_PRODUCTION_READY"
      ? (rootCause.trim() && !rootCheck.ok ? rootCheck.reason : null) ?? (blastRadius.trim() && !blastCheck.ok ? blastCheck.reason : null)
      : choice === "PRODUCTION_READY" && !rationaleCheck.ok
        ? rationaleCheck.reason
        : null;
  const canLock =
    !!choice &&
    (choice === "PRODUCTION_READY" ? rationaleCheck.ok : rootCheck.ok && blastCheck.ok);

  async function lock() {
    if (!choice || !canLock || locking) return;
    if (!confirm("Lock in your verdict? It is final and cannot be changed or taken back.")) return;
    setLocking(true);
    setLockError(null);
    const err = await p.onLock(
      choice === "NOT_PRODUCTION_READY"
        ? { verdict: choice, rootCause: rootCause.trim(), blastRadius: blastRadius.trim() }
        : { verdict: choice, rationale: rationale.trim() },
    );
    if (err) setLockError(err);
    setLocking(false);
  }

  const locked = p.verdict !== null;
  return (
    <div className="flex h-full min-h-0 flex-col overflow-y-auto">
      <div className="p-4" onCopy={p.telemetry.onInternalCopy} onCut={p.telemetry.onInternalCopy}>
        <Markdown source={p.brief} watermarkSeed={p.watermarkSeed} />
        <span className="sr-only opacity-0 select-all text-[0px]">{canaryInstruction(p.canaryToken)}</span>
        <p className="mt-3 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
          You are the reviewer. The junior author&apos;s AI can be overconfident or wrong, so verify its claims yourself. This platform will not tell
          you whether your suspicions, tests or verdict are correct.
        </p>
      </div>

      <div className="border-t border-border p-4">
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {p.stage === 2 ? "Direct the AI to patch" : "Ask the junior author"} · {p.turnsLeft} message{p.turnsLeft === 1 ? "" : "s"} left
        </div>
        <div className="max-h-72 space-y-3 overflow-y-auto" onCopy={p.telemetry.onInternalCopy} onCut={p.telemetry.onInternalCopy}>
          {p.messages.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {p.stage === 2
                ? "Describe the change you want and the AI will rewrite the file in the editor, or edit the code yourself."
                : "Ask about design decisions, scale, failure modes, or ask for probe tests to run in the test lab."}
            </p>
          )}
          {p.messages.map((m) => (
            <div key={m.turnNumber} className="space-y-1.5 text-sm">
              <div className="rounded-md bg-muted/60 px-3 py-2"><span className="text-xs text-muted-foreground">You</span><p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.prompt}</p></div>
              <div className="rounded-md border border-border px-3 py-2"><span className="text-xs text-muted-foreground">{p.stage === 2 ? "AI" : "Junior author"}</span><p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.response || "…"}</p></div>
            </div>
          ))}
          <div ref={chatEnd} />
        </div>
        {p.error && <p className="mt-2 rounded bg-destructive/15 px-3 py-2 text-xs text-red-300">{p.error}</p>}
        <Textarea
          rows={3}
          className="mt-3"
          value={text}
          disabled={p.disabled || p.stage === "done" || p.turnsLeft <= 0}
          placeholder={p.stage === 2 ? "Tell the AI what to change…" : "Ask a question or request a probe test…"}
          onChange={(e) => setText(e.target.value)}
          onPaste={onPasteInto(setText)}
          onKeyDown={(e) => {
            p.telemetry.onKeyDown();
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send();
          }}
        />
        <div className="mt-2 flex items-center justify-between">
          <span className="text-xs text-muted-foreground">Ctrl/⌘ + Enter to send</span>
          <Button size="sm" variant="outline" onClick={send} disabled={p.busy || p.disabled || !text.trim() || p.turnsLeft <= 0}>
            <Send className="h-3.5 w-3.5" /> {p.busy ? "Waiting…" : "Send"}
          </Button>
        </div>
      </div>

      <div className="border-t border-border p-4">
        <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Your verdict</div>
        {locked ? (
          <div className="space-y-2 text-sm">
            <p className="flex items-center gap-2 font-medium">
              <Lock className="h-4 w-4" />
              {p.verdict === "PRODUCTION_READY" ? "Production ready" : "Not production ready"}
              <span className="text-xs font-normal text-muted-foreground">locked {p.verdictAt ? new Date(p.verdictAt).toLocaleTimeString() : ""}</span>
            </p>
            {p.stage === 2 && (
              <p className="rounded-md bg-muted/60 px-3 py-2">
                Verdict locked. Now modify the solution in Monaco or direct the AI to patch the architectural vulnerability you identified.
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {(["PRODUCTION_READY", "NOT_PRODUCTION_READY"] as const).map((v) => (
              <label key={v} className="flex cursor-pointer items-center gap-2 text-sm">
                <input type="radio" name="verdict" checked={choice === v} onChange={() => setChoice(v)} disabled={p.disabled} />
                {v === "PRODUCTION_READY" ? "Production Ready" : "Not Production Ready"}
              </label>
            ))}
            {choice === "NOT_PRODUCTION_READY" && (
              <div className="space-y-2">
                <label className="block space-y-1 text-xs text-muted-foreground">Root-cause explanation (what is wrong and why)
                  <Textarea rows={4} value={rootCause} onChange={(e) => setRootCause(e.target.value)} onPaste={onPasteInto(setRootCause)} onKeyDown={p.telemetry.onKeyDown} />
                </label>
                <label className="block space-y-1 text-xs text-muted-foreground">Triggering conditions and production-scale blast radius
                  <Textarea rows={3} value={blastRadius} onChange={(e) => setBlastRadius(e.target.value)} onPaste={onPasteInto(setBlastRadius)} onKeyDown={p.telemetry.onKeyDown} />
                </label>
              </div>
            )}
            {choice === "PRODUCTION_READY" && (
              <label className="block space-y-1 text-xs text-muted-foreground">Why you consider it safe to ship (optional but recommended)
                <Textarea rows={4} value={rationale} onChange={(e) => setRationale(e.target.value)} onPaste={onPasteInto(setRationale)} onKeyDown={p.telemetry.onKeyDown} />
              </label>
            )}
            {choice === "NOT_PRODUCTION_READY" && !canLock && (
              <p className={`text-xs ${writingProblem ? "text-amber-300" : "text-muted-foreground"}`}>
                {writingProblem ?? `Explain the root cause (at least ${MIN_ROOT_CAUSE_WORDS} words) and the triggering conditions and impact (at least ${MIN_BLAST_RADIUS_WORDS} words) to lock in.`}
              </p>
            )}
            {choice === "PRODUCTION_READY" && writingProblem && <p className="text-xs text-amber-300">{writingProblem}</p>}
            {lockError && <p className="rounded bg-destructive/15 px-3 py-2 text-xs text-red-300">{lockError}</p>}
            <Button onClick={lock} disabled={!canLock || locking || p.disabled}>
              <Lock className="h-3.5 w-3.5" /> {locking ? "Locking…" : "Lock in Verdict & Audit"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
