import { NextResponse } from "next/server";
import { submitCurrentModule } from "@/lib/finalize";
import { candidateView, expireIfNeeded, jsonError, loadSessionByToken } from "@/lib/session";

type Ctx = { params: Promise<{ token: string }> };

/** Returns the candidate's current state. Never starts the clock; that is `/begin` after the lobby. */
export async function POST(_req: Request, { params }: Ctx) {
  const { token } = await params;
  let session = await loadSessionByToken(token);
  if (!session) return jsonError("Invalid or unknown link.", 404);

  if (await expireIfNeeded(session)) session = (await loadSessionByToken(token))!;
  // An expired in-progress session (e.g. browser closed) is scored from whatever was done.
  if (session.status === "EXPIRED" && session.completedAt === null) {
    await submitCurrentModule(session);
    session = (await loadSessionByToken(token))!;
  }

  if (session.status === "PENDING" || session.status === "LOBBY") {
    return NextResponse.json({ status: session.status, needsLobby: true });
  }
  return NextResponse.json(await candidateView(session));
}
