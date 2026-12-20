import type { Company, ModelProvider } from "@prisma/client";
import type { LanguageModel } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { decryptApiKey } from "@/lib/crypto/vault";
import { ENV_KEYS, resolveRoleModel, type ModelRole } from "@/lib/ai/models";

export type { ModelRole };

function encryptedKeyFor(company: Company, provider: ModelProvider): string | null {
  switch (provider) {
    case "GOOGLE":
      return company.encryptedGoogleKey;
    case "OPENAI":
      return company.encryptedOpenaiKey;
    case "ANTHROPIC":
      return company.encryptedAnthropicKey;
  }
}

/** Whether the platform itself holds an API key for this provider (what PREPAID companies run on). */
export function platformKeyConfigured(provider: ModelProvider): boolean {
  return !!process.env[ENV_KEYS[provider]];
}

/**
 * For the owner console: returns a message if any role would resolve to a provider this company has no key for
 * (the platform key for PREPAID companies, the company's own stored key for BYOK), otherwise null.
 */
export function missingKeyFor(company: Company): string | null {
  for (const role of ["ORCHESTRATOR", "CODER", "GATEKEEPER"] as const) {
    const { provider } = resolveRoleModel(company, role);
    const ok = company.billingMode === "BYOK" ? !!encryptedKeyFor(company, provider) : platformKeyConfigured(provider);
    if (!ok) {
      return company.billingMode === "BYOK"
        ? `This company has no stored ${provider} key (BYOK).`
        : `The platform has no ${ENV_KEYS[provider]} configured, so ${provider} models can't be used yet.`;
    }
  }
  return null;
}

/** Throws if a PREPAID_CREDITS company has no credits left. Call before starting a session. */
export function assertPrepaidAvailable(company: Company) {
  if (company.billingMode === "PREPAID_CREDITS" && company.prepaidCredits <= 0) {
    throw new Error("No prepaid interview credits remaining.");
  }
}

function resolveApiKey(company: Company, provider: ModelProvider): string {
  if (company.billingMode === "BYOK") {
    const encrypted = encryptedKeyFor(company, provider);
    if (!encrypted) {
      throw new Error(`No ${provider} API key configured. Ask the platform owner to add one.`);
    }
    return decryptApiKey(encrypted);
  }
  // PREPAID_CREDITS: platform master keys. The credit is deducted when the session starts
  // (see /init), so by the time models are resolved mid-session the balance may legitimately be 0.
  const key = process.env[ENV_KEYS[provider]];
  if (!key) throw new Error(`Platform ${ENV_KEYS[provider]} is not configured.`);
  return key;
}

/**
 * Resolves a model for a role. The platform owner's per-company override wins, then the module's model (if it
 * belongs to the company's provider), then the provider default. See resolveRoleModel.
 */
export function getLanguageModel(company: Company, role: ModelRole, modelId?: string): LanguageModel {
  const { provider, id } = resolveRoleModel(company, role, modelId);
  const apiKey = resolveApiKey(company, provider);
  switch (provider) {
    case "GOOGLE":
      return createGoogleGenerativeAI({ apiKey })(id);
    case "OPENAI":
      return createOpenAI({ apiKey })(id);
    case "ANTHROPIC":
      return createAnthropic({ apiKey })(id);
  }
}
