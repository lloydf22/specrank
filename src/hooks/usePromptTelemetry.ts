"use client";

import { useCallback, useEffect, useRef } from "react";
import type { TelemetryEventType, TelemetrySeverity } from "@/lib/types";
import { normalizeForMatch, stripCanaryArtifacts, stripZeroWidth } from "@/lib/canary";

const EXTERNAL_PASTE_MIN_CHARS = 50;
const EXTERNAL_PASTE_BLUR_WINDOW_MS = 3000;
/** Backstop for dual-monitor / tiled-window pasting where the tab never blurs. */
const UNTRACKED_PASTE_MIN_CHARS = 200;
/** Pasting into the code editor of an algorithmic module: anything beyond this is flagged outright. */
const EDITOR_PASTE_MAX_CHARS = 30;
const CADENCE_MIN_CHARS = 250;
const CADENCE_WPM_LIMIT = 160;
const MIN_REPORTED_BLUR_MS = 2000;
const MAX_CLIPS = 100;
const MIN_CLIP_CHARS = 10;
const CLIP_TTL_MS = 30 * 60_000;
const FUZZY_EDGE_CHARS = 30;
const FUZZY_MAX_LENGTH_RATIO = 1.2;

interface Clip {
  text: string;
  at: number;
}

interface Options {
  /** Visible task text (scenario). A paste that is a contiguous quote of it is always internal. */
  referenceTexts?: string[];
  canaryToken?: string;
}

const normalize = (s: string) => stripZeroWidth(s).replace(/\s+/g, " ").trim();

/**
 * Client-side anti-cheat instrumentation. Text copied inside the app (scenario, Monaco, test output)
 * is kept in a trusted registry (`trustedInternalClips`, 30 min TTL); pasting it into the prompt is an
 * INTERNAL_PASTE: audit-only, never penalized, and cleaned of watermark characters.
 */
export function usePromptTelemetry(token: string, enabled: boolean, options: Options = {}) {
  const trustedInternalClips = useRef<Clip[]>([]);
  const blurredAt = useRef<number | null>(null);
  const lastBlurEndedAt = useRef<number | null>(null);
  const turnStartedAt = useRef<number | null>(null);
  const pastedCharsThisTurn = useRef(0);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const send = useCallback(
    (eventType: TelemetryEventType, severity: TelemetrySeverity, metadata: Record<string, unknown>) => {
      if (!enabled) return;
      fetch(`/api/interview/${token}/telemetry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventType, severity, metadata }),
        keepalive: true,
      }).catch(() => undefined);
    },
    [token, enabled],
  );

  const pruneClips = () => {
    const cutoff = Date.now() - CLIP_TTL_MS;
    trustedInternalClips.current = trustedInternalClips.current.filter((c) => c.at >= cutoff);
  };

  /** Register text copied from any internal surface (scenario pane, Monaco, test output). */
  const registerInternalCopy = useCallback((text: string) => {
    const norm = normalize(text);
    if (norm.length < MIN_CLIP_CHARS) return;
    pruneClips();
    trustedInternalClips.current = [
      { text: norm, at: Date.now() },
      ...trustedInternalClips.current.filter((c) => c.text !== norm),
    ].slice(0, MAX_CLIPS);
  }, []);

  /** Copy handler for a container (used on the scenario pane); reads the live selection. */
  const onInternalCopy = useCallback(
    (e: React.ClipboardEvent) => {
      registerInternalCopy(e.clipboardData?.getData("text/plain") || window.getSelection()?.toString() || "");
    },
    [registerInternalCopy],
  );

  // Safety net for copy/cut anywhere in the app + tab blur tracking.
  useEffect(() => {
    if (!enabled) return;

    const onCopy = (e: ClipboardEvent) => {
      let text = e.clipboardData?.getData("text/plain") ?? "";
      if (!text) {
        const t = e.target;
        if (t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement) {
          text = t.value.substring(t.selectionStart ?? 0, t.selectionEnd ?? 0);
        }
      }
      if (!text) text = window.getSelection()?.toString() ?? "";
      registerInternalCopy(text);
    };

    const markBlur = () => {
      if (blurredAt.current === null) blurredAt.current = Date.now();
    };
    const markFocus = () => {
      if (blurredAt.current === null) return;
      const away = Date.now() - blurredAt.current;
      blurredAt.current = null;
      lastBlurEndedAt.current = Date.now();
      if (away >= MIN_REPORTED_BLUR_MS) {
        // Standalone tab switches are audit-only (people look up docs); escalation happens in aggregate server-side.
        send("TAB_BLUR", "LOW", { timeSinceBlurMs: away });
      }
    };
    const onVisibility = () => (document.hidden ? markBlur() : markFocus());

    document.addEventListener("copy", onCopy);
    document.addEventListener("cut", onCopy);
    window.addEventListener("blur", markBlur);
    window.addEventListener("focus", markFocus);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("copy", onCopy);
      document.removeEventListener("cut", onCopy);
      window.removeEventListener("blur", markBlur);
      window.removeEventListener("focus", markFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [enabled, send, registerInternalCopy]);

  const matchesClip = (n: string, clip: string) => {
    if (clip === n || clip.includes(n)) return true;
    // Fuzzy: the paste starts or ends with a chunk of the clip and is not much longer than it.
    if (n.length >= FUZZY_EDGE_CHARS && n.length <= clip.length * FUZZY_MAX_LENGTH_RATIO) {
      return clip.includes(n.slice(0, FUZZY_EDGE_CHARS)) || clip.includes(n.slice(-FUZZY_EDGE_CHARS));
    }
    return false;
  };

  const isInternal = (pasted: string) => {
    const n = normalize(pasted);
    pruneClips();
    if (trustedInternalClips.current.some((c) => matchesClip(n, c.text))) return true;
    // Contiguous quote of the visible task text, even if the copy event was missed (drag/drop, menus).
    const alnum = normalizeForMatch(pasted);
    return (
      alnum.length >= MIN_CLIP_CHARS &&
      (optionsRef.current.referenceTexts ?? []).some((ref) => normalizeForMatch(ref).includes(alnum))
    );
  };

  /**
   * Prompt textarea `onPaste`. Returns cleaned text (watermark characters / hidden canary sentence removed)
   * when the caller should insert it instead of the raw clipboard text; otherwise null (default paste).
   */
  const onPaste = useCallback(
    (e: React.ClipboardEvent<HTMLTextAreaElement>): string | null => {
      const pasted = e.clipboardData.getData("text/plain");
      if (!pasted.trim()) return null;
      turnStartedAt.current ??= Date.now();
      pastedCharsThisTurn.current += pasted.length;

      if (isInternal(pasted)) {
        send("INTERNAL_PASTE", "LOW", { pastedLength: pasted.length });
        const cleaned = stripCanaryArtifacts(pasted, optionsRef.current.canaryToken ?? "");
        return cleaned !== pasted ? cleaned : null;
      }

      // Time since the tab was last left (0 while still blurred).
      const sinceBlur =
        blurredAt.current !== null
          ? 0
          : lastBlurEndedAt.current !== null
            ? Date.now() - lastBlurEndedAt.current
            : Infinity;
      const metadata = {
        pastedLength: pasted.length,
        snippet: pasted.slice(0, 120),
        ...(Number.isFinite(sinceBlur) ? { timeSinceBlurMs: sinceBlur } : {}),
      };
      if (pasted.length > EXTERNAL_PASTE_MIN_CHARS && sinceBlur < EXTERNAL_PASTE_BLUR_WINDOW_MS) {
        send("EXTERNAL_PASTE", "HIGH", metadata);
      } else if (pasted.length >= UNTRACKED_PASTE_MIN_CHARS) {
        // Large non-internal paste with no recent blur (second monitor / split screen): suspicious, not conclusive.
        send("UNTRACKED_PASTE", "MEDIUM", metadata);
      }
      return null;
    },
    [send],
  );

  /**
   * Monaco paste (algorithmic modules): zero tolerance. Anything over 30 characters that is not a copy of
   * the candidate's own editor / the problem text is flagged immediately, with no blur condition.
   */
  const onEditorPaste = useCallback(
    (pasted: string) => {
      if (!pasted.trim()) return;
      if (isInternal(pasted)) {
        send("INTERNAL_PASTE", "LOW", { pastedLength: pasted.length });
        return;
      }
      if (pasted.length > EDITOR_PASTE_MAX_CHARS) {
        send("EXTERNAL_PASTE", "HIGH", { pastedLength: pasted.length, snippet: pasted.slice(0, 120), reason: "editor_paste" });
      }
    },
    [send],
  );

  const onKeyDown = useCallback(() => {
    turnStartedAt.current ??= Date.now();
  }, []);

  /** Call when the candidate submits a prompt; evaluates typing cadence and resets per-turn state. */
  const onPromptSubmitted = useCallback(
    (prompt: string) => {
      const started = turnStartedAt.current;
      const typedChars = Math.max(0, prompt.length - pastedCharsThisTurn.current);
      if (started && prompt.length > CADENCE_MIN_CHARS && typedChars >= CADENCE_MIN_CHARS / 2) {
        const minutes = Math.max((Date.now() - started) / 60_000, 1 / 600);
        const wpm = typedChars / 5 / minutes;
        if (wpm > CADENCE_WPM_LIMIT) send("ABNORMAL_CADENCE", "MEDIUM", { wpm: Math.round(wpm) });
      }
      turnStartedAt.current = null;
      pastedCharsThisTurn.current = 0;
    },
    [send],
  );

  return { onPaste, onEditorPaste, onKeyDown, onPromptSubmitted, registerInternalCopy, onInternalCopy };
}
