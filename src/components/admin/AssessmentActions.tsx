"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function AssessmentActions({ id, archived, inUse }: { id: string; archived: boolean; inUse: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(req: () => Promise<Response>, then?: (body: { id?: string }) => void) {
    setBusy(true);
    setError(null);
    const res = await req();
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(body.error ?? "Failed.");
    then?.(body);
    router.refresh();
  }

  const call = (path: string, method: string, data?: unknown) => () =>
    fetch(`/api/admin/assessments/${id}${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: data ? JSON.stringify(data) : undefined,
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={`/assessments/${id}/edit`} className="inline-flex h-8 items-center rounded-md border border-border px-3 text-xs font-medium hover:bg-muted">Edit</Link>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => run(call("/duplicate", "POST"), (b) => b.id && router.push(`/assessments/${b.id}/edit`))}>
        Duplicate
      </Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => run(call("", "PATCH", { archived: !archived }))}>
        {archived ? "Restore" : "Archive"}
      </Button>
      {!inUse && (
        <Button
          size="sm"
          variant="destructive"
          disabled={busy}
          onClick={() => confirm("Permanently delete this assessment? This cannot be undone.") && run(call("", "DELETE"))}
        >
          Delete
        </Button>
      )}
      {error && <span className="text-xs text-red-300">{error}</span>}
    </div>
  );
}
