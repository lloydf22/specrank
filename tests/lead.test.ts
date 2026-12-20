import { describe, expect, it } from "vitest";
import { LeadSchema } from "@/lib/leadSchema";

describe("LeadSchema", () => {
  const ok = { name: "Sam", email: "sam@acme.com", company: "Acme" };
  it("accepts the required fields and trims", () => {
    const r = LeadSchema.safeParse({ ...ok, name: "  Sam  " });
    expect(r.success && r.data.name).toBe("Sam");
  });
  it("rejects a bad email or missing company", () => {
    expect(LeadSchema.safeParse({ ...ok, email: "nope" }).success).toBe(false);
    expect(LeadSchema.safeParse({ ...ok, company: "" }).success).toBe(false);
  });
  it("rejects an unknown hiring option and an oversize message", () => {
    expect(LeadSchema.safeParse({ ...ok, hiring: "lots" }).success).toBe(false);
    expect(LeadSchema.safeParse({ ...ok, message: "x".repeat(2001) }).success).toBe(false);
  });
  it("carries the honeypot through so the route can drop it", () => {
    const r = LeadSchema.safeParse({ ...ok, website: "http://spam" });
    expect(r.success && r.data.website).toBe("http://spam");
  });
});
