import { afterEach, describe, expect, it, vi } from "vitest";
import { notifyOwner } from "@/lib/notify";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("notifyOwner", () => {
  it("does nothing when email is not configured", async () => {
    const f = vi.fn(); vi.stubGlobal("fetch", f);
    vi.stubEnv("RESEND_API_KEY", ""); vi.stubEnv("NOTIFY_FROM", "");
    await notifyOwner("s", "b");
    expect(f).not.toHaveBeenCalled();
  });
  it("sends to the owner emails and strips newlines from the subject", async () => {
    const f = vi.fn().mockResolvedValue({ ok: true }); vi.stubGlobal("fetch", f);
    vi.stubEnv("RESEND_API_KEY", "k"); vi.stubEnv("NOTIFY_FROM", "a@b.c"); vi.stubEnv("OWNER_NOTIFY_EMAIL", ""); vi.stubEnv("DEBUG_ALLOWED_EMAILS", "me@x.com, you@x.com");
    await notifyOwner("hi\nthere", "body");
    const sent = JSON.parse(f.mock.calls[0][1].body);
    expect(sent.to).toEqual(["me@x.com", "you@x.com"]);
    expect(sent.subject).toBe("hi there");
  });
  it("never throws when the provider fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("down")));
    vi.stubEnv("RESEND_API_KEY", "k"); vi.stubEnv("NOTIFY_FROM", "a@b.c"); vi.stubEnv("OWNER_NOTIFY_EMAIL", "me@x.com");
    await expect(notifyOwner("s", "b")).resolves.toBeUndefined();
  });
});
