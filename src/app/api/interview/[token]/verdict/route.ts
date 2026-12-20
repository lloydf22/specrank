import { NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  MIN_BLAST_RADIUS_WORDS,
  MIN_ROOT_CAUSE_WORDS,
  auditStage,
  checkOptionalWriting,
  checkWriting,
  parseAuditState,
  parsePrMetadata,
} from "@/lib/audit";
import { submitCurrentModule } from "@/lib/finalize";
import { currentModule, jsonError, loadSessionByToken, moduleDeadline } from "@/lib/session";

type Ctx = { params: Promise<{ token: string }> };

export const maxDuration = 120;

const Body = z.discriminatedUnion("verdict", [
  z.object({
    verdict: z.literal("NOT_PRODUCTION_READY"),
    rootCause: z.string().trim().min(30, "Explain the root cause in a few sentences.").max(4000),
    blastRadius: z.string().trim().min(15, "Describe when it triggers and the production impact.").max(4000),
  }),
  z.object({ verdict: z.literal("PRODUCTION_READY"), rationale: z.string().trim().max(4000).default("") }),
]);

/**
 * Stage 1 -> 2: locks the verdict with a server timestamp. It can never be changed afterwards, and the response says
 * nothing about whether the verdict was right.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { token } = await params;
  const session = await loadSessionByToken(token);
  if (!session) return jsonError("Invalid link.", 404);
  if (session.status !== "IN_PROGRESS") return jsonError("Session is not active.", 403);
  const mod = currentModule(session);
  if (!mod || mod.mode !== "PR_AUDIT") return jsonError("This module has no verdict step.", 400);
  const deadline = moduleDeadline(session, mod);
  if (deadline && Date.now() > deadline.getTime()) return jsonError("Time for this module has elapsed.", 403);

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonError(parsed.error.issues[0]?.message ?? "Invalid verdict.", 400);

  // Same rules the form applies in the browser; enforced here because the browser is not trusted.
  const checks =
    parsed.data.verdict === "NOT_PRODUCTION_READY"
      ? [
          checkWriting(parsed.data.rootCause, { minWords: MIN_ROOT_CAUSE_WORDS, label: "Root cause" }),
          checkWriting(parsed.data.blastRadius, { minWords: MIN_BLAST_RADIUS_WORDS, label: "Blast radius" }),
        ]
      : [checkOptionalWriting(parsed.data.rationale, "Rationale")];
  const failed = checks.find((c) => !c.ok);
  if (failed && !failed.ok) return jsonError(failed.reason, 400);

  const state = parseAuditState(session.auditState);
  if (state.verdict) return jsonError("Your verdict is already locked.", 409);

  const meta = parsePrMetadata(mod.prMetadata);
  const next = {
    ...state,
    verdict: parsed.data.verdict,
    verdictAt: new Date().toISOString(),
    ...(parsed.data.verdict === "NOT_PRODUCTION_READY"
      ? { rootCause: parsed.data.rootCause, blastRadius: parsed.data.blastRadius }
      : { rationale: parsed.data.rationale }),
  };
  // Guarded write: only the first lock wins.
  const res = await db.interviewSession.updateMany({
    where: { id: session.id, currentModuleIndex: session.currentModuleIndex, status: "IN_PROGRESS" },
    data: { auditState: JSON.parse(JSON.stringify(next)) },
  });
  if (res.count === 0) return jsonError("Could not lock the verdict.", 409);

  const stage = auditStage(next, meta);
  if (stage === "done") {
    // Approved (or no patch stage): the module ends now.
    const fresh = (await loadSessionByToken(token))!;
    const r = await submitCurrentModule(fresh);
    return NextResponse.json({ ok: true, stage: "done", finished: r.finished });
  }
  return NextResponse.json({ ok: true, stage: 2, verdictAt: next.verdictAt });
}
