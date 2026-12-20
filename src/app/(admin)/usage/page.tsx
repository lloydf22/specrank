import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { isPlatformOwner } from "@/lib/admin";
import { formatUsd, monthRange, usageForMonth } from "@/lib/usage";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { BillableToggle } from "@/components/admin/BillableToggle";

export const dynamic = "force-dynamic";

function shiftMonth(month: string, delta: number) {
  const [y, m] = month.split("-").map(Number);
  return monthRange(new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7)).month;
}

/** Owner only: interviews begun per company per month, for invoicing. Records survive deletion of candidate data. */
export default async function UsagePage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  if (!(await isPlatformOwner())) notFound();
  const { month, start, end } = monthRange((await searchParams).month);
  const [rows, events] = await Promise.all([
    usageForMonth(start, end),
    db.usageEvent.findMany({ where: { at: { gte: start, lt: end } }, orderBy: { at: "desc" }, take: 500 }),
  ]);
  const totalBegun = rows.reduce((s, r) => s + r.begun, 0);
  const totalCents = rows.reduce((s, r) => s + (r.totalCents ?? 0), 0);
  const names = new Map(rows.map((r) => [r.companyId, r.name]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Usage</h1>
          <p className="text-sm text-muted-foreground">An interview counts when a candidate presses Begin. Counts are kept even if the attempt is deleted later. Months are UTC.</p>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <Link className="text-primary hover:underline" href={`/usage?month=${shiftMonth(month, -1)}`}>Previous</Link>
          <span className="font-medium">{month}</span>
          <Link className="text-primary hover:underline" href={`/usage?month=${shiftMonth(month, 1)}`}>Next</Link>
          <a className="rounded-md border border-border px-3 py-1.5 hover:bg-muted" href={`/api/admin/owner/usage/export?month=${month}`}>Download CSV</a>
        </div>
      </div>

      <Card>
        <CardHeader><CardTitle>{totalBegun} interview{totalBegun === 1 ? "" : "s"} begun{totalCents > 0 ? ` · ${formatUsd(totalCents)} at agreed prices` : ""}</CardTitle></CardHeader>
        <CardContent>
          {rows.length === 0 ? <p className="text-sm text-muted-foreground">No interviews begun this month.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[34rem] text-left text-sm">
                <thead className="text-xs text-muted-foreground"><tr><th className="py-2">Company</th><th>Billing</th><th className="text-right">Begun</th><th className="text-right">Billable</th><th className="text-right">Price</th><th className="text-right">Total</th></tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.companyId} className="border-t border-border">
                      <td className="py-2">{r.name} <span className="text-xs text-muted-foreground">{r.companyId}</span></td>
                      <td><Badge>{r.billingMode}</Badge></td>
                      <td className="text-right">{r.begun}</td>
                      <td className="text-right">{r.billable}</td>
                      <td className="text-right">{r.priceCents == null ? <span className="text-muted-foreground">not set</span> : formatUsd(r.priceCents)}</td>
                      <td className="text-right font-medium">{r.totalCents == null ? "-" : formatUsd(r.totalCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-3 text-xs text-muted-foreground">Set a company's billing mode and price on the Companies page. Prepaid and own-key companies are listed here too, so you can see their usage.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Individual interviews{events.length === 500 ? " (latest 500)" : ""}</CardTitle></CardHeader>
        <CardContent>
          {events.length === 0 ? <p className="text-sm text-muted-foreground">None.</p> : (
            <ul className="divide-y divide-border text-sm">
              {events.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>{e.at.toISOString().replace("T", " ").slice(0, 16)} UTC · {names.get(e.companyId) ?? e.companyId} · <span className="font-mono text-xs text-muted-foreground">{e.sessionId.slice(0, 8)}</span>{!e.billable && <> <Badge tone="warn">not billable</Badge></>}</span>
                  <BillableToggle eventId={e.id} billable={e.billable} />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
