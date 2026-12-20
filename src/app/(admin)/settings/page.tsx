import { getCurrentCompany, isPlatformOwner } from "@/lib/admin";
import { db } from "@/lib/db";
import { decryptApiKey, lastFour } from "@/lib/crypto/vault";
import { resolveRoleModel } from "@/lib/ai/models";
import { SettingsForm } from "@/components/admin/SettingsForm";
import { ModelRequestPanel } from "@/components/admin/ModelRequestPanel";

export const dynamic = "force-dynamic";

function mask(payload: string | null) {
  if (!payload) return { has: false, last4: null };
  try {
    return { has: true, last4: lastFour(decryptApiKey(payload)) };
  } catch {
    return { has: true, last4: null };
  }
}

export default async function SettingsPage() {
  const c = await getCurrentCompany();

  // Keys, billing mode and providers are the platform owner's. Everyone else gets a read-only view and a request form.
  if (!(await isPlatformOwner())) {
    const requests = await db.modelRequest.findMany({ where: { companyId: c.id }, orderBy: { createdAt: "desc" }, take: 5 });
    return (
      <div className="space-y-4">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <ModelRequestPanel
          credits={c.prepaidCredits}
          models={{ generation: resolveRoleModel(c, "CODER").id, orchestrator: resolveRoleModel(c, "ORCHESTRATOR").id, guardrail: resolveRoleModel(c, "GATEKEEPER").id }}
          requests={requests.map((r) => ({ id: r.id, provider: r.provider, status: r.status, resolvedModel: r.resolvedModel, createdAt: r.createdAt.toISOString() }))}
        />
      </div>
    );
  }

  const g = mask(c.encryptedGoogleKey), o = mask(c.encryptedOpenaiKey), a = mask(c.encryptedAnthropicKey);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <p className="text-sm text-muted-foreground">These are your own company&apos;s settings. Manage every company&apos;s models and requests under Companies.</p>
      <SettingsForm
        initial={{
          hasGoogleKey: g.has, googleLast4: g.last4,
          hasOpenaiKey: o.has, openaiLast4: o.last4,
          hasAnthropicKey: a.has, anthropicLast4: a.last4,
          billingMode: c.billingMode, preferredProvider: c.preferredProvider, prepaidCredits: c.prepaidCredits,
        }}
      />
    </div>
  );
}
