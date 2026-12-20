"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { MutationBuilder, emptyMutation } from "@/components/admin/MutationBuilder";
import type { SeededMutation } from "@/lib/types";
import { LANGUAGE_IDS, LANGUAGES, type LanguageId } from "@/lib/languages";
import { QuestionBuilderPanel } from "@/components/admin/QuestionBuilderPanel";

export type BuilderMode = "STEERING_ONLY" | "ALGORITHMIC_DSA" | "HYBRID" | "PR_AUDIT";

export interface ModuleDraft {
  mode: BuilderMode;
  title: string;
  description: string;
  language: LanguageId;
  /** UI only (never sent): how the admin is creating this question. */
  authoring: "manual" | "assist" | "ai";
  /** UI only: the AI's plain-English explanation of the question and its checks. */
  aiSummary: string;
  aiChecks: Array<{ name: string; description: string }>;
  timeLimitSec: number;
  maxTurns: number;
  timeoutMs: number;
  memoryLimitMb: number;
  problemMarkdown: string;
  starterCode: string;
  testSuiteCode: string;
  publicTestSuiteCode: string;
  solutionReference: string;
  seededMutations: SeededMutation[];
  // PR_AUDIT
  proposedCode: string;
  isActuallyProductionReady: boolean;
  flawCategory: string;
  flawExplanation: string;
  allowPatchStage: boolean;
}

export const MODE_INFO: Record<BuilderMode, { label: string; hint: string }> = {
  STEERING_ONLY: { label: "AI Steering", hint: "Candidate prompts a junior AI; code is read-only. Seeded bugs are injected where the spec has gaps." },
  ALGORITHMIC_DSA: { label: "Algorithmic coding", hint: "Candidate writes code by hand in Monaco; the AI is disabled. Hidden tests score it, with a timeout and memory cap." },
  PR_AUDIT: { label: "PR review", hint: "Candidate audits a junior+AI pull request, locks a verdict (ready / not ready), and may patch it. No correctness feedback is shown while they work." },
  HYBRID: { label: "Hybrid", hint: "Candidate may prompt the AI and also edit the code by hand." },
};

export const emptyModule = (mode: BuilderMode): ModuleDraft => ({
  mode,
  title: "",
  description: "",
  language: "python",
  authoring: mode === "PR_AUDIT" ? "manual" : "ai",
  aiSummary: "",
  aiChecks: [],
  timeLimitSec: mode === "ALGORITHMIC_DSA" ? 1200 : 1800,
  maxTurns: 8,
  timeoutMs: 10_000,
  memoryLimitMb: 256,
  problemMarkdown: "",
  starterCode: "",
  testSuiteCode: "",
  publicTestSuiteCode: "",
  solutionReference: "",
  seededMutations: mode === "STEERING_ONLY" || mode === "HYBRID" ? [emptyMutation()] : [],
  proposedCode: "",
  isActuallyProductionReady: false,
  flawCategory: "",
  flawExplanation: "",
  allowPatchStage: true,
});

export function ModuleBuilder({ value, onChange, availableLanguages = [...LANGUAGE_IDS] }: { value: ModuleDraft[]; onChange: (v: ModuleDraft[]) => void; availableLanguages?: LanguageId[] }) {
  const update = (i: number, patch: Partial<ModuleDraft>) => onChange(value.map((m, idx) => (idx === i ? { ...m, ...patch } : m)));
  const num = (v: string) => Number(v) || 0;
  const move = (i: number, to: number) => {
    const next = [...value];
    [next[i], next[to]] = [next[to], next[i]];
    onChange(next);
  };

  return (
    <div className="space-y-6">
      {value.map((m, i) => (
        <div key={i} className="space-y-3 rounded-lg border border-border p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold">Question {i + 1}: {MODE_INFO[m.mode].label}</span>
            <div className="flex items-center gap-1">
              <Button type="button" variant="ghost" size="sm" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label="Move question up">
                <ArrowUp className="h-3.5 w-3.5" />
              </Button>
              <Button type="button" variant="ghost" size="sm" disabled={i === value.length - 1} onClick={() => move(i, i + 1)} aria-label="Move question down">
                <ArrowDown className="h-3.5 w-3.5" />
              </Button>
              {value.length > 1 && (
                <Button type="button" variant="ghost" size="sm" onClick={() => onChange(value.filter((_, idx) => idx !== i))} aria-label="Remove question">
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
          <p className="text-xs text-muted-foreground">{MODE_INFO[m.mode].hint}</p>

          <div className="grid gap-3 md:grid-cols-2">
            <Input required placeholder="Question title" value={m.title} onChange={(e) => update(i, { title: e.target.value })} />
            <Input placeholder="Short note for yourself (optional)" value={m.description} onChange={(e) => update(i, { description: e.target.value })} />
          </div>
          <div className="space-y-2">
            <label className="block max-w-xs space-y-1 text-xs text-muted-foreground">Programming language
              <select
                className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground disabled:opacity-60"
                value={m.language}
                disabled={m.mode === "PR_AUDIT"}
                onChange={(e) => update(i, { language: e.target.value as LanguageId })}
              >
                {LANGUAGE_IDS.map((id) => {
                  const usable = availableLanguages.includes(id) || id === m.language;
                  return <option key={id} value={id} disabled={!usable}>{LANGUAGES[id].label}{availableLanguages.includes(id) ? "" : " (not set up)"}</option>;
                })}
              </select>
            </label>
            {m.mode === "PR_AUDIT" && <p className="text-xs text-muted-foreground">PR review supports Python only for now.</p>}
          </div>

          {m.mode !== "PR_AUDIT" && (
            <div role="radiogroup" aria-label="How do you want to create this question?" className="grid gap-2 md:grid-cols-3">
              {([
                { id: "ai", label: "AI creates it for me", hint: "Best if you don't code. Describe the role and the AI writes and checks the whole question." },
                { id: "assist", label: "I describe it, AI writes the tests", hint: "You write the question in plain words. The AI writes the hidden checks and a sample solution." },
                { id: "manual", label: "I'll write it myself", hint: "You write the question, the tests and a sample solution." },
              ] as const).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="radio"
                  aria-checked={m.authoring === c.id}
                  onClick={() => update(i, { authoring: c.id })}
                  className={`rounded-md border p-3 text-left text-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${m.authoring === c.id ? "border-primary bg-primary/10" : "border-border hover:bg-muted"}`}
                >
                  <div className="font-medium">{c.label}</div>
                  <div className="mt-1 text-xs text-muted-foreground">{c.hint}</div>
                </button>
              ))}
            </div>
          )}

          {m.mode !== "PR_AUDIT" && m.authoring !== "manual" && (
            <QuestionBuilderPanel
              approach={m.authoring === "ai" ? "full" : "assist"}
              language={m.language}
              mode={m.mode}
              title={m.title}
              problemMarkdown={m.problemMarkdown}
              starterCode={m.starterCode}
              seededMutations={m.seededMutations}
              hasExisting={!!(m.testSuiteCode.trim() || m.solutionReference.trim() || (m.authoring === "ai" && m.problemMarkdown.trim()))}
              onApply={(patch) => update(i, patch)}
            />
          )}

          {m.mode !== "PR_AUDIT" && m.authoring !== "manual" && m.aiSummary && m.testSuiteCode.trim() && (
            <div className="space-y-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3">
              <div className="flex items-center gap-2 text-sm font-medium"><Badge tone="success">Question ready</Badge> {m.title}</div>
              <p className="whitespace-pre-wrap text-xs text-muted-foreground">{m.aiSummary}</p>
              {m.aiChecks.length > 0 && (
                <details className="text-xs text-muted-foreground">
                  <summary className="cursor-pointer">What the hidden checks verify ({m.aiChecks.length})</summary>
                  <ul className="mt-1 list-disc space-y-0.5 pl-5">{m.aiChecks.map((c) => <li key={c.name}>{c.description}</li>)}</ul>
                </details>
              )}
            </div>
          )}

          {(m.authoring !== "ai" || m.problemMarkdown.trim() || m.mode === "PR_AUDIT") && (
            <label className="block space-y-1 text-xs text-muted-foreground">{m.authoring === "assist" ? "Describe the question in plain words (candidates see this text)" : "Question text candidates see"}
              <Textarea rows={m.authoring === "assist" ? 6 : 9} placeholder={m.mode === "ALGORITHMIC_DSA" ? "The task, constraints, expected speed and examples" : "The scenario the candidate is given"} value={m.problemMarkdown} onChange={(e) => update(i, { problemMarkdown: e.target.value })} />
            </label>
          )}

          <div className="grid gap-3 md:grid-cols-4">
            <label className="space-y-1 text-xs text-muted-foreground">Time limit (minutes)
              <Input type="number" min={1} value={Math.round(m.timeLimitSec / 60)} onChange={(e) => update(i, { timeLimitSec: num(e.target.value) * 60 })} />
            </label>
            {m.mode !== "ALGORITHMIC_DSA" && (
              <label className="space-y-1 text-xs text-muted-foreground">{m.mode === "PR_AUDIT" ? "Max AI messages" : "Max AI turns"}
                <Input type="number" min={1} value={m.maxTurns} onChange={(e) => update(i, { maxTurns: num(e.target.value) })} />
              </label>
            )}
          </div>

          <details open={m.authoring === "manual" || m.mode === "PR_AUDIT"} className="rounded-md border border-border p-3">
            <summary className="cursor-pointer text-sm font-medium">Code, tests and settings <span className="text-xs font-normal text-muted-foreground">{m.authoring === "manual" || m.mode === "PR_AUDIT" ? "" : "(advanced: you can ignore this if you used AI)"}</span></summary>
            <div className="mt-3 space-y-3">
              <details className="text-xs text-muted-foreground">
                <summary className="cursor-pointer">How tests are written for {LANGUAGES[m.language].label}</summary>
                <p className="mt-1">{LANGUAGES[m.language].testConventions}</p>
                <pre className="mt-1 overflow-x-auto rounded bg-muted p-2 font-mono text-[11px] text-foreground">{LANGUAGES[m.language].testExample}</pre>
              </details>
              <Textarea rows={5} className="font-mono" placeholder={`Starter code (${LANGUAGES[m.language].solutionFile})`} value={m.starterCode} onChange={(e) => update(i, { starterCode: e.target.value })} />
              <Textarea rows={9} className="font-mono" placeholder={`HIDDEN tests (${LANGUAGES[m.language].testFile}; never sent to the candidate)`} value={m.testSuiteCode} onChange={(e) => update(i, { testSuiteCode: e.target.value })} />
              {m.mode !== "STEERING_ONLY" && (
                <Textarea rows={6} className="font-mono" placeholder={m.mode === "PR_AUDIT" ? "Probe-test scaffold shown to the candidate (optional starting point for their test lab)" : "PUBLIC example tests (optional): what 'Run' executes. The hidden suite runs on submit."} value={m.publicTestSuiteCode} onChange={(e) => update(i, { publicTestSuiteCode: e.target.value })} />
              )}
              <Textarea rows={4} className="font-mono" placeholder="Reference solution (optional, admin only)" value={m.solutionReference} onChange={(e) => update(i, { solutionReference: e.target.value })} />

              {m.mode === "PR_AUDIT" && (
                <div className="space-y-3 rounded-md border border-amber-500/30 p-3">
                  <div className="text-sm font-medium">Pull request under review</div>
                  <p className="text-xs text-muted-foreground">
                    The question text above is the review brief (SLA context, constraints and the junior&apos;s PR description). Starter code is the original stub the
                    diff is shown against. The hidden suite should pass on a correct implementation and fail on the flawed one. Ground truth is never shown to candidates.
                  </p>
                  <Textarea required rows={10} className="font-mono" placeholder="The junior's implementation (solution.py as proposed in the PR)" value={m.proposedCode} onChange={(e) => update(i, { proposedCode: e.target.value })} />
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={m.isActuallyProductionReady} onChange={(e) => update(i, { isActuallyProductionReady: e.target.checked })} />
                    This PR is actually production ready (a clean control; leave unchecked for a flawed PR)
                  </label>
                  {!m.isActuallyProductionReady && (
                    <>
                      <Input placeholder="Flaw category (e.g. MEMORY_LEAK_NO_EVICTION, CONCURRENCY_RACE_CONDITION, BOUNDARY_INCLUSIVITY)" value={m.flawCategory} onChange={(e) => update(i, { flawCategory: e.target.value })} />
                      <Textarea required rows={3} placeholder="Reference explanation of the flaw: mechanism, trigger and impact (used by the grader and the junior AI persona)" value={m.flawExplanation} onChange={(e) => update(i, { flawExplanation: e.target.value })} />
                    </>
                  )}
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={m.allowPatchStage} onChange={(e) => update(i, { allowPatchStage: e.target.checked })} />
                    Allow a patch stage after the candidate marks it Not Production Ready
                  </label>
                </div>
              )}

              <div className="grid gap-3 md:grid-cols-4">
                <label className="space-y-1 text-xs text-muted-foreground">Run timeout (ms)
                  <Input type="number" min={1000} value={m.timeoutMs} onChange={(e) => update(i, { timeoutMs: num(e.target.value) })} />
                </label>
                {m.mode === "ALGORITHMIC_DSA" && (
                  <label className="space-y-1 text-xs text-muted-foreground">Memory limit (MB)
                    <Input type="number" min={64} value={m.memoryLimitMb} onChange={(e) => update(i, { memoryLimitMb: num(e.target.value) })} />
                  </label>
                )}
              </div>

              {(m.mode === "STEERING_ONLY" || m.mode === "HYBRID") && (
                <div className="space-y-2">
                  <div className="text-sm font-medium">Planted gaps (optional)</div>
                  <p className="text-xs text-muted-foreground">Requirements a careless instruction would leave out, so the AI coder gets them wrong. Leave empty rows blank and they are ignored; the AI can propose these for you.</p>
                  <MutationBuilder value={m.seededMutations} onChange={(v) => update(i, { seededMutations: v })} />
                </div>
              )}
            </div>
          </details>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {(Object.keys(MODE_INFO) as BuilderMode[]).map((mode) => (
          <Button key={mode} type="button" variant="outline" onClick={() => onChange([...value, emptyModule(mode)])}>
            <Plus className="h-4 w-4" /> Add {MODE_INFO[mode].label} question
          </Button>
        ))}
      </div>
    </div>
  );
}
