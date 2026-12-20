import type { SessionStatus } from "@prisma/client";

/** Aggregate tab-switching thresholds. Individual switches, however long, are never penalized. */
const MAX_TAB_SWITCHES = 10;
const MAX_AWAY_RATIO = 0.4;

export interface TabBlurAssessment {
  switches: number;
  awayMs: number;
  /** awayMs / session elapsed time (0 if elapsed is unknown) */
  ratio: number;
  exceeded: boolean;
}

/**
 * Escalates tab behavior only at the macro level: more than 10 switches, or more than 40% of the
 * session spent unfocused. TAB_BLUR events carry the away duration in `timeSinceBlurMs`.
 */
export function assessTabBlur(
  events: Array<{ eventType: string; metadata?: unknown }>,
  startedAt: Date | null,
  endedAt: Date | null,
): TabBlurAssessment {
  const blurs = events.filter((e) => e.eventType === "TAB_BLUR");
  const awayMs = blurs.reduce((sum, e) => {
    const v = (e.metadata as { timeSinceBlurMs?: unknown } | null | undefined)?.timeSinceBlurMs;
    return sum + (typeof v === "number" ? v : 0);
  }, 0);
  const elapsed = startedAt ? (endedAt ?? new Date()).getTime() - startedAt.getTime() : 0;
  const ratio = elapsed > 0 ? awayMs / elapsed : 0;
  return { switches: blurs.length, awayMs, ratio, exceeded: blurs.length > MAX_TAB_SWITCHES || ratio > MAX_AWAY_RATIO };
}

export type IntegrityLevel = "clean" | "review" | "flagged";

export interface IntegritySummary {
  level: IntegrityLevel;
  /** HIGH + CRITICAL events */
  high: number;
  /** MEDIUM events (e.g. untracked pastes, long tab switches, abnormal cadence) */
  medium: number;
  canary: boolean;
  strikes: number;
}

/** Penalty at or above which a session is treated as flagged. */
const FLAGGED_PENALTY = 30;
/** Number of HIGH/CRITICAL events at or above which a session is treated as flagged. */
const FLAGGED_HIGH_EVENTS = 2;

/**
 * - flagged: terminated for abuse, canary hit, repeated HIGH/CRITICAL events, or a heavy penalty. Likely cheating.
 * - review:  something suspicious but not conclusive (any HIGH, MEDIUM events, guardrail strikes, any penalty).
 * - clean:   nothing notable (INTERNAL_PASTE and brief tab switches do not count).
 */
export function summarizeIntegrity(input: {
  status: SessionStatus;
  strikeCount: number;
  integrityPenalty: number;
  events: Array<{ eventType: string; severity: string; metadata?: unknown }>;
  startedAt?: Date | null;
  completedAt?: Date | null;
  /** Set by confirmed proctoring incidents. */
  needsReview?: boolean;
}): IntegritySummary {
  const high = input.events.filter((e) => e.severity === "HIGH" || e.severity === "CRITICAL").length;
  const tabs = assessTabBlur(input.events, input.startedAt ?? null, input.completedAt ?? null);
  // Standalone TAB_BLUR events are LOW; only excessive aggregate tab switching counts as one MEDIUM signal.
  const medium = input.events.filter((e) => e.severity === "MEDIUM" && e.eventType !== "TAB_BLUR").length + (tabs.exceeded ? 1 : 0);
  const canary = input.events.some((e) => e.eventType === "CANARY_DETECTED");

  let level: IntegrityLevel = "clean";
  if (high > 0 || medium > 0 || input.strikeCount > 0 || input.integrityPenalty > 0 || input.needsReview) level = "review";
  if (
    input.status === "FLAGGED_FOR_ABUSE" ||
    canary ||
    high >= FLAGGED_HIGH_EVENTS ||
    input.integrityPenalty >= FLAGGED_PENALTY
  ) {
    level = "flagged";
  }
  return { level, high, medium, canary, strikes: input.strikeCount };
}
