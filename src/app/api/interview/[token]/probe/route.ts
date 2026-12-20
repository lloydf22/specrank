import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { auditStage, parseAuditState, parsePrMetadata, type ProbeRecord } from "@/lib/audit";
import { runProbe } from "@/lib/sandbox/runner";
import { claimRunSlot } from "@/lib/runThrottle";
import { currentModule, jsonError, loadSessionByToken, moduleDeadline } from "@/lib/session";

type Ctx = { params: Promise<{ token: string }> };

const MAX_TEST_CHARS = 30_000;
const MAX_CODE_CHARS = 100_000;
const MAX_PROBES = 40;
const MIN_INTERVAL_MS = 2_000;

/**
 * PR_AUDIT probe runner. Runs the candidate's own tests against the code under review and returns RAW output only:
 * no pass/fail, scoring or hints. Every run is recorded for the post-exam audit.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { token } = await params;
  const session = await loadSessionByToken(token);
  if (!session) return jsonError("Invalid link.", 404);
  if (session.status !== "IN_PROGRESS") return jsonError("Session is not active.", 403);
  const mod = currentModule(session);
  if (!mod || mod.mode !== "PR_AUDIT") return jsonError("This module has no probe runner.", 400);
  const deadline = moduleDeadline(session, mod);
  if (deadline && Date.now() > deadline.getTime()) return jsonError("Time for this module has elapsed.", 403);

  const body = (await req.json().catch(() => null)) as { tests?: unknown; code?: unknown } | null;
  const tests = typeof body?.tests === "string" ? body.tests : "";
  if (!tests.trim()) return jsonError("Write a test first.", 400);
  if (tests.length > MAX_TEST_CHARS) return jsonError("Test file is too large.", 413);

  if (!(await claimRunSlot(session.id, MIN_INTERVAL_MS))) return jsonError("Please wait a moment before running again.", 429);

  const meta = parsePrMetadata(mod.prMetadata);
  const state = parseAuditState(session.auditState);
  if (state.probes.length >= MAX_PROBES) return jsonError("You've reached the probe run limit for this review.", 429);

  // In the patch stage the candidate's editor buffer is the code under test; before that it is the PR as submitted.
  let code = session.latestCode ?? meta.proposedCode;
  if (auditStage(state, meta) === 2 && typeof body?.code === "string" && body.code.length <= MAX_CODE_CHARS) {
    code = body.code;
  } else if (auditStage(state, meta) !== 2) {
    code = meta.proposedCode;
  }

  let output: string;
  try {
    output = await runProbe({ code, tests, timeoutMs: mod.timeoutMs });
  } catch (e) {
    return jsonError((e as Error).message, 500);
  }

  const record: ProbeRecord = { at: new Date().toISOString(), test: tests, output };
  await db.interviewSession.update({
    where: { id: session.id },
    data: {
      auditState: JSON.parse(JSON.stringify({ ...state, probes: [...state.probes, record] })),
      ...(auditStage(state, meta) === 2 ? { latestCode: code } : {}),
    },
  });
  return NextResponse.json({ output });
}
