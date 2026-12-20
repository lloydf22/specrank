import Link from "next/link";
import { DeleteSessionButton } from "@/components/admin/DeleteSessionButton";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentCompany } from "@/lib/admin";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/admin/ui";
import { ScorecardView, type LegacyReport } from "@/components/admin/ScorecardView";
import { parseModuleResults } from "@/lib/finalize";

export const dynamic = "force-dynamic";

export default async function ReportPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  const company = await getCurrentCompany();
  const s = await db.interviewSession.findFirst({
    where: { id: sessionId, assessment: { orgId: company.id } },
    include: {
      turns: { orderBy: [{ moduleIndex: "asc" }, { turnNumber: "asc" }, { createdAt: "asc" }] },
      telemetryEvents: { orderBy: { createdAt: "asc" } },
      assessment: { select: { title: true } },
      position: { select: { id: true, title: true } },
    },
  });
  if (!s) notFound();

  const evalReport = (s.evalReport ?? {}) as { integrityNotes?: string[] } & LegacyReport;
  const startMs = (s.startedAt ?? s.createdAt).getTime();
  return (
    <div className="space-y-6">
      <PageHeader
        back={<Link href={s.position ? `/positions/${s.position.id}` : "/dashboard"} className="hover:text-foreground">← {s.position ? s.position.title : "Dashboard"}</Link>}
        title={s.candidateName}
        description={<>{s.candidateEmail} · {s.assessment?.title}{s.position ? ` · ${s.position.title}` : ""} · <Badge tone={s.status === "COMPLETED" ? "success" : s.status === "REVIEW" ? "warn" : "default"}>{s.status.replace(/_/g, " ")}</Badge></>}
      >
        <DeleteSessionButton sessionId={s.id} candidateName={s.candidateName} redirectTo={s.position ? `/positions/${s.position.id}` : "/dashboard"} />
      </PageHeader>
      <ScorecardView
        sessionId={s.id}
        startMs={startMs}
        session={{
          candidateName: s.candidateName, candidateEmail: s.candidateEmail, status: s.status, turnsUsed: s.turnsUsed, strikeCount: s.strikeCount,
          deterministicScore: s.deterministicScore, qualitativeScore: s.qualitativeScore, integrityPenalty: s.integrityPenalty, finalScore: s.finalScore,
          startedAt: s.startedAt?.toISOString() ?? null, completedAt: s.completedAt?.toISOString() ?? null,
          needsReview: s.needsReview, reviewReason: s.reviewReason,
        }}
        modules={parseModuleResults(s.moduleResults)}
        integrityNotes={evalReport.integrityNotes ?? []}
        legacyReport={evalReport.specificationPrecision !== undefined ? evalReport : null}
        baselinePath={s.baselineSnapshotPath}
        events={s.telemetryEvents.map((e) => ({ id: e.id, eventType: e.eventType, severity: e.severity, createdAt: e.createdAt.toISOString(), metadata: e.metadata as Record<string, unknown> }))}
        turns={s.turns.map((t) => ({
          id: t.id, moduleIndex: t.moduleIndex, turnNumber: t.turnNumber, candidatePrompt: t.candidatePrompt, moderationPassed: t.moderationPassed, moderationReason: t.moderationReason,
          activeMutationsBefore: t.activeMutationsBefore as string[] | null, activeMutationsAfter: t.activeMutationsAfter as string[] | null,
          testResults: t.testResults as { passedCount: number; totalCount: number } | null, generatedCode: t.generatedCode,
        }))}
      />
    </div>
  );
}
