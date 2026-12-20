import type { Metadata } from "next";
import Link from "next/link";
import { Activity, Bot, Camera, Check, Clock, Code2, Eye, FileSearch, GitPullRequest, Layers, Lock, Minus, ShieldCheck, Sparkles, Trash2, Users, X } from "lucide-react";
import { LeadForm } from "@/components/LeadForm";
import { ExamShowcase } from "@/components/landing/ExamShowcase";
import { RankingIllustration, ReportIllustration } from "@/components/landing/ReportIllustrations";

export const metadata: Metadata = {
  title: "SpecRank | Screen engineers on how well they work with AI",
  description:
    "SpecRank screens software engineers on AI supervision, clear specification and code review. Candidates direct an imperfect AI coder in a browser IDE, and you get a ranked, auditable report per opening.",
};

const nav = [
  { href: "#how", label: "How it works" },
  { href: "#assessments", label: "Assessments" },
  { href: "#report", label: "Reports" },
  { href: "#integrity", label: "Integrity" },
  { href: "#pricing", label: "Pricing" },
  { href: "#faq", label: "FAQ" },
];

const facts = [
  { big: "4", small: "question types, mixed under one clock" },
  { big: "16", small: "programming languages" },
  { big: "0", small: "installs or accounts for candidates" },
  { big: "100%", small: "of scores traceable to evidence" },
];

const compare = [
  { row: "Tests whether they can write code from memory", old: true, us: true },
  { row: "Tests whether they can direct an AI coder", old: false, us: true },
  { row: "Tests whether they catch what the AI got wrong", old: false, us: true },
  { row: "Tests code review judgment on a realistic pull request", old: false, us: true },
  { row: "Hidden tests the candidate never sees", old: "partial", us: true },
  { row: "Evidence behind every score, not just a number", old: false, us: true },
] as const;

const steps = [
  { n: "01", icon: Layers, title: "Build an assessment", body: "Pick the question types and one overall clock. Write each question yourself, describe it and let our AI write the tests, or just describe the role and let the AI create the whole question. It checks its work in a sandbox and explains it in plain English." },
  { n: "02", icon: Users, title: "Invite candidates", body: "Create an opening, then send each candidate a single-use link that expires on a date you choose. They need no account and install nothing." },
  { n: "03", icon: FileSearch, title: "Review a ranked report", body: "See every candidate ranked per opening, filter out flagged attempts, and open the evidence behind any score." },
];

const modules = [
  {
    icon: Bot,
    name: "AI steering",
    body: "The candidate directs a deliberately imperfect junior AI. For every requirement they leave out of their spec, a planted bug appears. It only goes away when they diagnose the root cause, so “fix it” does not work.",
    scored: "70% hidden tests, 30% supervision quality",
  },
  {
    icon: Code2,
    name: "Algorithmic coding",
    body: "No AI. The candidate writes the solution by hand against public examples; a hidden suite, including a performance test, scores the submission.",
    scored: "100% hidden tests",
  },
  {
    icon: Sparkles,
    name: "Hybrid",
    body: "The candidate may prompt the AI and edit the code themselves, with the same planted-bug behaviour as AI steering.",
    scored: "70% hidden tests, 30% supervision quality",
  },
  {
    icon: GitPullRequest,
    name: "PR review",
    body: "The candidate audits a pull request written by a junior with AI help. They can question the author, probe with their own tests, lock a verdict, and explain the root cause. On a flawed PR the AI author defends its work, just as an overconfident colleague might.",
    scored: "Verdict, root cause, blast radius, probing, optional patch",
  },
];

const evidence = [
  "A score for each question, with the test results behind it",
  "How the candidate prompted: every turn, and which planted bugs they caught or missed",
  "For PR review: their locked verdict, their written root cause, and whether they were led astray by the AI author",
  "Flags for rubber-stamping a flawed PR and for chasing problems that were not there",
  "An integrity timeline with a snapshot for any recorded incident",
];

const integrity = [
  { icon: Camera, title: "Optional recording", body: "Turn camera and screen capture on or off per assessment. Candidates see a consent step in the lobby before anything is recorded." },
  { icon: Eye, title: "Cheap checks first", body: "A detector running on our servers screens webcam frames for people and phones. Only suspicious frames go to an AI reviewer, and non-violating frames are never stored." },
  { icon: Activity, title: "Activity signals", body: "Paste and tab-switch telemetry, hidden watermarks in the scenario text, and a prompt guardrail that blocks attempts to extract the tests or the rubric." },
  { icon: ShieldCheck, title: "People decide", body: "Flags move an attempt into review and lower its fit score. Nothing is rejected automatically, and you can hide or show flagged attempts in the ranking." },
];

const control = [
  { icon: Trash2, text: "Delete any single candidate attempt, including recordings, whenever you choose." },
  { icon: Lock, text: "Closing an opening permanently deletes all of its candidate sessions." },
  { icon: Clock, text: "Optionally delete recordings automatically after a set number of days while keeping scores." },
];

const faq = [
  { q: "What do candidates need?", a: "A desktop browser and a link. Proctored exams ask for camera, microphone and entire-screen sharing, which works in Chrome and other Chromium browsers. Unrecorded exams skip all device checks." },
  { q: "Which languages are supported?", a: "Python, JavaScript, TypeScript, Java, C, C++, C#, Go, Rust, Kotlin, Dart, PHP, Ruby, SQL, Bash and HTML/CSS. Each question picks its own language, and the AI test drafter works in all of them. A few notes: TypeScript types are removed before running, so tests check behaviour; HTML/CSS tests check structure and styles rather than how the page renders; and PR review is Python only for now. Need another language? Tell us." },
  { q: "Is this meant to replace interviews?", a: "No. It is one signal about a skill that is hard to see in a whiteboard or trivia screen. We recommend using it next to your own judgment." },
  { q: "How well do the scores predict job performance?", a: "SpecRank is new and we have not published validation studies. Scoring weights and integrity penalties are adjustable, and we suggest piloting it against engineers you already know before relying on it for decisions." },
  { q: "Can we try it first?", a: "Yes. We have an unrecorded example exam of about 45 minutes that your hiring managers can take to judge the format. Ask for it in the form below." },
  { q: "Do I need to know how to code to create a question?", a: "No. Describe the role you are hiring for (a sentence is enough), optionally upload an example from your own codebase, and the AI writes an original question with hidden checks and a sample solution. It tests them in a sandbox, then explains in plain English what the question measures, what each check verifies and what a strong answer looks like. You review and approve before anything is used. If you do code, you can write or edit every part yourself." },
  { q: "How is it priced?", a: "Per completed interview, with the AI and code-execution costs included. There are no seats to buy. Tell us roughly how many engineers you hire and we will send a quote." },
  { q: "What happens to candidate data?", a: "You control it. You can delete individual attempts, closing an opening deletes its attempts, and recordings can expire automatically. See the privacy policy and candidate notice. We recommend your counsel reviews the consent wording and retention settings for your regions before real candidates take a recorded exam." },
];

const ctaPrimary = "inline-flex items-center justify-center rounded-md bg-primary px-6 py-3 text-sm font-semibold text-primary-foreground shadow-sm transition hover:opacity-90";
const ctaSecondary = "inline-flex items-center justify-center rounded-md border border-border bg-background px-6 py-3 text-sm font-semibold transition hover:bg-muted";

function Section({ id, eyebrow, title, intro, tone = "plain", children }: { id: string; eyebrow?: string; title: string; intro?: string; tone?: "plain" | "tint" | "navy"; children: React.ReactNode }) {
  const bg = tone === "tint" ? "bg-muted/60" : tone === "navy" ? "theme-navy bg-background text-foreground" : "";
  return (
    <section id={id} className={`scroll-mt-20 py-20 ${bg}`}>
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="max-w-3xl">
          {eyebrow && <p className="text-sm font-semibold uppercase tracking-wider text-primary">{eyebrow}</p>}
          <h2 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">{title}</h2>
          {intro && <p className="mt-4 text-lg text-muted-foreground">{intro}</p>}
        </div>
        <div className="mt-12">{children}</div>
      </div>
    </section>
  );
}

function IconBadge({ icon: Icon }: { icon: React.ComponentType<{ className?: string }> }) {
  return (
    <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-primary/10 text-primary">
      <Icon className="h-5 w-5" />
    </span>
  );
}

/** Illustration of the candidate workspace (static, not real data), shown as a product window. */
function WorkspaceIllustration() {
  const pane = "rounded-md border border-border bg-background/60 p-3";
  return (
    <figure aria-label="Illustration of the candidate workspace" className="relative">
      <div className="theme-dark overflow-hidden rounded-xl border border-border bg-card text-foreground shadow-2xl ring-1 ring-white/10">
        <div className="flex items-center gap-1.5 border-b border-border bg-muted px-3 py-2">
          <span className="h-2.5 w-2.5 rounded-full bg-red-400/80" /><span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" /><span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
          <span className="ml-3 truncate text-[11px] text-muted-foreground">Question 1 of 4 · AI steering</span>
          <span className="ml-auto font-mono text-[11px] text-muted-foreground">38:12 left</span>
        </div>
        <div className="grid gap-2 p-3 sm:grid-cols-3">
          <div className={pane}>
            <div className="mb-2 text-xs font-semibold">Scenario and prompt</div>
            <p className="text-xs text-muted-foreground">Build a rate limiter for an API gateway...</p>
            <div className="mt-3 rounded bg-muted p-2 text-xs">Use a sliding window per client, return the retry time when blocked...</div>
          </div>
          <div className={pane}>
            <div className="mb-2 text-xs font-semibold">Generated code (read-only)</div>
            <pre className="overflow-hidden font-mono text-[11px] leading-4 text-muted-foreground">{`class RateLimiter:
  def allow(self, key):
    now = time.time()
    ...`}</pre>
          </div>
          <div className={pane}>
            <div className="mb-2 text-xs font-semibold">Hidden test results</div>
            <ul className="space-y-1 text-xs">
              <li className="text-emerald-300">✓ blocks after the limit</li>
              <li className="text-emerald-300">✓ resets after the window</li>
              <li className="text-red-300">✗ separate clients stay independent</li>
            </ul>
          </div>
        </div>
      </div>
      <div className="absolute -right-3 -top-5 hidden rounded-lg border border-border bg-card p-3 shadow-xl sm:block">
        <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Sample fit score</div>
        <div className="mt-0.5 flex items-baseline gap-2"><span className="text-2xl font-bold">82</span><span className="text-xs text-emerald-400">integrity clean</span></div>
      </div>
      <figcaption className="mt-4 text-center text-[11px] text-muted-foreground">Illustration with placeholder data. The candidate steers the AI; the tests they cannot see decide what was missed.</figcaption>
    </figure>
  );
}

function Cell({ v }: { v: boolean | "partial" }) {
  if (v === true) return <Check aria-label="Yes" className="mx-auto h-5 w-5 text-emerald-400" />;
  if (v === "partial") return <Minus aria-label="Partly" className="mx-auto h-5 w-5 text-amber-500" />;
  return <X aria-label="No" className="mx-auto h-5 w-5 text-muted-foreground/60" />;
}

export default function Home() {
  return (
    <div className="theme-dark min-h-screen bg-background text-foreground">
      <a href="#demo" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground">Skip to the demo form</a>
      <header className="sticky top-0 z-40 border-b border-border bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3 sm:px-6 md:gap-8">
          <Link href="/" className="flex items-center gap-2 text-lg font-bold tracking-tight">
            <img src="/icon.svg" alt="" className="h-7 w-7" />
            SpecRank
          </Link>
          <nav aria-label="Sections (desktop)" className="hidden items-center gap-6 md:flex">
            {nav.map((l) => <a key={l.href} href={l.href} className="text-sm font-medium text-muted-foreground transition hover:text-foreground">{l.label}</a>)}
          </nav>
          <div className="ml-auto flex items-center gap-3 whitespace-nowrap sm:gap-4">
            <Link href="/dashboard" className="text-sm font-medium text-muted-foreground transition hover:text-foreground">Sign in</Link>
            <a href="#demo" className="rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:opacity-90 sm:px-4">Request a demo</a>
          </div>
        </div>
        <nav aria-label="Sections" className="flex gap-5 overflow-x-auto border-t border-border px-4 py-2 md:hidden">
          {nav.map((l) => <a key={l.href} href={l.href} className="shrink-0 text-sm text-muted-foreground hover:text-foreground">{l.label}</a>)}
        </nav>
      </header>

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden bg-gradient-to-b from-primary/[0.07] via-background to-background">
          <div className="mx-auto grid max-w-6xl gap-14 px-4 pb-24 pt-16 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:pt-24">
            <div>
              <p className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
                <Sparkles className="h-3.5 w-3.5" /> Technical screening for the AI era
              </p>
              <h1 className="mt-5 text-4xl font-extrabold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl">
                Hire engineers who can <span className="text-primary">direct AI</span>, not just write code.
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
                Most of the code your engineers ship will pass through an AI. SpecRank screens for the skills that decide whether it ships well: specifying clearly, catching what the AI gets wrong, and reviewing code before it merges.
              </p>
              <div className="mt-9 flex flex-wrap items-center gap-3">
                <a href="#demo" className={ctaPrimary}>Request a demo</a>
                <a href="#exam" className={ctaSecondary}>See the exam</a>
              </div>
              <ul className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted-foreground">
                {["No candidate accounts or installs", "Ranked, auditable reports", "You control the data"].map((t) => (
                  <li key={t} className="flex items-center gap-1.5"><Check className="h-4 w-4 text-primary" />{t}</li>
                ))}
              </ul>
              <p className="mt-4 text-xs text-muted-foreground">Early access. We will walk you through it and set up a pilot with you.</p>
            </div>
            <WorkspaceIllustration />
          </div>
        </section>

        {/* Facts band */}
        <section aria-label="At a glance" className="theme-navy bg-background text-foreground">
          <dl className="mx-auto grid max-w-6xl grid-cols-2 gap-y-8 px-4 py-12 sm:px-6 md:grid-cols-4">
            {facts.map((f) => (
              <div key={f.small} className="text-center">
                <dt className="text-4xl font-extrabold tracking-tight text-primary sm:text-5xl">{f.big}</dt>
                <dd className="mx-auto mt-2 max-w-[14rem] text-sm text-muted-foreground">{f.small}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* Why */}
        <Section id="why" eyebrow="Why it matters" title="Whiteboard screens measure the skill AI replaced." intro="Writing a function from memory is no longer the hard part of the job. Knowing what to ask for, and noticing when the answer is quietly wrong, is.">
          <div className="overflow-x-auto rounded-xl border border-border bg-card shadow-sm">
            <table className="w-full min-w-[34rem] text-left text-sm">
              <caption className="sr-only">Comparison of a typical coding screen with SpecRank</caption>
              <thead>
                <tr className="border-b border-border bg-muted/60">
                  <th scope="col" className="p-4 font-semibold">What the screen tells you</th>
                  <th scope="col" className="w-36 p-4 text-center font-semibold text-muted-foreground">Typical coding screen</th>
                  <th scope="col" className="w-36 p-4 text-center font-semibold text-primary">SpecRank</th>
                </tr>
              </thead>
              <tbody>
                {compare.map((r) => (
                  <tr key={r.row} className="border-b border-border last:border-0">
                    <th scope="row" className="p-4 font-medium">{r.row}</th>
                    <td className="p-4"><Cell v={r.old} /></td>
                    <td className="bg-primary/[0.04] p-4"><Cell v={r.us} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-muted-foreground">A general comparison of the two approaches, not a ranking of specific products.</p>
        </Section>

        <Section id="how" tone="tint" eyebrow="How it works" title="Set it up once per role, then send links.">
          <ol className="grid gap-6 md:grid-cols-3">
            {steps.map((s) => (
              <li key={s.n} className="rounded-xl border border-border bg-card p-6 shadow-sm">
                <div className="flex items-center justify-between">
                  <IconBadge icon={s.icon} />
                  <span className="text-3xl font-black text-muted-foreground/30">{s.n}</span>
                </div>
                <h3 className="mt-5 text-lg font-semibold">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
              </li>
            ))}
          </ol>
        </Section>

        <Section id="exam" eyebrow="Inside the exam" title="A real workspace, not a quiz." intro="Candidates work in a three-pane browser editor. Pick a question type to see what they see.">
          <div className="theme-dark rounded-2xl border border-border bg-background p-3 text-foreground shadow-xl sm:p-5">
            <ExamShowcase />
          </div>
        </Section>

        <Section id="assessments" tone="tint" eyebrow="Assessments" title="Four ways to assess." intro="Combine them in any order under one overall clock. Each question has a hidden test suite the candidate never sees.">
          <div className="grid gap-6 md:grid-cols-2">
            {modules.map((m) => (
              <article key={m.name} className="rounded-xl border border-border bg-card p-6 shadow-sm">
                <IconBadge icon={m.icon} />
                <h3 className="mt-4 text-lg font-semibold">{m.name}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{m.body}</p>
                <p className="mt-4 border-t border-border pt-3 text-xs"><span className="font-semibold">Scored on:</span> <span className="text-muted-foreground">{m.scored}</span></p>
              </article>
            ))}
          </div>
        </Section>

        <Section id="report" eyebrow="Reports" title="Evidence, not just a number." intro="Every score links back to what the candidate actually did, so a hiring manager can disagree with it for a good reason.">
          <div className="grid gap-10 lg:grid-cols-2 lg:items-center">
            <ul className="space-y-4">
              {evidence.map((e) => (
                <li key={e} className="flex gap-3">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Check className="h-3.5 w-3.5" /></span>
                  <span className="text-sm leading-relaxed">{e}</span>
                </li>
              ))}
            </ul>
            <div className="theme-dark rounded-xl bg-background p-3 text-foreground shadow-xl"><ReportIllustration /></div>
          </div>
        </Section>

        <Section id="ranking" tone="tint" eyebrow="Ranking" title="Compare candidates in one view." intro="Every opening gets a ranked list. Sort by fit or integrity, hide flagged attempts, filter by status or minimum fit, and export the results as CSV.">
          <div className="theme-dark rounded-xl bg-background p-3 text-foreground shadow-xl"><RankingIllustration /></div>
        </Section>

        <Section id="integrity" tone="navy" eyebrow="Integrity" title="Cheating checks that explain themselves." intro="Evidence you can show a candidate or a colleague, and a decision that stays with you.">
          <div className="grid gap-6 md:grid-cols-2">
            {integrity.map((i) => (
              <article key={i.title} className="rounded-xl border border-border bg-card p-6">
                <IconBadge icon={i.icon} />
                <h3 className="mt-4 text-lg font-semibold">{i.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{i.body}</p>
              </article>
            ))}
          </div>
        </Section>

        <Section id="control" eyebrow="Data control" title="You stay in control of the data.">
          <ul className="grid gap-6 md:grid-cols-3">
            {control.map((c) => (
              <li key={c.text} className="rounded-xl border border-border bg-card p-6 shadow-sm">
                <IconBadge icon={c.icon} />
                <p className="mt-4 text-sm leading-relaxed">{c.text}</p>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="pricing" tone="tint" eyebrow="Pricing" title="Simple, per-interview pricing." intro="You pay for completed interviews, not seats or licences. The AI usage and code execution behind each interview are included, so there is no separate bill for them.">
          <div className="grid gap-6 md:grid-cols-3">
            {[
              { t: "Try it first", b: "New companies can run a few pilot interviews before paying anything.", pop: false },
              { t: "Pay per interview", b: "A flat rate for each interview a candidate begins. Unused invitations cost nothing.", pop: true },
              { t: "Volume pricing", b: "Hiring a lot of engineers? Tell us your volume and we will quote you.", pop: false },
            ].map((x) => (
              <article key={x.t} className={`relative rounded-xl border bg-card p-6 shadow-sm ${x.pop ? "border-primary ring-2 ring-primary/20" : "border-border"}`}>
                {x.pop && <span className="absolute -top-3 left-6 rounded-full bg-primary px-3 py-0.5 text-xs font-semibold text-primary-foreground">Most common</span>}
                <h3 className="text-lg font-semibold">{x.t}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{x.b}</p>
                <a href="#demo" className={`mt-6 w-full ${x.pop ? ctaPrimary : ctaSecondary}`}>Contact us for pricing</a>
              </article>
            ))}
          </div>
        </Section>

        <Section id="faq" eyebrow="FAQ" title="Questions we hear.">
          <div className="max-w-3xl divide-y divide-border rounded-xl border border-border bg-card shadow-sm">
            {faq.map((f) => (
              <details key={f.q} className="group p-5">
                <summary className="cursor-pointer list-none font-semibold marker:hidden">
                  <span className="flex items-start justify-between gap-4">{f.q}<span aria-hidden="true" className="text-primary transition group-open:rotate-45">+</span></span>
                </summary>
                <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{f.a}</p>
              </details>
            ))}
          </div>
        </Section>

        <section id="demo" className="theme-navy scroll-mt-20 bg-background py-20 text-foreground">
          <div className="mx-auto grid max-w-6xl gap-12 px-4 sm:px-6 lg:grid-cols-[1fr_1.2fr] lg:items-start">
            <div>
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">See it on your own role.</h2>
              <p className="mt-4 text-lg text-muted-foreground">
                Tell us a little about your hiring and we will reply by email to arrange a walkthrough. We can also send your hiring managers the example exam so they can judge the format first-hand.
              </p>
              <ul className="mt-6 space-y-2 text-sm text-muted-foreground">
                {["A 30-minute walkthrough on a role you are hiring for", "The unrecorded example exam for your hiring managers", "A quote based on your hiring volume"].map((t) => (
                  <li key={t} className="flex items-center gap-2"><Check className="h-4 w-4 text-primary" />{t}</li>
                ))}
              </ul>
              <p className="mt-6 text-xs text-muted-foreground">We only use these details to answer your request.</p>
            </div>
            <div className="relative rounded-2xl bg-card p-6 text-foreground shadow-2xl sm:p-8">
              <LeadForm />
            </div>
          </div>
        </section>
      </main>

      <footer className="theme-navy bg-background text-foreground">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 border-t border-border px-4 py-8 text-sm text-muted-foreground sm:px-6">
          <span className="flex items-center gap-2 font-semibold text-foreground">
            <img src="/icon.svg" alt="" className="h-6 w-6" />
            SpecRank
          </span>
          <nav aria-label="Footer" className="flex flex-wrap gap-5">
            {nav.map((l) => <a key={l.href} href={l.href} className="hover:text-foreground">{l.label}</a>)}
            <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
            <Link href="/candidate-privacy" className="hover:text-foreground">Candidate notice</Link>
            <Link href="/terms" className="hover:text-foreground">Terms</Link>
            <a href="https://github.com/lloydf22/specrank" className="hover:text-foreground">Source code (AGPL-3.0)</a>
            <Link href="/dashboard" className="hover:text-foreground">Company sign in</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
