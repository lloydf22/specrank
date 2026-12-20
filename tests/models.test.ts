import { describe, expect, it } from "vitest";
import { DEFAULT_MODELS, ModelIdSchema, providerOfModel, resolveRoleModel, type CompanyModelSettings } from "@/lib/ai/models";

const google: CompanyModelSettings = { preferredProvider: "GOOGLE", coderModel: null, orchestratorModel: null, gatekeeperModel: null };

describe("providerOfModel", () => {
  it("routes by id prefix", () => {
    expect(providerOfModel("gemini-2.5-flash")).toBe("GOOGLE");
    expect(providerOfModel("gpt-4o")).toBe("OPENAI");
    expect(providerOfModel("o3-mini")).toBe("OPENAI");
    expect(providerOfModel("claude-sonnet-5-5")).toBe("ANTHROPIC");
    expect(providerOfModel("llama-3")).toBeNull();
  });
});

describe("resolveRoleModel precedence", () => {
  it("uses the provider default when nothing is set", () => {
    expect(resolveRoleModel(google, "CODER")).toEqual({ provider: "GOOGLE", id: DEFAULT_MODELS.GOOGLE.CODER, source: "default" });
  });
  it("uses the module's model only if it belongs to the company's provider", () => {
    expect(resolveRoleModel(google, "ORCHESTRATOR", "gemini-3.5-flash").source).toBe("module");
    expect(resolveRoleModel(google, "ORCHESTRATOR", "gpt-4o").source).toBe("default");
  });
  it("never lets a module choose the guardrail model", () => {
    expect(resolveRoleModel(google, "GATEKEEPER", "gemini-3.5-flash").source).toBe("default");
  });
  it("lets the owner's override win over the module, and switches provider for that role only", () => {
    const c = { ...google, coderModel: "claude-sonnet-5-5" };
    expect(resolveRoleModel(c, "CODER", "gemini-2.5-flash")).toEqual({ provider: "ANTHROPIC", id: "claude-sonnet-5-5", source: "company" });
    // orchestrator and gatekeeper are untouched by a coder override
    expect(resolveRoleModel(c, "ORCHESTRATOR").provider).toBe("GOOGLE");
    expect(resolveRoleModel(c, "GATEKEEPER").provider).toBe("GOOGLE");
  });
  it("ignores an override with an unroutable id instead of crashing", () => {
    expect(resolveRoleModel({ ...google, coderModel: "mystery-model" }, "CODER").source).toBe("default");
  });
});

describe("ModelIdSchema", () => {
  it("accepts known providers and rejects junk", () => {
    expect(ModelIdSchema.safeParse("claude-opus-5-5").success).toBe(true);
    expect(ModelIdSchema.safeParse("gemini-2.5-flash").success).toBe(true);
    expect(ModelIdSchema.safeParse("mystery").success).toBe(false);
    expect(ModelIdSchema.safeParse("gpt-4o; DROP TABLE").success).toBe(false);
    expect(ModelIdSchema.safeParse("").success).toBe(false);
  });
});
