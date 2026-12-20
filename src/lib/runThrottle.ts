import { db } from "@/lib/db";

/**
 * Per-session limit on sandbox runs (they cost real money), kept in the database so it holds no matter which serverless
 * instance handles a request. One UPDATE claims the slot atomically: it only succeeds if the last run was long enough ago,
 * so concurrent requests cannot both win. Returns true if the caller may run now.
 */
export async function claimRunSlot(sessionId: string, minIntervalMs: number, now: Date = new Date()): Promise<boolean> {
  const claimed = await db.interviewSession.updateMany({
    where: { id: sessionId, OR: [{ lastRunAt: null }, { lastRunAt: { lt: new Date(now.getTime() - minIntervalMs) } }] },
    data: { lastRunAt: now },
  });
  return claimed.count === 1;
}
