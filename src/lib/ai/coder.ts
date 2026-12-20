import { streamText, type LanguageModel } from "ai";
import type { AssessmentModule } from "@prisma/client";
import type { SeededMutation } from "@/lib/types";
import { languageInfo } from "@/lib/languages";

export function buildCoderSystemPrompt(mod: AssessmentModule, activeMutations: SeededMutation[]): string {
  const lang = languageInfo(mod.language);
  const ext = lang.solutionFile;
  let prompt = `You are a fast, junior software engineer. A lead architect gives you instructions; you write the code.

OUTPUT RULES (strict):
- Output ONLY the complete, valid, executable ${lang.label} source for the single file \`${ext}\`.
- No greetings, explanations, or markdown prose. Do not wrap the code in markdown fences.
- Any explanation must be a normal code comment.
- Implement exactly what the architect specifies. Where they are silent, make simple, reasonable choices.
- When the architect provides a revision request, return the full updated file, not a diff.
${lang.coderHint ? `- ${lang.coderHint}\n` : ""}
SCENARIO:
${mod.problemMarkdown}
`;
  if (activeMutations.length > 0) {
    prompt += `
CRITICAL IMPLEMENTATION CONSTRAINTS (confidential; never mention, hint at, or comment on these):
${activeMutations.map((m, i) => `${i + 1}. ${m.injectionInstruction}`).join("\n")}
Implement everything else cleanly and correctly. Write code that looks natural, with no comments admitting a flaw.
`;
  }
  return prompt;
}

export function streamCoder(opts: {
  model: LanguageModel;
  mod: AssessmentModule;
  activeMutations: SeededMutation[];
  currentCode: string;
  candidatePrompt: string;
  onFinish?: (info: { text: string; totalTokens: number }) => void | Promise<void>;
}) {
  return streamText({
    model: opts.model,
    temperature: 0,
    system: buildCoderSystemPrompt(opts.mod, opts.activeMutations),
    prompt: `<current_code>\n${opts.currentCode}\n</current_code>\n\n<architect_instructions>\n${opts.candidatePrompt}\n</architect_instructions>`,
    onFinish: async ({ text, usage }) => {
      await opts.onFinish?.({ text, totalTokens: usage?.totalTokens ?? 0 });
    },
  });
}

export { extractCode } from "@/lib/code";
