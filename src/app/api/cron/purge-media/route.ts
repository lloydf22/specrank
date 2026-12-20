import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { purgeExpiredMedia } from "@/lib/sessionCleanup";

export const maxDuration = 120;

function authorized(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // fail closed: without a secret this endpoint does nothing
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && timingSafeEqual(given, want);
}

/**
 * Daily retention job (see vercel.json; Vercel sends `Authorization: Bearer $CRON_SECRET`).
 * Deletes proctoring recordings and snapshots of finished sessions older than PROCTOR_MEDIA_RETENTION_DAYS.
 * Unset or 0 disables it. Scores, reports and telemetry are kept.
 */
export async function GET(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  const days = Number(process.env.PROCTOR_MEDIA_RETENTION_DAYS);
  if (!Number.isFinite(days) || days <= 0) return NextResponse.json({ ok: true, disabled: true });
  return NextResponse.json({ ok: true, ...(await purgeExpiredMedia(days)) });
}
