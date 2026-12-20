import { createHash } from "crypto";
import { db } from "@/lib/db";

/** Every limit window must be shorter than this: older rows are deleted as housekeeping. */
const KEEP_MS = 24 * 60 * 60 * 1000;

/** Short, stable, non-reversible id for a visitor address, so raw IPs are never stored. */
export const hashKey = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 32);

/**
 * Sliding-window limit shared by every server instance: at most `max` allowed calls per `key` in the last `windowMs`.
 * Returns true if this call is allowed (and records it), false if the limit is reached. A per-key advisory lock inside
 * the transaction serialises concurrent callers, so simultaneous requests cannot both slip past the limit.
 */
export async function rateLimit(key: string, max: number, windowMs: number, now: Date = new Date()): Promise<boolean> {
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`;
      const used = await tx.rateHit.count({ where: { key, at: { gt: new Date(now.getTime() - windowMs) } } });
      if (used >= max) return false;
      await tx.rateHit.create({ data: { key, at: now } });
      // Housekeeping (index on `at`): drop expired rows of every key so the table stays small.
      await tx.rateHit.deleteMany({ where: { at: { lt: new Date(now.getTime() - KEEP_MS) } } });
      return true;
    },
    { timeout: 10_000 },
  );
}
