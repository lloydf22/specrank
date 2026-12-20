import { NextResponse } from "next/server";
import { submitCurrentModule } from "@/lib/finalize";
import { assessCanary } from "@/lib/ai/guardrails";
import { auditStage, parseAuditState, parsePrMetadata } from "@/lib/audit";
import { db } from "@/lib/db";
import { currentModule, jsonError, loadSessionByToken } from "@/lib/session";

type Ctx = { params: Promise<{ token: string }> };

export const maxDuration = 120;

const MAX_CODE_CHARS = 100_000;

/**
 * Submits the CURRENT module: scores it with the hidden suite, then either starts the next module with
 * clean state or (last module / overall time up) finalizes the whole session.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { token } = await params;
  let session = await loadSessionByToken(token);
  if (!session) return jsonError("Invalid link.", 404);
  if (session.status !== "IN_PROGRESS" && session.status !== "EXPIRED") {
    return NextResponse.json({ ok: true, finished: true });
  }

  // Editable modules: persist the final editor contents (and canary-scan them) before scoring.
  const mod = currentModule(session);
  const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
  const auditLocked = mod?.mode === "PR_AUDIT" && auditStage(parseAuditState(session.auditState), parsePrMetadata(mod.prMetadata)) !== 2;
  if (mod?.allowCodeEdit && !auditLocked && typeof body?.code === "string" && body.code.length <= MAX_CODE_CHARS) {
    await db.interviewSession.update({ where: { id: session.id }, data: { latestCode: body.code } });
    const canary = assessCanary(body.code, mod.problemMarkdown, mod.canaryToken);
    if (canary.detected) {
      await db.telemetryEvent.create({
        data: {
          sessionId: session.id,
          eventType: "CANARY_DETECTED",
          severity: "CRITICAL",
          metadata: { snippet: (canary.snippet ?? "").slice(0, 200), reason: canary.reason, source: "code_submit" },
        },
      });
    }
    session = (await loadSessionByToken(token))!;
  }

  try {
    const r = await submitCurrentModule(session);
    return NextResponse.json({ ok: true, finished: r.finished });
  } catch (e) {
    console.error("[submit] failed", e);
    return jsonError("Could not score this module. Please try submitting again.", 500);
  }
}
