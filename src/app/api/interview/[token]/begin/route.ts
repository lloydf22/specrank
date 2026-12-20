import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { assertPrepaidAvailable } from "@/lib/ai/providers";
import { candidateView, jsonError, loadSessionByToken } from "@/lib/session";
import { putObject } from "@/lib/storage";
import { moduleInitialCode } from "@/lib/audit";
import { snapshotLooksBlack } from "@/lib/proctor/snapshot";
import { DEVICE_MESSAGE, requestIsMobile } from "@/lib/device";
import { INVITE_EXPIRED_MESSAGE, isInviteExpired } from "@/lib/invites";

type Ctx = { params: Promise<{ token: string }> };

const MAX_SNAPSHOT_BYTES = 400 * 1024;

/**
 * "Begin Assessment": LOBBY/PENDING -> IN_PROGRESS, starts the overall and module clocks, deducts a prepaid
 * credit, and stores the baseline webcam snapshot. Idempotent for IN_PROGRESS sessions (used to resume
 * after a reload, when the candidate must re-grant camera/screen access).
 */
export async function POST(req: Request, { params }: Ctx) {
  const { token } = await params;
  const session = await loadSessionByToken(token);
  if (!session) return jsonError("Invalid or unknown link.", 404);
  const body = (await req.json().catch(() => null)) as { snapshot?: unknown; consent?: unknown } | null;

  if (session.status === "IN_PROGRESS") return NextResponse.json(await candidateView(session));
  if (session.status !== "PENDING" && session.status !== "LOBBY") return jsonError("This assessment is no longer available.", 403);
  if (isInviteExpired(session)) return jsonError(INVITE_EXPIRED_MESSAGE, 410);
  // A company that has not been approved cannot start exams (they spend sandbox time and storage).
  if (!session.assessment.company.approved) return jsonError("This assessment is not available yet.", 403);

  // Phones and tablets never start the clock, even if the client-side notice was bypassed.
  if (requestIsMobile(req.headers)) return jsonError(DEVICE_MESSAGE.mobile, 400);

  if (body?.consent !== true) return jsonError("Please tick the consent box in the lobby before you begin.", 400);

  // A recorded exam must start with a real camera picture: refuse a missing or black baseline before anything is billed or started.
  if (session.assessment.proctoringEnabled) {
    const bytes = typeof body?.snapshot === "string" ? Buffer.from(body.snapshot.replace(/^data:image\/jpeg;base64,/, ""), "base64") : null;
    if (!bytes || bytes.length === 0 || bytes.length > MAX_SNAPSHOT_BYTES) return jsonError("We need a camera picture to start. Complete the camera check and try again.", 400);
    if (snapshotLooksBlack(bytes)) return jsonError("Your camera picture is black. Check your camera and try again.", 400);
  }

  const first = session.assessment.modules[0];
  if (!first) return jsonError("This assessment has no modules.", 500);

  const company = session.assessment.company;
  try {
    assertPrepaidAvailable(company);
  } catch (e) {
    return jsonError((e as Error).message, 402);
  }

  const now = new Date();
  const outcome = await db
    .$transaction(async (tx) => {
      const res = await tx.interviewSession.updateMany({
        where: { id: session.id, status: { in: ["PENDING", "LOBBY"] } },
        data: {
          status: "IN_PROGRESS",
          startedAt: now,
          expiresAt: new Date(now.getTime() + session.assessment.totalTimeLimitMinutes * 60_000),
          currentModuleIndex: 0,
          moduleStartedAt: now,
          latestCode: moduleInitialCode(first),
          consentAt: now,
        },
      });
      // Billing record: one row per begun interview, kept even if the attempt is deleted later (see UsageEvent).
      if (res.count === 1) await tx.usageEvent.create({ data: { companyId: company.id, sessionId: session.id, at: now } });
      if (res.count === 1 && company.billingMode === "PREPAID_CREDITS") {
        const dec = await tx.company.updateMany({
          where: { id: company.id, prepaidCredits: { gt: 0 } },
          data: { prepaidCredits: { decrement: 1 } },
        });
        if (dec.count === 0) throw new Error("NO_CREDITS");
      }
      return res.count;
    })
    .catch((e: Error) => (e.message === "NO_CREDITS" ? "NO_CREDITS" : Promise.reject(e)));
  if (outcome === "NO_CREDITS") return jsonError("No prepaid interview credits remaining.", 402);

  // Baseline snapshot (best effort: never blocks the start).
  if (typeof body?.snapshot === "string") {
    const bytes = Buffer.from(body.snapshot.replace(/^data:image\/jpeg;base64,/, ""), "base64");
    if (bytes.length > 0 && bytes.length <= MAX_SNAPSHOT_BYTES) {
      const path = `${session.id}/baseline.jpg`;
      if (await putObject(path, bytes, "image/jpeg").catch(() => false)) {
        await db.interviewSession.update({ where: { id: session.id }, data: { baselineSnapshotPath: path } });
      }
    }
  }
  return NextResponse.json(await candidateView((await loadSessionByToken(token))!));
}
