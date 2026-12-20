import { describe, expect, it } from "vitest";
import { AssessmentSchema } from "@/lib/assessmentSchema";

const module = {
  mode: "ALGORITHMIC_DSA", title: "Top-K", timeLimitSec: 1200, problemMarkdown: "Find the top K.", testSuiteCode: "import unittest",
};

describe("AssessmentSchema", () => {
  it("accepts a minimal assessment and fills defaults", () => {
    const r = AssessmentSchema.safeParse({ title: "A", totalTimeLimitMinutes: 45, modules: [module] });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.proctoringEnabled).toBe(true);
      expect(r.data.modules[0].maxTurns).toBe(8);
    }
  });
  it("rejects zero modules, bad times and unimplemented modes", () => {
    expect(AssessmentSchema.safeParse({ title: "A", totalTimeLimitMinutes: 45, modules: [] }).success).toBe(false);
    expect(AssessmentSchema.safeParse({ title: "A", totalTimeLimitMinutes: 1, modules: [module] }).success).toBe(false);
    expect(AssessmentSchema.safeParse({ title: "A", totalTimeLimitMinutes: 45, modules: [{ ...module, mode: "CODE_AUDIT" }] }).success).toBe(false);
  });
  it("requires PR metadata, and a flaw description for a flawed PR", () => {
    const pr = { ...module, mode: "PR_AUDIT" };
    expect(AssessmentSchema.safeParse({ title: "A", totalTimeLimitMinutes: 45, modules: [pr] }).success).toBe(false);
    const flawedNoText = { ...pr, prMetadata: { isActuallyProductionReady: false, proposedCode: "x" } };
    expect(AssessmentSchema.safeParse({ title: "A", totalTimeLimitMinutes: 45, modules: [flawedNoText] }).success).toBe(false);
    const ok = { ...pr, prMetadata: { isActuallyProductionReady: false, flawExplanation: "leaks memory", proposedCode: "x" } };
    expect(AssessmentSchema.safeParse({ title: "A", totalTimeLimitMinutes: 45, modules: [ok] }).success).toBe(true);
  });
});
