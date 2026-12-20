import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { runTests } from "@/lib/sandbox/runner";
import { claimRunSlot } from "@/lib/runThrottle";
import { assessCanary } from "@/lib/ai/guardrails";
import { currentModule, jsonError, loadSessionByToken, moduleDeadline, parseMutations } from "@/lib/session";
import { isSupervisedMode } from "@/lib/ai/evaluator";

type Ctx = { params: Promise<{ token: string }> };

const MAX_CODE_CHARS = 100_000;
const MIN_INTERVAL_MS = 2_000;

/**
 * Runs the candidate's code. Editable modules send the editor contents in `code` (saved as latestCode).
 * Algorithmic modules run the PUBLIC suite here (when present); the hidden suite only runs on submit.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { token } = await params;
  const session = await loadSessionByToken(token);
  if (!session) return jsonError("Invalid link.", 404);
  if (session.status !== "IN_PROGRESS") return jsonError("Session is not active.", 403);
  const mod = currentModule(session);
  if (!mod) return jsonError("No active module.", 403);
  if (mod.mode === "PR_AUDIT") return jsonError("Use the probe runner in this module.", 400);
  const deadline = moduleDeadline(session, mod);
  if (deadline && Date.now() > deadline.getTime()) return jsonError("Time for this module has elapsed. Please submit it.", 403);

  if (!(await claimRunSlot(session.id, MIN_INTERVAL_MS))) return jsonError("Please wait a moment before running again.", 429);

  const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
  let code = session.latestCode ?? mod.starterCode;
  if (mod.allowCodeEdit && typeof body?.code === "string") {
    if (body.code.length > MAX_CODE_CHARS) return jsonError("Code is too large.", 413);
    code = body.code;
    await db.interviewSession.update({ where: { id: session.id }, data: { latestCode: code } });
    // Relay backstop: the hidden canary identifier or watermark appearing in submitted code.
    const canary = assessCanary(code, mod.problemMarkdown, mod.canaryToken);
    if (canary.detected) {
      await db.telemetryEvent.create({
        data: {
          sessionId: session.id,
          eventType: "CANARY_DETECTED",
          severity: "CRITICAL",
          metadata: { snippet: (canary.snippet ?? "").slice(0, 200), reason: canary.reason, source: "code_execute" },
        },
      });
    }
  }
  if (!code.trim()) return jsonError("No code to execute yet.", 400);

  const supervised = isSupervisedMode(mod.mode);
  const usePublic = mod.mode === "ALGORITHMIC_DSA" && mod.publicTestSuiteCode.trim().length > 0;
  let summary;
  try {
    summary = await runTests({
      language: mod.language,
      code,
      unitTestSuite: usePublic ? mod.publicTestSuiteCode : mod.testSuiteCode,
      mutations: supervised ? parseMutations(mod) : [],
      timeoutMs: mod.timeoutMs,
      memoryLimitMb: mod.mode === "ALGORITHMIC_DSA" ? mod.memoryLimitMb : 0,
      perTestTimeoutSec: mod.mode === "ALGORITHMIC_DSA" ? Math.max(1, Math.round((mod.timeoutMs / 1000) * 0.3)) : 0,
    });
  } catch (e) {
    return jsonError((e as Error).message, 500);
  }

  // Attach to the most recent real turn of this module so the audit trail shows results per turn.
  if (supervised) {
    const lastTurn = await db.sessionTurn.findFirst({
      where: { sessionId: session.id, moduleIndex: session.currentModuleIndex, moderationPassed: true },
      orderBy: { turnNumber: "desc" },
    });
    if (lastTurn) {
      await db.sessionTurn.update({ where: { id: lastTurn.id }, data: { testResults: JSON.parse(JSON.stringify(summary)) } });
    }
  }

  // `isEdgeCaseTrap` is withheld so test names don't reveal which bug is planted.
  return NextResponse.json({
    ...summary,
    suite: usePublic ? "public" : "full",
    cases: summary.cases.map(({ isEdgeCaseTrap: _trap, ...c }) => c),
  });
}
