import { z } from "zod";
import { LANGUAGE_IDS } from "@/lib/languages";
import { SeededMutationsSchema } from "@/lib/types";

/** Total size of example code accepted per request (it is sent to the AI provider). */
export const MAX_EXAMPLE_CHARS = 40_000;

export const DraftRequestSchema = z
  .object({
    language: z.enum(LANGUAGE_IDS),
    // PR review needs a flawed implementation and ground truth, not just tests: not drafted yet.
    mode: z.enum(["STEERING_ONLY", "ALGORITHMIC_DSA", "HYBRID"]),
    /** "assist": the admin gives the question and the AI writes tests. "full": the AI writes the whole question. */
    approach: z.enum(["assist", "full"]).default("assist"),
    title: z.string().trim().max(200).default(""),
    problemMarkdown: z.string().trim().max(20_000).default(""),
    starterCode: z.string().max(50_000).default(""),
    mutations: SeededMutationsSchema.default([]),
    roleBrief: z.string().trim().max(3_000).default(""),
    seniority: z.enum(["junior", "mid", "senior"]).default("mid"),
    exampleCode: z.string().max(MAX_EXAMPLE_CHARS).default(""),
  })
  .superRefine((r, ctx) => {
    if (r.approach === "assist") {
      if (!r.title.trim()) ctx.addIssue({ code: "custom", path: ["title"], message: "Give the question a title first." });
      if (r.problemMarkdown.trim().length < 20) ctx.addIssue({ code: "custom", path: ["problemMarkdown"], message: "Describe the question in a couple of sentences first." });
    } else if (r.roleBrief.trim().length < 10 && !r.exampleCode.trim()) {
      ctx.addIssue({ code: "custom", path: ["roleBrief"], message: "Describe the role (what this person will work on), or upload an example." });
    }
  });
export type DraftRequest = z.infer<typeof DraftRequestSchema>;
