"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

/** Owner-only: approve a company that signed up by itself, or revoke its approval. */
export function ApprovalButton({ companyId, approved }: { companyId: string; approved: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function set(next: boolean) {
    if (!next && !confirm("Revoke approval? This company can still sign in and see its data, but cannot create, invite or start exams.")) return;
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/admin/owner/companies/${companyId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approved: next }),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(body.error ?? "Failed.");
    router.refresh();
  }

  return (
    <div className="flex items-center gap-3">
      {approved ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => set(false)}>Revoke approval</Button>
      ) : (
        <Button size="sm" disabled={busy} onClick={() => set(true)}>Approve this company</Button>
      )}
      {error && <span className="text-xs text-red-300">{error}</span>}
    </div>
  );
}
