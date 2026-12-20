"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";

type Provider = "GOOGLE" | "OPENAI" | "ANTHROPIC";

interface Props {
  company: {
    id: string;
    preferredProvider: Provider;
    billingMode: "BYOK" | "PREPAID_CREDITS" | "INVOICED";
    pricePerInterviewCents: number | null;
    coderModel: string | null;
    orchestratorModel: string | null;
    gatekeeperModel: string | null;
  };
  suggestions: string[];
}

const select = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm";

/** Owner-only editor for one company. Blank model fields clear the override (use the provider default). */
export function CompanyModelControls({ company, suggestions }: Props) {
  const router = useRouter();
  const listId = `models-${company.id}`;
  const [provider, setProvider] = useState(company.preferredProvider);
  const [billing, setBilling] = useState(company.billingMode);
  const [coder, setCoder] = useState(company.coderModel ?? "");
  const [orch, setOrch] = useState(company.orchestratorModel ?? "");
  const [gate, setGate] = useState(company.gatekeeperModel ?? "");
  const [credits, setCredits] = useState("");
  const [price, setPrice] = useState(company.pricePerInterviewCents == null ? "" : (company.pricePerInterviewCents / 100).toFixed(2));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    setMsg(null);
    const add = Number(credits);
    const res = await fetch(`/api/admin/owner/companies/${company.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        preferredProvider: provider,
        billingMode: billing,
        coderModel: coder.trim() || null,
        orchestratorModel: orch.trim() || null,
        gatekeeperModel: gate.trim() || null,
        pricePerInterviewCents: price.trim() === "" ? null : Math.round(Number(price) * 100),
        ...(credits && Number.isInteger(add) && add !== 0 ? { addCredits: add } : {}),
      }),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setMsg({ ok: false, text: body.error ?? "Failed." });
    setCredits("");
    setMsg({ ok: true, text: "Saved." });
    router.refresh();
  }

  return (
    <div className="space-y-3">
      <datalist id={listId}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
      <div className="grid gap-3 md:grid-cols-5">
        <label className="space-y-1 text-xs text-muted-foreground">Default provider
          <select className={select} value={provider} onChange={(e) => setProvider(e.target.value as Provider)}>
            <option value="GOOGLE">Google (Gemini)</option>
            <option value="OPENAI">OpenAI</option>
            <option value="ANTHROPIC">Anthropic (Claude)</option>
          </select>
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">Billing mode
          <select className={select} value={billing} onChange={(e) => setBilling(e.target.value as typeof billing)}>
            <option value="PREPAID_CREDITS">Prepaid credits (platform keys)</option>
            <option value="INVOICED">Invoiced after use (platform keys)</option>
            <option value="BYOK">Own key (BYOK)</option>
          </select>
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">Price per interview (USD)
          <Input type="number" min={0} step="0.01" placeholder="not set" value={price} onChange={(e) => setPrice(e.target.value)} />
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">Add credits (negative removes)
          <Input type="number" step={1} placeholder="0" value={credits} onChange={(e) => setCredits(e.target.value)} />
        </label>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        <label className="space-y-1 text-xs text-muted-foreground">Generation (coder) model
          <Input list={listId} placeholder="provider default" value={coder} onChange={(e) => setCoder(e.target.value)} />
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">Orchestrator and grading model
          <Input list={listId} placeholder="provider default" value={orch} onChange={(e) => setOrch(e.target.value)} />
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">Guardrail (gatekeeper) model
          <Input list={listId} placeholder="provider default" value={gate} onChange={(e) => setGate(e.target.value)} />
        </label>
      </div>
      <div className="flex items-center gap-3">
        <Button size="sm" disabled={busy} onClick={save}>Save</Button>
        {msg && <span className={`text-xs ${msg.ok ? "text-emerald-300" : "text-red-300"}`}>{msg.text}</span>}
      </div>
    </div>
  );
}
