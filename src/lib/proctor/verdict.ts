import { z } from "zod";

/** Where an extra person is relative to the candidate (only meaningful for UNAUTHORIZED_PERSON). */
export const PersonPositionSchema = z.enum(["AT_DESK", "BACKGROUND", "NONE"]);

// Tier-2 verdict schema (snake_case as specified).
export const VerdictSchema = z.object({
  is_violation: z.boolean(),
  severity: z.enum(["LOW", "MEDIUM", "CRITICAL"]),
  violation_type: z.enum(["OFF_SCREEN_ATTENTION", "BANNED_DEVICE", "UNAUTHORIZED_PERSON", "NONE"]),
  /** AT_DESK: next to / leaning over / seated beside the candidate. BACKGROUND: doorway, passing through, across the room. */
  person_position: PersonPositionSchema,
  rationale: z.string(),
});
export type Verdict = z.infer<typeof VerdictSchema>;

/**
 * Severity for an extra person is decided here from where they are, not by the model, so the policy is deterministic:
 *  - AT_DESK (next to the candidate, able to read or help)  -> CRITICAL
 *  - BACKGROUND (doorway, walking in, across the room)      -> MEDIUM: an admin reviews it, no heavy penalty
 * Anything unclear is treated as BACKGROUND (a human looks) rather than silently CRITICAL or ignored.
 */
export function normalizeVerdict(v: Verdict): Verdict {
  if (!v.is_violation || v.violation_type === "NONE") return v;
  if (v.violation_type !== "UNAUTHORIZED_PERSON") return v;
  return { ...v, severity: v.person_position === "AT_DESK" ? "CRITICAL" : "MEDIUM" };
}

export function personReviewReason(v: Verdict): string {
  return v.person_position === "AT_DESK"
    ? `Another person was at the candidate's desk (next to them, in a position to see the screen or help): ${v.rationale}`
    : `Another person appeared in the background (doorway or passing through, not at the desk): ${v.rationale}`;
}
