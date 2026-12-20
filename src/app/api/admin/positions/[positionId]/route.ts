import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentCompany } from "@/lib/admin";
import { deleteSessions } from "@/lib/sessionCleanup";

const Schema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  assessmentId: z.string().min(1).optional(),
  status: z.enum(["OPEN", "CLOSED"]).optional(),
});

type Ctx = { params: Promise<{ positionId: string }> };

/** Changing assessmentId only affects links created afterwards; existing candidates keep the assessment they were given. */
export async function PATCH(req: Request, { params }: Ctx) {
  const { positionId } = await params;
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid update." }, { status: 400 });

  const company = await getCurrentCompany();
  const position = await db.position.findFirst({ where: { id: positionId, companyId: company.id } });
  if (!position) return NextResponse.json({ error: "Position not found." }, { status: 404 });

  if (parsed.data.assessmentId) {
    const assessment = await db.assessment.findFirst({ where: { id: parsed.data.assessmentId, orgId: company.id, archivedAt: null } });
    if (!assessment) return NextResponse.json({ error: "Assessment not found." }, { status: 404 });
  }
  // Closing a position permanently deletes all of its candidate sessions (data minimisation). If any
  // deletion fails the position stays open so the admin can retry; nothing is half-closed.
  let deletedSessions = 0;
  if (parsed.data.status === "CLOSED" && position.status !== "CLOSED") {
    const { deleted, failed } = await deleteSessions(company.id, { positionId: position.id }, "position_closed");
    if (failed.length) {
      return NextResponse.json({ error: `Could not delete ${failed.length} candidate session(s); the position was not closed. Try again.` }, { status: 502 });
    }
    deletedSessions = deleted;
  }
  await db.position.update({ where: { id: position.id }, data: parsed.data });
  return NextResponse.json({ ok: true, deletedSessions });
}
