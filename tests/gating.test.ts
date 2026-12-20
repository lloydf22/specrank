import { describe, expect, it } from "vitest";
import { approvalRequired } from "@/lib/approval";
import { DEFAULT_INVITE_DAYS, INVITE_EXPIRED_MESSAGE, inviteExpiryDate, isInviteExpired } from "@/lib/invites";

describe("approvalRequired", () => {
  it("lets approved companies through", () => {
    expect(approvalRequired({ approved: true })).toBeNull();
  });
  it("blocks unapproved companies with a 403 that explains why", async () => {
    const res = approvalRequired({ approved: false })!;
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.code).toBe("NOT_APPROVED");
    expect(body.error).toMatch(/waiting for approval/);
  });
});

describe("invite expiry", () => {
  const now = new Date("2026-01-10T00:00:00Z");
  it("defaults to 14 days, accepts a custom length, and null means never", () => {
    expect(inviteExpiryDate(undefined, now)!.toISOString()).toBe("2026-01-24T00:00:00.000Z");
    expect(DEFAULT_INVITE_DAYS).toBe(14);
    expect(inviteExpiryDate(7, now)!.toISOString()).toBe("2026-01-17T00:00:00.000Z");
    expect(inviteExpiryDate(null, now)).toBeNull();
  });
  it("only expires unused invitations, and only after the expiry time", () => {
    const past = new Date("2026-01-09T00:00:00Z");
    const future = new Date("2026-01-11T00:00:00Z");
    expect(isInviteExpired({ status: "PENDING", inviteExpiresAt: past }, now)).toBe(true);
    expect(isInviteExpired({ status: "LOBBY", inviteExpiresAt: past }, now)).toBe(true);
    expect(isInviteExpired({ status: "PENDING", inviteExpiresAt: future }, now)).toBe(false);
    expect(isInviteExpired({ status: "PENDING", inviteExpiresAt: null }, now)).toBe(false);
    // once the exam has started or finished, expiry no longer applies
    expect(isInviteExpired({ status: "IN_PROGRESS", inviteExpiresAt: past }, now)).toBe(false);
    expect(isInviteExpired({ status: "COMPLETED", inviteExpiresAt: past }, now)).toBe(false);
    expect(INVITE_EXPIRED_MESSAGE).toMatch(/expired/);
  });
});
