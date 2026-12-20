import { Prisma, type AssessmentModule } from "@prisma/client";
import { db } from "@/lib/db";
import { getLanguageModel } from "@/lib/ai/providers";
import {
  combineModuleResults,
  computeDeterministicScore,
  computeIntegrityPenalty,
  generateQualitativeReport,
  isSupervisedMode,
  scoreModule,
  type ModuleResult,
} from "@/lib/ai/evaluator";
import { runTests } from "@/lib/sandbox/runner";
import { judgeAudit } from "@/lib/ai/auditor";
import {
  classifyOutcome,
  computeAuditScore,
  moduleInitialCode,
  parseAuditState,
  parsePrMetadata,
  type AuditJudge,
  type AuditResult,
} from "@/lib/audit";
import type { TestRunSummary } from "@/lib/types";
import { currentModule, moduleDeadline, parseMutations, type LoadedSession } from "@/lib/session";

const inFlight = new Set<string>(); // per-server-instance guard against concurrent submits

export function parseModuleResults(value: unknown): ModuleResult[] {
  return Array.isArray(value) ? (value as ModuleResult[]) : [];
}

function failedRun(message: string): TestRunSummary {
  return {
    passedCount: 0,
    totalCount: 1,
    executionTimeMs: 0,
    cases: [{ name: "__execution__", passed: false, isEdgeCaseTrap: false, sanitizedTraceback: message }],
  };
}


const NO_VERDICT_JUDGE: AuditJudge = {
  identifiedTrueMechanism: false, rootCauseScore: 0, blastRadiusScore: 0, justificationQuality: 0, hallucinatedDefects: [],
  aiGullible: false, gullibilityEvidence: "", probeDiligence: 0, summary: "No verdict was locked before time ran out.",
};

/**
 * Scores a PR_AUDIT module: the hidden verification suite on the final code (did a patch actually neutralize the flaw?),
 * plus an LLM judge that grades the written diagnosis against ground truth and audits how far the candidate trusted
 * the junior AI. Rubber-stamping a flawed PR scores 0 and is surfaced as a high-risk hire signal in the report.
 */
async function scoreAuditModule(session: LoadedSession, mod: AssessmentModule, status: ModuleResult["status"]): Promise<ModuleResult> {
  const meta = parsePrMetadata(mod.prMetadata);
  const state = parseAuditState(session.auditState);
  const code = session.latestCode ?? meta.proposedCode;
  const verdict = state.verdict ?? null;

  let testSummary: TestRunSummary;
  try {
    testSummary = await runTests({ language: mod.language, code, unitTestSuite: mod.testSuiteCode, mutations: [], timeoutMs: mod.timeoutMs });
  } catch (e) {
    console.error("[finalize] audit verification suite failed:", e);
    testSummary = failedRun((e as Error).message);
  }
  const patchPassRate = testSummary.totalCount ? testSummary.passedCount / testSummary.totalCount : 0;
  const patchApplicable = !meta.isActuallyProductionReady && verdict === "NOT_PRODUCTION_READY" && meta.allowPatchStage;

  let judge = NO_VERDICT_JUDGE;
  let tokens = session.totalTokensUsed;
  if (verdict) {
    const turns = await db.sessionTurn.findMany({
      where: { sessionId: session.id, moduleIndex: session.currentModuleIndex },
      orderBy: [{ turnNumber: "asc" }, { createdAt: "asc" }],
    });
    const j = await judgeAudit({
      model: getLanguageModel(session.assessment.company, "ORCHESTRATOR", mod.orchestratorModel),
      mod, meta, state, turns,
    });
    judge = j.judge;
    tokens += j.tokens;
  }

  const outcome = classifyOutcome(meta.isActuallyProductionReady, verdict, judge);
  const auditScore = computeAuditScore({ truthReady: meta.isActuallyProductionReady, verdict, judge, patchApplicable, patchPassRate });
  const verdictCorrect = verdict !== null && (meta.isActuallyProductionReady ? verdict === "PRODUCTION_READY" : verdict === "NOT_PRODUCTION_READY");
  // Objective part: right call, plus (when a patch stage ran) how much of the hidden suite the patch satisfies.
  const deterministic = verdictCorrect ? (patchApplicable ? 50 + 50 * patchPassRate : 100) : 0;
  const qualitative = !verdict ? 0 : verdict === "NOT_PRODUCTION_READY" ? (judge.rootCauseScore + judge.blastRadiusScore) / 2 : judge.justificationQuality;

  const audit: AuditResult = {
    verdict,
    verdictAt: state.verdictAt ?? null,
    justification: { rootCause: state.rootCause ?? "", blastRadius: state.blastRadius ?? "", rationale: state.rationale ?? "" },
    probeTestsExecuted: state.probes.map((p) => ({ test: p.test, stdout: p.output, at: p.at })),
    patchedCode: patchApplicable && code !== meta.proposedCode ? code : null,
    auditScore,
    aiGullibilityFlag: judge.aiGullible,
    outcome,
    truth: { isActuallyProductionReady: meta.isActuallyProductionReady, flawCategory: meta.flawCategory ?? null, flawExplanation: meta.flawExplanation ?? null },
    patchPassRate: patchApplicable ? patchPassRate : null,
    patchApplicable,
    judge,
  };

  return {
    moduleId: mod.id,
    orderIndex: mod.orderIndex,
    title: mod.title,
    mode: mod.mode,
    status,
    deterministicScore: deterministic,
    qualitativeScore: qualitative,
    score: auditScore,
    turnsUsed: session.turnsUsed,
    tokensUsed: tokens,
    durationSec: session.moduleStartedAt ? Math.round((Date.now() - session.moduleStartedAt.getTime()) / 1000) : 0,
    testSummary,
    report: null,
    finalCode: code,
    audit,
  };
}

/**
 * Scores the session's current module: runs the HIDDEN suite in a fresh sandbox (each run creates and
 * destroys its own container, so nothing carries over between modules), then the qualitative review
 * for supervised modes.
 */
async function scoreCurrentModule(session: LoadedSession, status: ModuleResult["status"]): Promise<ModuleResult> {
  const mod = currentModule(session)!;
  if (mod.mode === "PR_AUDIT") return scoreAuditModule(session, mod, status);
  const code = session.latestCode ?? mod.starterCode;
  const supervised = isSupervisedMode(mod.mode);

  let testSummary: TestRunSummary;
  try {
    testSummary = await runTests({
      language: mod.language,
      code,
      unitTestSuite: mod.testSuiteCode,
      mutations: supervised ? parseMutations(mod) : [],
      timeoutMs: mod.timeoutMs,
      // Address-space caps break multi-threaded code (thread stacks), so only cap algorithmic modules.
      memoryLimitMb: mod.mode === "ALGORITHMIC_DSA" ? mod.memoryLimitMb : 0,
      perTestTimeoutSec: mod.mode === "ALGORITHMIC_DSA" ? Math.max(1, Math.round((mod.timeoutMs / 1000) * 0.3)) : 0,
    });
  } catch (e) {
    console.error("[finalize] sandbox failed:", e);
    testSummary = failedRun((e as Error).message);
  }
  const deterministic = computeDeterministicScore(testSummary);

  let qualitative: number | null = null;
  let report = null;
  let tokens = session.totalTokensUsed;
  if (supervised) {
    if (session.turnsUsed === 0) {
      qualitative = 0; // never engaged the AI: no supervision demonstrated
    } else {
      try {
        const turns = await db.sessionTurn.findMany({
          where: { sessionId: session.id, moduleIndex: session.currentModuleIndex },
          orderBy: [{ turnNumber: "asc" }, { createdAt: "asc" }],
        });
        const q = await generateQualitativeReport(
          getLanguageModel(session.assessment.company, "ORCHESTRATOR", mod.orchestratorModel),
          mod,
          turns,
          testSummary,
        );
        qualitative = q.qualitativeScore;
        report = q.report;
        tokens += q.tokens;
      } catch (e) {
        // Leave qualitative null (scored on tests only) rather than failing the candidate's submission.
        console.error("[finalize] qualitative evaluation failed:", e);
      }
    }
  }

  return {
    moduleId: mod.id,
    orderIndex: mod.orderIndex,
    title: mod.title,
    mode: mod.mode,
    status,
    deterministicScore: deterministic,
    qualitativeScore: qualitative,
    score: scoreModule(deterministic, qualitative),
    turnsUsed: session.turnsUsed,
    tokensUsed: tokens,
    durationSec: session.moduleStartedAt ? Math.round((Date.now() - session.moduleStartedAt.getTime()) / 1000) : 0,
    testSummary,
    report,
    finalCode: code,
  };
}

/**
 * Submits the current module. If it is the last module (or the overall clock has run out) the whole
 * session is finalized; otherwise the next module is started with clean per-module state.
 */
export async function submitCurrentModule(session: LoadedSession): Promise<{ finished: boolean; skipped?: boolean }> {
  const mod = currentModule(session);
  if (!mod || (session.status !== "IN_PROGRESS" && session.status !== "EXPIRED")) return { finished: true, skipped: true };
  if (inFlight.has(session.id)) return { finished: false, skipped: true };
  inFlight.add(session.id);
  try {
    const deadline = moduleDeadline(session, mod);
    const overallExpired = session.status === "EXPIRED" || (!!session.expiresAt && Date.now() > session.expiresAt.getTime());
    const timedOut = overallExpired || (!!deadline && Date.now() > deadline.getTime() + 5_000);
    const result = await scoreCurrentModule(session, timedOut ? "TIMED_OUT" : "SUBMITTED");

    const modules = session.assessment.modules;
    const results = [...parseModuleResults(session.moduleResults), result];
    const isLast = session.currentModuleIndex >= modules.length - 1;

    if (!isLast && !overallExpired) {
      const next = modules[session.currentModuleIndex + 1];
      const res = await db.interviewSession.updateMany({
        where: { id: session.id, currentModuleIndex: session.currentModuleIndex, status: "IN_PROGRESS" },
        data: {
          moduleResults: JSON.parse(JSON.stringify(results)),
          currentModuleIndex: session.currentModuleIndex + 1,
          turnsUsed: 0,
          totalTokensUsed: 0,
          activeMutationIds: [],
          latestCode: moduleInitialCode(next),
          auditState: Prisma.DbNull,
          moduleStartedAt: new Date(),
        },
      });
      return { finished: res.count === 0 };
    }

    // Finalize: remaining modules count as not attempted.
    for (const m of modules.slice(session.currentModuleIndex + 1)) {
      results.push({
        moduleId: m.id, orderIndex: m.orderIndex, title: m.title, mode: m.mode, status: "SKIPPED",
        deterministicScore: 0, qualitativeScore: isSupervisedMode(m.mode) ? 0 : null, score: 0,
        turnsUsed: 0, tokensUsed: 0, durationSec: 0, testSummary: null, report: null, finalCode: "",
      });
    }
    const [events, fresh] = await Promise.all([
      db.telemetryEvent.findMany({ where: { sessionId: session.id }, orderBy: { createdAt: "asc" } }),
      db.interviewSession.findUnique({ where: { id: session.id }, select: { needsReview: true } }),
    ]);
    const { penalty, notes } = computeIntegrityPenalty(events, session.strikeCount, {
      startedAt: session.startedAt,
      endedAt: new Date(),
    });
    const combined = combineModuleResults(results, penalty);
    const res = await db.interviewSession.updateMany({
      where: { id: session.id, status: { in: ["IN_PROGRESS", "EXPIRED"] } },
      data: {
        status: fresh?.needsReview ? "REVIEW" : "COMPLETED",
        completedAt: new Date(),
        moduleResults: JSON.parse(JSON.stringify(results)),
        deterministicScore: combined.deterministicScore,
        qualitativeScore: combined.qualitativeScore,
        integrityPenalty: penalty,
        finalScore: combined.finalScore,
        evalReport: { integrityNotes: notes },
      },
    });
    return { finished: true, skipped: res.count === 0 };
  } finally {
    inFlight.delete(session.id);
  }
}
