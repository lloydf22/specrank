"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/field";
import { ScorePill } from "@/components/admin/ui";
import { DeleteSessionButton } from "@/components/admin/DeleteSessionButton";
import type { CandidateRow } from "@/lib/candidates";

type SortKey = "fit_desc" | "fit_asc" | "newest" | "oldest" | "name" | "cleanest";
type IntegrityFilter = "all" | "hide_flagged" | "clean_only" | "flagged_only";
type StatusFilter = "all" | "REVIEW" | "LOBBY" | "COMPLETED" | "IN_PROGRESS" | "PENDING" | "EXPIRED" | "FLAGGED_FOR_ABUSE";

const statusTone = { COMPLETED: "success", REVIEW: "warn", IN_PROGRESS: "warn", LOBBY: "default", FLAGGED_FOR_ABUSE: "danger", EXPIRED: "danger", PENDING: "default" } as const;
const integrityRank = { clean: 0, review: 1, flagged: 2 } as const;
const select = "w-full min-w-0 rounded-md border border-border bg-background px-3 py-2 text-sm";

/** For an unused invitation: when it stops working, and a button to copy the link again (it is only shown once at creation). */
function InviteLink({ token, expiresAt }: { token: string; expiresAt: string | null }) {
  const [copied, setCopied] = useState(false);
  const days = expiresAt ? Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86_400_000) : null;
  return (
    <div className="mt-1 space-y-1 text-xs text-muted-foreground">
      <div>{days === null ? "Link never expires" : days < 0 ? "Link expired" : days === 0 ? "Link expires today" : `Link expires in ${days} day${days === 1 ? "" : "s"}`}</div>
      <button
        type="button"
        className="text-primary hover:underline"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(`${window.location.origin}/screen/${token}`);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            /* clipboard unavailable: ignore */
          }
        }}
      >
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}

export function CandidateTable({ rows, emptyText = "No candidates yet." }: { rows: CandidateRow[]; emptyText?: string }) {
  const [sort, setSort] = useState<SortKey>("fit_desc");
  const [integrity, setIntegrity] = useState<IntegrityFilter>("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [minFit, setMinFit] = useState("");
  const [query, setQuery] = useState("");

  // Rank is among everyone scored for this position, independent of the current filters.
  const rankById = useMemo(() => {
    const scored = rows.filter((r) => r.fit !== null).sort((a, b) => b.fit! - a.fit!);
    return new Map(scored.map((r, i) => [r.id, i + 1]));
  }, [rows]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    const min = minFit === "" ? null : Number(minFit);
    const filtered = rows.filter((r) => {
      if (q && !r.name.toLowerCase().includes(q) && !r.email.toLowerCase().includes(q)) return false;
      if (status !== "all" && r.status !== status) return false;
      if (integrity === "hide_flagged" && r.integrity.level === "flagged") return false;
      if (integrity === "clean_only" && r.integrity.level !== "clean") return false;
      if (integrity === "flagged_only" && r.integrity.level !== "flagged") return false;
      if (min !== null && !Number.isNaN(min) && (r.fit === null || r.fit < min)) return false;
      return true;
    });
    // Unscored candidates always sink below scored ones when sorting by fit.
    const byFit = (dir: 1 | -1) => (a: CandidateRow, b: CandidateRow) =>
      a.fit === null && b.fit === null ? 0 : a.fit === null ? 1 : b.fit === null ? -1 : (a.fit - b.fit) * dir;
    const sorters: Record<SortKey, (a: CandidateRow, b: CandidateRow) => number> = {
      fit_desc: byFit(-1),
      fit_asc: byFit(1),
      newest: (a, b) => b.createdAt.localeCompare(a.createdAt),
      oldest: (a, b) => a.createdAt.localeCompare(b.createdAt),
      name: (a, b) => a.name.localeCompare(b.name),
      cleanest: (a, b) => integrityRank[a.integrity.level] - integrityRank[b.integrity.level] || byFit(-1)(a, b),
    };
    return [...filtered].sort(sorters[sort]);
  }, [rows, sort, integrity, status, minFit, query]);

  const hidden = rows.length - visible.length;

  return (
    <div>
      <div className="grid gap-3 border-b border-border p-4 md:grid-cols-5">
        <Input placeholder="Search name or email" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select className={select} value={sort} onChange={(e) => setSort(e.target.value as SortKey)} aria-label="Sort">
          <option value="fit_desc">Sort: highest fit</option>
          <option value="fit_asc">Sort: lowest fit</option>
          <option value="cleanest">Sort: cleanest integrity</option>
          <option value="newest">Sort: newest invite</option>
          <option value="oldest">Sort: oldest invite</option>
          <option value="name">Sort: name A–Z</option>
        </select>
        <select className={select} value={integrity} onChange={(e) => setIntegrity(e.target.value as IntegrityFilter)} aria-label="Integrity filter">
          <option value="all">Integrity: show all</option>
          <option value="hide_flagged">Hide flagged (likely cheating)</option>
          <option value="clean_only">Clean only</option>
          <option value="flagged_only">Flagged only</option>
        </select>
        <select className={select} value={status} onChange={(e) => setStatus(e.target.value as StatusFilter)} aria-label="Status filter">
          <option value="all">Status: all</option>
          <option value="COMPLETED">Completed</option>
          <option value="REVIEW">Needs review</option>
          <option value="LOBBY">In lobby</option>
          <option value="IN_PROGRESS">In progress</option>
          <option value="PENDING">Not started</option>
          <option value="EXPIRED">Expired</option>
          <option value="FLAGGED_FOR_ABUSE">Terminated</option>
        </select>
        <Input type="number" min={0} max={100} placeholder="Min fit score" value={minFit} onChange={(e) => setMinFit(e.target.value)} />
      </div>
      <p className="px-4 pt-2 text-xs text-muted-foreground">
        Showing {visible.length} of {rows.length}{hidden > 0 ? ` (${hidden} hidden by filters)` : ""}. Fit = final score after integrity deductions.
      </p>

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              {["Rank", "Candidate", "Status", "Fit", "Tests / Supervision", "Turns", "Integrity", ""].map((h) => (
                <th key={h} className="px-4 py-2 font-medium">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((r) => (
              <tr key={r.id} className="border-t border-border transition-colors hover:bg-muted/30">
                <td className="px-4 py-2 text-muted-foreground">{rankById.get(r.id) ? `#${rankById.get(r.id)}` : "—"}</td>
                <td className="px-4 py-2">
                  {r.name}
                  <div className="text-xs text-muted-foreground">{r.email}</div>
                  {r.auditFlags.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {r.auditFlags.includes("RUBBER_STAMP") && <Badge tone="danger">Rubber-stamped flawed PR</Badge>}
                      {r.auditFlags.includes("FALSE_POSITIVE") && <Badge tone="warn">Ghost chasing</Badge>}
                      {r.auditFlags.includes("AI_GULLIBLE") && <Badge tone="warn">AI-gullible</Badge>}
                    </div>
                  )}
                </td>
                <td className="px-4 py-2">
                  <Badge tone={statusTone[r.status]}>{r.status.replace(/_/g, " ")}</Badge>
                  {r.inviteToken && <InviteLink token={r.inviteToken} expiresAt={r.inviteExpiresAt} />}
                </td>
                <td className="px-4 py-2"><ScorePill score={r.fit} /></td>
                <td className="px-4 py-2 text-xs text-muted-foreground">
                  {r.testScore !== null ? Math.round(r.testScore) : "—"} / {r.supervisionScore !== null ? Math.round(r.supervisionScore) : "—"}
                </td>
                <td className="px-4 py-2">{r.turnsUsed}</td>
                <td className="px-4 py-2"><IntegrityBadge i={r.integrity} /></td>
                <td className="px-4 py-2">
                  <span className="inline-flex items-center gap-3">
                    {r.status === "PENDING" || r.status === "LOBBY"
                      ? <span className="text-xs text-muted-foreground">Not started</span>
                      : <Link className="font-medium text-primary hover:underline" href={`/reports/${r.id}`}>Report</Link>}
                    <DeleteSessionButton sessionId={r.id} candidateName={r.name} />
                  </span>
                </td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr><td colSpan={8} className="px-4 py-6 text-center text-muted-foreground">{rows.length === 0 ? emptyText : "No candidates match these filters."}</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function IntegrityBadge({ i }: { i: CandidateRow["integrity"] }) {
  if (i.level === "clean") return <span className="text-muted-foreground">Clean</span>;
  const detail = [i.high ? `${i.high} high` : "", i.medium ? `${i.medium} medium` : "", i.strikes ? `${i.strikes} strike${i.strikes > 1 ? "s" : ""}` : "", i.canary ? "canary" : ""]
    .filter(Boolean)
    .join(" · ");
  return (
    <div>
      <Badge tone={i.level === "flagged" ? "danger" : "warn"}>{i.level === "flagged" ? "Flagged" : "Review"}</Badge>
      {detail && <div className="mt-0.5 text-xs text-muted-foreground">{detail}</div>}
    </div>
  );
}
