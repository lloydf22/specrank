"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";

function invitationText(name: string, link: string, position: string, expiresAt: string | null) {
  return `Hi ${name},

Thanks for applying for the ${position} role. As the next step, we'd like you to complete a SpecRank technical assessment.

SpecRank evaluates how you direct and audit an AI coding assistant: writing precise specifications and diagnosing failures. It is not a syntax test.

- No account is needed; just open your personal link:
  ${link}
- The timer starts when you open the link, and the link works for a single session.${expiresAt ? `
- Please start before ${new Date(expiresAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" })}, when the link expires.` : ""}
- Please complete it in one sitting, in a single browser tab.

Good luck!
The SpecRank team`;
}

export function InviteCandidateForm({ positionId, positionTitle, disabled }: { positionId: string; positionTitle: string; disabled?: boolean }) {
  const router = useRouter();
  const [candidateName, setName] = useState("");
  const [candidateEmail, setEmail] = useState("");
  const [validDays, setValidDays] = useState("14");
  const [invite, setInvite] = useState<{ name: string; link: string; expiresAt: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/admin/sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ positionId, candidateName, candidateEmail, validDays: validDays === "never" ? null : Number(validDays) }),
    });
    const body = await res.json();
    setBusy(false);
    if (!res.ok) return setError(body.error ?? "Failed.");
    setInvite({ name: candidateName, link: body.link, expiresAt: body.expiresAt ?? null });
    setName("");
    setEmail("");
    router.refresh();
  }

  return (
    <form onSubmit={create} className="space-y-3">
      <div className="grid gap-3 md:grid-cols-3">
        <Input required placeholder="Candidate name" value={candidateName} onChange={(e) => setName(e.target.value)} />
        <Input required type="email" placeholder="Candidate email" value={candidateEmail} onChange={(e) => setEmail(e.target.value)} />
        <Button type="submit" disabled={busy || disabled}>Generate link</Button>
      </div>
      <label className="flex max-w-xs items-center gap-2 text-xs text-muted-foreground">Link valid for
        <select value={validDays} onChange={(e) => setValidDays(e.target.value)} className="rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground">
          <option value="7">7 days</option>
          <option value="14">14 days</option>
          <option value="30">30 days</option>
          <option value="90">90 days</option>
          <option value="never">No expiry</option>
        </select>
      </label>
      {disabled && <p className="text-sm text-muted-foreground">This position is closed; reopen it to invite candidates.</p>}
      {error && <p className="text-sm text-red-300">{error}</p>}
      {invite && (
        <div className="space-y-2">
          <p className="break-all rounded bg-muted px-3 py-2 font-mono text-xs">{invite.link}</p>
          <textarea
            readOnly
            rows={11}
            className="w-full rounded-md border border-border bg-background p-3 text-xs"
            value={invitationText(invite.name, invite.link, positionTitle, invite.expiresAt)}
            onFocus={(e) => e.currentTarget.select()}
          />
        </div>
      )}
    </form>
  );
}
