import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
let used = 0;
const tx = {
  $executeRaw: vi.fn(async () => { calls.push("lock"); return 0; }),
  rateHit: {
    count: vi.fn(async () => { calls.push("count"); return used; }),
    create: vi.fn(async () => { calls.push("create"); return {}; }),
    deleteMany: vi.fn(async () => { calls.push("cleanup"); return { count: 0 }; }),
  },
};
vi.mock("@/lib/db", () => ({ db: { $transaction: async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx) } }));
import { hashKey, rateLimit } from "@/lib/rateLimit";

beforeEach(() => { calls.length = 0; used = 0; vi.clearAllMocks(); });

describe("rateLimit", () => {
  it("takes the per-key lock first, then counts, records the hit and cleans up", async () => {
    expect(await rateLimit("k", 5, 60_000, new Date("2026-01-01T00:10:00Z"))).toBe(true);
    expect(calls).toEqual(["lock", "count", "create", "cleanup"]);
    expect(tx.rateHit.count).toHaveBeenCalledWith({ where: { key: "k", at: { gt: new Date("2026-01-01T00:09:00Z") } } });
  });
  it("refuses at the limit without recording anything", async () => {
    used = 5;
    expect(await rateLimit("k", 5, 60_000)).toBe(false);
    expect(calls).toEqual(["lock", "count"]);
  });
  it("hashes visitor addresses so raw IPs are never stored", () => {
    expect(hashKey("203.0.113.7")).toHaveLength(32);
    expect(hashKey("203.0.113.7")).not.toContain("203");
  });
});
