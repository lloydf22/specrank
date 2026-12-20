"use client";

import { Markdown } from "@/components/ide/Markdown";
import { canaryInstruction } from "@/lib/canary";

/** Pane 1 for modules without the AI prompt box (algorithmic): the problem statement only. */
export function ProblemPane({
  title,
  problemMarkdown,
  canaryToken,
  watermarkSeed,
  onInternalCopy,
}: {
  title: string;
  problemMarkdown: string;
  canaryToken: string;
  watermarkSeed: number;
  onInternalCopy: (e: React.ClipboardEvent) => void;
}) {
  return (
    <div className="h-full overflow-y-auto p-4" onCopy={onInternalCopy} onCut={onInternalCopy}>
      <div className="mb-2 text-xs uppercase tracking-wide text-muted-foreground">{title}</div>
      <Markdown source={problemMarkdown} watermarkSeed={watermarkSeed} />
      <span className="sr-only opacity-0 select-all text-[0px]">{canaryInstruction(canaryToken)}</span>
    </div>
  );
}
