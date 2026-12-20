import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentCompany } from "@/lib/admin";
import { deleteSessions } from "@/lib/sessionCleanup";

type Ctx = { params: Promise<{ sessionId: string }> };

/** Admin review action: clear a proctoring review flag and mark the session COMPLETED. */
export async function PATCH(req: Request, { params }: Ctx) {
  const { sessionId } = await params;
  const body = (await req.json().catch(() => null)) as { action?: string } | null;
  if (body?.action !== "clear_review") return NextResponse.json({ error: "Unknown action." }, { status: 400 });

  const company = await getCurrentCompany();
  const res = await db.interviewSession.updateMany({
    where: { id: sessionId, status: "REVIEW", assessment: { orgId: company.id } },
    data: { status: "COMPLETED", needsReview: false },
  });
  if (res.count === 0) return NextResponse.json({ error: "Session is not awaiting review." }, { status: 404 });
  return NextResponse.json({ ok: true });
}

/** Permanently deletes one candidate attempt, its telemetry, turns and stored recordings. */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { sessionId } = await params;
  const company = await getCurrentCompany();
  const { deleted, failed } = await deleteSessions(company.id, { ids: [sessionId] });
  if (failed.length) return NextResponse.json({ error: "Could not remove the stored recordings; nothing was deleted. Try again." }, { status: 502 });
  if (deleted === 0) return NextResponse.json({ error: "Session not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
