import { db } from "@/lib/db";

/** "2026-11" -> [start, end) in UTC. Anything unparsable falls back to the current month. */
export function monthRange(month: string | undefined | null, now = new Date()): { month: string; start: Date; end: Date } {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month ?? "");
  const y = m ? Number(m[1]) : now.getUTCFullYear();
  const mo = m ? Number(m[2]) - 1 : now.getUTCMonth();
  return { month: `${y}-${String(mo + 1).padStart(2, "0")}`, start: new Date(Date.UTC(y, mo, 1)), end: new Date(Date.UTC(y, mo + 1, 1)) };
}

export function invoiceTotalCents(billable: number, priceCents: number | null): number | null {
  return priceCents == null ? null : billable * priceCents;
}

export function formatUsd(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export interface UsageRow {
  companyId: string;
  name: string;
  billingMode: string;
  priceCents: number | null;
  begun: number;
  billable: number;
  totalCents: number | null;
}

/** Interviews begun per company in a month (every company that has any, plus invoiced ones with none). */
export async function usageForMonth(start: Date, end: Date): Promise<UsageRow[]> {
  const [grouped, companies] = await Promise.all([
    db.usageEvent.groupBy({ by: ["companyId", "billable"], where: { at: { gte: start, lt: end } }, _count: { _all: true } }),
    db.company.findMany({ select: { id: true, name: true, billingMode: true, pricePerInterviewCents: true }, orderBy: { createdAt: "asc" } }),
  ]);
  const counts = new Map<string, { begun: number; billable: number }>();
  for (const g of grouped) {
    const c = counts.get(g.companyId) ?? { begun: 0, billable: 0 };
    c.begun += g._count._all;
    if (g.billable) c.billable += g._count._all;
    counts.set(g.companyId, c);
  }
  return companies
    .filter((c) => counts.has(c.id) || c.billingMode === "INVOICED")
    .map((c) => {
      const n = counts.get(c.id) ?? { begun: 0, billable: 0 };
      return { companyId: c.id, name: c.name, billingMode: c.billingMode, priceCents: c.pricePerInterviewCents, ...n, totalCents: invoiceTotalCents(n.billable, c.pricePerInterviewCents) };
    });
}
