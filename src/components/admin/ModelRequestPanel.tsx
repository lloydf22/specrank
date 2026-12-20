"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface Props {
  credits: number;
  models: { generation: string; orchestrator: string; guardrail: string };
  requests: Array<{ id: string; provider: string; status: "PENDING" | "APPROVED" | "DECLINED"; resolvedModel: string | null; createdAt: string }>;
}

const LABEL: Record<string, string> = { GOOGLE: "Google (Gemini)", OPENAI: "OpenAI", ANTHROPIC: "Anthropic (Claude)" };
const tone = { PENDING: "warn", APPROVED: "success", DECLINED: "danger" } as const;

/** What a non-owner company sees in Settings: its models (read-only) and a way to ask for a different generation model. */
export function ModelRequestPanel({ credits, models, requests }: Props) {
  const router = useRouter();
  const [provider, setProvider] = useState("ANTHROPIC");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = requests.some((r) => r.status === "PENDING");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/admin/model-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider, note: note || undefined }),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(body.error ?? "Failed.");
    setNote("");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle>Plan and models</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-4">
          <div className="space-y-1 text-xs text-muted-foreground">Interview credits<div className="text-2xl font-semibold text-foreground">{credits}</div></div>
          <div className="space-y-1 text-xs text-muted-foreground">Generation model<div className="font-mono text-sm text-foreground">{models.generation}</div></div>
          <div className="space-y-1 text-xs text-muted-foreground">Orchestrator and grading<div className="font-mono text-sm text-foreground">{models.orchestrator}</div></div>
          <div className="space-y-1 text-xs text-muted-foreground">Guardrail<div className="font-mono text-sm text-foreground">{models.guardrail}</div></div>
          <p className="text-xs text-muted-foreground md:col-span-4">Models are managed by the SpecRank team. AI usage is included in your per-interview price.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Request a different generation model</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            If your team works mostly with a particular AI, you can ask for the generation model (the AI coder candidates steer) to use it. We review each request, and the orchestrator and grading models stay as we set them.
          </p>
          <form onSubmit={submit} className="space-y-3">
            <label className="block space-y-1 text-xs text-muted-foreground">Preferred provider
              <select value={provider} onChange={(e) => setProvider(e.target.value)} className="w-full max-w-xs rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground">
                {Object.entries(LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <Textarea rows={2} maxLength={1000} placeholder="Why (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
            {error && <p className="text-sm text-red-300">{error}</p>}
            <Button type="submit" disabled={busy || pending}>{pending ? "Request pending" : "Send request"}</Button>
          </form>
          {requests.length > 0 && (
            <ul className="space-y-1 text-sm">
              {requests.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2">
                  <Badge tone={tone[r.status]}>{r.status}</Badge>
                  <span>{LABEL[r.provider] ?? r.provider}{r.resolvedModel ? ` (${r.resolvedModel})` : ""}</span>
                  <span className="text-xs text-muted-foreground">{new Date(r.createdAt).toLocaleDateString()}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
