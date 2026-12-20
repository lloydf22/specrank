import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { LeadSchema } from "@/lib/leadSchema";
import { notifyOwner } from "@/lib/notify";
import { hashKey, rateLimit } from "@/lib/rateLimit";

// Public endpoint, so keep it cheap to abuse-proof: honeypot + a per-visitor limit shared by every server instance
// (only a hash of the address is stored). Every request counts, valid or not, so bad input cannot dodge the limit.
const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_WINDOW = 5;

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  if (!(await rateLimit(`lead:${hashKey(ip)}`, MAX_PER_WINDOW, WINDOW_MS))) return NextResponse.json({ error: "Too many requests. Please try again later." }, { status: 429 });

  const parsed = LeadSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please check your name, work email and company." }, { status: 400 });

  const { website, ...lead } = parsed.data;
  if (website) return NextResponse.json({ ok: true }); // bot: look successful, store nothing

  await db.lead.create({
    data: { ...lead, role: lead.role || null, hiring: lead.hiring ?? null, message: lead.message || null },
  });
  await notifyOwner(
    `New SpecRank demo request: ${lead.company}`,
    `${lead.name} <${lead.email}>\nCompany: ${lead.company}\nRole: ${lead.role || "-"}\nHiring: ${lead.hiring ?? "-"}\n\n${lead.message || ""}\n\nAll requests: /leads`,
  );
  return NextResponse.json({ ok: true }, { status: 201 });
}
