import Link from "next/link";
import { LEGAL_EMAIL, LEGAL_UPDATED } from "@/lib/legal";

export function LegalPage({ title, intro, children }: { title: string; intro: string; children: React.ReactNode }) {
  return (
    <div className="theme-dark min-h-screen bg-background text-foreground">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2 text-lg font-bold tracking-tight">
            <img src="/icon.svg" alt="" className="h-7 w-7" />
            SpecRank
          </Link>
          <nav aria-label="Legal" className="flex gap-4 text-sm text-muted-foreground">
            <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
            <Link href="/candidate-privacy" className="hover:text-foreground">Candidates</Link>
            <Link href="/terms" className="hover:text-foreground">Terms</Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Last updated {LEGAL_UPDATED}</p>
        <p className="mt-6 text-lg text-muted-foreground">{intro}</p>
        <div className="mt-10 space-y-10">{children}</div>
        <p className="mt-14 border-t border-border pt-6 text-sm text-muted-foreground">
          Questions about this page: {LEGAL_EMAIL ? <a className="text-primary hover:underline" href={`mailto:${LEGAL_EMAIL}`}>{LEGAL_EMAIL}</a> : <>use the request form on our <Link href="/#demo" className="text-primary hover:underline">homepage</Link></>}.
        </p>
        <p className="mt-2 text-sm text-muted-foreground">
          <a href="https://github.com/lloydf22/specrank" className="text-primary hover:underline">Source code</a> (AGPL-3.0).
        </p>
      </main>
    </div>
  );
}

export function Sec({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed text-muted-foreground [&_strong]:text-foreground">{children}</div>
    </section>
  );
}

export function Ul({ items }: { items: React.ReactNode[] }) {
  return <ul className="list-disc space-y-1.5 pl-5">{items.map((i, n) => <li key={n}>{i}</li>)}</ul>;
}
