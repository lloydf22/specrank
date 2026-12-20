"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/field";
import { HIRING_OPTIONS } from "@/lib/leadSchema";

export function LeadForm() {
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget).entries()) as Record<string, string>;
    // Empty optional fields are omitted so they don't fail validation.
    const body = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== ""));
    setState("sending");
    setError(null);
    const res = await fetch("/api/leads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (res?.ok) return setState("done");
    setState("idle");
    setError((await res?.json().catch(() => null))?.error ?? "Something went wrong. Please try again.");
  }

  if (state === "done") {
    return (
      <div role="status" className="rounded-lg border border-primary/40 bg-primary/10 p-6">
        <div className="font-semibold">Thanks, we have your request.</div>
        <p className="mt-1 text-sm text-muted-foreground">We will reply to the email you gave us to set up a walkthrough. We only use your details to answer this request.</p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3" aria-label="Request a demo">
      <div className="grid items-end gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm">Your name
          <Input name="name" required maxLength={120} autoComplete="name" />
        </label>
        <label className="space-y-1 text-sm">Work email
          <Input name="email" type="email" required maxLength={200} autoComplete="email" />
        </label>
        <label className="space-y-1 text-sm">Company
          <Input name="company" required maxLength={160} autoComplete="organization" />
        </label>
        <label className="space-y-1 text-sm">Your role <span className="text-muted-foreground">(optional)</span>
          <Input name="role" maxLength={120} autoComplete="organization-title" />
        </label>
      </div>
      <label className="block space-y-1 text-sm">How much engineering hiring do you do? <span className="text-muted-foreground">(optional)</span>
        <select name="hiring" defaultValue="" className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary">
          <option value="">Choose one</option>
          {HIRING_OPTIONS.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </label>
      <label className="block space-y-1 text-sm">Anything we should know? <span className="text-muted-foreground">(optional)</span>
        <Textarea name="message" rows={3} maxLength={2000} />
      </label>
      {/* Honeypot: invisible to people and skipped by keyboard and screen readers; bots fill it. */}
      <div aria-hidden="true" className="absolute left-[-9999px] h-0 w-0 overflow-hidden">
        <label>Website<input name="website" tabIndex={-1} autoComplete="off" /></label>
      </div>
      {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
      <Button type="submit" disabled={state === "sending"} className="w-full sm:w-auto">{state === "sending" ? "Sending..." : "Request a demo"}</Button>
    </form>
  );
}
