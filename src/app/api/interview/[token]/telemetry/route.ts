import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { jsonError, loadSessionByToken } from "@/lib/session";
import { CLIENT_EVENT_TYPES } from "@/lib/types";

type Ctx = { params: Promise<{ token: string }> };

const MAX_EVENTS_PER_SESSION = 500;

const Schema = z.object({
  eventType: z.enum(CLIENT_EVENT_TYPES),
  severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
  metadata: z
    .object({
      pastedLength: z.number().optional(),
      timeSinceBlurMs: z.number().optional(),
      wpm: z.number().optional(),
      snippet: z.string().max(300).optional(),
      durationMs: z.number().optional(),
      reason: z.string().max(100).optional(),
    })
    .default({}),
});

export async function POST(req: Request, { params }: Ctx) {
  const { token } = await params;
  const session = await loadSessionByToken(token);
  if (!session) return jsonError("Invalid link.", 404);
  if (session.status !== "IN_PROGRESS") return NextResponse.json({ ok: true, ignored: true });

  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonError("Invalid event.", 400);

  const existing = await db.telemetryEvent.count({ where: { sessionId: session.id } });
  if (existing >= MAX_EVENTS_PER_SESSION) return NextResponse.json({ ok: true, ignored: true });

  await db.telemetryEvent.create({ data: { sessionId: session.id, ...parsed.data } });
  return NextResponse.json({ ok: true });
}
