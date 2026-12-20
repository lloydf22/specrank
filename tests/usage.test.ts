import { describe, expect, it } from "vitest";
import { formatUsd, invoiceTotalCents, monthRange } from "@/lib/usage";

describe("usage helpers", () => {
  it("builds a UTC month range and handles December and bad input", () => {
    const r = monthRange("2026-12");
    expect(r.start.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(r.end.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    expect(monthRange("nonsense", new Date("2026-03-15T00:00:00Z")).month).toBe("2026-03");
    expect(monthRange("2026-13", new Date("2026-03-15T00:00:00Z")).month).toBe("2026-03");
  });
  it("totals an invoice only when a price is set", () => {
    expect(invoiceTotalCents(12, 4500)).toBe(54000);
    expect(invoiceTotalCents(12, null)).toBeNull();
    expect(invoiceTotalCents(0, 4500)).toBe(0);
  });
  it("formats dollars", () => {
    expect(formatUsd(54000)).toBe("$540.00");
    expect(formatUsd(5)).toBe("$0.05");
  });
});
