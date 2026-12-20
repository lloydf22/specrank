import { db } from "@/lib/db";
import { deleteSessionObjects } from "@/lib/storage";

/**
 * Permanently deletes candidate sessions (turns and telemetry cascade) and their stored proctoring media.
 * Scoped to the tenant: a session counts as the company's if its position or its assessment belongs to it.
 * Media goes first; if that fails the session row is kept so the files can't be orphaned unreachable.
 */
export async function deleteSessions(companyId: string, where: { ids?: string[]; positionId?: string }, trigger: "manual" | "position_closed" = "manual") {
  const sessions = await db.interviewSession.findMany({
    where: {
      ...(where.ids ? { id: { in: where.ids } } : {}),
      ...(where.positionId ? { positionId: where.positionId } : {}),
      OR: [{ position: { companyId } }, { assessment: { orgId: companyId } }],
    },
    select: { id: true },
  });

  let deleted = 0;
  const failed: string[] = [];
  for (const { id } of sessions) {
    try {
      await deleteSessionObjects(id);
      await db.interviewSession.delete({ where: { id } });
      deleted++;
      // Structured line for the platform logs: a lightweight audit trail of permanent deletions (no personal data).
      console.log(JSON.stringify({ audit: "session.deleted", companyId, sessionId: id, trigger, at: new Date().toISOString() }));
    } catch (e) {
      console.error(`[cleanup] could not delete session ${id}:`, e);
      failed.push(id);
    }
  }
  return { deleted, failed };
}

/**
 * Retention: deletes the recordings and snapshots (faces, voices, screens) of finished sessions older than `days`, keeping
 * scores, reports and telemetry. Sessions still awaiting admin review are never purged, so evidence can't expire unseen.
 * Runs a bounded batch per call; the daily cron picks up the rest.
 */
export async function purgeExpiredMedia(days: number, batch = 50) {
  const cutoff = new Date(Date.now() - days * 86_400_000);
  const sessions = await db.interviewSession.findMany({
    where: {
      mediaPurgedAt: null,
      status: { in: ["COMPLETED", "EXPIRED", "FLAGGED_FOR_ABUSE"] },
      OR: [{ completedAt: { lt: cutoff } }, { completedAt: null, createdAt: { lt: cutoff } }],
    },
    select: { id: true, telemetryEvents: { select: { id: true, metadata: true } } },
    take: batch,
  });

  let purged = 0;
  const failed: string[] = [];
  for (const s of sessions) {
    try {
      await deleteSessionObjects(s.id);
      // The report must not point at files that no longer exist.
      for (const e of s.telemetryEvents) {
        const meta = e.metadata as Record<string, unknown> | null;
        if (meta && typeof meta === "object" && "snapshotPath" in meta) {
          const { snapshotPath: _gone, ...rest } = meta;
          await db.telemetryEvent.update({ where: { id: e.id }, data: { metadata: { ...rest, snapshotPurged: true } as object } });
        }
      }
      await db.interviewSession.update({ where: { id: s.id }, data: { baselineSnapshotPath: null, mediaPurgedAt: new Date() } });
      console.log(JSON.stringify({ audit: "session.media_purged", sessionId: s.id, at: new Date().toISOString() }));
      purged++;
    } catch (e) {
      console.error(`[cleanup] could not purge media for ${s.id}:`, e);
      failed.push(s.id);
    }
  }
  return { purged, failed: failed.length };
}
