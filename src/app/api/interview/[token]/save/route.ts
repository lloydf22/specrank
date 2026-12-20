import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { auditStage, parseAuditState, parsePrMetadata } from "@/lib/audit";
import { currentModule, jsonError, loadSessionByToken } from "@/lib/session";

type Ctx = { params: Promise<{ token: string }> };

const MAX_CODE_CHARS = 100_000;

/** Autosave for editable modules so a reload or lost connection doesn't lose work. */
export async function POST(req: Request, { params }: Ctx) {
  const { token } = await params;
  const session = await loadSessionByToken(token);
  if (!session) return jsonError("Invalid link.", 404);
  const mod = currentModule(session);
  if (session.status !== "IN_PROGRESS" || !mod?.allowCodeEdit) return NextResponse.json({ ok: true, saved: false });
  // PR_AUDIT code is read-only until the verdict is locked and a patch stage opens.
  if (mod.mode === "PR_AUDIT") {
    const stage = auditStage(parseAuditState(session.auditState), parsePrMetadata(mod.prMetadata));
    if (stage !== 2) return NextResponse.json({ ok: true, saved: false });
  }
  const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
  if (typeof body?.code !== "string" || body.code.length > MAX_CODE_CHARS) return jsonError("Bad request.", 400);
  await db.interviewSession.update({ where: { id: session.id }, data: { latestCode: body.code } });
  return NextResponse.json({ ok: true, saved: true });
}
