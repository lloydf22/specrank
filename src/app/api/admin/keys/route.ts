import { NextResponse } from "next/server";
import { z } from "zod";
import type { Company } from "@prisma/client";
import { db } from "@/lib/db";
import { getCurrentCompany, isPlatformOwner } from "@/lib/admin";
import { resolveRoleModel } from "@/lib/ai/models";
import { decryptApiKey, encryptApiKey, lastFour } from "@/lib/crypto/vault";

const FIELD = {
  GOOGLE: "encryptedGoogleKey",
  OPENAI: "encryptedOpenaiKey",
  ANTHROPIC: "encryptedAnthropicKey",
} as const;

function mask(payload: string | null): { hasKey: boolean; last4: string | null } {
  if (!payload) return { hasKey: false, last4: null };
  try {
    return { hasKey: true, last4: lastFour(decryptApiKey(payload)) };
  } catch {
    return { hasKey: true, last4: null };
  }
}

/** Only boolean/masked status ever leaves the server. */
function status(c: Company) {
  const g = mask(c.encryptedGoogleKey);
  const o = mask(c.encryptedOpenaiKey);
  const a = mask(c.encryptedAnthropicKey);
  return {
    hasGoogleKey: g.hasKey,
    googleLast4: g.last4,
    hasOpenaiKey: o.hasKey,
    openaiLast4: o.last4,
    hasAnthropicKey: a.hasKey,
    anthropicLast4: a.last4,
    billingMode: c.billingMode,
    preferredProvider: c.preferredProvider,
    prepaidCredits: c.prepaidCredits,
  };
}

const OWNER_ONLY = NextResponse.json({ error: "Only the platform owner can change keys, billing or models. You can request a model change from Settings." }, { status: 403 });

export async function GET() {
  const company = await getCurrentCompany();
  if (await isPlatformOwner()) return NextResponse.json(status(company));
  // Everyone else gets read-only basics: never key presence or last digits.
  return NextResponse.json({
    prepaidCredits: company.prepaidCredits,
    models: Object.fromEntries((["ORCHESTRATOR", "CODER", "GATEKEEPER"] as const).map((r) => [r, resolveRoleModel(company, r).id])),
  });
}

const PutSchema = z.object({
  provider: z.enum(["GOOGLE", "OPENAI", "ANTHROPIC"]),
  apiKey: z.string().min(8).max(500),
});

export async function PUT(req: Request) {
  if (!(await isPlatformOwner())) return OWNER_ONLY.clone();
  const parsed = PutSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid provider or key." }, { status: 400 });
  const company = await getCurrentCompany();
  const updated = await db.company.update({
    where: { id: company.id },
    data: { [FIELD[parsed.data.provider]]: encryptApiKey(parsed.data.apiKey.trim()) },
  });
  return NextResponse.json(status(updated));
}

const PatchSchema = z.object({
  billingMode: z.enum(["BYOK", "PREPAID_CREDITS", "INVOICED"]).optional(),
  preferredProvider: z.enum(["GOOGLE", "OPENAI", "ANTHROPIC"]).optional(),
});

export async function PATCH(req: Request) {
  if (!(await isPlatformOwner())) return OWNER_ONLY.clone();
  const parsed = PatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid settings." }, { status: 400 });
  const company = await getCurrentCompany();
  return NextResponse.json(status(await db.company.update({ where: { id: company.id }, data: parsed.data })));
}

export async function DELETE(req: Request) {
  if (!(await isPlatformOwner())) return OWNER_ONLY.clone();
  const provider = new URL(req.url).searchParams.get("provider");
  if (provider !== "GOOGLE" && provider !== "OPENAI" && provider !== "ANTHROPIC") {
    return NextResponse.json({ error: "Invalid provider." }, { status: 400 });
  }
  const company = await getCurrentCompany();
  return NextResponse.json(status(await db.company.update({ where: { id: company.id }, data: { [FIELD[provider]]: null } })));
}
