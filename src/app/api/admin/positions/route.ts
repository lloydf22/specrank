import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentCompany } from "@/lib/admin";
import { approvalRequired } from "@/lib/approval";

const Schema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).optional(),
  assessmentId: z.string().min(1),
});

export async function POST(req: Request) {
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Title and an assessment are required." }, { status: 400 });

  const company = await getCurrentCompany();
  const blocked = approvalRequired(company);
  if (blocked) return blocked;
  const assessment = await db.assessment.findFirst({ where: { id: parsed.data.assessmentId, orgId: company.id, archivedAt: null } });
  if (!assessment) return NextResponse.json({ error: "Assessment not found." }, { status: 404 });

  const position = await db.position.create({
    data: { companyId: company.id, assessmentId: assessment.id, title: parsed.data.title, description: parsed.data.description || null },
  });
  return NextResponse.json({ id: position.id }, { status: 201 });
}
