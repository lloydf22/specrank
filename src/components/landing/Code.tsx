/** Tiny Python-ish highlighter for the landing-page illustrations (decorative; not a real parser). */
const TOKEN = /(#.*$)|("[^"]*"|'[^']*')|\b(def|class|return|import|from|for|in|if|else|while|not|and|or|None|True|False|self|raise|with|as)\b|(\b\d+\b)/gm;

export function Code({ children, className = "" }: { children: string; className?: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of children.matchAll(TOKEN)) {
    if (m.index! > last) parts.push(children.slice(last, m.index));
    const cls = m[1] ? "text-muted-foreground italic" : m[2] ? "text-amber-300" : m[3] ? "text-sky-300" : "text-violet-300";
    parts.push(<span key={i++} className={cls}>{m[0]}</span>);
    last = m.index! + m[0].length;
  }
  parts.push(children.slice(last));
  return <pre className={`overflow-hidden whitespace-pre font-mono text-[11px] leading-[1.35rem] ${className}`}>{parts}</pre>;
}
