import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentCompany } from "@/lib/admin";
import { appBaseUrl } from "@/lib/appUrl";
import { approvalRequired } from "@/lib/approval";
import { inviteExpiryDate } from "@/lib/invites";

const Schema = z.object({
  positionId: z.string().min(1),
  candidateName: z.string().trim().min(1).max(200),
  candidateEmail: z.string().email(),
  /** Days the unused link stays valid (default 14); null means it never expires. */
  validDays: z.number().int().min(1).max(365).nullable().optional(),
});

/** Creates a single-use tokenized candidate link. The position decides which assessment the candidate gets. */
export async function POST(req: Request) {
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const company = await getCurrentCompany();
  const blocked = approvalRequired(company);
  if (blocked) return blocked;
  const position = await db.position.findFirst({ where: { id: parsed.data.positionId, companyId: company.id } });
  if (!position) return NextResponse.json({ error: "Position not found." }, { status: 404 });
  if (!position.assessmentId) return NextResponse.json({ error: "This position has no assessment assigned." }, { status: 409 });
  if (position.status === "CLOSED") return NextResponse.json({ error: "This position is closed." }, { status: 409 });

  const accessToken = randomBytes(32).toString("base64url");
  const session = await db.interviewSession.create({
    data: {
      positionId: position.id,
      assessmentId: position.assessmentId,
      candidateName: parsed.data.candidateName,
      candidateEmail: parsed.data.candidateEmail,
      accessToken,
      inviteExpiresAt: inviteExpiryDate(parsed.data.validDays),
    },
  });
  const base = appBaseUrl(req.url);
  return NextResponse.json({ sessionId: session.id, link: `${base}/screen/${accessToken}`, expiresAt: session.inviteExpiresAt?.toISOString() ?? null }, { status: 201 });
}
