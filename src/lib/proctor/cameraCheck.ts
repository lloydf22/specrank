/**
 * Pure maths for the lobby camera check ("line your face up with the oval"): is the picture alive (not black, covered or
 * frozen), is one face inside the oval, is it a sensible size and facing the screen. Shared by the lobby component, the
 * server-side snapshot sanity check and the tests.
 */

export interface FrameStats { mean: number; std: number }

/** Mean and standard deviation of luminance (0-255) of RGBA pixel data. */
export function frameStats(rgba: ArrayLike<number>, step = 4): FrameStats {
  let sum = 0, sumSq = 0, n = 0;
  for (let i = 0; i + 2 < rgba.length; i += 4 * step) {
    const y = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2];
    sum += y;
    sumSq += y * y;
    n++;
  }
  if (n === 0) return { mean: 0, std: 0 };
  const mean = sum / n;
  return { mean, std: Math.sqrt(Math.max(0, sumSq / n - mean * mean)) };
}

/** A lens cap, a black virtual camera or a dead stream: nearly no light, or a flat image with no detail. */
export function isBlackFrame(s: FrameStats): boolean {
  return s.mean < 12 || s.std < 4;
}

export function isTooDark(s: FrameStats): boolean {
  return !isBlackFrame(s) && s.mean < 45;
}

export interface Landmark { x: number; y: number }
export interface FaceBox { cx: number; cy: number; w: number; h: number }

/** Bounding box of normalised (0-1) landmarks. */
export function faceBox(landmarks: Landmark[]): FaceBox | null {
  if (landmarks.length === 0) return null;
  let minX = 1, minY = 1, maxX = 0, maxY = 0;
  for (const p of landmarks) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, w: maxX - minX, h: maxY - minY };
}

export interface Alignment { ok: boolean; hint: string }

/**
 * The oval sits in the middle of the frame. Face height is judged as a share of frame height. `box` is in the camera's own
 * (unmirrored) frame, while the lobby preview is mirrored, so the left/right hints are worded for what the candidate sees.
 */
export function alignment(box: FaceBox | null, yawDeg: number | null): Alignment {
  if (!box) return { ok: false, hint: "We cannot see your face yet. Face the camera and make sure the room is lit." };
  if (box.h < 0.28) return { ok: false, hint: "Move a little closer to the camera." };
  if (box.h > 0.7) return { ok: false, hint: "Move back a little." };
  if (box.cx < 0.35) return { ok: false, hint: "Move a little towards the left of the picture." };
  if (box.cx > 0.65) return { ok: false, hint: "Move a little towards the right of the picture." };
  if (box.cy < 0.3) return { ok: false, hint: "Lower the camera or sit up a little less: your face is too high." };
  if (box.cy > 0.72) return { ok: false, hint: "Raise the camera or sit up a little: your face is too low." };
  if (yawDeg !== null && Math.abs(yawDeg) > 30) return { ok: false, hint: "Look straight at the screen." };
  return { ok: true, hint: "Hold still..." };
}

/** Tracks how long the check has passed continuously; resets on any failure. */
export class HoldTimer {
  private since: number | null = null;
  constructor(private readonly holdMs: number) {}
  update(ok: boolean, now: number): boolean {
    if (!ok) { this.since = null; return false; }
    if (this.since === null) this.since = now;
    return now - this.since >= this.holdMs;
  }
  progress(now: number): number {
    return this.since === null ? 0 : Math.min(1, (now - this.since) / this.holdMs);
  }
  reset() { this.since = null; }
}
