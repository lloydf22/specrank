import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { isDebugUser } from "@/lib/admin";

const Schema = z.object({ handled: z.boolean() });

export async function PATCH(req: Request, { params }: { params: Promise<{ leadId: string }> }) {
  if (!(await isDebugUser())) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid update." }, { status: 400 });
  const { leadId } = await params;
  const res = await db.lead.updateMany({ where: { id: leadId }, data: { handledAt: parsed.data.handled ? new Date() : null } });
  return res.count ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Not found." }, { status: 404 });
}
