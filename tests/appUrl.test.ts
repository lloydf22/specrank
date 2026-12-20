import { describe, expect, it } from "vitest";
import { appBaseUrl } from "@/lib/appUrl";

const req = "https://specrank.vercel.app/api/admin/sessions";
describe("appBaseUrl", () => {
  it("uses the configured address, without a trailing slash", () => {
    expect(appBaseUrl(req, "https://app.example.com")).toBe("https://app.example.com");
    expect(appBaseUrl(req, "https://app.example.com///")).toBe("https://app.example.com");
    expect(appBaseUrl(req, "  http://localhost:3000 ")).toBe("http://localhost:3000");
  });
  it("falls back to the request's own address when the setting is missing or not a real URL", () => {
    expect(appBaseUrl(req, undefined)).toBe("https://specrank.vercel.app");
    expect(appBaseUrl(req, "")).toBe("https://specrank.vercel.app");
    expect(appBaseUrl(req, "FILL_ME_IN")).toBe("https://specrank.vercel.app");
    expect(appBaseUrl("https://preview-abc.vercel.app/api/x", "not a url")).toBe("https://preview-abc.vercel.app");
  });
});
