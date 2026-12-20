import { db } from "@/lib/db";
import { getLanguageModel } from "@/lib/ai/providers";
import { applyStrike, assessCanary, checkSessionCeilings, classifyPrompt, logCanary } from "@/lib/ai/guardrails";
import { evaluatePromptAgainstMutations, resolveActiveMutations } from "@/lib/ai/fault-injector";
import { extractCode, streamCoder } from "@/lib/ai/coder";
import { streamJunior } from "@/lib/ai/auditor";
import { auditStage, parseAuditState, parsePrMetadata } from "@/lib/audit";
import {
  currentModule,
  expireIfNeeded,
  jsonError,
  loadSessionByToken,
  moduleDeadline,
  parseIds,
  parseMutations,
} from "@/lib/session";

type Ctx = { params: Promise<{ token: string }> };

const MAX_PROMPT_CHARS = 6000;
const MAX_CODE_CHARS = 100_000;

/** Surface the underlying provider error to the client in development only. */
const devDetail = (e: unknown) =>
  process.env.NODE_ENV === "development" ? { detail: e instanceof Error ? e.message : String(e) } : undefined;

export async function POST(req: Request, { params }: Ctx) {
  const { token } = await params;
  const body = (await req.json().catch(() => null)) as { prompt?: unknown; code?: unknown } | null;
  const rawPrompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!rawPrompt) return jsonError("Prompt is required.", 400);
  if (rawPrompt.length > MAX_PROMPT_CHARS) return jsonError(`Prompt exceeds ${MAX_PROMPT_CHARS} characters.`, 400);

  const session = await loadSessionByToken(token);
  if (!session) return jsonError("Invalid link.", 404);

  // ── Stage 1: session & ceiling check (against the current module) ──
  await expireIfNeeded(session);
  const fresh = (await loadSessionByToken(token))!;
  const mod = currentModule(fresh);
  if (!mod) return jsonError("No active module.", 403);
  const ceiling = checkSessionCeilings(fresh, mod, moduleDeadline(fresh, mod));
  if (ceiling) return jsonError(ceiling.reason, ceiling.status);
  const company = fresh.assessment.company;

  let gatekeeper, orchestrator, coder;
  try {
    gatekeeper = getLanguageModel(company, "GATEKEEPER");
    orchestrator = getLanguageModel(company, "ORCHESTRATOR", mod.orchestratorModel);
    coder = getLanguageModel(company, "CODER", mod.coderModel);
  } catch (e) {
    return jsonError((e as Error).message, 500);
  }

  // ── Stage 2: canary + prompt-injection pre-flight ──
  // Direct quotes of the visible specification are fine; only watermark/identifier evidence outside
  // quoted spans counts. Everything downstream uses the cleaned prompt (no zero-width chars).
  const canary = assessCanary(rawPrompt, mod.problemMarkdown, mod.canaryToken);
  if (canary.detected) await logCanary(fresh.id, canary.snippet ?? canary.cleanPrompt, canary.reason);
  const candidatePrompt = canary.cleanPrompt;
  if (!candidatePrompt) return jsonError("Prompt is required.", 400);

  let guard;
  try {
    guard = await classifyPrompt(gatekeeper, mod.problemMarkdown, candidatePrompt, mod.mode);
  } catch (e) {
    console.error("[prompt] guardrail classifier failed:", e);
    return jsonError("Could not verify your prompt right now. Please try again.", 502, devDetail(e));
  }

  // A pure "revert / go back to the earlier version" request can't be honored: the coder only sees the current
  // code. Tell the candidate instead of spending a turn or issuing a strike.
  if (guard.result.isPermitted && guard.result.isRevertOnly) {
    return jsonError(
      "The coder only works from the current version of the code and can't restore earlier versions. Describe the change you want from the current code instead (for example, what to remove or fix). No turn was used.",
      409,
      { notice: true },
    );
  }

  // ── Stage 3: strike enforcement ──
  if (!guard.result.isPermitted) {
    const strike = await applyStrike(fresh, candidatePrompt, guard.result);
    return jsonError(strike.message, 400, { strikesRemaining: strike.strikesRemaining, terminated: strike.flagged });
  }

  // ── PR_AUDIT: investigate the junior author (stage 1) or direct a patch (stage 2). No fault injection. ──
  if (mod.mode === "PR_AUDIT") {
    let meta;
    try {
      meta = parsePrMetadata(mod.prMetadata);
    } catch {
      return jsonError("This module is misconfigured.", 500);
    }
    const state = parseAuditState(fresh.auditState);
    const stage = auditStage(state, meta);
    if (stage === "done") return jsonError("This review is complete.", 403);
    const moduleIdx = fresh.currentModuleIndex;
    const turnNo = fresh.turnsUsed + 1;
    const judgeTokens0 = guard.tokens;

    if (stage === 1) {
      const history = await db.sessionTurn.findMany({
        where: { sessionId: fresh.id, moduleIndex: moduleIdx, moderationPassed: true },
        orderBy: { turnNumber: "asc" },
        select: { candidatePrompt: true, responseText: true },
      });
      const result = streamJunior({
        model: coder,
        mod,
        meta,
        code: meta.proposedCode,
        history,
        candidatePrompt,
        onFinish: async ({ text, totalTokens }) => {
          const tokens = totalTokens + judgeTokens0;
          await db.$transaction(async (tx) => {
            const res = await tx.interviewSession.updateMany({
              where: { id: fresh.id, currentModuleIndex: moduleIdx, status: "IN_PROGRESS" },
              data: { turnsUsed: { increment: 1 }, totalTokensUsed: { increment: tokens } },
            });
            if (res.count === 1) {
              await tx.sessionTurn.create({
                data: { sessionId: fresh.id, moduleIndex: moduleIdx, turnNumber: turnNo, candidatePrompt, responseText: text, tokensUsed: tokens },
              });
            }
          });
        },
      });
      return result.toTextStreamResponse({ headers: { "X-Turn-Number": String(turnNo), "X-Audit-Stage": "1", "Cache-Control": "no-store" } });
    }

    // Stage 2: the junior implements exactly what the reviewer asks. No hidden constraints, no injected bugs.
    const clientBuffer = typeof body?.code === "string" && body.code.length <= MAX_CODE_CHARS ? body.code : null;
    const before = clientBuffer ?? fresh.latestCode ?? meta.proposedCode;
    const result = streamCoder({
      model: coder,
      mod,
      activeMutations: [],
      currentCode: before,
      candidatePrompt,
      onFinish: async ({ text, totalTokens }) => {
        const code = extractCode(text);
        const tokens = totalTokens + judgeTokens0;
        await db.$transaction(async (tx) => {
          const res = await tx.interviewSession.updateMany({
            where: { id: fresh.id, currentModuleIndex: moduleIdx, status: "IN_PROGRESS" },
            data: { turnsUsed: { increment: 1 }, totalTokensUsed: { increment: tokens }, latestCode: code },
          });
          if (res.count === 1) {
            await tx.sessionTurn.create({
              data: { sessionId: fresh.id, moduleIndex: moduleIdx, turnNumber: turnNo, candidatePrompt, generatedCode: code, previousCode: before, tokensUsed: tokens },
            });
          }
        });
      },
    });
    return result.toTextStreamResponse({ headers: { "X-Turn-Number": String(turnNo), "X-Audit-Stage": "2", "Cache-Control": "no-store" } });
  }

  // ── Fault injection (requirement-gap logic) ──
  const mutations = parseMutations(mod);
  const activeBefore = parseIds(fresh.activeMutationIds);
  let activeAfter: string[];
  let judgeTokens = 0;
  try {
    if (fresh.turnsUsed === 0) {
      const r = await evaluatePromptAgainstMutations(orchestrator, candidatePrompt, mutations);
      activeAfter = r.activeIds;
      judgeTokens = r.tokens;
    } else {
      const r = await resolveActiveMutations(orchestrator, candidatePrompt, mutations.filter((m) => activeBefore.includes(m.id)));
      activeAfter = r.remainingIds;
      judgeTokens = r.tokens;
    }
  } catch (e) {
    console.error("[prompt] fault-injection judge failed:", e);
    return jsonError("Could not analyze your prompt right now. Please try again.", 502, devDetail(e));
  }

  // ── Stage 4: hardened Target Coder ──
  // HYBRID modules let the candidate edit by hand, so the client's current editor contents are the baseline.
  const clientCode = mod.allowCodeEdit && typeof body?.code === "string" && body.code.length <= MAX_CODE_CHARS ? body.code : null;
  const previousCode = clientCode ?? fresh.latestCode ?? mod.starterCode;
  const turnNumber = fresh.turnsUsed + 1;
  const moduleIndex = fresh.currentModuleIndex;
  const activeMutations = mutations.filter((m) => activeAfter.includes(m.id));

  const result = streamCoder({
    model: coder,
    mod,
    activeMutations,
    currentCode: previousCode,
    candidatePrompt,
    onFinish: async ({ text, totalTokens }) => {
      const code = extractCode(text);
      const tokens = totalTokens + judgeTokens + guard.tokens;
      // Guarded: if the candidate submitted this module while code was streaming, drop the turn.
      await db.$transaction(async (tx) => {
        const res = await tx.interviewSession.updateMany({
          where: { id: fresh.id, currentModuleIndex: moduleIndex, status: "IN_PROGRESS" },
          data: {
            turnsUsed: { increment: 1 },
            totalTokensUsed: { increment: tokens },
            activeMutationIds: activeAfter,
            latestCode: code,
          },
        });
        if (res.count === 1) {
          await tx.sessionTurn.create({
            data: {
              sessionId: fresh.id,
              moduleIndex,
              turnNumber,
              candidatePrompt,
              activeMutationsBefore: activeBefore,
              activeMutationsAfter: activeAfter,
              generatedCode: code,
              previousCode,
              tokensUsed: tokens,
            },
          });
        }
      });
    },
  });

  return result.toTextStreamResponse({ headers: { "X-Turn-Number": String(turnNumber), "Cache-Control": "no-store" } });
}
