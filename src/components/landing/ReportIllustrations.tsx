import { Badge } from "@/components/ui/badge";

function Bar({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs"><span className="text-muted-foreground">{label}</span><span className="font-mono">{value}</span></div>
      <div className="h-2 rounded bg-muted"><div className="h-2 rounded bg-primary" style={{ width: `${value}%` }} /></div>
    </div>
  );
}

/** Illustration of a single candidate's report. Sample data. */
export function ReportIllustration() {
  const modules: Array<[string, number, string]> = [
    ["AI steering", 78, "Caught 2 of 3 planted bugs, diagnosed the root cause on both"],
    ["Algorithmic", 90, "All hidden tests passed, including the timing test"],
    ["Hybrid", 72, "Fixed the TTL bug by hand, missed the zero-ttl edge case"],
    ["PR review", 66, "Right verdict, named the missing eviction, did not size the impact"],
  ];
  return (
    <figure aria-label="Illustration of a candidate report" className="rounded-xl border border-border bg-card p-4 shadow-lg">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs text-muted-foreground">Candidate C · Senior Backend Engineer</div>
          <div className="mt-1 flex items-baseline gap-2"><span className="text-4xl font-semibold">71</span><span className="text-sm text-muted-foreground">fit score (module average 76, minus 5 for the integrity incident)</span></div>
        </div>
        <Badge tone="warn">Integrity: review</Badge>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Bar label="Hidden tests (average)" value={80} />
        <Bar label="AI supervision (average)" value={62} />
      </div>
      <ul className="mt-4 space-y-2">
        {modules.map(([name, score, note]) => (
          <li key={name} className="flex items-start justify-between gap-3 rounded-md border border-border p-2 text-sm">
            <div className="min-w-0"><div className="font-medium">{name}</div><div className="text-xs text-muted-foreground">{note}</div></div>
            <span className="font-mono">{score}</span>
          </li>
        ))}
      </ul>
      <div className="mt-4 rounded-md border border-border p-2">
        <div className="mb-2 text-xs font-semibold">Integrity timeline</div>
        <div className="relative h-6" aria-hidden="true">
          <div className="absolute inset-x-0 top-3 h-px bg-border" />
          {[12, 31, 58].map((l) => <span key={l} className="absolute top-2 h-2 w-2 rounded-full bg-muted-foreground" style={{ left: `${l}%` }} />)}
          <span className="absolute top-1.5 h-3 w-3 rounded-full bg-amber-400" style={{ left: "74%" }} />
        </div>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
          <span>● brief tab switches (not penalised)</span>
          <span className="text-amber-300">● 28:40 phone in view, snapshot saved, sent to review</span>
        </div>
      </div>
      <figcaption className="mt-3 text-center text-xs text-muted-foreground">Illustration with sample data.</figcaption>
    </figure>
  );
}

/** Illustration of the ranked candidate list for one opening. Sample data. */
export function RankingIllustration() {
  const rows: Array<{ rank: string; name: string; status: string; tone: "success" | "warn" | "default"; fit: string; split: string; integrity: string; itone: "success" | "warn" | "default"; flag?: string }> = [
    { rank: "#1", name: "Candidate A", status: "Completed", tone: "success", fit: "86", split: "90 / 78", integrity: "Clean", itone: "success" },
    { rank: "#2", name: "Candidate B", status: "Completed", tone: "success", fit: "78", split: "85 / 70", integrity: "Clean", itone: "success" },
    { rank: "#3", name: "Candidate C", status: "Review", tone: "warn", fit: "71", split: "80 / 62", integrity: "Review", itone: "warn" },
    { rank: "#4", name: "Candidate D", status: "Completed", tone: "success", fit: "52", split: "70 / 41", integrity: "Clean", itone: "success", flag: "Rubber-stamped" },
    { rank: "—", name: "Candidate E", status: "In progress", tone: "default", fit: "—", split: "—", integrity: "—", itone: "default" },
  ];
  return (
    <figure aria-label="Illustration of the ranked candidate list" className="rounded-xl border border-border bg-card p-4 shadow-lg">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-md border border-border px-2 py-1 text-muted-foreground">Sort: Highest fit</span>
        <span className="rounded-md border border-primary/50 bg-primary/10 px-2 py-1">Hide flagged</span>
        <span className="rounded-md border border-border px-2 py-1 text-muted-foreground">Min fit: 50</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[460px] text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>{["Rank", "Candidate", "Status", "Fit", "Tests / Supervision", "Integrity"].map((h) => <th key={h} className="px-2 py-1.5 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} className="border-t border-border">
                <td className="px-2 py-2 text-muted-foreground">{r.rank}</td>
                <td className="px-2 py-2"><div>{r.name}</div>{r.flag && <Badge tone="danger" className="mt-1">{r.flag}</Badge>}</td>
                <td className="px-2 py-2"><Badge tone={r.tone}>{r.status}</Badge></td>
                <td className="px-2 py-2 text-base font-semibold">{r.fit}</td>
                <td className="px-2 py-2 font-mono text-xs text-muted-foreground">{r.split}</td>
                <td className="px-2 py-2"><Badge tone={r.itone}>{r.integrity}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <figcaption className="mt-3 text-center text-xs text-muted-foreground">Illustration with sample data. Names are placeholders.</figcaption>
    </figure>
  );
}
