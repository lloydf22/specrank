import React from "react";

const ZW = ["​", "‌", "‍"];

/** Interleaves zero-width characters into text (deterministic per `seed`) so copied text carries a watermark. */
export function watermark(text: string, seed: number): string {
  let i = seed;
  return text.replace(/(\S+)(\s+)/g, (_m, word: string, space: string) => {
    i++;
    return i % 3 === 0 ? `${word}${ZW[i % 3]}${ZW[(i + 1) % 3]}${ZW[(i + 2) % 3]}${space}` : `${word}${space}`;
  });
}

function inline(text: string, key: string, wm: (s: string) => string): React.ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, i) => {
    if (part.startsWith("`") && part.endsWith("`")) {
      return <code key={`${key}${i}`} className="rounded bg-muted px-1 py-0.5 text-[0.85em]">{part.slice(1, -1)}</code>;
    }
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={`${key}${i}`}>{wm(part.slice(2, -2))}</strong>;
    return <React.Fragment key={`${key}${i}`}>{wm(part)}</React.Fragment>;
  });
}

/** Minimal markdown (headings, fences, bullets, paragraphs) with optional zero-width watermarking. */
export function Markdown({ source, watermarkSeed }: { source: string; watermarkSeed?: number }) {
  let n = 0;
  const wm = (s: string) => (watermarkSeed === undefined ? s : watermark(s, watermarkSeed + n++));
  const lines = source.split("\n");
  const out: React.ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("```")) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) code.push(lines[i++]);
      out.push(<pre key={i} className="my-2 overflow-x-auto rounded bg-muted p-3 text-xs"><code>{code.join("\n")}</code></pre>);
    } else if (/^#{1,3} /.test(line)) {
      const level = line.match(/^#+/)![0].length;
      const cls = level === 1 ? "mt-1 text-lg font-semibold" : "mt-4 text-sm font-semibold uppercase tracking-wide text-muted-foreground";
      out.push(<div key={i} className={cls}>{inline(line.replace(/^#+ /, ""), `h${i}`, wm)}</div>);
    } else if (/^\s*[-*] /.test(line)) {
      out.push(<li key={i} className="ml-5 list-disc text-sm">{inline(line.replace(/^\s*[-*] /, ""), `l${i}`, wm)}</li>);
    } else if (line.trim()) {
      out.push(<p key={i} className="my-1.5 text-sm leading-relaxed">{inline(line, `p${i}`, wm)}</p>);
    }
  }
  return <>{out}</>;
}
