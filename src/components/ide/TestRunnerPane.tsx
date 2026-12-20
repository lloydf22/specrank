"use client";

import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface CandidateTestSummary {
  passedCount: number;
  totalCount: number;
  executionTimeMs: number;
  cases: Array<{ name: string; passed: boolean; sanitizedTraceback?: string }>;
}

interface Props {
  results: CandidateTestSummary | null;
  running: boolean;
  canRun: boolean;
  error: string | null;
  onRun: () => void;
  runLabel?: string;
  idleHint?: string;
}

export function TestRunnerPane({ results, running, canRun, error, onRun, runLabel = "Re-run tests", idleHint = "Tests run automatically after each generation. Failures and tracebacks appear here." }: Props) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center justify-between border-b border-border px-3 py-2">
        <span className="text-xs text-muted-foreground">
          {results ? `${results.passedCount}/${results.totalCount} passed · ${results.executionTimeMs}ms` : "Hidden test suite"}
        </span>
        <Button size="sm" variant="outline" onClick={onRun} disabled={running || !canRun}>
          {running && <Loader2 className="h-3.5 w-3.5 animate-spin" />} {runLabel}
        </Button>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {error && <p className="rounded bg-destructive/15 px-3 py-2 text-xs text-red-300">{error}</p>}
        {!results && !error && (
          <p className="text-sm text-muted-foreground">{idleHint}</p>
        )}
        {results?.cases.map((c) => (
          <div key={c.name} className="rounded-md border border-border">
            <div className="flex items-center gap-2 px-3 py-2 text-sm">
              {c.passed ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <XCircle className="h-4 w-4 text-red-400" />}
              <span className="font-mono text-xs">{c.name}</span>
            </div>
            {!c.passed && c.sanitizedTraceback && (
              <pre className="select-text overflow-x-auto border-t border-border bg-muted/50 p-3 text-xs text-red-200">{c.sanitizedTraceback}</pre>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
