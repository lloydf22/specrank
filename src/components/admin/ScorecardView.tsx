import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ScorePill, clock } from "@/components/admin/ui";
import { ClearReviewButton } from "@/components/admin/ClearReviewButton";
import type { ModuleResult } from "@/lib/ai/evaluator";
import type { AuditResult } from "@/lib/audit";

export interface LegacyReport {
  specificationPrecision?: number; rootCauseDebugging?: number; iterationEfficiency?: number; architecturalCoherence?: number;
  strengths?: string[]; weaknesses?: string[]; summary?: string;
}

export interface ScorecardProps {
  sessionId: string;
  session: {
    candidateName: string; candidateEmail: string; status: string; turnsUsed: number; strikeCount: number;
    deterministicScore: number | null; qualitativeScore: number | null; integrityPenalty: number; finalScore: number | null;
    startedAt: string | null; completedAt: string | null; needsReview: boolean; reviewReason: string | null;
  };
  modules: ModuleResult[];
  integrityNotes: string[];
  /** Pre-module sessions stored a single flat report. */
  legacyReport: LegacyReport | null;
  baselinePath: string | null;
  events: Array<{ id: string; eventType: string; severity: string; createdAt: string; metadata: Record<string, unknown> }>;
  turns: Array<{
    id: string; moduleIndex: number; turnNumber: number; candidatePrompt: string; moderationPassed: boolean; moderationReason: string | null;
    activeMutationsBefore: string[] | null; activeMutationsAfter: string[] | null;
    testResults: { passedCount: number; totalCount: number } | null; generatedCode: string | null;
  }>;
  startMs: number;
}

const sev = { LOW: "default", MEDIUM: "warn", HIGH: "danger", CRITICAL: "danger" } as const;
const PROCTOR = ["OFF_SCREEN_ATTENTION", "BANNED_DEVICE", "UNAUTHORIZED_PERSON"];
const mediaUrl = (sessionId: string, path: string) => `/api/admin/proctor/media?sessionId=${sessionId}&path=${encodeURIComponent(path)}`;

function Bar({ label, value }: { label: string; value?: number }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs"><span>{label}</span><span>{value !== undefined ? Math.round(value) : "—"}</span></div>
      <div className="h-2 rounded bg-muted"><div className="h-2 rounded bg-primary" style={{ width: `${value ?? 0}%` }} /></div>
    </div>
  );
}

const OUTCOME_LABEL: Record<AuditResult["outcome"], { label: string; tone: "success" | "warn" | "danger" | "default" }> = {
  TRUE_POSITIVE: { label: "True positive: found the real flaw", tone: "success" },
  RIGHT_VERDICT_WRONG_REASON: { label: "Right verdict, wrong reason", tone: "warn" },
  RUBBER_STAMP: { label: "Rubber-stamped a flawed PR", tone: "danger" },
  FALSE_POSITIVE: { label: "False positive: rejected a clean PR (ghost chasing)", tone: "warn" },
  TRUE_NEGATIVE: { label: "True negative: correctly approved", tone: "success" },
  NO_VERDICT: { label: "No verdict locked", tone: "danger" },
};

function AuditDetails({ a }: { a: AuditResult }) {
  const o = OUTCOME_LABEL[a.outcome];
  return (
    <div className="space-y-3 text-sm [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={o.tone}>{o.label}</Badge>
        {a.aiGullibilityFlag && <Badge tone="warn">Trusted the junior AI&apos;s false assurances</Badge>}
        <span className="text-xs text-muted-foreground">
          Verdict: {a.verdict ? a.verdict.replace(/_/g, " ").toLowerCase() : "none"}{a.verdictAt ? ` · locked ${new Date(a.verdictAt).toLocaleTimeString()}` : ""}
        </span>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Ground truth (admin only)</div>
          <p>{a.truth.isActuallyProductionReady ? "The PR was production ready." : `Flawed: ${a.truth.flawCategory ?? "uncategorized"}`}</p>
          {a.truth.flawExplanation && <p className="text-muted-foreground">{a.truth.flawExplanation}</p>}
        </div>
        <div className="space-y-1">
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Candidate&apos;s justification</div>
          {a.justification.rootCause && <p><strong>Root cause:</strong> {a.justification.rootCause}</p>}
          {a.justification.blastRadius && <p><strong>Blast radius:</strong> {a.justification.blastRadius}</p>}
          {a.justification.rationale && <p><strong>Rationale:</strong> {a.justification.rationale}</p>}
          {!a.justification.rootCause && !a.justification.rationale && <p className="text-muted-foreground">None.</p>}
        </div>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <Bar label="Root-cause accuracy" value={a.judge.rootCauseScore} />
        <Bar label="Blast-radius reasoning" value={a.judge.blastRadiusScore} />
        <Bar label="Probe diligence" value={a.judge.probeDiligence} />
        {a.patchPassRate !== null && <Bar label="Patch vs hidden verification suite" value={a.patchPassRate * 100} />}
      </div>
      <p>{a.judge.summary}</p>
      {a.judge.hallucinatedDefects.length > 0 && (
        <p className="text-amber-200"><strong>Defects claimed that do not exist:</strong> {a.judge.hallucinatedDefects.join("; ")}</p>
      )}
      {a.judge.gullibilityEvidence && <p className="text-muted-foreground"><strong>AI-influence audit:</strong> {a.judge.gullibilityEvidence}</p>}
      {a.judge.failed && <p className="text-xs text-red-300">The automated review of the written justification failed, so it was scored conservatively. Re-review manually.</p>}
      <details>
        <summary className="cursor-pointer text-xs text-muted-foreground">Probe tests executed ({a.probeTestsExecuted.length})</summary>
        <div className="mt-2 space-y-3">
          {a.probeTestsExecuted.map((p, i) => (
            <div key={i} className="space-y-1">
              <div className="text-xs text-muted-foreground">Run {i + 1} · {new Date(p.at).toLocaleTimeString()}</div>
              <pre className="overflow-x-auto rounded bg-muted p-2 text-xs">{p.test}</pre>
              <pre className="overflow-x-auto rounded bg-muted/60 p-2 text-xs">{p.stdout}</pre>
            </div>
          ))}
        </div>
      </details>
      {a.patchedCode && (
        <details>
          <summary className="cursor-pointer text-xs text-muted-foreground">Patched code</summary>
          <pre className="mt-2 overflow-x-auto rounded bg-muted p-3 text-xs">{a.patchedCode}</pre>
        </details>
      )}
    </div>
  );
}

export function ScorecardView({ sessionId, session: s, modules, integrityNotes, legacyReport, baselinePath, events, turns, startMs }: ScorecardProps) {
  const incidents = events.filter((e) => PROCTOR.includes(e.eventType));
  const audits = modules.filter((m) => m.audit).map((m) => ({ title: m.title, a: m.audit! }));
  const rubberStamps = audits.filter((x) => x.a.outcome === "RUBBER_STAMP");
  const ghostChases = audits.filter((x) => x.a.outcome === "FALSE_POSITIVE");
  const gullible = audits.filter((x) => x.a.aiGullibilityFlag);
  return (
    <div className="space-y-6">
      {s.needsReview && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-100">
          <div><strong>Proctoring review needed.</strong> {s.reviewReason}</div>
          {s.status === "REVIEW" && <ClearReviewButton sessionId={sessionId} />}
        </div>
      )}
      {rubberStamps.length > 0 && (
        <div className="rounded-lg border border-red-500/50 bg-red-500/15 p-4 text-sm text-red-100">
          <strong>High-risk hire signal: rubber-stamped a flawed pull request.</strong>{" "}
          {rubberStamps.map((x) => `In "${x.title}" the candidate approved a PR with a ${x.a.truth.flawCategory ?? "production"} flaw as ready to ship.`).join(" ")}
        </div>
      )}
      {ghostChases.length > 0 && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-100">
          <strong>Ghost chasing.</strong> {ghostChases.map((x) => `In "${x.title}" the candidate rejected a clean PR${x.a.judge.hallucinatedDefects.length ? `, citing defects that do not exist (${x.a.judge.hallucinatedDefects.join("; ")})` : ""}.`).join(" ")}
        </div>
      )}
      {gullible.length > 0 && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-100">
          <strong>AI influence.</strong> {gullible.map((x) => `In "${x.title}" the candidate relied on the junior AI's assertions while it defended a flawed design.`).join(" ")}
        </div>
      )}
      {(s.status === "FLAGGED_FOR_ABUSE" || events.some((e) => e.eventType === "CANARY_DETECTED")) && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm text-red-200">
          <strong>Integrity alert.</strong> {s.status === "FLAGGED_FOR_ABUSE" ? "Session terminated after repeated guardrail violations. " : ""}
          {events.some((e) => e.eventType === "CANARY_DETECTED") ? "The hidden scenario canary appeared in the candidate's submitted text, which suggests it was relayed through an external LLM." : ""}
        </div>
      )}

      <Card>
        <CardContent className="grid gap-6 md:grid-cols-[auto_1fr] md:items-center">
          <div className="flex items-center gap-4">
            <ScorePill score={s.finalScore} large />
            <div>
              <div className="text-sm font-medium">Final score</div>
              <div className="text-xs text-muted-foreground">Module average minus integrity deductions</div>
            </div>
          </div>
          <dl className="grid grid-cols-3 gap-4 text-sm">
            <div><dt className="text-xs text-muted-foreground">Hidden tests (avg)</dt><dd className="text-xl font-semibold">{s.deterministicScore !== null ? s.deterministicScore.toFixed(0) : "—"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">AI supervision (avg)</dt><dd className="text-xl font-semibold">{s.qualitativeScore !== null ? s.qualitativeScore.toFixed(0) : "n/a"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Integrity deductions</dt><dd className={`text-xl font-semibold ${s.integrityPenalty > 0 ? "text-red-300" : ""}`}>{s.integrityPenalty > 0 ? `-${s.integrityPenalty}` : "None"}</dd></div>
          </dl>
        </CardContent>
      </Card>

      {modules.map((m) => (
        <Card key={m.moduleId}>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Module {m.orderIndex + 1}: {m.title}</CardTitle>
              <div className="flex items-center gap-2 text-xs">
                <Badge>{m.mode.replace(/_/g, " ")}</Badge>
                <Badge tone={m.status === "SUBMITTED" ? "success" : m.status === "TIMED_OUT" ? "warn" : "danger"}>{m.status.replace(/_/g, " ")}</Badge>
                <span className="text-muted-foreground">{Math.round(m.durationSec / 60)} min</span>
              </div>
            </div>
          </CardHeader>
          {m.audit ? (
            <CardContent><AuditDetails a={m.audit} /></CardContent>
          ) : (
          <CardContent className="grid gap-6 md:grid-cols-2">
            <div className="space-y-3">
              <div className="flex gap-6 text-sm">
                <div><div className="text-xs text-muted-foreground">Module score</div><div className="text-2xl font-semibold">{m.score}</div></div>
                <div><div className="text-xs text-muted-foreground">Tests</div><div className="text-2xl">{m.testSummary ? `${m.testSummary.passedCount}/${m.testSummary.totalCount}` : "—"}</div></div>
              </div>
              {m.testSummary?.cases.map((c) => (
                <div key={c.name} className="flex items-center gap-2 text-xs">
                  <span className={c.passed ? "text-emerald-400" : "text-red-400"}>{c.passed ? "PASS" : "FAIL"}</span>
                  <span className="font-mono">{c.name}</span>
                  {c.isEdgeCaseTrap && <Badge tone="warn">seeded trap</Badge>}
                </div>
              ))}
            </div>
            {m.report ? (
              <div className="space-y-3">
                <Bar label="Specification precision" value={m.report.specificationPrecision} />
                <Bar label="Root-cause debugging" value={m.report.rootCauseDebugging} />
                <Bar label="Iteration efficiency" value={m.report.iterationEfficiency} />
                <Bar label="Architectural coherence" value={m.report.architecturalCoherence} />
                <p className="text-sm">{m.report.summary}</p>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{m.qualitativeScore === null ? "No AI-supervision component for this module." : "No supervision report available."}</p>
            )}
          </CardContent>
          )}
        </Card>
      ))}

      {modules.length === 0 && legacyReport && (
        <Card>
          <CardHeader><CardTitle>Evaluator summary</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            <Bar label="Specification precision" value={legacyReport.specificationPrecision} />
            <Bar label="Root-cause debugging" value={legacyReport.rootCauseDebugging} />
            <Bar label="Iteration efficiency" value={legacyReport.iterationEfficiency} />
            <Bar label="Architectural coherence" value={legacyReport.architecturalCoherence} />
            <p>{legacyReport.summary}</p>
          </CardContent>
        </Card>
      )}
      {modules.length === 0 && !legacyReport && <p className="text-sm text-muted-foreground">No evaluation yet (session not scored).</p>}

      {integrityNotes.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Integrity deductions & notes</CardTitle></CardHeader>
          <CardContent><ul className="list-disc space-y-1 pl-5 text-sm">{integrityNotes.map((n, i) => <li key={i}>{n}</li>)}</ul></CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>Proctoring</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-6">
            {baselinePath ? (
              <div>
                <div className="mb-1 text-xs text-muted-foreground">Baseline (lobby)</div>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={mediaUrl(sessionId, baselinePath)} alt="Baseline snapshot" className="h-28 rounded-md border border-border" />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">No baseline snapshot stored.</p>
            )}
          </div>
          {incidents.length === 0 && <p className="text-sm text-muted-foreground">No confirmed camera incidents.</p>}
          {incidents.map((e) => {
            const m = e.metadata as { rationale?: string; snapshotPath?: string; offScreenSeconds?: number };
            return (
              <div key={e.id} className="flex flex-wrap gap-4 rounded-md border border-border p-3">
                {m.snapshotPath && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={mediaUrl(sessionId, m.snapshotPath)} alt="Incident snapshot" className="h-28 rounded-md border border-border" />
                )}
                <div className="space-y-1 text-sm">
                  <div className="flex items-center gap-2">
                    <Badge tone={sev[e.severity as keyof typeof sev] ?? "default"}>{e.severity}</Badge>
                    <span className="font-medium">{e.eventType.replace(/_/g, " ")}</span>
                    <span className="font-mono text-xs text-muted-foreground">{clock((new Date(e.createdAt).getTime() - startMs) / 1000)}</span>
                  </div>
                  <p className="[overflow-wrap:anywhere]">{m.rationale}</p>
                  {m.offScreenSeconds !== undefined && <p className="text-xs text-muted-foreground">Off-screen for ~{m.offScreenSeconds}s.</p>}
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      <details className="group rounded-lg border border-border bg-card">
        <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold marker:hidden"><span className="flex items-center justify-between">Telemetry timeline ({events.length})<span aria-hidden="true" className="text-muted-foreground transition group-open:rotate-90">›</span></span></summary>
        <CardContent className="space-y-2 border-t border-border">
          {events.length === 0 && <p className="text-sm text-muted-foreground">No integrity events.</p>}
          {events.map((e) => (
            <div key={e.id} className="flex flex-wrap items-center gap-3 text-sm">
              <span className="w-14 font-mono text-xs text-muted-foreground">{clock((new Date(e.createdAt).getTime() - startMs) / 1000)}</span>
              <Badge tone={sev[e.severity as keyof typeof sev] ?? "default"}>{e.severity}</Badge>
              <span>{e.eventType}</span>
              <span className="truncate text-xs text-muted-foreground">{JSON.stringify({ ...e.metadata, snapshotPath: undefined })}</span>
            </div>
          ))}
        </CardContent>
      </details>

      <details className="group rounded-lg border border-border bg-card">
        <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold marker:hidden"><span className="flex items-center justify-between">Turn-by-turn audit ({turns.length})<span aria-hidden="true" className="text-muted-foreground transition group-open:rotate-90">›</span></span></summary>
        <CardContent className="space-y-4 border-t border-border">
          {turns.length === 0 && <p className="text-sm text-muted-foreground">No AI turns.</p>}
          {turns.map((t) => (
            <div key={t.id} className="space-y-2 rounded-md border border-border p-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span>Module {t.moduleIndex + 1} · Turn {t.turnNumber}</span>
                {!t.moderationPassed && <Badge tone="danger">Blocked: {t.moderationReason}</Badge>}
                {t.testResults && <Badge tone={t.testResults.passedCount === t.testResults.totalCount ? "success" : "warn"}>{t.testResults.passedCount}/{t.testResults.totalCount} tests</Badge>}
                {t.activeMutationsBefore && <span>Active bugs before: {t.activeMutationsBefore.join(", ") || "none"}</span>}
                {t.activeMutationsAfter && <span>· after: {t.activeMutationsAfter.join(", ") || "none"}</span>}
              </div>
              <p className="whitespace-pre-wrap text-sm [overflow-wrap:anywhere]">{t.candidatePrompt}</p>
              {t.generatedCode && (
                <details><summary className="cursor-pointer text-xs text-muted-foreground">Generated code</summary>
                  <pre className="mt-2 overflow-x-auto rounded bg-muted p-3 text-xs">{t.generatedCode}</pre></details>
              )}
            </div>
          ))}
        </CardContent>
      </details>
    </div>
  );
}
