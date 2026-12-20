import Link from "next/link";
import { db } from "@/lib/db";
import { getCurrentCompany } from "@/lib/admin";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { AssessmentActions } from "@/components/admin/AssessmentActions";
import { MODE_INFO, type BuilderMode } from "@/components/admin/ModuleBuilder";

export const dynamic = "force-dynamic";

export default async function AssessmentsPage() {
  const company = await getCurrentCompany();
  const assessments = await db.assessment.findMany({
    where: { orgId: company.id },
    orderBy: [{ archivedAt: { sort: "asc", nulls: "first" } }, { createdAt: "desc" }],
    include: { modules: { orderBy: { orderIndex: "asc" }, select: { id: true, title: true, mode: true, timeLimitSec: true } }, _count: { select: { positions: true, sessions: true } } },
  });
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold tracking-tight">Assessments</h1>
        <Link href="/assessments/new" className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90">New assessment</Link>
      </div>
      {assessments.map((a) => (
        <Card key={a.id}>
          <CardContent className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-medium">
                {a.title}
                {a.archivedAt && <Badge tone="default">Archived</Badge>}
                {a._count.sessions > 0 && <span className="text-xs font-normal text-muted-foreground">{a._count.sessions} candidate session{a._count.sessions === 1 ? "" : "s"} · content locked</span>}
              </div>
              <div className="text-xs text-muted-foreground">{a.totalTimeLimitMinutes} min · used by {a._count.positions} position{a._count.positions === 1 ? "" : "s"}</div>
            </div>
            <div className="flex flex-wrap gap-2">
              {a.modules.map((m) => (
                <Badge key={m.id} tone={m.mode === "ALGORITHMIC_DSA" ? "success" : "warn"}>
                  {m.title} · {MODE_INFO[m.mode as BuilderMode]?.label ?? m.mode} · {Math.round(m.timeLimitSec / 60)}m
                </Badge>
              ))}
            </div>
            <AssessmentActions id={a.id} archived={!!a.archivedAt} inUse={a._count.positions > 0 || a._count.sessions > 0} />
          </CardContent>
        </Card>
      ))}
      {assessments.length === 0 && <p className="text-sm text-muted-foreground">No assessments yet.</p>}
    </div>
  );
}
