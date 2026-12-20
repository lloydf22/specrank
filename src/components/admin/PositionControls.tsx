"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function PositionControls({
  positionId,
  assessmentId,
  status,
  assessments,
  sessionCount,
}: {
  positionId: string;
  assessmentId: string | null;
  status: "OPEN" | "CLOSED";
  assessments: Array<{ id: string; title: string }>;
  sessionCount: number;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);

  async function patch(data: { assessmentId?: string; status?: "OPEN" | "CLOSED" }) {
    setError(null);
    const res = await fetch(`/api/admin/positions/${positionId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) return setError((await res.json()).error ?? "Failed.");
    router.refresh();
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <label className="flex items-center gap-2 text-xs text-muted-foreground">
        Assessment
        <select
          value={assessmentId ?? ""}
          onChange={(e) => patch({ assessmentId: e.target.value })}
          className="rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground"
        >
          {assessments.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
        </select>
      </label>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          if (status === "OPEN" && !confirm(`Closing this position permanently deletes ${sessionCount === 0 ? "all candidate data (none yet)" : `all ${sessionCount} candidate session${sessionCount === 1 ? "" : "s"}`}, including reports and recordings. This cannot be undone. Close it?`)) return;
          patch({ status: status === "OPEN" ? "CLOSED" : "OPEN" });
        }}
      >
        {status === "OPEN" ? "Close position" : "Reopen position"}
      </Button>
      <span className="text-xs text-muted-foreground">Changing the assessment applies to new invites only. Closing deletes all candidate sessions.</span>
      {error && <span className="text-xs text-red-300">{error}</span>}
    </div>
  );
}
