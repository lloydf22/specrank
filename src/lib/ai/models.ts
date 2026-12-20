import type { ModelProvider } from "@prisma/client";
import { z } from "zod";

/** Pure model-selection rules (no SDK imports) so they can be unit tested and shared by the owner console. */
export type ModelRole = "ORCHESTRATOR" | "CODER" | "GATEKEEPER";

export const DEFAULT_MODELS: Record<ModelProvider, Record<ModelRole, string>> = {
  GOOGLE: { ORCHESTRATOR: "gemini-3.5-flash", CODER: "gemini-2.5-flash", GATEKEEPER: "gemini-2.5-flash" },
  OPENAI: { ORCHESTRATOR: "gpt-4o", CODER: "gpt-4o", GATEKEEPER: "gpt-4o-mini" },
  ANTHROPIC: { ORCHESTRATOR: "claude-sonnet-4-5", CODER: "claude-sonnet-4-5", GATEKEEPER: "claude-haiku-4-5" },
};

export const ENV_KEYS: Record<ModelProvider, string> = {
  GOOGLE: "GOOGLE_GENERATIVE_AI_API_KEY",
  OPENAI: "OPENAI_API_KEY",
  ANTHROPIC: "ANTHROPIC_API_KEY",
};

/** Suggestions for the owner console only; any id with a known provider prefix is accepted. */
export const MODEL_SUGGESTIONS: Record<ModelProvider, string[]> = {
  GOOGLE: ["gemini-3.5-flash", "gemini-2.5-flash"],
  OPENAI: ["gpt-4o", "gpt-4o-mini"],
  ANTHROPIC: ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5-5", "claude-sonnet-4-5", "claude-haiku-4-5"],
};

export function providerOfModel(modelId: string): ModelProvider | null {
  if (modelId.startsWith("gemini")) return "GOOGLE";
  if (/^(gpt|o\d|chatgpt)/.test(modelId)) return "OPENAI";
  if (modelId.startsWith("claude")) return "ANTHROPIC";
  return null;
}

/** A model id the owner may assign: sane characters and a provider we can route to. */
export const ModelIdSchema = z
  .string()
  .trim()
  .min(3)
  .max(100)
  .regex(/^[A-Za-z0-9._:\-/]+$/, "Model ids use letters, digits and . _ : - / only.")
  .refine((id) => providerOfModel(id) !== null, "Unknown provider: ids must start with gemini, gpt/o<n>, or claude.");

export interface CompanyModelSettings {
  preferredProvider: ModelProvider;
  coderModel: string | null;
  orchestratorModel: string | null;
  gatekeeperModel: string | null;
}

export function companyOverrideFor(c: CompanyModelSettings, role: ModelRole): string | null {
  return role === "CODER" ? c.coderModel : role === "ORCHESTRATOR" ? c.orchestratorModel : c.gatekeeperModel;
}

/**
 * Which model and provider serve a role for a company. Precedence:
 *  1. the owner's per-company override for that role (the owner's decision always wins),
 *  2. the assessment module's model, if it belongs to the company's preferred provider (never for the gatekeeper),
 *  3. the per-role default of the company's preferred provider.
 */
export function resolveRoleModel(c: CompanyModelSettings, role: ModelRole, moduleModel?: string) {
  const override = companyOverrideFor(c, role);
  const overrideProvider = override ? providerOfModel(override) : null;
  if (override && overrideProvider) return { provider: overrideProvider, id: override, source: "company" as const };
  const provider = c.preferredProvider;
  if (moduleModel && role !== "GATEKEEPER" && providerOfModel(moduleModel) === provider) {
    return { provider, id: moduleModel, source: "module" as const };
  }
  return { provider, id: DEFAULT_MODELS[provider][role], source: "default" as const };
}
