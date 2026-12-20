"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface KeyStatus {
  hasGoogleKey: boolean; googleLast4: string | null;
  hasOpenaiKey: boolean; openaiLast4: string | null;
  hasAnthropicKey: boolean; anthropicLast4: string | null;
  billingMode: "BYOK" | "PREPAID_CREDITS" | "INVOICED";
  preferredProvider: "GOOGLE" | "OPENAI" | "ANTHROPIC";
  prepaidCredits: number;
}

const PROVIDERS = [
  { id: "GOOGLE", label: "Google (Gemini)", has: "hasGoogleKey", last4: "googleLast4" },
  { id: "OPENAI", label: "OpenAI", has: "hasOpenaiKey", last4: "openaiLast4" },
  { id: "ANTHROPIC", label: "Anthropic", has: "hasAnthropicKey", last4: "anthropicLast4" },
] as const;

export function SettingsForm({ initial }: { initial: KeyStatus }) {
  const [status, setStatus] = useState(initial);
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  async function call(method: string, url: string, body?: unknown) {
    setError(null);
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const data = await res.json();
    if (!res.ok) return setError(data.error ?? "Failed.");
    setStatus(data);
  }

  const select = "rounded-md border border-border bg-background px-3 py-2 text-sm";

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle>Billing & provider</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-3">
          <label className="space-y-1 text-xs text-muted-foreground">Billing mode
            <select className={`${select} w-full`} value={status.billingMode} onChange={(e) => call("PATCH", "/api/admin/keys", { billingMode: e.target.value })}>
              <option value="BYOK">Bring your own key</option>
              <option value="PREPAID_CREDITS">Prepaid credits</option>
            </select>
          </label>
          <label className="space-y-1 text-xs text-muted-foreground">Preferred provider
            <select className={`${select} w-full`} value={status.preferredProvider} onChange={(e) => call("PATCH", "/api/admin/keys", { preferredProvider: e.target.value })}>
              {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </label>
          <div className="space-y-1 text-xs text-muted-foreground">Prepaid credits
            <div className="text-2xl font-semibold text-foreground">{status.prepaidCredits}</div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>API key vault (AES-256-GCM, write-only)</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          {PROVIDERS.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-3">
              <div className="w-40 text-sm">{p.label}</div>
              {status[p.has] ? <Badge tone="success">Stored {status[p.last4]}</Badge> : <Badge>Not set</Badge>}
              <Input
                type="password"
                autoComplete="off"
                className="max-w-xs"
                placeholder={status[p.has] ? "Replace key…" : "Paste API key…"}
                value={inputs[p.id] ?? ""}
                onChange={(e) => setInputs((s) => ({ ...s, [p.id]: e.target.value }))}
              />
              <Button size="sm" disabled={(inputs[p.id] ?? "").length < 8} onClick={async () => { await call("PUT", "/api/admin/keys", { provider: p.id, apiKey: inputs[p.id] }); setInputs((s) => ({ ...s, [p.id]: "" })); }}>
                Save
              </Button>
              {status[p.has] && <Button size="sm" variant="ghost" onClick={() => call("DELETE", `/api/admin/keys?provider=${p.id}`)}>Remove</Button>}
            </div>
          ))}
          {error && <p className="text-sm text-red-300">{error}</p>}
        </CardContent>
      </Card>
    </div>
  );
}
