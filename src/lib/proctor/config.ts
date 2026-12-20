/**
 * Client-side proctoring thresholds, shared by the exam watcher (useProctorWatcher) and the debug screen so the two
 * can never disagree. Many are tuned from a handful of the owner's own recordings.
 */
export const PITCH_LIMIT_DEG = 22; // deviation from the candidate's own baseline
export const OFF_SCREEN_MS = 6_000; // SUSTAINED rule: continuously away this long...
export const IDLE_MS = 6_000; // ...while not typing
export const WINDOW_SAMPLES = 30; // REPEATED rule: last 30s of samples (30 x 1s)...
export const WINDOW_MIN_SAMPLES = 20;
export const WINDOW_AWAY_FRACTION = 0.5; // ...with the head away in at least half of them, typing or not
export const BASELINE_SAMPLES = 5;
// Scene-change trigger: a phone or hand entering view is the largest change in a typical recording (about 0.25 of
// pixels) while ordinary movement stays under ~0.12 for 95% of frames.
export const MOTION_TRIGGER = 0.12;
