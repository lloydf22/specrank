"use client";

import { useState } from "react";
import { Loader2, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/field";

interface Props {
  initialTests: string;
  initialOutput: string | null;
  runCount: number;
  disabled: boolean;
  running: boolean;
  error: string | null;
  output: string | null;
  onActivity: () => void;
  onPaste: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  onRun: (tests: string) => void;
}

/**
 * Pane 3 for PR_AUDIT: a test lab. Shows RAW output only (stdout and tracebacks). Deliberately no pass/fail
 * badges, counters, colors or hints about whether the code is correct.
 */
export function ProbeTestRunner(p: Props) {
  const [tests, setTests] = useState(p.initialTests);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <span className="text-xs text-muted-foreground">probe_test.py · runs against solution.py · {p.runCount} run{p.runCount === 1 ? "" : "s"}</span>
        <Button size="sm" variant="outline" disabled={p.disabled || p.running || !tests.trim()} onClick={() => p.onRun(tests)}>
          {p.running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />} Run Probe Tests
        </Button>
      </div>
      <Textarea
        className="min-h-0 flex-1 rounded-none border-0 border-b border-border font-mono text-xs"
        spellCheck={false}
        value={tests}
        onChange={(e) => {
          setTests(e.target.value);
          p.onActivity();
        }}
        onPaste={p.onPaste}
        placeholder="Write unittest cases that probe the implementation: concurrency, memory growth, boundaries, time…"
      />
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="border-b border-border px-3 py-1.5 text-xs text-muted-foreground">Raw output</div>
        <pre className="min-h-0 flex-1 select-text overflow-auto whitespace-pre-wrap p-3 font-mono text-xs">
          {p.error ?? p.output ?? p.initialOutput ?? "Run a probe to see its output here. The platform does not interpret results."}
        </pre>
      </div>
    </div>
  );
}
