import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getCurrentCompany } from "@/lib/admin";
import { approvalRequired } from "@/lib/approval";

type Ctx = { params: Promise<{ assessmentId: string }> };

/** Copies an assessment and its modules (fresh canary tokens, not archived) so it can be edited freely. */
export async function POST(_req: Request, { params }: Ctx) {
  const { assessmentId } = await params;
  const company = await getCurrentCompany();
  const blocked = approvalRequired(company);
  if (blocked) return blocked;
  const source = await db.assessment.findFirst({
    where: { id: assessmentId, orgId: company.id },
    include: { modules: { orderBy: { orderIndex: "asc" } } },
  });
  if (!source) return NextResponse.json({ error: "Assessment not found." }, { status: 404 });

  const copy = await db.assessment.create({
    data: {
      orgId: company.id,
      title: `Copy of ${source.title}`.slice(0, 200),
      description: source.description,
      totalTimeLimitMinutes: source.totalTimeLimitMinutes,
      proctoringEnabled: source.proctoringEnabled,
      introMessage: source.introMessage,
      modules: {
        create: source.modules.map(({ id: _id, assessmentId: _aid, prMetadata, seededMutations, canaryToken: _canary, ...m }) => ({
          ...m,
          seededMutations: seededMutations as Prisma.InputJsonValue,
          prMetadata: prMetadata === null ? Prisma.JsonNull : (prMetadata as Prisma.InputJsonValue),
          canaryToken: `_ctx_${randomBytes(4).toString("hex")}`,
        })),
      },
    },
  });
  return NextResponse.json({ id: copy.id }, { status: 201 });
}
