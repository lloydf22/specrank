import Link from "next/link";
import { db } from "@/lib/db";
import { getCurrentCompany } from "@/lib/admin";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CreatePositionForm } from "@/components/admin/CreatePositionForm";
import { CandidateTable } from "@/components/admin/CandidateTable";
import { EmptyState, PageHeader, ScorePill, StatTile } from "@/components/admin/ui";
import { toCandidateRow } from "@/lib/candidates";
import { summarizeIntegrity } from "@/lib/integrity";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const company = await getCurrentCompany();
  const [positions, assessments, unassigned] = await Promise.all([
    db.position.findMany({
      where: { companyId: company.id },
      orderBy: [{ status: "asc" }, { createdAt: "desc" }], // OPEN sorts before CLOSED
      include: {
        assessment: { select: { title: true } },
        sessions: { include: { telemetryEvents: { select: { eventType: true, severity: true, metadata: true } } } },
      },
    }),
    db.assessment.findMany({ where: { orgId: company.id, archivedAt: null }, select: { id: true, title: true } }),
    // Sessions created before positions existed.
    db.interviewSession.findMany({
      where: { positionId: null, assessment: { orgId: company.id } },
      orderBy: { createdAt: "desc" },
      include: { telemetryEvents: { select: { eventType: true, severity: true, metadata: true } } },
    }),
  ]);

  const all = positions.flatMap((p) => p.sessions.map((s) => ({ s, position: p })));
  const openPositions = positions.filter((p) => p.status === "OPEN");
  const needsReview = all.filter(({ s }) => s.status === "REVIEW" || s.needsReview);
  const inProgress = all.filter(({ s }) => s.status === "IN_PROGRESS").length;
  const scored = all.filter(({ s }) => s.finalScore !== null).length;
  const waiting = all.filter(({ s }) => s.status === "PENDING" || s.status === "LOBBY").length;

  return (
    <div className="space-y-8">
      <PageHeader title="Dashboard" description="Your open roles and the candidates who need attention.">
        <a href="#new-position" className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90">New position</a>
      </PageHeader>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatTile label="Open positions" value={openPositions.length} />
        <StatTile label="Needs review" value={needsReview.length} tone={needsReview.length ? "warn" : undefined} hint={needsReview.length ? "Open the report to decide" : "Nothing waiting"} />
        <StatTile label="Scored candidates" value={scored} hint={inProgress ? `${inProgress} in progress now` : undefined} />
        <StatTile label="Invited, not started" value={waiting} />
      </div>

      {needsReview.length > 0 && (
        <section aria-labelledby="attn" className="space-y-3">
          <h2 id="attn" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Needs your attention</h2>
          <div className="divide-y divide-border rounded-lg border border-amber-500/30 bg-amber-500/[0.06]">
            {needsReview.slice(0, 6).map(({ s, position }) => (
              <Link key={s.id} href={`/reports/${s.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm transition-colors hover:bg-amber-500/10">
                <span><span className="font-medium">{s.candidateName}</span> <span className="text-muted-foreground">· {position.title}</span></span>
                <span className="text-xs text-amber-200">{s.reviewReason ?? "Flagged for review"}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="pos" className="space-y-3">
        <h2 id="pos" className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Positions</h2>
        {positions.length === 0 ? (
          <EmptyState title="No positions yet" body={assessments.length ? "A position is a job opening. Create one below, pick an assessment, then invite candidates." : "Start by building an assessment, then tie it to your first position."}>
            {!assessments.length && <Link href="/assessments/new" className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">Create an assessment</Link>}
          </EmptyState>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {positions.map((p) => {
              const done = p.sessions.filter((s) => s.finalScore !== null);
              const best = done.length ? Math.max(...done.map((s) => s.finalScore!)) : null;
              const flagged = p.sessions.filter(
                (s) => summarizeIntegrity({ status: s.status, strikeCount: s.strikeCount, integrityPenalty: s.integrityPenalty, events: s.telemetryEvents }).level === "flagged",
              ).length;
              const review = p.sessions.filter((s) => s.status === "REVIEW" || s.needsReview).length;
              return (
                <Link key={p.id} href={`/positions/${p.id}`} className="group">
                  <Card className="h-full transition-colors group-hover:border-primary/50 group-hover:bg-muted/30">
                    <CardContent className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{p.title}</div>
                          <div className="truncate text-xs text-muted-foreground">{p.assessment?.title ?? "No assessment assigned"}</div>
                        </div>
                        <Badge tone={p.status === "OPEN" ? "success" : "default"}>{p.status === "OPEN" ? "Open" : "Closed"}</Badge>
                      </div>
                      <div className="flex items-end justify-between gap-3">
                        <dl className="flex gap-5 text-sm">
                          <div><dt className="text-xs text-muted-foreground">Invited</dt><dd className="font-medium">{p.sessions.length}</dd></div>
                          <div><dt className="text-xs text-muted-foreground">Scored</dt><dd className="font-medium">{done.length}</dd></div>
                        </dl>
                        <div className="flex items-center gap-2">
                          {review > 0 && <Badge tone="warn">{review} to review</Badge>}
                          {flagged > 0 && <Badge tone="danger">{flagged} flagged</Badge>}
                          <div className="text-right"><div className="text-[10px] uppercase tracking-wide text-muted-foreground">Top fit</div><ScorePill score={best} /></div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <section id="new-position" className="scroll-mt-24">
        <Card>
          <CardHeader><CardTitle>New position</CardTitle></CardHeader>
          <CardContent>
            {assessments.length ? (
              <CreatePositionForm assessments={assessments} />
            ) : (
              <p className="text-sm text-muted-foreground">
                Create an <Link className="text-primary hover:underline" href="/assessments/new">assessment</Link> first, then tie it to a position.
              </p>
            )}
          </CardContent>
        </Card>
      </section>

      {unassigned.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Unassigned sessions ({unassigned.length})</CardTitle></CardHeader>
          <CandidateTable rows={unassigned.map(toCandidateRow)} />
        </Card>
      )}
    </div>
  );
}
