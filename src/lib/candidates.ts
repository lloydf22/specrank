import type { InterviewSession, TelemetryEvent } from "@prisma/client";
import { summarizeIntegrity, type IntegritySummary } from "@/lib/integrity";
import type { ModuleResult } from "@/lib/ai/evaluator";

export type AuditFlag = "RUBBER_STAMP" | "FALSE_POSITIVE" | "AI_GULLIBLE";

export interface CandidateRow {
  id: string;
  name: string;
  email: string;
  status: InterviewSession["status"];
  turnsUsed: number;
  /** Overall fit = final 70/30 score minus integrity penalty. Null until scored. */
  fit: number | null;
  testScore: number | null;
  supervisionScore: number | null;
  createdAt: string;
  completedAt: string | null;
  integrity: IntegritySummary;
  /** Only for invitations not yet used: lets the admin copy the link again, and shows when it stops working. */
  inviteToken: string | null;
  inviteExpiresAt: string | null;
  /** PR-review signals derived from module results. */
  auditFlags: AuditFlag[];
}

export function toCandidateRow(
  s: InterviewSession & { telemetryEvents: Pick<TelemetryEvent, "eventType" | "severity" | "metadata">[] },
): CandidateRow {
  return {
    id: s.id,
    name: s.candidateName,
    email: s.candidateEmail,
    status: s.status,
    turnsUsed: s.turnsUsed,
    fit: s.finalScore,
    testScore: s.deterministicScore,
    supervisionScore: s.qualitativeScore,
    createdAt: s.createdAt.toISOString(),
    inviteToken: s.status === "PENDING" || s.status === "LOBBY" ? s.accessToken : null,
    inviteExpiresAt: (s.status === "PENDING" || s.status === "LOBBY") && s.inviteExpiresAt ? s.inviteExpiresAt.toISOString() : null,
    completedAt: s.completedAt?.toISOString() ?? null,
    auditFlags: auditFlagsOf(s.moduleResults),
    integrity: summarizeIntegrity({
      status: s.status,
      strikeCount: s.strikeCount,
      integrityPenalty: s.integrityPenalty,
      events: s.telemetryEvents,
      startedAt: s.startedAt,
      completedAt: s.completedAt,
      needsReview: s.needsReview,
    }),
  };
}

function auditFlagsOf(moduleResults: unknown): AuditFlag[] {
  const flags = new Set<AuditFlag>();
  for (const r of Array.isArray(moduleResults) ? (moduleResults as ModuleResult[]) : []) {
    if (r.audit?.outcome === "RUBBER_STAMP") flags.add("RUBBER_STAMP");
    if (r.audit?.outcome === "FALSE_POSITIVE") flags.add("FALSE_POSITIVE");
    if (r.audit?.aiGullibilityFlag) flags.add("AI_GULLIBLE");
  }
  return [...flags];
}
