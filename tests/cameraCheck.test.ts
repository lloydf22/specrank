import { describe, expect, it } from "vitest";
import jpeg from "jpeg-js";
import { HoldTimer, alignment, faceBox, frameStats, isBlackFrame, isTooDark } from "@/lib/proctor/cameraCheck";
import { snapshotLooksBlack } from "@/lib/proctor/snapshot";

const solid = (v: number, n = 400) => { const a = new Uint8ClampedArray(n * 4); for (let i = 0; i < a.length; i += 4) { a[i] = a[i + 1] = a[i + 2] = v; a[i + 3] = 255; } return a; };
const noisy = (base: number, n = 400) => { const a = solid(base, n); for (let i = 0; i < a.length; i += 4) { const d = ((i / 4) % 5) * 16 - 32; a[i] += d; a[i + 1] += d; a[i + 2] += d; } return a; };

describe("frame checks", () => {
  it("flags black and flat frames, and passes a normal picture", () => {
    expect(isBlackFrame(frameStats(solid(0)))).toBe(true);
    expect(isBlackFrame(frameStats(solid(120)))).toBe(true); // flat grey: no detail (frozen or covered)
    expect(isBlackFrame(frameStats(noisy(120)))).toBe(false);
  });
  it("calls a dim but live picture too dark", () => {
    expect(isTooDark(frameStats(noisy(30)))).toBe(true);
    expect(isTooDark(frameStats(noisy(120)))).toBe(false);
  });
  it("snapshot check decodes a real jpeg", () => {
    const enc = (data: Uint8ClampedArray) => jpeg.encode({ data: Buffer.from(data), width: 20, height: 20 }, 80).data;
    expect(snapshotLooksBlack(enc(solid(0)))).toBe(true);
    expect(snapshotLooksBlack(enc(noisy(120)))).toBe(false);
    expect(snapshotLooksBlack(Buffer.from("not an image"))).toBe(false);
  });
});

describe("alignment", () => {
  const box = (cx: number, cy: number, h: number) => ({ cx, cy, w: h * 0.75, h });
  it("accepts a centred face of sensible size facing forward", () => {
    expect(alignment(box(0.5, 0.5, 0.45), 5).ok).toBe(true);
  });
  it("gives a specific hint for each problem", () => {
    expect(alignment(null, null).ok).toBe(false);
    expect(alignment(box(0.5, 0.5, 0.15), 0).hint).toMatch(/closer/);
    expect(alignment(box(0.5, 0.5, 0.85), 0).hint).toMatch(/back/);
    expect(alignment(box(0.2, 0.5, 0.45), 0).ok).toBe(false);
    expect(alignment(box(0.8, 0.5, 0.45), 0).ok).toBe(false);
    expect(alignment(box(0.5, 0.2, 0.45), 0).ok).toBe(false);
    expect(alignment(box(0.5, 0.8, 0.45), 0).ok).toBe(false);
    expect(alignment(box(0.5, 0.5, 0.45), 40).hint).toMatch(/straight/);
  });
  it("builds a box from landmarks", () => {
    const b = faceBox([{ x: 0.4, y: 0.3 }, { x: 0.6, y: 0.7 }])!;
    expect(b.cx).toBeCloseTo(0.5); expect(b.h).toBeCloseTo(0.4);
    expect(faceBox([])).toBeNull();
  });
});

describe("HoldTimer", () => {
  it("passes only after a continuous hold and resets on failure", () => {
    const t = new HoldTimer(1500);
    expect(t.update(true, 0)).toBe(false);
    expect(t.update(true, 1000)).toBe(false);
    expect(t.update(false, 1200)).toBe(false);
    expect(t.update(true, 1300)).toBe(false);
    expect(t.update(true, 2900)).toBe(true);
  });
});
