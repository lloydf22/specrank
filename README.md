# SpecRank

A technical screening platform that scores software engineers on how well they **direct and check AI**: specifying a system, spotting edge cases and auditing code, rather than recalling syntax.

Candidates work in a browser IDE from an invite link. Hidden tests, an LLM grader and integrity checks produce a ranked report for the hiring manager.

## Question types

| Type | The candidate | Score |
|---|---|---|
| Steering | Prompts a junior AI coder and cannot edit the code by hand | 70% hidden tests, 30% AI-graded supervision |
| Hybrid | Prompts the AI and edits the code | 70% hidden tests, 30% AI-graded supervision |
| PR audit (Python) | Reviews a flawed pull request, probes it and gives a verdict | Audit score |
| Algorithms | Writes code by hand with AI turned off | 100% hidden tests |

Integrity incidents can lower a score.

## How it tests AI supervision

- **Planted bugs for missing requirements.** When a prompt leaves out a requirement, a predefined bug is injected into the generated code.
- **"Fix it" is not enough.** The candidate has to identify the cause to remove the bug.
- **Hidden tests.** They run in a sandbox and are never sent to the browser.

## Features

- Assessment builder with timed, ordered question modules
- Positions, invite links with expiry, ranked candidate tables and CSV export
- Reports with a per-question breakdown, prompt history and event timeline
- Clipboard and tab monitoring, canary watermarks and a prompt guardrail
- Optional camera and screen recording, with a local object detector (YOLOv8n) that escalates to an AI reviewer
- 17 languages, including Python, TypeScript, Java, C++, Go, Rust and SQL

## Tech stack

Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS, Prisma with PostgreSQL, Clerk, Vercel AI SDK, E2B sandboxes, ONNX Runtime, MediaPipe, Monaco and Vitest.

## Running locally

You need Node.js 22.12 or later, a PostgreSQL database, a [Clerk](https://clerk.com) app with Organizations enabled, an API key for Gemini, OpenAI or Anthropic, and an [E2B](https://e2b.dev) key.

```bash
npm install
cp .env.example .env    # then fill in your values
npm run db:push
npm run db:seed         # optional demo data
npm run dev             # http://localhost:3000
```

Generate your own `ENCRYPTION_MASTER_KEY` with `openssl rand -hex 32`. Every variable is described in [`.env.example`](.env.example).

Go, Rust, C#, Kotlin, Dart, PHP, Ruby and COBOL need a custom sandbox image. Build it with `node --env-file=.env scripts/build-sandbox-image.mjs`, then set `E2B_TEMPLATE`.

## Tests

```bash
npm test
npm run typecheck
```

## Project status

Early-stage project, not a production service.

- Payments and candidate invite emails are not built.
- Deployed on Vercel. New accounts need the owner's approval before they can create assessments or invite candidates.
- Recorded exams with a real camera have not been fully verified.
- The privacy and terms pages are drafts that have not had legal review.

## License

[GNU Affero General Public License v3.0](LICENSE). If you run a modified version as a network service, you must offer its users your source code.

The bundled detector model, `models/yolov8n-fp32.onnx`, is a converted [Ultralytics YOLOv8](https://github.com/ultralytics/ultralytics) model, used under AGPL-3.0.
