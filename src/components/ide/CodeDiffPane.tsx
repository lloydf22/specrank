"use client";

import dynamic from "next/dynamic";
import { useCallback, useState } from "react";
import type { editor as MonacoEditor } from "monaco-editor";
import { Button } from "@/components/ui/button";

const Editor = dynamic(() => import("@monaco-editor/react").then((m) => m.default), { ssr: false });
const DiffEditor = dynamic(() => import("@monaco-editor/react").then((m) => m.DiffEditor), { ssr: false });

interface Props {
  language: string;
  previousCode: string;
  currentCode: string;
  streaming: boolean;
  /** Called with any text the candidate copies out of Monaco (so pasting it back is not flagged). */
  registerInternalCopy: (text: string) => void;
  /** Writable editor (algorithmic / hybrid modules). Otherwise a read-only viewer with a diff toggle. */
  editable?: boolean;
  onChange?: (code: string) => void;
  /** Text pasted into the editor (editable mode). */
  onEditorPaste?: (text: string) => void;
  /** Any keystroke/edit in the editor, used as the proctor's "is typing" signal. */
  onActivity?: () => void;
  /** Label for the file tab. */
  fileName?: string;
  /** Start in diff view (used for PR review). */
  initialDiff?: boolean;
  diffLabel?: string;
  /** false hides the diff toggle (no AI turns to compare against, e.g. the algorithmic module). */
  showDiffToggle?: boolean;
}

const OPTIONS = {
  readOnly: true,
  minimap: { enabled: false },
  fontSize: 13,
  scrollBeyondLastLine: false,
  automaticLayout: true,
  domReadOnly: true,
} as const;

/** Read-only Monaco with a toggle between the current code and a diff against the previous turn. */
export function CodeDiffPane({ language, previousCode, currentCode, streaming, registerInternalCopy, editable = false, onChange, onEditorPaste, onActivity, fileName = "solution.py", initialDiff = false, diffLabel = "Diff vs previous turn", showDiffToggle = true }: Props) {
  const [diff, setDiff] = useState(initialDiff);

  /**
   * Monaco is virtualized and handles clipboard keys itself, so React/document `onCopy` handlers
   * can miss it. Hook the editor directly: DOM copy/cut events (menu + keyboard) and Ctrl/Cmd+C/X.
   * With an empty selection Monaco copies the whole current line, which we mirror.
   */
  const attachCopyTracking = useCallback(
    (editor: MonacoEditor.ICodeEditor) => {
      const capture = () => {
        const model = editor.getModel();
        const selection = editor.getSelection();
        if (!model || !selection) return;
        const text = selection.isEmpty()
          ? model.getLineContent(selection.startLineNumber)
          : model.getValueInRange(selection);
        registerInternalCopy(text);
      };
      editor.onKeyDown((e) => {
        if ((e.ctrlKey || e.metaKey) && (e.keyCode === 33 /* KeyC */ || e.keyCode === 54 /* KeyX */)) capture();
      });
      editor.getDomNode()?.addEventListener("copy", capture, true);
      editor.getDomNode()?.addEventListener("cut", capture, true);
      if (editable) {
        editor.onDidPaste((e) => {
          const text = editor.getModel()?.getValueInRange(e.range) ?? "";
          if (text) onEditorPaste?.(text);
        });
        editor.onDidChangeModelContent(() => onActivity?.());
        editor.onKeyDown(() => onActivity?.());
      }
    },
    [registerInternalCopy, editable, onEditorPaste, onActivity],
  );

  const canDiff = previousCode !== currentCode && !streaming;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <span className="text-xs text-muted-foreground">{streaming ? "Generating…" : `${fileName}${editable ? "" : " (read-only)"}`}</span>
        {showDiffToggle && !(editable && previousCode === currentCode) && (
          <Button size="sm" variant="outline" disabled={!canDiff} onClick={() => setDiff((d) => !d)}>
            {diff && canDiff ? "Show current" : diffLabel}
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1">
        {diff && canDiff ? (
          <DiffEditor
            theme="vs-dark"
            language={language}
            original={previousCode}
            modified={currentCode}
            options={{ ...OPTIONS, renderSideBySide: false }}
            onMount={(ed) => {
              attachCopyTracking(ed.getOriginalEditor());
              attachCopyTracking(ed.getModifiedEditor());
            }}
          />
        ) : (
          <Editor
            theme="vs-dark"
            language={language}
            value={currentCode}
            options={{ ...OPTIONS, readOnly: !editable, domReadOnly: !editable }}
            onChange={(v) => editable && onChange?.(v ?? "")}
            onMount={attachCopyTracking}
          />
        )}
      </div>
    </div>
  );
}
