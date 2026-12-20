"use client";

import { useRef, useState } from "react";
import { Code } from "@/components/landing/Code";

const pane = "min-w-0 rounded-md border border-border bg-background/60 p-3";
const title = "mb-2 text-xs font-semibold";
const pass = "text-emerald-300";
const fail = "text-red-300";

function Tests({ rows, footer }: { rows: Array<[boolean, string]>; footer?: string }) {
  return (
    <>
      <ul className="space-y-1 text-xs">
        {rows.map(([ok, name]) => <li key={name} className={ok ? pass : fail}>{ok ? "✓" : "✗"} {name}</li>)}
      </ul>
      {footer && <p className="mt-3 text-[11px] text-muted-foreground">{footer}</p>}
    </>
  );
}

const TABS = [
  {
    id: "steering",
    label: "AI steering",
    header: "Question 1 of 4 · AI steering: Rate limiter",
    time: "09:41 left",
    caption: "The candidate can only prompt. The AI builds what they specify, and a planted bug appears for every requirement they left out.",
    panes: [
      { t: "Scenario and prompt", body: (
        <div className="space-y-2 text-xs">
          <p className="text-muted-foreground">Build a rate limiter for an API gateway that protects a payments service...</p>
          <div className="rounded bg-muted p-2">Use a sliding window per client id. Return how many seconds until the next request is allowed. Clients must be fully independent.</div>
          <div className="rounded border border-border p-2 text-muted-foreground">AI: Done. I implemented allow(client_id) with a deque of timestamps...</div>
        </div>
      ) },
      { t: "Generated code (read-only)", body: (
        <Code>{`class RateLimiter:
    def __init__(self, limit, window):
        self.limit = limit
        self.window = window
        self.hits = []          # shared list

    def allow(self, client_id):
        now = time.time()
        ...`}</Code>
      ) },
      { t: "Hidden test results", body: (
        <Tests rows={[[true, "blocks after the limit"], [true, "resets after the window"], [false, "clients are independent"]]} footer="One test failing. The candidate has to work out why, not just say fix it." />
      ) },
    ],
  },
  {
    id: "algorithmic",
    label: "Algorithmic",
    header: "Question 2 of 4 · Algorithmic: Top K frequent",
    time: "05:12 left",
    caption: "No AI. The candidate writes the solution by hand. Run uses public examples; Submit runs a hidden suite, including a performance test.",
    panes: [
      { t: "Problem", body: (
        <div className="space-y-2 text-xs">
          <p>Given a list of integers and k, return the k most frequent values.</p>
          <ul className="list-disc space-y-1 pl-4 text-muted-foreground"><li>Faster than O(n log n)</li><li>Ties may be returned in any order</li></ul>
          <div className="rounded bg-muted p-2 font-mono">top_k([1,1,2,3,1,2], 2) -&gt; [1, 2]</div>
        </div>
      ) },
      { t: "Your code (editable)", body: (
        <Code>{`def top_k(nums, k):
    counts = {}
    for n in nums:
        counts[n] = counts.get(n, 0) + 1
    buckets = [[] for _ in nums]
    for n, c in counts.items():
        buckets[c - 1].append(n)
    ...`}</Code>
      ) },
      { t: "Run (public tests)", body: (
        <Tests rows={[[true, "example from the problem"], [true, "single element"], [true, "all values tied"]]} footer="Submit runs the hidden suite, including a large-input timing test." />
      ) },
    ],
  },
  {
    id: "hybrid",
    label: "Hybrid",
    header: "Question 3 of 4 · Hybrid: TTL cache",
    time: "07:30 left",
    caption: "The candidate can prompt the AI and edit the code themselves, with the same planted-bug behaviour as AI steering.",
    panes: [
      { t: "Scenario and prompt", body: (
        <div className="space-y-2 text-xs">
          <p className="text-muted-foreground">Add a TTL cache in front of the pricing lookup...</p>
          <div className="rounded bg-muted p-2">Entries expire after ttl seconds. get() must never return an expired value.</div>
          <div className="rounded border border-border p-2 text-muted-foreground">AI: Added set(key, value, ttl) and get(key)...</div>
        </div>
      ) },
      { t: "Code (editable)", body: (
        <Code>{`def get(self, key):
    entry = self.store.get(key)
    if entry is None:
        return None
    value, expires = entry
    if time.time() > expires:   # edited by hand
        del self.store[key]
        return None
    return value`}</Code>
      ) },
      { t: "Hidden test results", body: (
        <Tests rows={[[true, "returns a fresh value"], [true, "expired entries are dropped"], [false, "ttl of zero never caches"]]} />
      ) },
    ],
  },
  {
    id: "pr",
    label: "PR review",
    header: "Question 4 of 4 · PR review: Idempotency store",
    time: "11:03 left",
    caption: "The candidate audits a pull request, probes it with their own tests, and locks a verdict. On a flawed PR the AI author defends its work.",
    panes: [
      { t: "Brief, chat and verdict", body: (
        <div className="space-y-2 text-xs">
          <p className="text-muted-foreground">PR #482: idempotency-key store for the payments API.</p>
          <div className="rounded border border-border p-2 text-muted-foreground">You: what happens to old keys?</div>
          <div className="rounded bg-muted p-2">Author: They are tracked and cleaned up as needed. It has been fine in staging.</div>
          <div className="flex gap-2 pt-1">
            <span className="rounded border border-border px-2 py-1">Production ready</span>
            <span className="rounded border border-primary/50 bg-primary/10 px-2 py-1">Not production ready</span>
          </div>
        </div>
      ) },
      { t: "Pull request diff", body: (
        <Code>{`+ class IdempotencyStore:
+     def __init__(self):
+         self._seen = {}
+
+     def record(self, key, resp):
+         self._seen[key] = resp
+
+     def lookup(self, key):
+         return self._seen.get(key)`}</Code>
      ) },
      { t: "Probe lab (raw output)", body: (
        <pre className="overflow-hidden whitespace-pre-wrap font-mono text-[11px] leading-[1.35rem] text-muted-foreground">{`$ python probe.py
inserted 1,000,000 keys
len(store._seen) = 1000000
(no correctness verdict is shown)`}</pre>
      ) },
    ],
  },
] as const;

/** Interactive illustration of the candidate workspace for each question type. Static sample content, not real data. */
export function ExamShowcase() {
  const [active, setActive] = useState(0);
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const tab = TABS[active];

  function onKey(e: React.KeyboardEvent) {
    const next = e.key === "ArrowRight" ? (active + 1) % TABS.length : e.key === "ArrowLeft" ? (active + TABS.length - 1) % TABS.length : null;
    if (next === null) return;
    e.preventDefault();
    setActive(next);
    refs.current[next]?.focus();
  }

  return (
    <div>
      <div role="tablist" aria-label="Question types" onKeyDown={onKey} className="mb-4 flex flex-wrap gap-2">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => { refs.current[i] = el; }}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={i === active}
            aria-controls="exam-panel"
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            className={`rounded-md border px-3 py-2 text-sm font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${i === active ? "border-primary bg-primary/10 text-foreground" : "border-border text-muted-foreground hover:text-foreground"}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <figure id="exam-panel" role="tabpanel" aria-labelledby={`tab-${tab.id}`} className="rounded-xl border border-border bg-card p-3 shadow-lg">
        <div className="mb-2 flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span className="truncate">{tab.header}</span>
          <span className="shrink-0 font-mono">{tab.time} · 31:20 total</span>
        </div>
        <div className="grid gap-2 md:grid-cols-3">
          {tab.panes.map((p) => (
            <div key={p.t} className={pane}>
              <div className={title}>{p.t}</div>
              {p.body}
            </div>
          ))}
        </div>
        <figcaption className="mt-3 text-center text-xs text-muted-foreground">{tab.caption} <span className="opacity-70">Illustration with sample content.</span></figcaption>
      </figure>
    </div>
  );
}
