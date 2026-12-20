"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";

const DEFAULT_CODER: Record<string, string> = { GOOGLE: "gemini-2.5-flash", OPENAI: "gpt-4o", ANTHROPIC: "claude-sonnet-4-5" };

export function ModelRequestActions({ id, provider, suggestions }: { id: string; provider: string; suggestions: string[] }) {
  const router = useRouter();
  const [model, setModel] = useState(DEFAULT_CODER[provider] ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listId = `req-${id}`;

  async function act(action: "approve" | "decline") {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/admin/owner/model-requests/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...(action === "approve" ? { model } : {}) }),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(body.error ?? "Failed.");
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <datalist id={listId}>{suggestions.map((s) => <option key={s} value={s} />)}</datalist>
      <Input list={listId} value={model} onChange={(e) => setModel(e.target.value)} className="max-w-xs" aria-label="Generation model to grant" />
      <Button size="sm" disabled={busy || !model.trim()} onClick={() => act("approve")}>Approve (generation model only)</Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => act("decline")}>Decline</Button>
      {error && <span className="text-xs text-red-300">{error}</span>}
    </div>
  );
}
