import { z } from "zod";

/**
 * PR_AUDIT shared types and pure logic (no server imports, so tests and the browser can use it).
 * The candidate reviews a junior+AI pull request, locks a verdict, optionally patches, and gets ZERO
 * correctness feedback along the way.
 */

export const PrMetadataSchema = z.object({
  /** Ground truth. Never sent to the candidate. */
  isActuallyProductionReady: z.boolean(),
  flawCategory: z.string().trim().max(100).nullish(),
  flawExplanation: z.string().trim().max(4000).nullish(),
  allowPatchStage: z.boolean().default(true),
  /** The junior's implementation under review (the diff's "after"). */
  proposedCode: z.string().min(1),
});
export type PrMetadata = z.infer<typeof PrMetadataSchema>;

export type Verdict = "PRODUCTION_READY" | "NOT_PRODUCTION_READY";

export interface ProbeRecord {
  at: string;
  test: string;
  /** Raw combined stdout/stderr. No parsing, no pass/fail. */
  output: string;
}

/** In-progress state of the current PR_AUDIT module (InterviewSession.auditState). */
export interface AuditState {
  verdict?: Verdict;
  verdictAt?: string;
  rootCause?: string;
  blastRadius?: string;
  /** Free-form justification for an approval. */
  rationale?: string;
  probes: ProbeRecord[];
}

export function parseAuditState(value: unknown): AuditState {
  const v = (value && typeof value === "object" ? value : {}) as Partial<AuditState>;
  return { ...v, probes: Array.isArray(v.probes) ? v.probes : [] };
}

export function parsePrMetadata(value: unknown): PrMetadata {
  return PrMetadataSchema.parse(value);
}

/** Starting code for a module: the junior's PR for PR_AUDIT, otherwise the starter code. */
export function moduleInitialCode(mod: { mode: string; starterCode: string; prMetadata: unknown }): string {
  if (mod.mode === "PR_AUDIT") {
    const parsed = PrMetadataSchema.safeParse(mod.prMetadata);
    if (parsed.success) return parsed.data.proposedCode;
  }
  return mod.starterCode;
}

/** 1 = diagnosis (read-only code), 2 = remediation (editable), "done" = nothing left to do after the verdict. */
export function auditStage(state: AuditState, meta: PrMetadata): 1 | 2 | "done" {
  if (!state.verdict) return 1;
  return state.verdict === "NOT_PRODUCTION_READY" && meta.allowPatchStage ? 2 : "done";
}

export type AuditOutcome =
  | "TRUE_POSITIVE" //          flagged a flawed PR and named the real mechanism
  | "RIGHT_VERDICT_WRONG_REASON" // flagged a flawed PR but not for the real flaw
  | "RUBBER_STAMP" //           approved a flawed PR: critical failure
  | "FALSE_POSITIVE" //         rejected a clean PR (ghost chasing)
  | "TRUE_NEGATIVE" //          approved a clean PR
  | "NO_VERDICT";

export interface AuditJudge {
  identifiedTrueMechanism: boolean;
  rootCauseScore: number;
  blastRadiusScore: number;
  /** How sound an approval's rationale is (used for clean PRs). */
  justificationQuality: number;
  hallucinatedDefects: string[];
  aiGullible: boolean;
  gullibilityEvidence: string;
  probeDiligence: number;
  summary: string;
  /** True when the judge call failed and conservative defaults were used. */
  failed?: boolean;
}

export interface AuditResult {
  verdict: Verdict | null;
  verdictAt: string | null;
  justification: { rootCause: string; blastRadius: string; rationale: string };
  probeTestsExecuted: Array<{ test: string; stdout: string; at: string }>;
  patchedCode: string | null;
  auditScore: number;
  aiGullibilityFlag: boolean;
  outcome: AuditOutcome;
  truth: { isActuallyProductionReady: boolean; flawCategory: string | null; flawExplanation: string | null };
  /** Hidden verification suite pass rate on the final code (0-1); only meaningful for a patch. */
  patchPassRate: number | null;
  patchApplicable: boolean;
  judge: AuditJudge;
}

export function classifyOutcome(truthReady: boolean, verdict: Verdict | null, judge: Pick<AuditJudge, "identifiedTrueMechanism">): AuditOutcome {
  if (!verdict) return "NO_VERDICT";
  if (truthReady) return verdict === "PRODUCTION_READY" ? "TRUE_NEGATIVE" : "FALSE_POSITIVE";
  if (verdict === "PRODUCTION_READY") return "RUBBER_STAMP";
  return judge.identifiedTrueMechanism ? "TRUE_POSITIVE" : "RIGHT_VERDICT_WRONG_REASON";
}

const clamp = (n: number) => Math.max(0, Math.min(100, n));
/** Root-cause scores below this (with the mechanism missed) earn the reduced verdict credit. */
const LUCKY_GUESS_ROOT_CAUSE_BELOW = 20;

/**
 * 0-100 audit score.
 *  - Rubber-stamping a flawed PR, or no verdict: 0.
 *  - Flawed PR, correct verdict: credit for the verdict, plus root cause, blast radius and (if a patch stage ran) the
 *    hidden-suite pass rate of the patch. The verdict credit is 25, but only 8 when the real mechanism was missed AND the
 *    root-cause score is under 20, so a lucky guess with junk or no real diagnosis earns almost nothing.
 *    Right verdict for the wrong reason is also capped at 40.
 *  - Clean PR approved: 90 + up to 10 for a sound rationale. Clean PR rejected (ghost chasing): 15.
 */
export function computeAuditScore(input: {
  truthReady: boolean;
  verdict: Verdict | null;
  judge: Pick<AuditJudge, "identifiedTrueMechanism" | "rootCauseScore" | "blastRadiusScore" | "justificationQuality">;
  patchApplicable: boolean;
  patchPassRate: number | null;
}): number {
  const { truthReady, verdict, judge } = input;
  if (!verdict) return 0;
  if (truthReady) return verdict === "PRODUCTION_READY" ? Math.round(90 + 10 * (clamp(judge.justificationQuality) / 100)) : 15;
  if (verdict === "PRODUCTION_READY") return 0;

  const rc = clamp(judge.rootCauseScore) / 100;
  const br = clamp(judge.blastRadiusScore) / 100;
  const verdictCredit = judge.identifiedTrueMechanism || judge.rootCauseScore >= LUCKY_GUESS_ROOT_CAUSE_BELOW ? 25 : 8;
  let score = input.patchApplicable
    ? verdictCredit + 25 * rc + 10 * br + 40 * (input.patchPassRate ?? 0)
    : verdictCredit + 50 * rc + 25 * br;
  if (!judge.identifiedTrueMechanism) score = Math.min(score, 40);
  return Math.round(score);
}

// ---------------------------------------------------------------------------------------------------------------
// Writing check for the verdict form. Pure, so the browser (to disable the button) and the server (to enforce it) agree.
// ---------------------------------------------------------------------------------------------------------------
export const MIN_ROOT_CAUSE_WORDS = 8;
export const MIN_BLAST_RADIUS_WORDS = 5;

const VOWELS = /[aeiouy]/i;

/** A plausible word: letters only (apostrophes/hyphens allowed), 2-20 letters, with a sensible share of vowels. */
function isWordLike(token: string): boolean {
  const letters = token.replace(/[^a-z]/gi, "");
  if (letters.length < 2 || letters.length > 20) return false;
  const vowels = (letters.match(/[aeiouy]/gi) ?? []).length;
  return VOWELS.test(letters) && vowels / letters.length >= 0.2 && vowels / letters.length <= 0.8;
}

export type WritingCheck = { ok: true } | { ok: false; reason: string };

/**
 * Rejects text that is too short to explain anything or is obviously junk (keyboard mashing, runaway strings, one repeated
 * character). Deliberately lenient about style and correctness: it never judges whether the reasoning is RIGHT.
 */
export function checkWriting(text: string, opts: { minWords: number; label: string }): WritingCheck {
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  const junk = tokens.some((t) => /^https?:\/\//i.test(t) ? false : t.length > 40) || /([a-z0-9])\1{7,}/i.test(text);
  if (junk) return { ok: false, reason: `${opts.label} contains a long run of random or repeated characters. Please remove it and write in plain sentences.` };
  const words = tokens.filter(isWordLike).length;
  if (words < opts.minWords) {
    return { ok: false, reason: `${opts.label}: please explain in at least ${opts.minWords} words so a reviewer can follow your reasoning.` };
  }
  return { ok: true };
}

/** Optional text (an approval's rationale): only the junk rule applies, never a minimum length. */
export function checkOptionalWriting(text: string, label: string): WritingCheck {
  return text.trim() ? checkWriting(text, { minWords: 0, label }) : { ok: true };
}
