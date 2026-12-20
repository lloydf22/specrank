import { NextResponse } from "next/server";
import { getCurrentCompany } from "@/lib/admin";
import { getLanguageModel } from "@/lib/ai/providers";
import { draftWithValidation } from "@/lib/ai/testDrafter";
import { DraftRequestSchema } from "@/lib/ai/draftRequest";
import { unavailableLanguageMessage } from "@/lib/assessmentSchema";
import { runTests } from "@/lib/sandbox/runner";
import { rateLimit } from "@/lib/rateLimit";
import { approvalRequired } from "@/lib/approval";

export const maxDuration = 120;

// Each draft costs AI calls and several sandbox runs, so cap it per company (shared by every server instance).
const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_WINDOW = 20;

/**
 * AI authoring of a question. "assist": drafts hidden tests, public examples and a reference solution for a question the
 * admin wrote. "full": also writes the title, problem statement, starter code and planted flaws from a role description.
 * Optional example code is used to derive a similar, original question. The draft is then run in the sandbox to check the
 * reference passes and each planted flaw is caught, and is repaired automatically if not. Saves nothing: the admin reviews
 * the result in the module builder. Generated code only ever executes in the sandbox.
 */
export async function POST(req: Request) {
  const parsed = DraftRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Invalid request." }, { status: 400 });
  const company = await getCurrentCompany();
  const blocked = approvalRequired(company);
  if (blocked) return blocked;
  if (!(await rateLimit(`draft:${company.id}`, MAX_PER_WINDOW, WINDOW_MS))) return NextResponse.json({ error: "Too many drafts this hour. Please try again later." }, { status: 429 });

  const input = parsed.data;
  const unavailable = unavailableLanguageMessage([input], !!process.env.E2B_TEMPLATE);
  if (unavailable) return NextResponse.json({ error: unavailable }, { status: 400 });
  let model;
  try {
    model = getLanguageModel(company, "ORCHESTRATOR");
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }

  try {
    const result = await draftWithValidation({
      model,
      input,
      run: (code, tests) =>
        runTests({
          language: input.language,
          code,
          unitTestSuite: tests,
          mutations: [],
          timeoutMs: 25_000,
          memoryLimitMb: 0,
          perTestTimeoutSec: input.mode === "ALGORITHMIC_DSA" ? 8 : 0,
        }),
      budgetMs: 70_000,
    });
    console.log(JSON.stringify({ audit: "tests.drafted", companyId: company.id, language: input.language, mode: input.mode, approach: input.approach, withExample: !!input.exampleCode, attempts: result.attempts, ok: result.validation.ok, at: new Date().toISOString() }));
    return NextResponse.json(result);
  } catch (e) {
    console.error("[draft-tests] failed:", e);
    const msg = e instanceof Error ? e.message : "Drafting failed.";
    return NextResponse.json({ error: /sandbox|E2B/i.test(msg) ? msg : "The AI could not produce a draft right now. Please try again." }, { status: 502 });
  }
}
