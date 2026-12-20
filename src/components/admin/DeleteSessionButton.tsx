"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

/** Permanently deletes one candidate attempt. `redirectTo` is used from the report page, which no longer exists afterwards. */
export function DeleteSessionButton({ sessionId, candidateName, redirectTo }: { sessionId: string; candidateName: string; redirectTo?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    if (!confirm(`Permanently delete ${candidateName}'s attempt, including their report, telemetry and any recordings? This cannot be undone.`)) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/admin/sessions/${sessionId}`, { method: "DELETE" });
    if (!res.ok) {
      setBusy(false);
      return setError((await res.json().catch(() => ({}))).error ?? "Failed.");
    }
    if (redirectTo) router.push(redirectTo);
    router.refresh();
  }

  return (
    <span className="inline-flex items-center gap-2">
      <Button type="button" size="sm" variant="ghost" className="text-red-300 hover:bg-red-500/10 hover:text-red-200" disabled={busy} onClick={remove}>Delete</Button>
      {error && <span className="text-xs text-red-300">{error}</span>}
    </span>
  );
}
