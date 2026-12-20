import { notFound } from "next/navigation";
import type { ModelProvider } from "@prisma/client";
import { db } from "@/lib/db";
import { isPlatformOwner } from "@/lib/admin";
import { ENV_KEYS, MODEL_SUGGESTIONS, resolveRoleModel } from "@/lib/ai/models";
import { platformKeyConfigured } from "@/lib/ai/providers";
import { getTenantInfo } from "@/lib/tenantInfo";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CompanyModelControls } from "@/components/admin/CompanyModelControls";
import { ModelRequestActions } from "@/components/admin/ModelRequestActions";
import { ApprovalButton } from "@/components/admin/ApprovalButton";

export const dynamic = "force-dynamic";

const PROVIDERS: ModelProvider[] = ["GOOGLE", "OPENAI", "ANTHROPIC"];

/** Platform owner console: which company runs on which provider and models, credits, and model requests. */
export default async function CompaniesPage() {
  if (!(await isPlatformOwner())) notFound();
  const [companies, pending] = await Promise.all([
    db.company.findMany({ orderBy: [{ approved: "asc" }, { createdAt: "asc" }], include: { _count: { select: { positions: true } } } }),
    db.modelRequest.findMany({ where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, include: { company: { select: { id: true, name: true } } } }),
  ]);
  // Stored names are placeholders ("Organization"), so ask Clerk who each one is.
  const tenants = new Map(await Promise.all(companies.map(async (c) => [c.id, await getTenantInfo(c.id)] as const)));
  const keys = PROVIDERS.map((p) => ({ provider: p, env: ENV_KEYS[p], configured: platformKeyConfigured(p) }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Companies</h1>
        <p className="text-sm text-muted-foreground">
          Only you can change providers, models, keys and billing. Other companies can request a generation model change; those requests appear below.
        </p>
      </div>

      <Card>
        <CardHeader><CardTitle>Platform keys on this server</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap gap-3 text-sm">
          {keys.map((k) => (
            <span key={k.provider} className="flex items-center gap-2">
              {k.provider}: {k.configured ? <Badge tone="success">{k.env} set</Badge> : <Badge tone="warn">{k.env} missing</Badge>}
            </span>
          ))}
          <p className="w-full text-xs text-muted-foreground">A prepaid company can only be assigned a provider whose platform key is set. Set keys in the server environment.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Model requests ({pending.length} pending)</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          {pending.map((r) => (
            <div key={r.id} className="space-y-1 rounded-md border border-border p-3">
              <div className="text-sm"><span className="font-medium">{tenants.get(r.company.id)?.name ?? r.company.name}</span> <span className="text-muted-foreground">({r.company.id})</span> wants <Badge tone="warn">{r.provider}</Badge> for generation</div>
              {r.note && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{r.note}</p>}
              <ModelRequestActions id={r.id} provider={r.provider} suggestions={MODEL_SUGGESTIONS[r.provider]} />
            </div>
          ))}
          {pending.length === 0 && <p className="text-sm text-muted-foreground">No pending requests.</p>}
        </CardContent>
      </Card>

      {companies.map((c) => {
        const roles = (["CODER", "ORCHESTRATOR", "GATEKEEPER"] as const).map((r) => ({ role: r, ...resolveRoleModel(c, r) }));
        return (
          <Card key={c.id}>
            <CardHeader className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex flex-wrap items-center gap-2">{tenants.get(c.id)?.name ?? c.name} <span className="font-normal text-muted-foreground">· {c.id}</span>{c.approved ? <Badge tone="success">Approved</Badge> : <Badge tone="warn">Waiting for approval</Badge>}</CardTitle>
              <span className="text-xs text-muted-foreground">{c._count.positions} position{c._count.positions === 1 ? "" : "s"} · {c.prepaidCredits} credit{c.prepaidCredits === 1 ? "" : "s"} · {c.billingMode}</span>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">{tenants.get(c.id)?.emails.join(", ") || "No sign-in email found"}</p>
              <ApprovalButton companyId={c.id} approved={c.approved} />
              <div className="flex flex-wrap gap-2 text-xs">
                {roles.map((r) => (
                  <Badge key={r.role} tone={r.source === "company" ? "warn" : "default"}>{r.role.toLowerCase()}: {r.id}{r.source === "company" ? " (override)" : ""}</Badge>
                ))}
              </div>
              <CompanyModelControls
                company={{
                  id: c.id, preferredProvider: c.preferredProvider, billingMode: c.billingMode, pricePerInterviewCents: c.pricePerInterviewCents,
                  coderModel: c.coderModel, orchestratorModel: c.orchestratorModel, gatekeeperModel: c.gatekeeperModel,
                }}
                suggestions={[...new Set(Object.values(MODEL_SUGGESTIONS).flat())]}
              />
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
