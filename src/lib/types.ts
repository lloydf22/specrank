import { z } from "zod";

export const SeededMutationSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  requirement: z.string().min(1),
  detectionCriteria: z.string().min(1),
  injectionInstruction: z.string().min(1),
  resolutionCriteria: z.string().min(1),
  linkedTestName: z.string().min(1),
});
export type SeededMutation = z.infer<typeof SeededMutationSchema>;
export const SeededMutationsSchema = z.array(SeededMutationSchema);

export interface TestRunSummary {
  passedCount: number;
  totalCount: number;
  executionTimeMs: number;
  cases: Array<{
    name: string;
    passed: boolean;
    isEdgeCaseTrap: boolean;
    sanitizedTraceback?: string;
  }>;
}

export type TelemetryEventType = "EXTERNAL_PASTE" | "UNTRACKED_PASTE" | "INTERNAL_PASTE" | "TAB_BLUR" | "CANARY_DETECTED" | "ABNORMAL_CADENCE" | "SCREEN_SHARE_STOPPED" | "CAMERA_STOPPED" | "FULLSCREEN_EXIT";
export type TelemetrySeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export const MAX_STRIKES = 3;

/** Telemetry event types, including proctoring (webcam/screen) events. */
export const PROCTOR_EVENT_TYPES = ["OFF_SCREEN_ATTENTION", "BANNED_DEVICE", "UNAUTHORIZED_PERSON"] as const;
export const CLIENT_EVENT_TYPES = [
  "EXTERNAL_PASTE",
  "UNTRACKED_PASTE",
  "INTERNAL_PASTE",
  "TAB_BLUR",
  "CANARY_DETECTED",
  "ABNORMAL_CADENCE",
  "SCREEN_SHARE_STOPPED",
  "CAMERA_STOPPED",
  "FULLSCREEN_EXIT",
] as const;
