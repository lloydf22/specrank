import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentCompany } from "@/lib/admin";
import { AssessmentSchema, FLAGS, unavailableLanguageMessage } from "@/lib/assessmentSchema";
import { approvalRequired } from "@/lib/approval";

export async function POST(req: Request) {
  const parsed = AssessmentSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid assessment.", issues: parsed.error.issues }, { status: 400 });
  }
  const { modules, ...rest } = parsed.data;
  const unavailable = unavailableLanguageMessage(modules, !!process.env.E2B_TEMPLATE);
  if (unavailable) return NextResponse.json({ error: unavailable }, { status: 400 });
  const company = await getCurrentCompany();
  const blocked = approvalRequired(company);
  if (blocked) return blocked;
  const assessment = await db.assessment.create({
    data: {
      ...rest,
      orgId: company.id,
      modules: {
        create: modules.map(({ prMetadata, ...m }, i) => ({
          ...m,
          ...(prMetadata ? { prMetadata: JSON.parse(JSON.stringify(prMetadata)) } : {}),
          orderIndex: i,
          ...FLAGS[m.mode],
          canaryToken: `_ctx_${randomBytes(4).toString("hex")}`,
        })),
      },
    },
  });
  return NextResponse.json({ id: assessment.id }, { status: 201 });
}
