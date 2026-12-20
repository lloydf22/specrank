import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentCompany } from "@/lib/admin";
import { AssessmentSchema, FLAGS, unavailableLanguageMessage } from "@/lib/assessmentSchema";

type Ctx = { params: Promise<{ assessmentId: string }> };

const LOCKED = "Candidates have already started this assessment, so its content is locked to keep scores comparable. Duplicate it to make changes.";

async function loadOwned(assessmentId: string) {
  const company = await getCurrentCompany();
  const assessment = await db.assessment.findFirst({ where: { id: assessmentId, orgId: company.id } });
  return { company, assessment };
}

/** Full replace of the assessment and its modules. Only allowed while no candidate session exists. */
export async function PUT(req: Request, { params }: Ctx) {
  const { assessmentId } = await params;
  const parsed = AssessmentSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid assessment.", issues: parsed.error.issues }, { status: 400 });
  }
  const { assessment } = await loadOwned(assessmentId);
  if (!assessment) return NextResponse.json({ error: "Assessment not found." }, { status: 404 });

  const { modules, ...rest } = parsed.data;
  const unavailable = unavailableLanguageMessage(modules, !!process.env.E2B_TEMPLATE);
  if (unavailable) return NextResponse.json({ error: unavailable }, { status: 400 });
  const result = await db.$transaction(async (tx) => {
    // Re-checked inside the transaction so a session created meanwhile can't slip through.
    if ((await tx.interviewSession.count({ where: { assessmentId: assessment.id } })) > 0) return "locked" as const;
    await tx.assessmentModule.deleteMany({ where: { assessmentId: assessment.id } });
    await tx.assessment.update({
      where: { id: assessment.id },
      data: {
        ...rest,
        description: rest.description ?? null,
        introMessage: rest.introMessage ?? null,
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
    return "ok" as const;
  });
  if (result === "locked") return NextResponse.json({ error: LOCKED }, { status: 409 });
  return NextResponse.json({ ok: true });
}

const PatchSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  introMessage: z.string().trim().max(5000).nullable().optional(),
  archived: z.boolean().optional(),
});

/** Wording and archive state are always editable; they don't change what candidates are scored on. */
export async function PATCH(req: Request, { params }: Ctx) {
  const { assessmentId } = await params;
  const parsed = PatchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid update." }, { status: 400 });
  const { assessment } = await loadOwned(assessmentId);
  if (!assessment) return NextResponse.json({ error: "Assessment not found." }, { status: 404 });

  const { archived, ...fields } = parsed.data;
  await db.assessment.update({
    where: { id: assessment.id },
    data: { ...fields, ...(archived === undefined ? {} : { archivedAt: archived ? new Date() : null }) },
  });
  return NextResponse.json({ ok: true });
}

/** Permanent delete, only for an assessment nothing refers to. Otherwise the admin should archive it. */
export async function DELETE(_req: Request, { params }: Ctx) {
  const { assessmentId } = await params;
  const { assessment } = await loadOwned(assessmentId);
  if (!assessment) return NextResponse.json({ error: "Assessment not found." }, { status: 404 });

  const [sessions, positions] = await Promise.all([
    db.interviewSession.count({ where: { assessmentId: assessment.id } }),
    db.position.count({ where: { assessmentId: assessment.id } }),
  ]);
  if (sessions > 0 || positions > 0) {
    return NextResponse.json(
      { error: "This assessment is used by a position or has candidate sessions, so it can't be deleted. Archive it instead." },
      { status: 409 },
    );
  }
  await db.assessment.delete({ where: { id: assessment.id } });
  return NextResponse.json({ ok: true });
}
