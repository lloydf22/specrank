import * as React from "react";
import { cn } from "@/lib/utils";

/** Page title row used by every admin page: title, optional description and actions on the right. */
export function PageHeader({ title, description, back, children }: { title: React.ReactNode; description?: React.ReactNode; back?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="space-y-1">
      {back && <div className="text-xs text-muted-foreground">{back}</div>}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
        </div>
        {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
      </div>
    </div>
  );
}

export function StatTile({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: string; tone?: "warn" | "success" }) {
  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={cn("mt-1 text-3xl font-semibold tracking-tight", tone === "warn" && "text-amber-300", tone === "success" && "text-emerald-300")}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

/** Colour band for a 0-100 score. Purely visual: scores are not calibrated hire/no-hire thresholds. */
export function scoreClasses(score: number | null): string {
  if (score === null) return "bg-muted text-muted-foreground";
  if (score >= 80) return "bg-emerald-500/15 text-emerald-300";
  if (score >= 60) return "bg-amber-500/15 text-amber-300";
  return "bg-red-500/15 text-red-300";
}

export function ScorePill({ score, large }: { score: number | null; large?: boolean }) {
  return (
    <span className={cn("inline-flex min-w-[2.5rem] items-center justify-center rounded-md font-semibold tabular-nums", large ? "px-3 py-1 text-2xl" : "px-2 py-0.5 text-sm", scoreClasses(score))}>
      {score === null ? "—" : Math.round(score)}
    </span>
  );
}

/** Seconds since the start as m:ss (or h:mm:ss). */
export function clock(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = String(m).padStart(h > 0 ? 2 : 1, "0");
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

export function EmptyState({ title, body, children }: { title: string; body?: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-border p-8 text-center">
      <div className="font-medium">{title}</div>
      {body && <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{body}</p>}
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}
