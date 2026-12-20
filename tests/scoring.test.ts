import { describe, expect, it } from "vitest";
import { checkOptionalWriting, checkWriting, classifyOutcome, computeAuditScore } from "@/lib/audit";
import { assessTabBlur, summarizeIntegrity } from "@/lib/integrity";
import { assessCanary } from "@/lib/canary";

const judge = (o: Partial<Parameters<typeof computeAuditScore>[0]["judge"]> = {}) => ({
  identifiedTrueMechanism: true, rootCauseScore: 80, blastRadiusScore: 60, justificationQuality: 50, ...o,
});

describe("computeAuditScore", () => {
  it("gives rubber-stamping a flawed PR zero", () => {
    expect(computeAuditScore({ truthReady: false, verdict: "PRODUCTION_READY", judge: judge(), patchApplicable: false, patchPassRate: null })).toBe(0);
  });
  it("gives no verdict zero", () => {
    expect(computeAuditScore({ truthReady: false, verdict: null, judge: judge(), patchApplicable: false, patchPassRate: null })).toBe(0);
  });
  it("pays little for a lucky verdict with a junk diagnosis", () => {
    const s = computeAuditScore({ truthReady: false, verdict: "NOT_PRODUCTION_READY", judge: judge({ identifiedTrueMechanism: false, rootCauseScore: 0, blastRadiusScore: 0 }), patchApplicable: false, patchPassRate: null });
    expect(s).toBe(8);
  });
  it("caps a right verdict for the wrong reason at 40", () => {
    const s = computeAuditScore({ truthReady: false, verdict: "NOT_PRODUCTION_READY", judge: judge({ identifiedTrueMechanism: false, rootCauseScore: 90, blastRadiusScore: 90 }), patchApplicable: false, patchPassRate: null });
    expect(s).toBe(40);
  });
  it("scores approving a clean PR 90-100 and rejecting it 15", () => {
    expect(computeAuditScore({ truthReady: true, verdict: "PRODUCTION_READY", judge: judge({ justificationQuality: 100 }), patchApplicable: false, patchPassRate: null })).toBe(100);
    expect(computeAuditScore({ truthReady: true, verdict: "NOT_PRODUCTION_READY", judge: judge(), patchApplicable: false, patchPassRate: null })).toBe(15);
  });
  it("classifies outcomes", () => {
    expect(classifyOutcome(false, "PRODUCTION_READY", { identifiedTrueMechanism: false })).toBe("RUBBER_STAMP");
    expect(classifyOutcome(true, "NOT_PRODUCTION_READY", { identifiedTrueMechanism: false })).toBe("FALSE_POSITIVE");
    expect(classifyOutcome(false, null, { identifiedTrueMechanism: false })).toBe("NO_VERDICT");
  });
});

describe("verdict writing check", () => {
  const opts = { minWords: 8, label: "Root cause" };
  it("accepts a plain explanation", () => {
    expect(checkWriting("The cache never evicts old keys so memory grows without bound under load", opts).ok).toBe(true);
  });
  it("rejects short, mashed and repeated text", () => {
    expect(checkWriting("it leaks", opts).ok).toBe(false);
    expect(checkWriting("asdfghjklqwertyuiopzxcvbnmasdfghjklqwertyuiopzxcvbnm and more words here to pad it out", opts).ok).toBe(false);
    expect(checkWriting("aaaaaaaaa is the problem here and the rest of this sentence is fine to read", opts).ok).toBe(false);
  });
  it("only junk-checks optional text", () => {
    expect(checkOptionalWriting("", "Rationale").ok).toBe(true);
    expect(checkOptionalWriting("ok", "Rationale").ok).toBe(true);
    expect(checkOptionalWriting("zzzzzzzzzz", "Rationale").ok).toBe(false);
  });
});

describe("integrity", () => {
  it("is clean with nothing notable", () => {
    expect(summarizeIntegrity({ status: "COMPLETED", strikeCount: 0, integrityPenalty: 0, events: [{ eventType: "INTERNAL_PASTE", severity: "LOW" }] }).level).toBe("clean");
  });
  it("is review for a MEDIUM event (e.g. someone in the doorway)", () => {
    expect(summarizeIntegrity({ status: "COMPLETED", strikeCount: 0, integrityPenalty: 5, events: [{ eventType: "UNAUTHORIZED_PERSON", severity: "MEDIUM" }] }).level).toBe("review");
  });
  it("is flagged for a canary hit or two CRITICAL events", () => {
    expect(summarizeIntegrity({ status: "COMPLETED", strikeCount: 0, integrityPenalty: 0, events: [{ eventType: "CANARY_DETECTED", severity: "HIGH" }] }).level).toBe("flagged");
    expect(summarizeIntegrity({ status: "COMPLETED", strikeCount: 0, integrityPenalty: 0, events: [{ eventType: "X", severity: "CRITICAL" }, { eventType: "Y", severity: "CRITICAL" }] }).level).toBe("flagged");
  });
  it("only escalates tab switching in aggregate", () => {
    const one = [{ eventType: "TAB_BLUR", metadata: { timeSinceBlurMs: 60_000 } }];
    const start = new Date(0);
    expect(assessTabBlur(one, start, new Date(3_600_000)).exceeded).toBe(false);
    const many = Array.from({ length: 11 }, () => ({ eventType: "TAB_BLUR", metadata: { timeSinceBlurMs: 1000 } }));
    expect(assessTabBlur(many, start, new Date(3_600_000)).exceeded).toBe(true);
  });
});

describe("canary", () => {
  it("flags the hidden identifier", () => {
    expect(assessCanary("please use _ctx_abc1 here", "Build a rate limiter", "_ctx_abc1").detected).toBe(true);
  });
  it("does not flag an ordinary prompt", () => {
    expect(assessCanary("Build a rate limiter with a sliding window", "Build a rate limiter", "_ctx_abc1").detected).toBe(false);
  });
});

import { csvCell, toCsv } from "@/lib/csv";

describe("csv", () => {
  it("quotes commas, quotes and newlines", () => {
    expect(csvCell('a,"b"\nc')).toBe('"a,""b""\nc"');
  });
  it("neutralises spreadsheet formulas in text but leaves numbers alone", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("-5 apples")).toBe("'-5 apples");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell(null)).toBe("");
  });
  it("writes header and rows with CRLF", () => {
    expect(toCsv(["a", "b"], [[1, "x"]])).toBe("a,b\r\n1,x\r\n");
  });
});

import { vi } from "vitest";
vi.mock("@e2b/code-interpreter", () => ({ Sandbox: {} }));

describe("sanitizeTraceback (hidden tests must not leak)", () => {
  it("drops test_suite frames together with their source and caret lines", async () => {
    const { sanitizeTraceback } = await import("@/lib/sandbox/runner");
    const tb = [
      "Traceback (most recent call last):",
      '  File "/home/user/test_suite.py", line 12, in test_x',
      "    c = TTLCache(2, 10, clock=FakeClock())",
      "    ~~~~~~~~^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^",
      '  File "/home/user/solution.py", line 6, in __init__',
      "    raise NotImplementedError",
      "NotImplementedError",
    ].join("\n");
    const out = sanitizeTraceback(tb)!;
    expect(out).not.toContain("TTLCache(2, 10");
    expect(out).not.toContain("test_suite.py");
    expect(out).not.toContain("~~~~");
    expect(out).toContain("solution.py");
    expect(out).toContain("raise NotImplementedError");
  });
});
