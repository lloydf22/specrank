import { describe, expect, it } from "vitest";
import { changedFraction, toGray } from "@/lib/proctor/motion";
import { median, pitchFromMatrix, rollFromMatrix, yawFromMatrix } from "@/lib/proctor/headpose";
import { normalizeVerdict, personReviewReason, type Verdict } from "@/lib/proctor/verdict";

const base: Verdict = { is_violation: true, severity: "LOW", violation_type: "UNAUTHORIZED_PERSON", person_position: "NONE", rationale: "x" };

describe("normalizeVerdict (extra-person policy)", () => {
  it("rates someone at the desk CRITICAL even if the model said less", () => {
    expect(normalizeVerdict({ ...base, person_position: "AT_DESK", severity: "LOW" }).severity).toBe("CRITICAL");
  });
  it("rates someone in the doorway MEDIUM (review) even if the model said CRITICAL", () => {
    expect(normalizeVerdict({ ...base, person_position: "BACKGROUND", severity: "CRITICAL" }).severity).toBe("MEDIUM");
  });
  it("treats an unclear position as MEDIUM, never silently CRITICAL or ignored", () => {
    expect(normalizeVerdict({ ...base, person_position: "NONE", severity: "CRITICAL" }).severity).toBe("MEDIUM");
  });
  it("leaves devices and attention verdicts alone", () => {
    const v: Verdict = { ...base, violation_type: "BANNED_DEVICE", severity: "CRITICAL" };
    expect(normalizeVerdict(v)).toEqual(v);
    const none: Verdict = { ...base, is_violation: false, violation_type: "NONE", severity: "LOW" };
    expect(normalizeVerdict(none)).toEqual(none);
  });
  it("words the review reason by position", () => {
    expect(personReviewReason({ ...base, person_position: "AT_DESK" })).toMatch(/at the candidate's desk/);
    expect(personReviewReason({ ...base, person_position: "BACKGROUND" })).toMatch(/background/);
  });
});

describe("head pose math", () => {
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  it("is zero for a face looking straight at the camera", () => {
    expect(pitchFromMatrix(identity)).toBeCloseTo(0);
    expect(yawFromMatrix(identity)).toBeCloseTo(0);
    expect(rollFromMatrix(identity)).toBeCloseTo(0);
  });
  it("recovers a rotation about the x axis as pitch", () => {
    const a = (30 * Math.PI) / 180;
    // column-major rotation about x: m[5]=cos m[6]=sin m[9]=-sin m[10]=cos
    const m = [...identity];
    m[5] = Math.cos(a); m[6] = Math.sin(a); m[9] = -Math.sin(a); m[10] = Math.cos(a);
    expect(Math.abs(pitchFromMatrix(m))).toBeCloseTo(30);
  });
  it("median is robust to one outlier", () => {
    expect(median([10, 11, 90, 10, 12])).toBe(11);
  });
});

describe("motion", () => {
  it("converts RGBA to grayscale", () => {
    expect(Array.from(toGray([255, 255, 255, 255, 0, 0, 0, 255]))).toEqual([255, 0]);
  });
  it("counts the share of pixels that changed past the delta", () => {
    const a = new Uint8Array([0, 0, 0, 0]);
    const b = new Uint8Array([0, 100, 20, 0]);
    expect(changedFraction(a, b)).toBe(0.25);
    expect(changedFraction(new Uint8Array(0), new Uint8Array(0))).toBe(0);
  });
});
