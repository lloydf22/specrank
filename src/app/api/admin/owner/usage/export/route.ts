import { NextResponse } from "next/server";
import { isPlatformOwner } from "@/lib/admin";
import { toCsv } from "@/lib/csv";
import { monthRange, usageForMonth } from "@/lib/usage";

/** Owner only: one CSV row per company for a month (?month=YYYY-MM), for invoicing. */
export async function GET(req: Request) {
  if (!(await isPlatformOwner())) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { month, start, end } = monthRange(new URL(req.url).searchParams.get("month"));
  const rows = await usageForMonth(start, end);
  const csv = toCsv(
    ["Month", "Company", "Company ID", "Billing mode", "Interviews begun", "Billable", "Price per interview (USD)", "Total (USD)"],
    rows.map((r) => [month, r.name, r.companyId, r.billingMode, r.begun, r.billable, r.priceCents == null ? "" : (r.priceCents / 100).toFixed(2), r.totalCents == null ? "" : (r.totalCents / 100).toFixed(2)]),
  );
  return new NextResponse(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="specrank-usage-${month}.csv"`, "Cache-Control": "no-store" } });
}
