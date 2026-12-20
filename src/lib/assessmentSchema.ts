import { z } from "zod";
import { SeededMutationsSchema } from "@/lib/types";
import { PrMetadataSchema } from "@/lib/audit";
import { LANGUAGE_IDS, LANGUAGES, type LanguageId } from "@/lib/languages";

// TEST_AUTHORING and CODE_AUDIT exist in the schema but have no runtime yet, so they can't be created.
export const ModuleSchema = z.object({
  mode: z.enum(["STEERING_ONLY", "ALGORITHMIC_DSA", "HYBRID", "PR_AUDIT"]),
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional(),
  language: z.enum(LANGUAGE_IDS).default("python"),
  timeLimitSec: z.number().int().min(60).max(4 * 3600),
  maxTurns: z.number().int().min(1).max(30).default(8),
  timeoutMs: z.number().int().min(1000).max(60_000).default(10_000),
  memoryLimitMb: z.number().int().min(64).max(2048).default(256),
  problemMarkdown: z.string().min(1),
  starterCode: z.string().default(""),
  testSuiteCode: z.string().min(1),
  publicTestSuiteCode: z.string().default(""),
  solutionReference: z.string().optional(),
  seededMutations: SeededMutationsSchema.default([]),
  orchestratorModel: z.string().min(1).optional(),
  coderModel: z.string().min(1).optional(),
  tokenCeiling: z.number().int().min(1000).max(1_000_000).optional(),
  /** PR_AUDIT only: ground truth + the junior's implementation. */
  prMetadata: PrMetadataSchema.optional(),
}).superRefine((m, ctx) => {
  if (m.mode === "PR_AUDIT") {
    if (m.language !== "python") ctx.addIssue({ code: "custom", path: ["language"], message: "PR review modules support Python only for now." });
    if (!m.prMetadata) ctx.addIssue({ code: "custom", path: ["prMetadata"], message: "PR review modules need the PR implementation and ground truth." });
    else if (!m.prMetadata.isActuallyProductionReady && !m.prMetadata.flawExplanation)
      ctx.addIssue({ code: "custom", path: ["prMetadata", "flawExplanation"], message: "Describe the flaw so the judge and the junior AI know what it is." });
  }
});

export const AssessmentSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).optional(),
  totalTimeLimitMinutes: z.number().int().min(5).max(480),
  proctoringEnabled: z.boolean().default(true),
  introMessage: z.string().trim().max(5000).optional(),
  modules: z.array(ModuleSchema).min(1).max(10),
});

/** Chat/edit permissions follow from the mode. */
export const FLAGS = {
  STEERING_ONLY: { allowCodeEdit: false, allowModelChat: true },
  ALGORITHMIC_DSA: { allowCodeEdit: true, allowModelChat: false },
  HYBRID: { allowCodeEdit: true, allowModelChat: true },
  // Code is only editable after the verdict is locked; the server enforces the stage.
  PR_AUDIT: { allowCodeEdit: true, allowModelChat: true },
} as const;


/**
 * Message if any module uses a language that needs the custom sandbox image while it is not configured (E2B_TEMPLATE),
 * otherwise null. Pure so it can be tested; callers pass `!!process.env.E2B_TEMPLATE`.
 */
export function unavailableLanguageMessage(modules: Array<{ language: LanguageId }>, templateConfigured: boolean): string | null {
  if (templateConfigured) return null;
  const bad = modules.find((m) => LANGUAGES[m.language].requiresImage);
  return bad ? `${LANGUAGES[bad.language].label} needs the custom sandbox image, which is not set up on this server (see scripts/build-sandbox-image.mjs and E2B_TEMPLATE).` : null;
}
