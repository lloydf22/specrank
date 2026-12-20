"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function BillableToggle({ eventId, billable }: { eventId: string; billable: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function flip() {
    setBusy(true);
    await fetch(`/api/admin/owner/usage/${eventId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ billable: !billable }) });
    setBusy(false);
    router.refresh();
  }
  return <Button size="sm" variant="outline" disabled={busy} onClick={flip}>{billable ? "Mark not billable" : "Mark billable"}</Button>;
}
