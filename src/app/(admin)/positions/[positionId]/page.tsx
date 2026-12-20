import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentCompany } from "@/lib/admin";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CandidateTable } from "@/components/admin/CandidateTable";
import { InviteCandidateForm } from "@/components/admin/InviteCandidateForm";
import { PositionControls } from "@/components/admin/PositionControls";
import { PageHeader, StatTile } from "@/components/admin/ui";
import { toCandidateRow } from "@/lib/candidates";

export const dynamic = "force-dynamic";

export default async function PositionPage({ params }: { params: Promise<{ positionId: string }> }) {
  const { positionId } = await params;
  const company = await getCurrentCompany();
  const position = await db.position.findFirst({
    where: { id: positionId, companyId: company.id },
    include: {
      assessment: { select: { title: true } },
      sessions: { orderBy: { createdAt: "desc" }, include: { telemetryEvents: { select: { eventType: true, severity: true, metadata: true } } } },
    },
  });
  if (!position) notFound();
  const assessments = await db.assessment.findMany({ where: { orgId: company.id, OR: [{ archivedAt: null }, ...(position.assessmentId ? [{ id: position.assessmentId }] : [])] }, select: { id: true, title: true } });

  const rows = position.sessions.map(toCandidateRow);
  const scored = rows.filter((r) => r.fit !== null);
  const best = scored.length ? Math.max(...scored.map((r) => r.fit!)) : null;
  const avg = scored.length ? Math.round(scored.reduce((s, r) => s + r.fit!, 0) / scored.length) : null;
  const review = rows.filter((r) => r.status === "REVIEW" || r.integrity.level !== "clean").length;
  const open = position.status === "OPEN";

  return (
    <div className="space-y-6">
      <PageHeader
        back={<Link href="/dashboard" className="hover:text-foreground">← Dashboard</Link>}
        title={<>{position.title} <Badge tone={open ? "success" : "default"}>{open ? "Open" : "Closed"}</Badge></>}
        description={<>{position.description ? <>{position.description} · </> : null}Assessment: {position.assessment?.title ?? "none assigned"}</>}
      />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatTile label="Invited" value={rows.length} />
        <StatTile label="Scored" value={scored.length} />
        <StatTile label="Top fit" value={best ?? "—"} hint={avg !== null ? `Average ${avg}` : undefined} />
        <StatTile label="Integrity flags" value={review} tone={review ? "warn" : undefined} hint={review ? "Check before deciding" : undefined} />
      </div>

      <Card>
        <CardHeader><CardTitle>Invite a candidate</CardTitle></CardHeader>
        <CardContent>
          <InviteCandidateForm positionId={position.id} positionTitle={position.title} disabled={!open} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex items-center justify-between">
          <CardTitle>Candidates ({rows.length})</CardTitle>
          {rows.length > 0 && <a href={`/api/admin/positions/${position.id}/export`} className="text-xs text-primary hover:underline">Export CSV</a>}
        </CardHeader>
        <CandidateTable rows={rows} emptyText="No candidates invited yet. Use the form above to generate a single-use link." />
      </Card>

      <details className="group rounded-lg border border-border bg-card">
        <summary className="cursor-pointer list-none px-4 py-3 text-sm font-semibold marker:hidden">
          <span className="flex items-center justify-between">Position settings<span aria-hidden="true" className="text-muted-foreground transition group-open:rotate-90">›</span></span>
        </summary>
        <div className="border-t border-border p-4">
          <PositionControls positionId={position.id} assessmentId={position.assessmentId} status={position.status} assessments={assessments} sessionCount={position.sessions.length} />
        </div>
      </details>
    </div>
  );
}
