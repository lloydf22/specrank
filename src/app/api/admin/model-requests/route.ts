import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@clerk/nextjs/server";
import { db } from "@/lib/db";
import { getCurrentCompany } from "@/lib/admin";

const Schema = z.object({
  provider: z.enum(["GOOGLE", "OPENAI", "ANTHROPIC"]),
  note: z.string().trim().max(1000).optional(),
});

/** Any company admin can ask for a different generation model. Only the platform owner can grant it. */
export async function POST(req: Request) {
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Choose a provider." }, { status: 400 });
  const company = await getCurrentCompany();
  const { userId } = await auth();

  if (await db.modelRequest.findFirst({ where: { companyId: company.id, status: "PENDING" } })) {
    return NextResponse.json({ error: "You already have a pending request. We will review it soon." }, { status: 409 });
  }
  await db.modelRequest.create({
    data: { companyId: company.id, provider: parsed.data.provider, note: parsed.data.note || null, requestedBy: userId ?? "unknown" },
  });
  return NextResponse.json({ ok: true }, { status: 201 });
}
