import { generateObject, type LanguageModel } from "ai";
import { z } from "zod";
import { SeededMutationSchema, type SeededMutation, type TestRunSummary } from "@/lib/types";
import { LANGUAGES, type LanguageId } from "@/lib/languages";

/**
 * AI authoring of a question: hidden tests, public examples and a reference solution, and (approach "full") the title,
 * problem statement, starter code and planted flaws too. Optional example code from the hiring team is used to derive a
 * NEW, original question. Every draft is then checked in the sandbox, and the result carries a plain-English explanation
 * so an admin who does not code can still understand and trust it. An admin always reviews; nothing is saved here.
 */

export type DraftMode = "STEERING_ONLY" | "ALGORITHMIC_DSA" | "HYBRID";
export type Seniority = "junior" | "mid" | "senior";

const MutationDraft = z.object({
  id: z.string(),
  name: z.string(),
  requirement: z.string(),
  detectionCriteria: z.string(),
  injectionInstruction: z.string(),
  resolutionCriteria: z.string(),
  linkedTestName: z.string(),
});

/** What the model returns. `mutations` is replaced by the validated list in normalizeDraft. */
export const DraftSchema = z.object({
  title: z.string().describe("Short plain-English question title."),
  problemMarkdown: z.string().describe("The question text the candidate sees (markdown)."),
  starterCode: z.string().describe("Starter code for the candidate, or an empty string for AI-steering questions."),
  hiddenTests: z.string().describe("The complete hidden test file."),
  publicTests: z.string().describe("A short public example test file (2-3 simple tests), or an empty string when not requested."),
  referenceSolution: z.string().describe("A correct, complete solution file that passes every hidden test."),
  mutations: z.array(MutationDraft).describe("Planted requirement gaps (steering and hybrid questions). Empty array otherwise."),
  buggyVariants: z
    .array(z.object({ mutationId: z.string(), code: z.string() }))
    .describe("One entry per mutation: the reference solution with ONLY that flaw introduced. Empty array when there are no mutations."),
  plainEnglish: z.string().describe("4-7 plain sentences for a hiring manager who does not code: what the candidate does, what it measures, what a strong answer looks like and the common weak answers."),
  testDescriptions: z.array(z.object({ name: z.string(), description: z.string() })).describe("One entry per hidden test: its name and one plain sentence on what it checks."),
  notes: z.string().describe("Assumptions made and the exact function/class names (with signatures) the tests require."),
});
export type Draft = Omit<z.infer<typeof DraftSchema>, "mutations"> & { mutations: SeededMutation[] };

export interface DraftInput {
  language: LanguageId;
  mode: DraftMode;
  /** "assist": the admin supplied the title and problem and the AI writes tests. "full": the AI writes the question too. */
  approach?: "assist" | "full";
  title: string;
  problemMarkdown: string;
  starterCode: string;
  /** Complete mutations the admin already wrote. */
  mutations: SeededMutation[];
  /** Full approach: who the hire is and what they will work on. */
  roleBrief?: string;
  seniority?: Seniority;
  /** Code from the hiring team to derive a similar, original question from. */
  exampleCode?: string;
}

const SENIORITY_HINT: Record<Seniority, string> = {
  junior: "Junior level: one clear idea, a few edge cases, solvable in about 15-20 minutes.",
  mid: "Mid level: a realistic task with several edge cases, solvable in about 25-30 minutes.",
  senior: "Senior level: a task with subtle edge cases and design trade-offs, where careful specification matters, solvable in about 30-40 minutes.",
};

const needsMutations = (mode: DraftMode) => mode !== "ALGORITHMIC_DSA";

export function buildDraftPrompt(input: DraftInput, feedback?: { problems: string[]; previous: Draft }) {
  const lang = LANGUAGES[input.language];
  const full = input.approach === "full";
  const wantsPublic = input.mode !== "STEERING_ONLY";
  const proposeMutations = needsMutations(input.mode) && input.mutations.length === 0;
  const system = `You are a senior engineer who writes complete questions for software-engineering hiring assessments: the question text, a hidden test suite and a reference solution. Candidates never see the hidden tests, so they must be fair, deterministic and precise. The reader of your explanation may not be able to code.

LANGUAGE: ${lang.label}. Files: the solution is \`${lang.solutionFile}\`, the hidden tests are \`${lang.testFile}\`.
TEST FORMAT (strict): ${lang.testConventions}

GENERAL RULES:
- Tests must be deterministic: no randomness, no network, no real clocks or sleeps (inject a fake clock if time matters), no file access.
- Each test is independent and has a descriptive name starting with \`test_\`. Cover the typical case, edge cases, boundaries and error handling that the problem statement requires. Do not test behaviour the problem statement does not specify.
- Test only the public API named in the problem statement or the starter code. The reference solution must implement exactly that API.
- The reference solution must be correct, idiomatic and pass every hidden test. It must be a complete single file.
${input.mode === "ALGORITHMIC_DSA" ? "- Include one performance test with an input large enough that a naive quadratic solution would be far too slow, but the reference solution finishes in well under one second.\n" : ""}${wantsPublic ? "- publicTests: 2-3 simple example tests in the same format (the examples shown to the candidate), all passing on the reference solution.\n" : "- publicTests must be an empty string.\n"}${
    full
      ? `
YOU ALSO WRITE THE QUESTION (the admin gave only a description of the role):
- title: short and plain.
- problemMarkdown: written for the candidate in markdown. It must state the exact function or class names with full signatures and types, the inputs and outputs, constraints, and one or two examples. ${input.mode === "STEERING_ONLY" ? "This is an AI-steering question: frame it as a realistic task a lead would hand to a junior engineer (a short scenario), still naming the exact API." : input.mode === "HYBRID" ? "This is a hybrid question: a realistic task the candidate may build with AI help and by hand." : "Be precise about edge cases and complexity targets."}
- starterCode: ${input.mode === "STEERING_ONLY" ? "an empty string" : "a compiling stub with the exact signature(s) that does nothing useful (for example returns a default value), so the candidate has something to edit"}.
- ${SENIORITY_HINT[input.seniority ?? "mid"]}
- Make the task relevant to the role described, but self-contained: no external services, files or libraries beyond the language's standard library.
`
      : `
The admin wrote the title, problem and starter code. Return title, problemMarkdown and starterCode EXACTLY as given, unchanged.
`
  }${
    input.exampleCode
      ? `
EXAMPLE CODE FROM THE HIRING TEAM: it is a reference for the kind of skill and difficulty they want, NOT something to copy. Work out the core skill or concept it exercises, then write a NEW, original, self-contained question that exercises the same skill at similar difficulty, in ${lang.label}. Do not reuse its identifiers, domain names, comments, string literals or structure. Never include secrets, credentials, URLs or personal data that appear in it.
`
      : ""
  }${
    proposeMutations
      ? `
PLANTED FLAWS (mutations): this question tests whether the candidate specifies requirements clearly when directing an AI coder. Propose 1 to 3 realistic requirement gaps: things a careless specification would leave out, so that the AI coder's natural implementation gets it wrong. For each give: id (UPPER_SNAKE_CASE), name, requirement (what must hold), detectionCriteria (how to tell if the candidate's prompt specified it), injectionInstruction (what the flawed implementation does instead, written as an instruction to an AI coder), resolutionCriteria (what the candidate must say to fix it), and linkedTestName (EXACTLY the name of one of your hidden tests that fails when this flaw is present). The problem statement must NOT mention these gaps.
- For EACH mutation, hiddenTests must contain a test named EXACTLY its linkedTestName that FAILS on an implementation with the flaw and PASSES on the reference, and buggyVariants must contain the reference solution with ONLY that one flaw introduced. Every other test should still pass on a buggy variant.
`
      : input.mutations.length > 0
        ? `
SEEDED MUTATIONS (provided by the admin; return them unchanged in "mutations"): for EACH write one hidden test named EXACTLY its linkedTestName that FAILS on an implementation violating that requirement and PASSES on the reference. Also return, in buggyVariants, the reference solution with ONLY that one flaw introduced (use the injectionInstruction as the flaw). Every other test should still pass on a buggy variant.
`
        : "- There are no mutations: return an empty mutations array and an empty buggyVariants array.\n"
  }
EXPLANATION FOR NON-CODERS:
- plainEnglish: 4-7 plain sentences, no jargon and no code: what the candidate is asked to do, what skills it reveals, what a strong answer looks like, and the common weak answers.
- testDescriptions: one entry per hidden test with its exact name and one plain sentence on what it checks.
- notes: your assumptions and the exact names and signatures the tests call.`;

  const given = input.mutations.length
    ? `\n\nSEEDED MUTATIONS:\n${input.mutations.map((m) => `- id: ${m.id}\n  requirement: ${m.requirement}\n  injectionInstruction (the planted flaw): ${m.injectionInstruction}\n  linkedTestName (your test must use exactly this name): ${m.linkedTestName}`).join("\n")}`
    : "";

  let user = full
    ? `THE ROLE: ${input.roleBrief?.trim() || "(not described: base the question on the example code)"}\nSENIORITY: ${input.seniority ?? "mid"}\nQUESTION TYPE: ${input.mode === "STEERING_ONLY" ? "AI steering (candidate directs an AI coder)" : input.mode === "HYBRID" ? "Hybrid (AI help plus hand edits)" : "Algorithmic coding (candidate writes it by hand)"}`
    : `ASSESSMENT QUESTION: ${input.title}\n\nPROBLEM STATEMENT (what the candidate sees):\n${input.problemMarkdown}${
        input.starterCode.trim() ? `\n\nSTARTER CODE (the API the tests must call):\n${input.starterCode}` : "\n\n(No starter code. Infer the API strictly from the problem statement and list the names in notes.)"
      }`;
  user += given;
  if (input.exampleCode?.trim()) user += `\n\nEXAMPLE CODE FROM THE HIRING TEAM (reference only; derive a new question, do not copy):\n${input.exampleCode.slice(0, 40_000)}`;

  if (feedback) {
    user += `\n\nYOUR PREVIOUS DRAFT FAILED AUTOMATIC VALIDATION. Fix every problem and return the complete corrected draft.\nPROBLEMS:\n${feedback.problems.map((p) => `- ${p}`).join("\n")}\n\nPREVIOUS DRAFT:\n${JSON.stringify(feedback.previous)}`;
  }
  return { system, user };
}

/**
 * Applies the admin's inputs over the model's output: in "assist" mode the title, problem and starter are the admin's, and
 * mutations are the admin's if given. Proposed mutations are kept only if complete, uniquely named and linked to a test.
 */
export function normalizeDraft(raw: z.infer<typeof DraftSchema>, input: DraftInput): Draft {
  const full = input.approach === "full";
  let mutations: SeededMutation[] = [];
  if (needsMutations(input.mode)) {
    if (input.mutations.length) mutations = input.mutations;
    else {
      const seen = new Set<string>();
      for (const m of raw.mutations) {
        const ok = SeededMutationSchema.safeParse(m);
        if (ok.success && !seen.has(ok.data.id) && ok.data.linkedTestName.startsWith("test") && seen.size < 3) {
          seen.add(ok.data.id);
          mutations.push(ok.data);
        }
      }
    }
  }
  return {
    ...raw,
    title: full ? raw.title.trim() || input.title : input.title,
    problemMarkdown: full ? raw.problemMarkdown : input.problemMarkdown,
    starterCode: full ? raw.starterCode : input.starterCode,
    publicTests: input.mode === "STEERING_ONLY" ? "" : raw.publicTests,
    mutations,
    buggyVariants: raw.buggyVariants.filter((v) => mutations.some((m) => m.id === v.mutationId)),
  };
}

export async function draftOnce(model: LanguageModel, input: DraftInput, feedback?: { problems: string[]; previous: Draft }): Promise<Draft> {
  const { system, user } = buildDraftPrompt(input, feedback);
  const { object } = await generateObject({ model, temperature: 0.2, schema: DraftSchema, system, prompt: user });
  return normalizeDraft(object, input);
}

// ---------------------------------------------------------------------------------------------------------------
// Validation (runner injected so this is testable without a sandbox)
// ---------------------------------------------------------------------------------------------------------------

export type RunFn = (code: string, tests: string) => Promise<TestRunSummary>;

export interface MutationCheck {
  mutationId: string;
  linkedTestName: string;
  /** The linked test exists in the suite. */
  testExists: boolean;
  /** The linked test failed on the buggy variant, as it must. */
  caughtOnBuggy: boolean | null;
}

export interface Validation {
  ok: boolean;
  /** Blocking: sent back to the AI for repair, and shown to the admin if they persist. */
  problems: string[];
  /** Informational. */
  warnings: string[];
  stats: {
    testCount: number;
    referencePassed: number;
    referenceTotal: number;
    publicPassed: number | null;
    publicTotal: number | null;
    starterPassed: number | null;
    starterTotal: number | null;
  };
  mutationChecks: MutationCheck[];
}

const failureLine = (r: TestRunSummary) =>
  r.cases
    .filter((c) => !c.passed)
    .slice(0, 5)
    .map((c) => `${c.name}: ${(c.sanitizedTraceback ?? "failed").split("\n").slice(-3).join(" ").slice(0, 220)}`)
    .join("; ");

export async function validateDraft(draft: Draft, input: DraftInput, run: RunFn): Promise<Validation> {
  const problems: string[] = [];
  const warnings: string[] = [];
  const mutations = draft.mutations;

  if (input.approach === "full" && draft.problemMarkdown.trim().length < 40) problems.push("The question text is missing or far too short.");

  // Independent sandbox runs go in parallel: the reference, the public examples, the starter, and each buggy variant.
  const [ref, pub, starter, buggies] = await Promise.all([
    run(draft.referenceSolution, draft.hiddenTests),
    draft.publicTests.trim() ? run(draft.referenceSolution, draft.publicTests) : Promise.resolve(null),
    draft.starterCode.trim() ? run(draft.starterCode, draft.hiddenTests) : Promise.resolve(null),
    Promise.all(
      mutations.map(async (m) => {
        const variant = draft.buggyVariants.find((v) => v.mutationId === m.id);
        return variant ? run(variant.code, draft.hiddenTests) : null;
      }),
    ),
  ]);

  const loadError = ref.cases.find((c) => c.name === "__load_error__" || c.name === "__execution__");
  if (loadError) {
    problems.push(`The tests or reference solution failed to load or run: ${(loadError.sanitizedTraceback ?? "").slice(0, 300)}`);
  } else if (ref.passedCount !== ref.totalCount) {
    problems.push(`The reference solution fails ${ref.totalCount - ref.passedCount} of its own ${ref.totalCount} hidden tests. Failures: ${failureLine(ref)}`);
  }
  if (!loadError && ref.totalCount < 3) warnings.push(`Only ${ref.totalCount} hidden test${ref.totalCount === 1 ? "" : "s"}: consider asking for broader coverage.`);

  if (pub) {
    if (pub.passedCount !== pub.totalCount) problems.push(`The reference solution fails its public example tests (${pub.passedCount}/${pub.totalCount}). Failures: ${failureLine(pub)}`);
  } else if (input.mode !== "STEERING_ONLY") {
    warnings.push("No public example tests were drafted.");
  }

  if (starter && starter.totalCount > 0 && starter.passedCount === starter.totalCount) {
    warnings.push("The unsolved starter code already passes every hidden test, so the tests may be too weak.");
  }

  const names = new Set(ref.cases.map((c) => c.name));
  const mutationChecks: MutationCheck[] = mutations.map((m, i) => {
    const check: MutationCheck = { mutationId: m.id, linkedTestName: m.linkedTestName, testExists: names.has(m.linkedTestName), caughtOnBuggy: null };
    if (!check.testExists) {
      problems.push(`No test is named "${m.linkedTestName}" (required for mutation "${m.id}").`);
    } else if (!buggies[i]) {
      problems.push(`No buggy variant was provided for mutation "${m.id}", so its test could not be checked.`);
    } else {
      const linked = buggies[i]!.cases.find((c) => c.name === m.linkedTestName);
      check.caughtOnBuggy = !!linked && !linked.passed;
      if (!check.caughtOnBuggy) problems.push(`Test "${m.linkedTestName}" does not fail on the variant with the "${m.id}" flaw, so it would not catch the planted bug.`);
    }
    return check;
  });

  return {
    ok: problems.length === 0,
    problems,
    warnings,
    stats: {
      testCount: ref.totalCount,
      referencePassed: ref.passedCount,
      referenceTotal: ref.totalCount,
      publicPassed: pub?.passedCount ?? null,
      publicTotal: pub?.totalCount ?? null,
      starterPassed: starter?.passedCount ?? null,
      starterTotal: starter?.totalCount ?? null,
    },
    mutationChecks,
  };
}

export interface DraftResult {
  draft: Draft;
  validation: Validation;
  /** How many AI drafts were produced (1 = first try, 3 = two repairs). */
  attempts: number;
}

/** Draft, validate, and let the AI repair its own draft from the failures, within an attempt and time budget. */
export async function draftWithValidation(opts: {
  model: LanguageModel;
  input: DraftInput;
  run: RunFn;
  maxRepairs?: number;
  /** Stop starting new repair rounds after this many ms. */
  budgetMs?: number;
  draft?: typeof draftOnce;
}): Promise<DraftResult> {
  const maxRepairs = opts.maxRepairs ?? 2;
  const budgetMs = opts.budgetMs ?? 80_000;
  const draftFn = opts.draft ?? draftOnce;
  const started = Date.now();

  let draft = await draftFn(opts.model, opts.input);
  let validation = await validateDraft(draft, opts.input, opts.run);
  let attempts = 1;
  while (!validation.ok && attempts <= maxRepairs && Date.now() - started < budgetMs) {
    draft = await draftFn(opts.model, opts.input, { problems: validation.problems, previous: draft });
    validation = await validateDraft(draft, opts.input, opts.run);
    attempts++;
  }
  return { draft, validation, attempts };
}
