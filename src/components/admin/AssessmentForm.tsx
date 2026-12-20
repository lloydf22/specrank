"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/field";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ModuleBuilder, emptyModule, type ModuleDraft } from "@/components/admin/ModuleBuilder";
import type { LanguageId } from "@/lib/languages";

export interface AssessmentFormInitial {
  title: string;
  description: string;
  totalMinutes: number;
  proctoringEnabled: boolean;
  introMessage: string;
  modules: ModuleDraft[];
}

const BLANK: AssessmentFormInitial = {
  title: "",
  description: "",
  totalMinutes: 60,
  proctoringEnabled: true,
  introMessage: "",
  modules: [emptyModule("STEERING_ONLY")],
};

/**
 * Create (no assessmentId) or edit. When `locked` (candidates have started), only the wording fields
 * are editable and they are saved with PATCH; everything that affects scoring is read-only.
 */
export function AssessmentForm({ assessmentId, initial = BLANK, locked = false, availableLanguages }: { assessmentId?: string; initial?: AssessmentFormInitial; locked?: boolean; availableLanguages?: LanguageId[] }) {
  const router = useRouter();
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [totalMinutes, setTotalMinutes] = useState(initial.totalMinutes);
  const [proctoringEnabled, setProctoringEnabled] = useState(initial.proctoringEnabled);
  const [introMessage, setIntroMessage] = useState(initial.introMessage);
  const [modules, setModules] = useState<ModuleDraft[]>(initial.modules);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    let cleaned: ModuleDraft[] = modules;
    if (!locked) {
      const cleanedModules: ModuleDraft[] = [];
      for (let mi = 0; mi < modules.length; mi++) {
        const m = modules[mi];
        const n = mi + 1;
        if (!m.title.trim()) return setError(`Question ${n} needs a title.`);
        if (m.mode !== "PR_AUDIT") {
          if (!m.problemMarkdown.trim()) return setError(`Question ${n} has no question text yet. Choose "AI creates it for me" or write it yourself.`);
          if (!m.testSuiteCode.trim()) return setError(`Question ${n} has no hidden tests yet. Click the AI button to create them, or open "Code, tests and settings" and write them.`);
        }
        // Steering/hybrid questions start with one blank planted-gap row. Blank rows are ignored; a half-filled one is a mistake.
        const kept = [];
        for (let k = 0; k < m.seededMutations.length; k++) {
          const row = m.seededMutations[k];
          const filled = Object.values(row).filter((v) => String(v).trim() !== "").length;
          if (filled === 0) continue;
          if (filled < Object.keys(row).length) return setError(`Question ${n}, planted gap ${k + 1}: fill in all seven fields, or empty the row to ignore it.`);
          kept.push(row);
        }
        cleanedModules.push({ ...m, seededMutations: kept });
      }
      cleaned = cleanedModules;
    }
    setBusy(true);
    const url = assessmentId ? `/api/admin/assessments/${assessmentId}` : "/api/admin/assessments";
    const payload = locked
      ? { title, description: description || null, introMessage: introMessage || null }
      : {
          title,
          description: description || undefined,
          totalTimeLimitMinutes: totalMinutes,
          proctoringEnabled,
          introMessage: introMessage || undefined,
          modules: cleaned.map(({ authoring: _authoring, aiSummary: _aiSummary, aiChecks: _aiChecks, proposedCode, isActuallyProductionReady, flawCategory, flawExplanation, allowPatchStage, ...m }) => ({
            ...m,
            description: m.description || undefined,
            solutionReference: m.solutionReference || undefined,
            ...(m.mode === "PR_AUDIT"
              ? {
                  prMetadata: {
                    proposedCode,
                    isActuallyProductionReady,
                    flawCategory: isActuallyProductionReady ? null : flawCategory || null,
                    flawExplanation: isActuallyProductionReady ? null : flawExplanation || null,
                    allowPatchStage,
                  },
                }
              : {}),
          })),
        };
    const res = await fetch(url, {
      method: !assessmentId ? "POST" : locked ? "PATCH" : "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      return setError(body.issues ? body.issues.map((i: { path: (string | number)[]; message: string }) => `${i.path.join(".")}: ${i.message}`).join("; ") : body.error ?? "Failed.");
    }
    router.push("/assessments");
    router.refresh();
  }

  const moduleMinutes = Math.round(modules.reduce((s, m) => s + m.timeLimitSec, 0) / 60);

  return (
    <form onSubmit={save} className="space-y-6">
      <h1 className="text-xl font-semibold">{assessmentId ? "Edit assessment" : "New assessment"}</h1>
      {locked && (
        <p className="rounded-md border border-amber-500/30 p-3 text-sm text-amber-300">
          Candidates have already started this assessment, so only the title, description and intro message can be changed. To change modules, tests or timing,
          duplicate it from the assessments list.
        </p>
      )}
      <Card>
        <CardHeader><CardTitle>Overview</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <Input required placeholder="Assessment title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Textarea rows={2} placeholder="Description shown to candidates in the lobby (optional)" value={description} onChange={(e) => setDescription(e.target.value)} />
          <Textarea rows={3} placeholder="Intro message shown first in the lobby (optional, e.g. for example exams)" value={introMessage} onChange={(e) => setIntroMessage(e.target.value)} />
          <fieldset disabled={locked} className="space-y-3">
            <label className="block space-y-1 text-xs text-muted-foreground">Total time limit (minutes)
              <Input type="number" min={5} value={totalMinutes} onChange={(e) => setTotalMinutes(Number(e.target.value) || 0)} className="max-w-[160px]" />
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={proctoringEnabled} onChange={(e) => setProctoringEnabled(e.target.checked)} />
              Record camera, microphone and screen (proctoring). Untick for an unrecorded example exam.
            </label>
          </fieldset>
          {!locked && moduleMinutes > totalMinutes && (
            <p className="text-xs text-amber-300">Module time limits add up to {moduleMinutes} min, more than the {totalMinutes} min total. The total clock wins.</p>
          )}
        </CardContent>
      </Card>
      <fieldset disabled={locked} className={locked ? "opacity-60" : undefined}>
        <ModuleBuilder value={modules} onChange={(v) => { setModules(v); setError(null); }} availableLanguages={availableLanguages} />
      </fieldset>
      {error && <p className="text-sm text-red-300">{error}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>{assessmentId ? "Save changes" : "Create assessment"}</Button>
        <Button type="button" variant="outline" onClick={() => router.push("/assessments")}>Cancel</Button>
      </div>
    </form>
  );
}
