import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { isDebugUser } from "@/lib/admin";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { LeadHandledButton } from "@/components/admin/LeadHandledButton";

export const dynamic = "force-dynamic";

/** Demo requests from the landing page. Platform-level data: only the platform owner (DEBUG_ALLOWED_EMAILS) can see it. */
export default async function LeadsPage() {
  if (!(await isDebugUser())) notFound();
  const leads = await db.lead.findMany({ orderBy: [{ handledAt: { sort: "asc", nulls: "first" } }, { createdAt: "desc" }] });
  const open = leads.filter((l) => !l.handledAt).length;
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Leads <span className="text-sm font-normal text-muted-foreground">{open} open of {leads.length}</span></h1>
      {leads.map((l) => (
        <Card key={l.id}>
          <CardContent className="space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-medium">
                {l.name} <span className="font-normal text-muted-foreground">· {l.company}{l.role ? ` · ${l.role}` : ""}</span>
              </div>
              <div className="flex items-center gap-2">
                {l.handledAt ? <Badge tone="success">Handled</Badge> : <Badge tone="warn">New</Badge>}
                <LeadHandledButton id={l.id} handled={!!l.handledAt} />
              </div>
            </div>
            <div className="text-sm"><a className="text-primary hover:underline" href={`mailto:${l.email}`}>{l.email}</a>{l.hiring ? <span className="text-muted-foreground"> · {l.hiring}</span> : null}</div>
            {l.message && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{l.message}</p>}
            <div className="text-xs text-muted-foreground">{l.createdAt.toLocaleString()}</div>
          </CardContent>
        </Card>
      ))}
      {leads.length === 0 && <p className="text-sm text-muted-foreground">No requests yet.</p>}
    </div>
  );
}
