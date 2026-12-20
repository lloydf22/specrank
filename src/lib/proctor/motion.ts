/**
 * Cheap scene-change detection for the proctoring sampler. The webcam frame is shrunk to 32x18 grayscale and
 * compared with the previous one; a sudden change (a phone or hand entering view, someone walking in) makes the
 * client send that frame to the server immediately instead of waiting for the next periodic heartbeat.
 * Pure functions, no imports, so they run in the browser and in tests.
 */
export const MOTION_W = 32;
export const MOTION_H = 18;

/** RGBA pixels (as from ImageData.data) -> grayscale. */
export function toGray(rgba: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(rgba.length / 4);
  for (let i = 0; i < out.length; i++) {
    out[i] = (rgba[i * 4] * 77 + rgba[i * 4 + 1] * 150 + rgba[i * 4 + 2] * 29) >> 8;
  }
  return out;
}

/** Share of pixels whose brightness changed by more than `pixelDelta` (0-255 scale). */
export function changedFraction(a: Uint8Array, b: Uint8Array, pixelDelta = 30): number {
  let changed = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > pixelDelta) changed++;
  return a.length ? changed / a.length : 0;
}
