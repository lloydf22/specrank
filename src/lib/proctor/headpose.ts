/**
 * Head orientation from MediaPipe's 4x4 facial transformation matrix (column-major, as returned by the landmarker).
 * Pure functions so the exam watcher, the debug screen and the tests all share one formula.
 */
type Matrix = ArrayLike<number>;

/**
 * Elevation of the face's forward axis in camera space. The sign convention does not matter: the watcher compares
 * against the candidate's own baseline (which also absorbs a screen sitting below the camera).
 */
export function pitchFromMatrix(m: Matrix): number {
  return (Math.atan2(m[9], m[10]) * 180) / Math.PI;
}

/** Left/right turn of the head, degrees. Display only: the live rules use pitch. */
export function yawFromMatrix(m: Matrix): number {
  return (Math.atan2(-m[2], Math.hypot(m[0], m[1])) * 180) / Math.PI;
}

/** Sideways tilt of the head, degrees. Display only. */
export function rollFromMatrix(m: Matrix): number {
  return (Math.atan2(m[1], m[0]) * 180) / Math.PI;
}

/** Median of the baseline samples (robust to a stray frame while the candidate settles in). */
export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
