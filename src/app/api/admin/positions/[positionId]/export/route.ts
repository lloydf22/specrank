import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentCompany } from "@/lib/admin";
import { toCandidateRow } from "@/lib/candidates";
import { toCsv } from "@/lib/csv";

type Ctx = { params: Promise<{ positionId: string }> };

/** Ranked candidate results for one position as CSV (rank is among scored candidates, highest fit first). */
export async function GET(_req: Request, { params }: Ctx) {
  const { positionId } = await params;
  const company = await getCurrentCompany();
  const position = await db.position.findFirst({
    where: { id: positionId, companyId: company.id },
    include: { sessions: { orderBy: { createdAt: "desc" }, include: { telemetryEvents: { select: { eventType: true, severity: true, metadata: true } } } } },
  });
  if (!position) return NextResponse.json({ error: "Position not found." }, { status: 404 });

  const rows = position.sessions.map(toCandidateRow);
  const rank = new Map(
    rows.filter((r) => r.fit !== null).sort((a, b) => b.fit! - a.fit!).map((r, i) => [r.id, i + 1]),
  );
  const csv = toCsv(
    ["Rank", "Name", "Email", "Status", "Fit", "Tests", "Supervision", "Integrity", "Risk flags", "AI turns", "Invited", "Completed"],
    rows
      .sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9))
      .map((r) => [
        rank.get(r.id) ?? "", r.name, r.email, r.status, r.fit ?? "", r.testScore ?? "", r.supervisionScore ?? "",
        r.integrity.level, r.auditFlags.join(" "), r.turnsUsed, r.createdAt, r.completedAt ?? "",
      ]),
  );
  const safeName = position.title.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "position";
  return new NextResponse(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${safeName}-results.csv"` },
  });
}
