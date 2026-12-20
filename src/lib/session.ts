import { NextResponse } from "next/server";
import type { Assessment, AssessmentModule, Company, InterviewSession } from "@prisma/client";
import { db } from "@/lib/db";
import { SeededMutationsSchema, type SeededMutation } from "@/lib/types";
import { PrMetadataSchema, auditStage, moduleInitialCode, parseAuditState } from "@/lib/audit";

export type LoadedSession = InterviewSession & {
  assessment: Assessment & { modules: AssessmentModule[]; company: Company };
};

/** Statuses in which the candidate can work (REVIEW/COMPLETED/etc. are terminal for the candidate). */
export const ACTIVE_STATUS = "IN_PROGRESS" as const;

export async function loadSessionByToken(token: string): Promise<LoadedSession | null> {
  const s = await db.interviewSession.findUnique({
    where: { accessToken: token },
    include: { assessment: { include: { company: true, modules: { orderBy: { orderIndex: "asc" } } } } },
  });
  // Sessions without an assessment predate the module refactor and should have been migrated.
  return s && s.assessment ? (s as LoadedSession) : null;
}

export function currentModule(session: LoadedSession): AssessmentModule | null {
  return session.assessment.modules[session.currentModuleIndex] ?? null;
}

export function moduleDeadline(session: LoadedSession, mod: AssessmentModule): Date | null {
  return session.moduleStartedAt ? new Date(session.moduleStartedAt.getTime() + mod.timeLimitSec * 1000) : null;
}

export function parseMutations(mod: Pick<AssessmentModule, "seededMutations">): SeededMutation[] {
  return SeededMutationsSchema.parse(mod.seededMutations);
}

export function parseIds(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

export function jsonError(message: string, status: number, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

/** Marks an IN_PROGRESS session EXPIRED once its overall clock has run out. Returns true if expired. */
export async function expireIfNeeded(session: LoadedSession): Promise<boolean> {
  if (session.status === "IN_PROGRESS" && session.expiresAt && Date.now() > session.expiresAt.getTime()) {
    await db.interviewSession.update({ where: { id: session.id }, data: { status: "EXPIRED" } });
    return true;
  }
  return false;
}

/**
 * The shape the candidate's browser may see. NEVER include testSuiteCode, solutionReference,
 * seededMutations, activeMutationIds or evaluation data.
 */
export async function candidateView(session: LoadedSession) {
  const mod = currentModule(session);
  const modules = session.assessment.modules;
  const turns = mod
    ? await db.sessionTurn.findMany({
        where: { sessionId: session.id, moduleIndex: session.currentModuleIndex, moderationPassed: true },
        orderBy: { turnNumber: "asc" },
        select: { turnNumber: true, candidatePrompt: true, responseText: true, generatedCode: true, previousCode: true, testResults: true },
      })
    : [];
  // PR_AUDIT: what the candidate may see. Ground truth (prMetadata flags) is never included; the PR's code is, since
  // they are reviewing it. The stage only becomes 2 after THEIR verdict is locked.
  let audit: Record<string, unknown> | null = null;
  if (mod?.mode === "PR_AUDIT") {
    const meta = PrMetadataSchema.safeParse(mod.prMetadata);
    if (meta.success) {
      const state = parseAuditState(session.auditState);
      audit = {
        stage: auditStage(state, meta.data),
        verdict: state.verdict ?? null,
        verdictAt: state.verdictAt ?? null,
        baseCode: mod.starterCode,
        proposedCode: meta.data.proposedCode,
        probeScaffold: mod.publicTestSuiteCode,
        probes: state.probes.slice(-10).map((p) => ({ at: p.at, test: p.test, output: p.output })),
      };
    }
  }
  return {
    status: session.status,
    candidateName: session.candidateName,
    assessmentTitle: session.assessment.title,
    proctoringEnabled: session.assessment.proctoringEnabled,
    introMessage: session.assessment.introMessage,
    expiresAt: session.expiresAt?.toISOString() ?? null,
    strikesRemaining: Math.max(0, 3 - session.strikeCount),
    moduleCount: modules.length,
    moduleIndex: session.currentModuleIndex,
    module: mod && {
      id: mod.id,
      title: mod.title,
      description: mod.description,
      mode: mod.mode,
      language: mod.language,
      problemMarkdown: mod.problemMarkdown,
      canaryToken: mod.canaryToken,
      starterCode: mod.starterCode,
      latestCode: session.latestCode ?? moduleInitialCode(mod),
      audit,
      allowCodeEdit: mod.allowCodeEdit,
      allowModelChat: mod.allowModelChat,
      hasPublicTests: mod.publicTestSuiteCode.trim().length > 0,
      maxTurns: mod.maxTurns,
      turnsUsed: session.turnsUsed,
      timeLimitSec: mod.timeLimitSec,
      expiresAt: moduleDeadline(session, mod)?.toISOString() ?? null,
    },
    turns,
  };
}
