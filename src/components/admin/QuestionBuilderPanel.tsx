"use client";

import { useRef, useState } from "react";
import { FileUp, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/field";
import type { SeededMutation } from "@/lib/types";
import type { LanguageId } from "@/lib/languages";
import { MAX_EXAMPLE_CHARS } from "@/lib/ai/draftRequest";

export interface ApplyPatch {
  title: string;
  problemMarkdown: string;
  starterCode: string;
  testSuiteCode: string;
  publicTestSuiteCode: string;
  solutionReference: string;
  seededMutations: SeededMutation[];
  aiSummary: string;
  aiChecks: Array<{ name: string; description: string }>;
}

interface Props {
  /** "full": the AI writes the whole question. "assist": the admin wrote the question and the AI writes the tests. */
  approach: "assist" | "full";
  language: LanguageId;
  mode: "STEERING_ONLY" | "ALGORITHMIC_DSA" | "HYBRID";
  title: string;
  problemMarkdown: string;
  starterCode: string;
  seededMutations: SeededMutation[];
  hasExisting: boolean;
  onApply: (patch: ApplyPatch) => void;
}

interface Result {
  draft: {
    title: string; problemMarkdown: string; starterCode: string; hiddenTests: string; publicTests: string; referenceSolution: string;
    mutations: SeededMutation[]; plainEnglish: string; testDescriptions: Array<{ name: string; description: string }>; notes: string;
  };
  validation: {
    ok: boolean;
    problems: string[];
    warnings: string[];
    stats: { testCount: number; referencePassed: number; referenceTotal: number; publicPassed: number | null; publicTotal: number | null };
    mutationChecks: Array<{ mutationId: string; linkedTestName: string; testExists: boolean; caughtOnBuggy: boolean | null }>;
  };
  attempts: number;
}

const ACCEPT = ".py,.js,.mjs,.ts,.tsx,.jsx,.java,.c,.h,.cpp,.hpp,.cc,.cs,.go,.rs,.kt,.dart,.php,.rb,.sql,.sh,.html,.css,.txt,.md";
const complete = (m: SeededMutation) => [m.id, m.name, m.requirement, m.detectionCriteria, m.injectionInstruction, m.resolutionCriteria, m.linkedTestName].every((v) => v.trim());

/** Builds a question with AI: from a role description ("full") or from the admin's own question text ("assist"). */
export function QuestionBuilderPanel(p: Props) {
  const full = p.approach === "full";
  const [roleBrief, setRoleBrief] = useState("");
  const [seniority, setSeniority] = useState<"junior" | "mid" | "senior">("mid");
  const [files, setFilesState] = useState<Array<{ name: string; text: string }>>([]);
  // A ref mirrors the list so overlapping uploads never act on a stale copy.
  const filesRef = useRef(files);
  const setFiles = (next: Array<{ name: string; text: string }>) => { filesRef.current = next; setFilesState(next); };
  const [paste, setPaste] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  const exampleCode = [...files.map((f) => `// FILE: ${f.name}\n${f.text}`), paste.trim()].filter(Boolean).join("\n\n");
  const ready = full ? roleBrief.trim().length >= 10 || exampleCode.length > 0 : p.title.trim().length > 0 && p.problemMarkdown.trim().length >= 20;

  async function addFiles(list: FileList | null) {
    if (!list) return;
    setError(null);
    const picked = Array.from(list);
    for (const f of picked) {
      const text = await f.text();
      const current = filesRef.current;
      if (current.length >= 3) { setError("You can add up to 3 example files."); break; }
      if (text.includes("\u0000")) { setError(`${f.name} doesn't look like a text or code file.`); continue; }
      if (current.reduce((n, x) => n + x.text.length, 0) + text.length + paste.length > MAX_EXAMPLE_CHARS) { setError("The examples are too large (about 40,000 characters in total). Use smaller files or only the relevant part."); break; }
      setFiles([...current, { name: f.name, text }]);
    }
  }

  async function generate() {
    setBusy(true);
    setError(null);
    setResult(null);
    const res = await fetch("/api/admin/modules/draft-tests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        approach: p.approach,
        language: p.language,
        mode: p.mode,
        title: p.title,
        problemMarkdown: p.problemMarkdown,
        starterCode: p.starterCode,
        mutations: p.seededMutations.filter(complete),
        roleBrief,
        seniority,
        exampleCode,
      }),
    }).catch(() => null);
    const body = await res?.json().catch(() => null);
    setBusy(false);
    if (!res || !res.ok) return setError(body?.error ?? "Something went wrong. Please try again.");
    setResult(body as Result);
  }

  function apply() {
    if (!result) return;
    if (p.hasExisting && !confirm("Replace the question, tests and sample solution already in this module?")) return;
    const d = result.draft;
    p.onApply({
      title: d.title, problemMarkdown: d.problemMarkdown, starterCode: d.starterCode, testSuiteCode: d.hiddenTests,
      publicTestSuiteCode: d.publicTests, solutionReference: d.referenceSolution, seededMutations: d.mutations,
      aiSummary: d.plainEnglish, aiChecks: d.testDescriptions,
    });
    setResult(null);
  }

  const v = result?.validation;
  return (
    <div className="space-y-3 rounded-md border border-primary/30 bg-primary/5 p-3">
      <div className="flex items-center gap-2 text-sm font-medium"><Sparkles className="h-4 w-4 text-primary" /> {full ? "Let AI create this question" : "Let AI write the tests and sample solution"}</div>
      <p className="text-xs text-muted-foreground">
        {full
          ? "Tell us about the role and the AI will write the question, the hidden checks and a sample solution, then test them in a sandbox. You do not need to read any code."
          : "Describe the question below in plain words. The AI will write the hidden checks and a sample solution, then test them in a sandbox."}
      </p>

      {full && (
        <>
          <label className="block space-y-1 text-xs text-muted-foreground">What will this person work on?
            <Textarea rows={3} maxLength={3000} placeholder="e.g. A backend engineer building payment APIs. They write services that must handle retries and never charge twice." value={roleBrief} onChange={(e) => setRoleBrief(e.target.value)} />
          </label>
          <label className="block max-w-xs space-y-1 text-xs text-muted-foreground">Seniority
            <select value={seniority} onChange={(e) => setSeniority(e.target.value as typeof seniority)} className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground">
              <option value="junior">Junior (about 15-20 min)</option>
              <option value="mid">Mid-level (about 25-30 min)</option>
              <option value="senior">Senior (about 30-40 min)</option>
            </select>
          </label>
        </>
      )}

      <div className="space-y-2 rounded-md border border-dashed border-border p-3">
        <div className="text-xs font-medium">Example code (optional)</div>
        <p className="text-xs text-muted-foreground">Upload a file from your own codebase or a past interview. The AI uses it to understand the skills and difficulty you want, then writes a new, original question. It does not copy your code.</p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border border-border px-3 text-xs font-medium hover:bg-muted">
            <FileUp className="h-3.5 w-3.5" /> Upload a file
            <input type="file" multiple accept={ACCEPT} className="sr-only" onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
          </label>
          {files.map((f, i) => (
            <span key={f.name + i} className="inline-flex items-center gap-1 rounded bg-muted px-2 py-1 text-xs">
              {f.name}
              <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(filesRef.current.filter((_, idx) => idx !== i))}><X className="h-3 w-3" /></button>
            </span>
          ))}
        </div>
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer">Or paste code</summary>
          <Textarea rows={5} className="mt-2 font-mono" placeholder="Paste example code here" value={paste} onChange={(e) => setPaste(e.target.value)} />
        </details>
        <p className="text-xs text-amber-300">Your example is sent to our AI provider. Leave out secrets, passwords and customer data.</p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" size="sm" disabled={busy || !ready} onClick={generate}>{busy ? "Working…" : result ? "Try again" : full ? "Create the question" : "Draft tests and solution"}</Button>
        {!ready && <span className="text-xs text-muted-foreground">{full ? "Describe the role (a sentence is enough) or upload an example." : "Add a title and describe the question first."}</span>}
      </div>
      {busy && <p className="text-xs text-muted-foreground" role="status">This takes up to a couple of minutes: the AI writes the question, then a sandbox checks that it works.</p>}
      {error && <p className="text-sm text-red-300" role="alert">{error}</p>}

      {result && v && (
        <div className="space-y-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            {v.ok ? <Badge tone="success">Checked and working</Badge> : <Badge tone="warn">Needs your attention</Badge>}
            <span className="text-xs text-muted-foreground">{result.attempts > 1 ? `Fixed itself ${result.attempts - 1} time${result.attempts > 2 ? "s" : ""} · ` : ""}{v.stats.testCount} hidden check{v.stats.testCount === 1 ? "" : "s"}</span>
          </div>

          {full && <div className="rounded-md border border-border bg-background/60 p-3"><div className="text-sm font-semibold">{result.draft.title}</div><p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">{result.draft.problemMarkdown.slice(0, 700)}{result.draft.problemMarkdown.length > 700 ? "…" : ""}</p></div>}

          <div>
            <div className="mb-1 text-xs font-semibold">In plain English</div>
            <p className="whitespace-pre-wrap text-xs text-muted-foreground">{result.draft.plainEnglish}</p>
          </div>

          {result.draft.testDescriptions.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-semibold">What the hidden checks verify</div>
              <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">{result.draft.testDescriptions.map((t) => <li key={t.name}>{t.description}</li>)}</ul>
            </div>
          )}

          {result.draft.mutations.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-semibold">Gaps the AI coder will fall into if the candidate does not spell them out</div>
              <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">{result.draft.mutations.map((m) => <li key={m.id}><span className="text-foreground">{m.name}:</span> {m.requirement}</li>)}</ul>
            </div>
          )}

          <ul className="space-y-1 text-xs">
            <li className={v.stats.referencePassed === v.stats.referenceTotal ? "text-emerald-300" : "text-red-300"}>
              {v.stats.referencePassed === v.stats.referenceTotal ? "✓" : "✗"} The sample solution passes {v.stats.referencePassed} of {v.stats.referenceTotal} hidden checks
            </li>
            {v.stats.publicTotal !== null && (
              <li className={v.stats.publicPassed === v.stats.publicTotal ? "text-emerald-300" : "text-red-300"}>
                {v.stats.publicPassed === v.stats.publicTotal ? "✓" : "✗"} It passes {v.stats.publicPassed} of {v.stats.publicTotal} example checks the candidate can run
              </li>
            )}
            {v.mutationChecks.map((m) => (
              <li key={m.mutationId} className={m.caughtOnBuggy ? "text-emerald-300" : "text-red-300"}>
                {m.caughtOnBuggy ? "✓" : "✗"} A deliberately flawed version fails the check for the &quot;{m.mutationId}&quot; gap, so it will be caught
              </li>
            ))}
          </ul>
          {v.problems.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs text-red-300">The automatic checks found problems. Try again, or switch to writing it yourself:</p>
              <ul className="list-disc space-y-1 pl-5 text-xs text-red-300">{v.problems.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          )}
          {v.warnings.length > 0 && <ul className="list-disc space-y-1 pl-5 text-xs text-amber-300">{v.warnings.map((x) => <li key={x}>{x}</li>)}</ul>}

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={apply}>Use this question</Button>
            <span className="text-xs text-muted-foreground">Nothing is saved until you click &quot;Create assessment&quot;. {!v.ok && "Checks did not all pass, so read them carefully first."}</span>
          </div>
        </div>
      )}
    </div>
  );
}
