import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { jsonError, loadSessionByToken } from "@/lib/session";
import { INVITE_EXPIRED_MESSAGE, isInviteExpired } from "@/lib/invites";

type Ctx = { params: Promise<{ token: string }> };

/** Pre-flight overview. Moves PENDING -> LOBBY on first open. Starts no clock. */
export async function POST(_req: Request, { params }: Ctx) {
  const { token } = await params;
  const session = await loadSessionByToken(token);
  if (!session) return jsonError("Invalid or unknown link.", 404);
  if (isInviteExpired(session)) return jsonError(INVITE_EXPIRED_MESSAGE, 410);

  let status = session.status;
  if (status === "PENDING") {
    await db.interviewSession.updateMany({ where: { id: session.id, status: "PENDING" }, data: { status: "LOBBY" } });
    status = "LOBBY";
  }
  const a = session.assessment;
  return NextResponse.json({
    status,
    candidateName: session.candidateName,
    title: a.title,
    description: a.description,
    totalTimeLimitMinutes: a.totalTimeLimitMinutes,
    proctoringEnabled: a.proctoringEnabled,
    introMessage: a.introMessage,
    modules: a.modules.map((m) => ({
      index: m.orderIndex,
      title: m.title,
      mode: m.mode,
      timeLimitSec: m.timeLimitSec,
      aiAssistant: m.allowModelChat,
      codeEditable: m.allowCodeEdit,
    })),
  });
}
