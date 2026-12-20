"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";

export function CreatePositionForm({ assessments }: { assessments: Array<{ id: string; title: string }> }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assessmentId, setAssessmentId] = useState(assessments[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/admin/positions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, description, assessmentId }),
    });
    const body = await res.json();
    setBusy(false);
    if (!res.ok) return setError(body.error ?? "Failed.");
    router.push(`/positions/${body.id}`);
  }

  return (
    <form onSubmit={create} className="space-y-3">
      <div className="grid gap-3 md:grid-cols-3">
        <Input required placeholder="Position title (e.g. Senior Backend Engineer)" value={title} onChange={(e) => setTitle(e.target.value)} />
        <select value={assessmentId} onChange={(e) => setAssessmentId(e.target.value)} className="w-full min-w-0 rounded-md border border-border bg-background px-3 py-2 text-sm" aria-label="Assessment">
          {assessments.map((t) => <option key={t.id} value={t.id}>Assessment: {t.title}</option>)}
        </select>
        <Button type="submit" disabled={busy || !assessmentId}>Create position</Button>
      </div>
      <Input placeholder="Description (optional)" value={description} onChange={(e) => setDescription(e.target.value)} />
      {error && <p className="text-sm text-red-300">{error}</p>}
    </form>
  );
}
