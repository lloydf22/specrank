import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { isPlatformOwner } from "@/lib/admin";
import { ModelIdSchema } from "@/lib/ai/models";
import { missingKeyFor } from "@/lib/ai/providers";

const Schema = z.object({
  preferredProvider: z.enum(["GOOGLE", "OPENAI", "ANTHROPIC"]).optional(),
  billingMode: z.enum(["BYOK", "PREPAID_CREDITS", "INVOICED"]).optional(),
  /** null clears the override (back to the provider default). */
  coderModel: ModelIdSchema.nullable().optional(),
  orchestratorModel: ModelIdSchema.nullable().optional(),
  gatekeeperModel: ModelIdSchema.nullable().optional(),
  addCredits: z.number().int().min(-10_000).max(10_000).optional(),
  /** Agreed price per begun interview, in US cents (null clears it). */
  pricePerInterviewCents: z.number().int().min(0).max(1_000_000).nullable().optional(),
  /** Approve (or revoke) a company that signed up by itself. */
  approved: z.boolean().optional(),
});

/** Platform owner only: which provider and models a company runs on, its billing mode, and credit top-ups. */
export async function PATCH(req: Request, { params }: { params: Promise<{ companyId: string }> }) {
  if (!(await isPlatformOwner())) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid update." }, { status: 400 });
  const { companyId } = await params;
  const company = await db.company.findUnique({ where: { id: companyId } });
  if (!company) return NextResponse.json({ error: "Company not found." }, { status: 404 });

  const { addCredits, ...settings } = parsed.data;
  // Refuse a configuration that would break that company's exams (a provider with no key behind it).
  const touchesModels = ["preferredProvider", "billingMode", "coderModel", "orchestratorModel", "gatekeeperModel"].some((k) => k in settings);
  if (touchesModels) {
    const problem = missingKeyFor({ ...company, ...settings });
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  }

  const updated = await db.company.update({
    where: { id: company.id },
    data: { ...settings, ...(addCredits ? { prepaidCredits: Math.max(0, company.prepaidCredits + addCredits) } : {}) },
  });
  console.log(JSON.stringify({ audit: "company.settings_changed", companyId, changes: Object.keys(parsed.data), at: new Date().toISOString() }));
  return NextResponse.json({ ok: true, prepaidCredits: updated.prepaidCredits });
}
