import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { isPlatformOwner } from "@/lib/admin";

const Schema = z.object({ billable: z.boolean(), note: z.string().trim().max(300).nullable().optional() });

/** Owner only: mark a begun interview billable or not (for example after a technical failure). */
export async function PATCH(req: Request, { params }: { params: Promise<{ eventId: string }> }) {
  if (!(await isPlatformOwner())) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid update." }, { status: 400 });
  const { eventId } = await params;
  const found = await db.usageEvent.findUnique({ where: { id: eventId } });
  if (!found) return NextResponse.json({ error: "Not found." }, { status: 404 });
  await db.usageEvent.update({ where: { id: eventId }, data: { billable: parsed.data.billable, note: parsed.data.note ?? null } });
  console.log(JSON.stringify({ audit: "usage.billable_changed", eventId, billable: parsed.data.billable, at: new Date().toISOString() }));
  return NextResponse.json({ ok: true });
}
