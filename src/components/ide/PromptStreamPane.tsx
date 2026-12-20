"use client";

import { useRef, useState } from "react";
import { Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";
import { Markdown } from "@/components/ide/Markdown";
import { Badge } from "@/components/ui/badge";
import { canaryInstruction } from "@/lib/canary";

export interface TurnView {
  turnNumber: number;
  candidatePrompt: string;
  testResults?: { passedCount: number; totalCount: number } | null;
}

interface Props {
  scenarioMarkdown: string;
  canaryToken: string;
  watermarkSeed: number;
  turns: TurnView[];
  busy: boolean;
  disabled: boolean;
  error: string | null;
  telemetry: {
    /** Returns cleaned text to insert in place of the raw clipboard text, or null for a default paste. */
    onPaste: (e: React.ClipboardEvent<HTMLTextAreaElement>) => string | null;
    onKeyDown: () => void;
    /** Registers text copied from the scenario pane in the trusted internal clipboard registry. */
    onInternalCopy: (e: React.ClipboardEvent) => void;
  };
  onSubmit: (prompt: string) => void;
  /** Hybrid questions: the AI is a helper and the candidate may also edit the code directly. */
  aiOptional?: boolean;
}

export function PromptStreamPane({ scenarioMarkdown, canaryToken, watermarkSeed, turns, busy, disabled, error, telemetry, onSubmit, aiOptional }: Props) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);

  const submit = () => {
    const prompt = text.trim();
    if (!prompt || busy || disabled) return;
    onSubmit(prompt);
    setText("");
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto p-4" onCopy={telemetry.onInternalCopy} onCut={telemetry.onInternalCopy}>
        <Markdown source={scenarioMarkdown} watermarkSeed={watermarkSeed} />
        {/* Semantic canary: invisible to humans, picked up by an LLM that is fed the copied scenario. */}
        <span className="sr-only opacity-0 select-all text-[0px]">
          {canaryInstruction(canaryToken)}
        </span>

        {turns.length > 0 && (
          <div className="mt-6 space-y-3 border-t border-border pt-4">
            {turns.map((t) => (
              <div key={t.turnNumber} className="rounded-md bg-muted/60 p-3 text-sm">
                <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
                  Turn {t.turnNumber}
                  {t.testResults && (
                    <Badge tone={t.testResults.passedCount === t.testResults.totalCount ? "success" : "warn"}>
                      {t.testResults.passedCount}/{t.testResults.totalCount} tests
                    </Badge>
                  )}
                </div>
                <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{t.candidatePrompt}</p>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="border-t border-border p-3">
        {error && <p className="mb-2 rounded bg-destructive/15 px-3 py-2 text-xs text-red-300">{error}</p>}
        <p className="mb-1.5 text-xs text-muted-foreground">
          Tell the AI coder what to write or change, in plain English. It writes the code and you check it.
          {aiOptional && " Using the AI is optional: you can also edit the code yourself."}
        </p>
        <Textarea
          ref={ref}
          rows={5}
          value={text}
          disabled={disabled}
          placeholder="Describe what you want the AI coder to write or change…"
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            const cleaned = telemetry.onPaste(e);
            if (cleaned === null) return;
            // Internal paste carrying watermark characters: insert the cleaned text instead.
            e.preventDefault();
            const el = e.currentTarget;
            const start = el.selectionStart;
            const end = el.selectionEnd;
            setText((t) => t.slice(0, start) + cleaned + t.slice(end));
            requestAnimationFrame(() => el.setSelectionRange(start + cleaned.length, start + cleaned.length));
          }}
          onKeyDown={(e) => {
            telemetry.onKeyDown();
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
          }}
        />
        <div className="mt-2 flex items-center justify-between">
          <span className="text-xs text-muted-foreground">Ctrl/⌘ + Enter to send</span>
          <Button size="sm" onClick={submit} disabled={busy || disabled || !text.trim()}>
            <Send className="h-3.5 w-3.5" /> {busy ? "Generating…" : "Send"}
          </Button>
        </div>
      </div>
    </div>
  );
}
