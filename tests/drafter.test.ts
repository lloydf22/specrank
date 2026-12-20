import { describe, expect, it, vi } from "vitest";
import { LANGUAGES, isLanguageId, languageInfo } from "@/lib/languages";
import { AssessmentSchema } from "@/lib/assessmentSchema";
import { buildDraftPrompt, draftWithValidation, normalizeDraft, validateDraft, type Draft, type DraftInput, type RunFn } from "@/lib/ai/testDrafter";
import { DraftRequestSchema } from "@/lib/ai/draftRequest";
import type { SeededMutation, TestRunSummary } from "@/lib/types";

vi.mock("@e2b/code-interpreter", () => ({ Sandbox: {} }));

const mutation: SeededMutation = {
  id: "no-tie-break", name: "Ties", requirement: "ties go to the smaller value", detectionCriteria: "d",
  injectionInstruction: "break ties arbitrarily", resolutionCriteria: "r", linkedTestName: "test_ties_prefer_smaller",
};
const input = (over: Partial<DraftInput> = {}): DraftInput => ({ language: "javascript", mode: "STEERING_ONLY", title: "Top K", problemMarkdown: "Return the k most frequent values, ties to the smaller one.", starterCode: "", mutations: [], ...over });
const draft = (over: Partial<Draft> = {}): Draft => ({ title: "T", problemMarkdown: "p", starterCode: "", hiddenTests: "T", publicTests: "", referenceSolution: "R", mutations: [], buggyVariants: [], plainEnglish: "x", testDescriptions: [], notes: "n", ...over });
const summary = (cases: Array<[string, boolean]>): TestRunSummary => ({
  passedCount: cases.filter((c) => c[1]).length, totalCount: cases.length, executionTimeMs: 1,
  cases: cases.map(([name, passed]) => ({ name, passed, isEdgeCaseTrap: false, sanitizedTraceback: passed ? undefined : "AssertionError: nope" })),
});

describe("languages", () => {
  it("knows python and javascript and falls back to python for anything else", () => {
    expect(isLanguageId("javascript")).toBe(true);
    expect(isLanguageId("swift")).toBe(false);
    expect(languageInfo("javascript").solutionFile).toBe("solution.mjs");
    expect(languageInfo("swift")).toBe(LANGUAGES.python);
    expect(languageInfo(undefined)).toBe(LANGUAGES.python);
  });
});

describe("module language in the assessment schema", () => {
  const mod = (over: Record<string, unknown> = {}) => ({ mode: "ALGORITHMIC_DSA", title: "T", timeLimitSec: 600, problemMarkdown: "p", testSuiteCode: "t", ...over });
  const parse = (m: unknown) => AssessmentSchema.safeParse({ title: "A", totalTimeLimitMinutes: 30, modules: [m] });
  it("defaults to python and accepts javascript", () => {
    const d = parse(mod());
    expect(d.success && d.data.modules[0].language).toBe("python");
    const j = parse(mod({ language: "javascript" }));
    expect(j.success && j.data.modules[0].language).toBe("javascript");
  });
  it("rejects unknown languages, and PR review outside python", () => {
    expect(parse(mod({ language: "swift" })).success).toBe(false);
    const pr = { mode: "PR_AUDIT", language: "javascript", prMetadata: { isActuallyProductionReady: true, proposedCode: "x" } };
    expect(parse(mod(pr)).success).toBe(false);
    expect(parse(mod({ ...pr, language: "python" })).success).toBe(true);
  });
});

describe("sanitizeTraceback for JavaScript", () => {
  it("drops test-file frames but keeps solution frames that follow them", async () => {
    const { sanitizeTraceback } = await import("@/lib/sandbox/runner");
    const tb = ["Error: boom", "    at test_x (file:///home/user/test_suite.mjs:9:5)", "    at topK (file:///home/user/solution.mjs:4:11)", "    at Object.fn (file:///home/user/solution.mjs:8:2)"].join("\n");
    const out = sanitizeTraceback(tb, "javascript")!;
    expect(out).not.toContain("test_suite.mjs");
    expect(out).toContain("solution.mjs:4:11");
    expect(out).toContain("solution.mjs:8:2");
  });
});

describe("buildDraftPrompt", () => {
  it("carries the language's test conventions and file names", () => {
    const { system } = buildDraftPrompt(input());
    expect(system).toContain("single object named `tests`");
    expect(system).toContain("solution.mjs");
    expect(buildDraftPrompt(input({ language: "python" })).system).toContain("unittest");
  });
  it("asks for mutation-linked tests and buggy variants only when mutations exist", () => {
    const withM = buildDraftPrompt(input({ mutations: [mutation] }));
    expect(withM.system).toContain("EXACTLY its linkedTestName");
    expect(withM.user).toContain("test_ties_prefer_smaller");
    expect(buildDraftPrompt(input({ mode: "ALGORITHMIC_DSA" })).system).toContain("There are no mutations");
  });
  it("adds a performance test for algorithmic modules and public examples for non-steering", () => {
    expect(buildDraftPrompt(input({ mode: "ALGORITHMIC_DSA" })).system).toContain("performance test");
    expect(buildDraftPrompt(input({ mode: "STEERING_ONLY" })).system).toContain("publicTests must be an empty string");
    expect(buildDraftPrompt(input({ mode: "HYBRID" })).system).toContain("2-3 simple example tests");
  });
  it("includes the failures and previous draft when repairing", () => {
    const { user } = buildDraftPrompt(input(), { problems: ["reference fails test_a"], previous: draft() });
    expect(user).toContain("reference fails test_a");
    expect(user).toContain("PREVIOUS DRAFT");
  });
});

describe("validateDraft", () => {
  it("accepts a draft whose reference passes everything and whose flaw is caught", async () => {
    const run: RunFn = async (code) => (code === "BUGGY" ? summary([["test_a", true], ["test_b", true], ["test_ties_prefer_smaller", false]]) : summary([["test_a", true], ["test_b", true], ["test_ties_prefer_smaller", true]]));
    const v = await validateDraft(draft({ mutations: [mutation], buggyVariants: [{ mutationId: "no-tie-break", code: "BUGGY" }] }), input({ mutations: [mutation] }), run);
    expect(v.ok).toBe(true);
    expect(v.mutationChecks[0]).toMatchObject({ testExists: true, caughtOnBuggy: true });
  });
  it("flags a reference that fails its own tests", async () => {
    const v = await validateDraft(draft(), input(), async () => summary([["test_a", true], ["test_b", false], ["test_c", true]]));
    expect(v.ok).toBe(false);
    expect(v.problems[0]).toMatch(/fails 1 of its own 3/);
  });
  it("flags a load/syntax failure", async () => {
    const run: RunFn = async () => ({ ...summary([["__load_error__", false]]), cases: [{ name: "__load_error__", passed: false, isEdgeCaseTrap: false, sanitizedTraceback: "SyntaxError: x" }] });
    const v = await validateDraft(draft(), input(), run);
    expect(v.ok).toBe(false);
    expect(v.problems[0]).toMatch(/failed to load or run/);
  });
  it("flags a missing linked test, a missing buggy variant, and a test that does not catch the flaw", async () => {
    const pass = async () => summary([["test_a", true], ["test_b", true], ["test_c", true]]);
    expect((await validateDraft(draft({ mutations: [mutation] }), input({ mutations: [mutation] }), pass)).problems.join(" ")).toMatch(/No test is named "test_ties_prefer_smaller"/);
    const withTest: RunFn = async () => summary([["test_a", true], ["test_b", true], ["test_ties_prefer_smaller", true]]);
    expect((await validateDraft(draft({ mutations: [mutation] }), input({ mutations: [mutation] }), withTest)).problems.join(" ")).toMatch(/No buggy variant/);
    const uncaught = await validateDraft(draft({ mutations: [mutation], buggyVariants: [{ mutationId: "no-tie-break", code: "BUGGY" }] }), input({ mutations: [mutation] }), withTest);
    expect(uncaught.problems.join(" ")).toMatch(/does not fail on the variant/);
    expect(uncaught.mutationChecks[0].caughtOnBuggy).toBe(false);
  });
  it("warns when the unsolved starter already passes everything, and when there are very few tests", async () => {
    const v = await validateDraft(draft({ starterCode: "stub" }), input({ starterCode: "stub" }), async () => summary([["test_a", true]]));
    expect(v.warnings.join(" ")).toMatch(/already passes every hidden test/);
    expect(v.warnings.join(" ")).toMatch(/Only 1 hidden test/);
  });
  it("requires drafted public tests to pass on the reference", async () => {
    const run: RunFn = async (_c, tests) => (tests === "PUBLIC" ? summary([["test_p", false]]) : summary([["a", true], ["b", true], ["c", true]]));
    const v = await validateDraft(draft({ publicTests: "PUBLIC" }), input({ mode: "ALGORITHMIC_DSA" }), run);
    expect(v.ok).toBe(false);
    expect(v.problems.join(" ")).toMatch(/public example tests/);
  });
});

describe("draftWithValidation", () => {
  const good: RunFn = async () => summary([["a", true], ["b", true], ["c", true]]);
  const bad: RunFn = async () => summary([["a", true], ["b", false], ["c", true]]);
  it("returns first-try success without repairing", async () => {
    const fn = vi.fn(async () => draft());
    const r = await draftWithValidation({ model: {} as never, input: input(), run: good, draft: fn });
    expect(r.attempts).toBe(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });
  it("repairs using the failures, then succeeds", async () => {
    let n = 0;
    const run: RunFn = async () => (++n <= 1 ? summary([["a", true], ["b", false], ["c", true]]) : summary([["a", true], ["b", true], ["c", true]]));
    const fn = vi.fn(async () => draft());
    const r = await draftWithValidation({ model: {} as never, input: input(), run, draft: fn });
    expect(r.attempts).toBe(2);
    expect(r.validation.ok).toBe(true);
    expect(fn.mock.calls[1][2]).toMatchObject({ problems: [expect.stringMatching(/fails 1 of its own 3/)] });
  });
  it("stops after the repair cap and returns the failing draft for the admin to see", async () => {
    const fn = vi.fn(async () => draft());
    const r = await draftWithValidation({ model: {} as never, input: input(), run: bad, draft: fn, maxRepairs: 2 });
    expect(r.attempts).toBe(3);
    expect(r.validation.ok).toBe(false);
  });
  it("does not start another repair round past the time budget", async () => {
    const fn = vi.fn(async () => draft());
    const r = await draftWithValidation({ model: {} as never, input: input(), run: bad, draft: fn, budgetMs: -1 });
    expect(r.attempts).toBe(1);
  });
});

describe("sanitizeDiagnostics (compiler output must not quote hidden tests)", () => {
  it("keeps only the message of a gcc diagnostic in a hidden file, and drops its quoted source and notes", async () => {
    const { sanitizeDiagnostics } = await import("@/lib/sandbox/runner");
    const gcc = [
      "In file included from test_suite.c:1:",
      "solution.c:3:5: error: expected ';' before '}' token",
      "    3 |     return 0 }",
      "      |              ^",
      "test_suite.c: In function 'test_basic':",
      "test_suite.c:14:5: error: implicit declaration of function 'top_k' [-Wimplicit-function-declaration]",
      "   14 |     ASSERT_EQ_INT(top_k(a, 4), SECRET_EXPECTED_VALUE, \"x\");",
      "      |     ^~~~~~~~~~~~~",
      "testkit.h:18:23: note: in expansion of macro 'ASSERT_EQ_INT'",
      "   18 | #define ASSERT_EQ_INT(actual, expected, msg) do { long long tk_a = 1; } while (0)",
      "      |                       ^~~",
    ].join("\n");
    const out = sanitizeDiagnostics(gcc, ["test_suite.c", "testkit.h"]);
    expect(out).toContain("solution.c:3:5: error: expected ';'");
    expect(out).toContain("return 0 }"); // the candidate's own code is kept
    expect(out).toContain("error: implicit declaration of function 'top_k'");
    expect(out).not.toContain("SECRET_EXPECTED_VALUE");
    expect(out).not.toContain("ASSERT_EQ_INT");
    expect(out).not.toContain("test_suite.c");
    expect(out).not.toContain("testkit.h");
  });
  it("handles javac, keeping symbol/location detail but not the quoted test line", async () => {
    const { sanitizeDiagnostics } = await import("@/lib/sandbox/runner");
    const javac = [
      "TestSuite.java:5: error: cannot find symbol",
      "  public static void test_x() { Assert.equals(Solution.top(SECRET_INPUT), 3, \"m\"); }",
      "                                                        ^",
      "  symbol:   method top(int[])",
      "  location: class Solution",
      "Solution.java:2: error: ';' expected",
      "  int x = 1",
      "           ^",
      "2 errors",
    ].join("\n");
    const out = sanitizeDiagnostics(javac, ["TestSuite.java", "TestRunner", "Assert.java"]);
    expect(out).toContain("error: cannot find symbol");
    expect(out).toContain("symbol:   method top(int[])");
    expect(out).toContain("location: class Solution");
    expect(out).not.toContain("SECRET_INPUT");
    expect(out).toContain("int x = 1"); // candidate's own line kept
    expect(out).toContain("2 errors");
  });
  it("drops runtime frames of hidden files without eating the candidate's frames", async () => {
    const { sanitizeTraceback } = await import("@/lib/sandbox/runner");
    const tb = ["java.lang.IllegalStateException: boom", "    at Solution.top(Solution.java:3)", "    at TestSuite.test_x(TestSuite.java:9)", "    at Solution.other(Solution.java:7)"].join("\n");
    const out = sanitizeTraceback(tb, "java")!;
    expect(out).toContain("Solution.top");
    expect(out).toContain("Solution.other");
    expect(out).not.toContain("TestSuite");
  });
});

describe("sanitizeDiagnostics for the other toolchains", () => {
  it("drops kotlinc's unindented quoted source line and caret", async () => {
    const { sanitizeDiagnostics } = await import("@/lib/sandbox/runner");
    const kt = [
      "TestSuite.kt:3:46: error: unresolved reference 'maxSubarraySum'.",
      "fun test_marker() { val SECRET_KT = intArrayOf(5, 5); assertEquals(maxSubarraySum(SECRET_KT), 10, \"m\") }",
      "                                                                   ^^^^^^^^^^^^^^",
      "Solution.kt:1:5: error: expecting a top level declaration",
      "val x = ",
      "        ^",
    ].join("\n");
    const out = sanitizeDiagnostics(kt, ["TestSuite.kt", "testkit.kt"]);
    expect(out).toContain("error: unresolved reference 'maxSubarraySum'.");
    expect(out).not.toContain("SECRET_KT");
    expect(out).toContain("Solution.kt:1:5: error: expecting a top level declaration");
    expect(out).toContain("val x = "); // the candidate's own quoted line stays
  });
  it("keeps only the message for Go, C#, Dart, PHP and rustc locations in hidden files", async () => {
    const { sanitizeDiagnostics } = await import("@/lib/sandbox/runner");
    const go = sanitizeDiagnostics("# command-line-arguments\n./test_suite.go:12:5: undefined: MaxSubarraySum", ["test_suite.go", "testkit.go"]);
    expect(go).toContain("error: undefined: MaxSubarraySum");
    expect(go).not.toContain("test_suite.go");
    const cs = sanitizeDiagnostics("/home/user/TestSuite.cs(12,5): error CS0103: The name 'x' does not exist in the current context [/home/user/test.csproj]", ["TestSuite.cs"]);
    expect(cs).toContain("error: The name 'x' does not exist");
    expect(cs).not.toContain("TestSuite.cs");
    const dart = sanitizeDiagnostics("test_suite.dart:5:3: Error: Method not found: 'foo'.\n  foo(SECRET_DART);\n  ^^^", ["test_suite.dart"]);
    expect(dart).toContain("error: Method not found: 'foo'.");
    expect(dart).not.toContain("SECRET_DART");
    const php = sanitizeDiagnostics("PHP Fatal error:  Uncaught Error: Call to undefined function max() in /home/user/test_suite.php:4", ["test_suite.php"]);
    expect(php).not.toContain("test_suite.php");
    const phpParse = sanitizeDiagnostics("PHP Parse error:  syntax error, unexpected token \"}\" in /home/user/test_suite.php on line 7", ["test_suite.php"]);
    expect(phpParse).toContain("syntax error, unexpected token");
    expect(phpParse).not.toContain("test_suite.php");
    const rust = sanitizeDiagnostics([
      "error[E0425]: cannot find function `max_subarray_sum` in this scope",
      " --> test_suite.rs:4:33",
      "  |",
      "4 | fn test_x() { let SECRET_RS = 1; max_subarray_sum(SECRET_RS); }",
      "  |                                  ^^^^^^^^^^^^^^^^ not found in this scope",
      "",
      "error: aborting due to 1 previous error",
    ].join("\n"), ["test_suite.rs", "testkit.rs", "main.rs"]);
    expect(rust).toContain("error[E0425]: cannot find function `max_subarray_sum` in this scope");
    expect(rust).not.toContain("SECRET_RS");
    expect(rust).not.toContain("test_suite.rs");
    expect(rust).toContain("aborting due to 1 previous error");
  });
});

describe("language availability", () => {
  it("only offers image languages when the custom sandbox image is configured", async () => {
    const { availableLanguageIds } = await import("@/lib/languages");
    const { unavailableLanguageMessage } = await import("@/lib/assessmentSchema");
    expect(availableLanguageIds(false)).toEqual(["python", "javascript", "typescript", "java", "c", "cpp", "html", "sql", "bash"]);
    expect(availableLanguageIds(true)).toContain("go");
    expect(availableLanguageIds(true)).toContain("kotlin");
    expect(unavailableLanguageMessage([{ language: "python" }, { language: "java" }], false)).toBeNull();
    expect(unavailableLanguageMessage([{ language: "python" }, { language: "rust" }], false)).toMatch(/Rust needs the custom sandbox image/);
    expect(unavailableLanguageMessage([{ language: "rust" }], true)).toBeNull();
  });
  it("gives every language the files, hints and conventions the runner and AI need", async () => {
    const { LANGUAGE_IDS, LANGUAGES } = await import("@/lib/languages");
    for (const id of LANGUAGE_IDS) {
      const l = LANGUAGES[id];
      expect(l.solutionFile, id).toMatch(/\./);
      expect(l.testFile, id).toMatch(/\./);
      expect(l.monaco, id).toBeTruthy();
      expect(l.testConventions.length, id).toBeGreaterThan(80);
      expect(l.testExample.length, id).toBeGreaterThan(20);
      expect(typeof l.coderHint, id).toBe("string");
    }
  });
});

describe("DraftRequestSchema", () => {
  const base = { language: "python", mode: "STEERING_ONLY" };
  it("assist needs a title and a real description", () => {
    expect(DraftRequestSchema.safeParse({ ...base, approach: "assist" }).success).toBe(false);
    expect(DraftRequestSchema.safeParse({ ...base, approach: "assist", title: "T", problemMarkdown: "short" }).success).toBe(false);
    expect(DraftRequestSchema.safeParse({ ...base, approach: "assist", title: "T", problemMarkdown: "Implement a function that counts things." }).success).toBe(true);
  });
  it("assist is the default, and full needs a role description or an example", () => {
    expect(DraftRequestSchema.safeParse({ ...base }).success).toBe(false);
    expect(DraftRequestSchema.safeParse({ ...base, approach: "full" }).success).toBe(false);
    expect(DraftRequestSchema.safeParse({ ...base, approach: "full", roleBrief: "short" }).success).toBe(false);
    expect(DraftRequestSchema.safeParse({ ...base, approach: "full", roleBrief: "A backend engineer building payment APIs" }).success).toBe(true);
    expect(DraftRequestSchema.safeParse({ ...base, approach: "full", exampleCode: "def f(): pass" }).success).toBe(true);
  });
  it("caps example size, restricts modes, and defaults seniority", () => {
    expect(DraftRequestSchema.safeParse({ ...base, approach: "full", exampleCode: "x".repeat(40_001) }).success).toBe(false);
    expect(DraftRequestSchema.safeParse({ language: "python", mode: "PR_AUDIT", approach: "full", roleBrief: "A backend engineer building payment APIs" }).success).toBe(false);
    const ok = DraftRequestSchema.safeParse({ ...base, approach: "full", roleBrief: "A backend engineer building payment APIs" });
    expect(ok.success && ok.data.seniority).toBe("mid");
  });
});

describe("normalizeDraft (the admin's inputs win over the model's)", () => {
  const raw = (over: Record<string, unknown> = {}) => ({
    title: "AI title", problemMarkdown: "AI problem text that is long enough to count as a real question.", starterCode: "AI starter",
    hiddenTests: "T", publicTests: "P", referenceSolution: "R", buggyVariants: [], plainEnglish: "x", testDescriptions: [], notes: "n",
    mutations: [{ id: "A", name: "n", requirement: "r", detectionCriteria: "d", injectionInstruction: "i", resolutionCriteria: "c", linkedTestName: "test_a" }], ...over,
  });
  it("assist keeps the admin's title, problem and starter", () => {
    const d = normalizeDraft(raw() as never, input({ approach: "assist", title: "Mine", problemMarkdown: "My problem", starterCode: "my starter", mode: "ALGORITHMIC_DSA" }));
    expect([d.title, d.problemMarkdown, d.starterCode]).toEqual(["Mine", "My problem", "my starter"]);
  });
  it("full takes the AI's question", () => {
    const d = normalizeDraft(raw() as never, input({ approach: "full", title: "", problemMarkdown: "", mode: "ALGORITHMIC_DSA" }));
    expect([d.title, d.starterCode]).toEqual(["AI title", "AI starter"]);
    expect(d.problemMarkdown).toMatch(/AI problem/);
  });
  it("algorithmic questions never carry mutations; steering ones keep valid, unique, linked proposals only", () => {
    expect(normalizeDraft(raw() as never, input({ approach: "full", mode: "ALGORITHMIC_DSA" })).mutations).toEqual([]);
    const bad = raw({ mutations: [
      { id: "A", name: "n", requirement: "r", detectionCriteria: "d", injectionInstruction: "i", resolutionCriteria: "c", linkedTestName: "test_a" },
      { id: "A", name: "dup", requirement: "r", detectionCriteria: "d", injectionInstruction: "i", resolutionCriteria: "c", linkedTestName: "test_b" },
      { id: "B", name: "", requirement: "r", detectionCriteria: "d", injectionInstruction: "i", resolutionCriteria: "c", linkedTestName: "test_c" },
      { id: "C", name: "n", requirement: "r", detectionCriteria: "d", injectionInstruction: "i", resolutionCriteria: "c", linkedTestName: "helper_not_a_test" },
    ], buggyVariants: [{ mutationId: "A", code: "x" }, { mutationId: "Z", code: "y" }] });
    const d = normalizeDraft(bad as never, input({ approach: "full", mode: "STEERING_ONLY" }));
    expect(d.mutations.map((m) => m.id)).toEqual(["A"]);
    expect(d.buggyVariants.map((v) => v.mutationId)).toEqual(["A"]);
  });
  it("the admin's own complete mutations are kept and the AI's are ignored", () => {
    const d = normalizeDraft(raw() as never, input({ approach: "full", mode: "HYBRID", mutations: [mutation] }));
    expect(d.mutations).toEqual([mutation]);
  });
  it("steering questions have no public tests", () => {
    expect(normalizeDraft(raw() as never, input({ approach: "full", mode: "STEERING_ONLY" })).publicTests).toBe("");
  });
});

describe("buildDraftPrompt for the new approaches", () => {
  it("full asks the AI to write the question and states the role and seniority", () => {
    const { system, user } = buildDraftPrompt(input({ approach: "full", title: "", problemMarkdown: "", roleBrief: "Backend engineer building payment APIs", seniority: "senior", mode: "HYBRID" }));
    expect(system).toContain("YOU ALSO WRITE THE QUESTION");
    expect(system).toContain("Senior level");
    expect(user).toContain("Backend engineer building payment APIs");
    expect(user).toContain("SENIORITY: senior");
  });
  it("assist tells the AI to keep the admin's text", () => {
    expect(buildDraftPrompt(input({ approach: "assist" })).system).toContain("EXACTLY as given");
  });
  it("example code is framed as a reference to derive an original question from, never to copy", () => {
    const { system, user } = buildDraftPrompt(input({ approach: "full", roleBrief: "x".repeat(12), exampleCode: "def secret_company_fn(): pass" }));
    expect(system).toContain("NOT something to copy");
    expect(system).toContain("Do not reuse its identifiers");
    expect(user).toContain("secret_company_fn");
    expect(buildDraftPrompt(input({ approach: "full", roleBrief: "x".repeat(12) })).system).not.toContain("EXAMPLE CODE FROM THE HIRING TEAM");
  });
  it("proposes planted flaws for steering/hybrid when none are given, not for algorithmic", () => {
    expect(buildDraftPrompt(input({ mode: "STEERING_ONLY" })).system).toContain("PLANTED FLAWS");
    expect(buildDraftPrompt(input({ mode: "HYBRID" })).system).toContain("PLANTED FLAWS");
    expect(buildDraftPrompt(input({ mode: "ALGORITHMIC_DSA" })).system).not.toContain("PLANTED FLAWS");
    expect(buildDraftPrompt(input({ mode: "STEERING_ONLY", mutations: [mutation] })).system).toContain("provided by the admin");
  });
  it("asks for a plain-English explanation and per-test descriptions", () => {
    expect(buildDraftPrompt(input()).system).toContain("EXPLANATION FOR NON-CODERS");
  });
});

describe("validateDraft with AI-proposed mutations and the full approach", () => {
  it("flags a too-short AI question and checks the draft's own mutations", async () => {
    const run: RunFn = async (code) => (code === "BUGGY" ? summary([["a", true], ["b", true], ["test_ties_prefer_smaller", false]]) : summary([["a", true], ["b", true], ["test_ties_prefer_smaller", true]]));
    const v = await validateDraft(draft({ problemMarkdown: "tiny", mutations: [mutation], buggyVariants: [{ mutationId: "no-tie-break", code: "BUGGY" }] }), input({ approach: "full" }), run);
    expect(v.problems.join(" ")).toMatch(/question text is missing or far too short/);
    expect(v.mutationChecks[0].caughtOnBuggy).toBe(true);
  });
  it("uses the draft's starter code for the weak-tests warning", async () => {
    const v = await validateDraft(draft({ starterCode: "AI stub" }), input({ approach: "full", starterCode: "" }), async () => summary([["a", true], ["b", true], ["c", true]]));
    expect(v.warnings.join(" ")).toMatch(/already passes every hidden test/);
  });
});

describe("supabaseAuthHeaders", () => {
  it("sends legacy JWT keys as Bearer plus apikey, and new sb_ keys as apikey only", async () => {
    const { supabaseAuthHeaders } = await import("@/lib/storage");
    expect(supabaseAuthHeaders("eyJhbGciOi.payload.sig")).toEqual({ Authorization: "Bearer eyJhbGciOi.payload.sig", apikey: "eyJhbGciOi.payload.sig" });
    expect(supabaseAuthHeaders("sb_secret_abc123")).toEqual({ apikey: "sb_secret_abc123" });
  });
});
