import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { isPlatformOwner } from "@/lib/admin";
import { DEFAULT_MODELS, ModelIdSchema, providerOfModel } from "@/lib/ai/models";
import { missingKeyFor } from "@/lib/ai/providers";

const Schema = z.object({
  action: z.enum(["approve", "decline"]),
  /** Model granted for generation (coder). Defaults to the requested provider's coder default. */
  model: ModelIdSchema.optional(),
});

export async function PATCH(req: Request, { params }: { params: Promise<{ requestId: string }> }) {
  if (!(await isPlatformOwner())) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const parsed = Schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid." }, { status: 400 });
  const { requestId } = await params;
  const request = await db.modelRequest.findUnique({ where: { id: requestId }, include: { company: true } });
  if (!request) return NextResponse.json({ error: "Request not found." }, { status: 404 });
  if (request.status !== "PENDING") return NextResponse.json({ error: "Already resolved." }, { status: 409 });

  if (parsed.data.action === "decline") {
    await db.modelRequest.update({ where: { id: request.id }, data: { status: "DECLINED", resolvedAt: new Date() } });
    return NextResponse.json({ ok: true });
  }

  const model = parsed.data.model ?? DEFAULT_MODELS[request.provider].CODER;
  if (providerOfModel(model) !== request.provider) {
    return NextResponse.json({ error: `That model is not a ${request.provider} model.` }, { status: 400 });
  }
  const problem = missingKeyFor({ ...request.company, coderModel: model });
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  // Approving changes the generation (coder) model only. Orchestrator and gatekeeper stay as the owner set them.
  await db.$transaction([
    db.company.update({ where: { id: request.companyId }, data: { coderModel: model } }),
    db.modelRequest.update({ where: { id: request.id }, data: { status: "APPROVED", resolvedModel: model, resolvedAt: new Date() } }),
  ]);
  console.log(JSON.stringify({ audit: "model_request.approved", companyId: request.companyId, model, at: new Date().toISOString() }));
  return NextResponse.json({ ok: true });
}
