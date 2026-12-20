import { beforeEach, describe, expect, it, vi } from "vitest";

const updateMany = vi.fn();
vi.mock("@/lib/db", () => ({ db: { interviewSession: { updateMany: (...a: unknown[]) => updateMany(...a) } } }));
import { claimRunSlot } from "@/lib/runThrottle";

beforeEach(() => updateMany.mockReset());

describe("claimRunSlot", () => {
  it("claims with one conditional UPDATE: only if never run, or last run is older than the window", async () => {
    updateMany.mockResolvedValue({ count: 1 });
    const now = new Date("2026-01-01T00:00:10.000Z");
    expect(await claimRunSlot("s1", 2000, now)).toBe(true);
    expect(updateMany).toHaveBeenCalledTimes(1);
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: "s1", OR: [{ lastRunAt: null }, { lastRunAt: { lt: new Date("2026-01-01T00:00:08.000Z") } }] },
      data: { lastRunAt: now },
    });
  });
  it("refuses when the row was not updated (another request already holds the slot)", async () => {
    updateMany.mockResolvedValue({ count: 0 });
    expect(await claimRunSlot("s1", 2000)).toBe(false);
  });
});
