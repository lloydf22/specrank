import { spawn } from "child_process";
import { mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";
import { Sandbox } from "@e2b/code-interpreter";
import type { SeededMutation, TestRunSummary } from "@/lib/types";
import { isLanguageId, type LanguageId } from "@/lib/languages";
import {
  CS_ASSERT, CS_PROJ, CS_RUNNER, DART_TESTKIT, DOM_PY, GO_TESTKIT, JAVA_ASSERT, JAVA_RUNNER, JS_HARNESS, KOTLIN_TESTKIT,
  COBOL_TK_DATA, COBOL_TK_PROC, PHP_TESTKIT, PREPARE_TS, PROC_ORCHESTRATOR, PY_HARNESS, RESULT_MARKER, RUBY_TESTKIT, RUST_MAIN, RUST_TESTKIT,
  SHKIT_PY, SQLKIT_PY, TESTKIT_C, TESTKIT_CPP,
} from "@/lib/sandbox/harnesses";
import { SUCRASE_BUNDLE } from "@/lib/sandbox/vendor/sucraseBundle";

const DEFAULT_TIMEOUT_MS = 10_000;

/** Files whose lines must never reach a candidate: the hidden tests and their kits (compiled languages). */
const HIDDEN_FILES: Partial<Record<LanguageId, string[]>> = {
  c: ["test_suite.c", "testkit.h"],
  cpp: ["test_suite.cpp", "testkit.hpp"],
  java: ["TestSuite.java", "TestRunner", "Assert.java"],
  go: ["test_suite.go", "testkit.go"],
  rust: ["test_suite.rs", "testkit.rs", "main.rs"],
  csharp: ["TestSuite.cs", "TestRunner", "Assert.cs"],
  kotlin: ["TestSuite.kt", "testkit.kt", "TestSuiteKt", "TestkitKt"],
  dart: ["test_suite.dart", "testkit.dart"],
  php: ["test_suite.php", "testkit.php"],
  ruby: ["test_suite.rb", "testkit.rb"],
  cobol: ["test_suite.cob", "tk_data.cpy", "tk_proc.cpy", "test_suite.o"],
};

const SOURCE_QUOTE = /^\s*\d+\s*\|/; // gcc / rustc: "   12 |   source line"
const CARET_BAR = /^\s*\|/; // gcc / rustc: "      |   ^~~~"
// javac / kotlinc / dart: the quoted source line and its ^ line are indented, like javac's own "symbol:" / "location:"
// detail lines, which we keep.
const QUOTED_INDENT = /^\s+\S/;
const DETAIL_LINE = /^\s+(symbol|location|required|found|reason|where)\b/;
const CARET_ONLY = /^\s*[\^~][\s\^~]*$/; // a line made only of ^ and ~ marks
// "error: msg", "error CS0103: msg", "error[E0425]: msg", "Error: msg" (any case)
const SEVERITY = /\b(fatal error|error|warning|note)(?:\s+[A-Za-z]+\d+|\[\w+\])?:\s*(.*)$/i;
const escapeRe = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Compiler and runtime output for compiled and scripted languages. A diagnostic located in a hidden test file keeps only
 * its message: the file/line prefix and the quoted source lines under it are removed, because they are lines of the hidden
 * tests. Other hidden-file lines (stack frames, "In file included from ...", rustc's `--> file:line` pointers) are dropped.
 * Diagnostics in the candidate's own code are kept in full.
 */
export function sanitizeDiagnostics(text: string, hidden: string[]): string {
  const alt = hidden.map(escapeRe).join("|");
  const locMessage = new RegExp(`^\\s*\\S*(?:${alt}):\\d+(?::\\d+)?:\\s*(.+)$`); // go, ruby: "file:12:5: message"
  const phpMessage = new RegExp(`^(?:PHP\\s+)?(.*?)\\s+in\\s+\\S*(?:${alt})\\s+on line\\s+\\d+`); // "msg in file on line N"
  const trailingLocation = new RegExp(`\\s+in\\s+\\S*(?:${alt})(?::\\d+|\\s+on line\\s+\\d+)?.*$`);
  const arrow = new RegExp(`^\\s*-->\\s+\\S*(?:${alt}):\\d+`); // rustc location line
  const lines = text.split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!hidden.some((h) => line.includes(h))) {
      out.push(line);
      continue;
    }
    let diagnostic = false;
    const m = line.match(SEVERITY);
    if (m) {
      diagnostic = true;
      // notes (macro expansions) are dropped; a trailing "in <hidden file>:line" (PHP, Ruby) is cut from the message
      if (m[1].toLowerCase() !== "note") out.push(`${m[1].toLowerCase()}: ${m[2].replace(trailingLocation, "")}`);
    } else if (arrow.test(line)) {
      diagnostic = true;
    } else {
      const g = line.match(locMessage);
      const p = line.match(phpMessage);
      if (g) {
        diagnostic = true;
        out.push(`error: ${g[1]}`);
      } else if (p && p[1].trim()) {
        out.push(p[1].trim());
      }
      // otherwise a stack frame or include line: just drop it
    }
    if (diagnostic) {
      // kotlinc / clang quote the source line unindented and put only the caret line under it: drop both.
      if (CARET_ONLY.test(lines[i + 2] ?? "") && !SEVERITY.test(lines[i + 1] ?? "")) i += 2;
      while (i + 1 < lines.length) {
        const next = lines[i + 1];
        if (SOURCE_QUOTE.test(next) || CARET_BAR.test(next) || (QUOTED_INDENT.test(next) && !DETAIL_LINE.test(next))) i++;
        else break;
      }
    }
  }
  return out.join("\n");
}

/** Remove hidden-test frames/source lines and cap the length so assertion literals can't be mined. */
export function sanitizeTraceback(tb: string | undefined, language: LanguageId = "python"): string | undefined {
  if (!tb) return undefined;
  let text: string;
  const hidden = HIDDEN_FILES[language];
  if (hidden) {
    // libcob prints an harmless library-version warning before every run; it is noise for a candidate.
    const cleaned = language === "cobol" ? tb.replace(/^Warning: program compiled against .*$/gm, "") : tb;
    text = sanitizeDiagnostics(cleaned, hidden).trim();
  } else {
    const lines = tb.split("\n");
    const kept: string[] = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (language === "javascript" || language === "typescript") {
        // Node stack frames are single lines with no source underneath; drop only the frames of the test file.
        if (line.includes("test_suite.mjs")) continue;
      } else if (line.includes("test_suite.py")) {
        // Drop the frame header and every indented source/caret line that follows it.
        while (lines[i + 1]?.startsWith("    ")) i++;
        continue;
      }
      kept.push(line);
    }
    text = kept.join("\n").trim();
  }
  return text.length > 1200 ? text.slice(0, 1200) + "\n…(truncated)" : text;
}

interface RawResult {
  cases: Array<{ name: string; passed: boolean; traceback?: string }>;
  ms: number;
}

function parseRaw(stdout: string): RawResult | null {
  const line = stdout.split("\n").find((l) => l.startsWith(RESULT_MARKER));
  if (!line) return null;
  try {
    return JSON.parse(line.slice(RESULT_MARKER.length)) as RawResult;
  } catch {
    return null;
  }
}

function toSummary(raw: RawResult | null, mutations: SeededMutation[], fallbackError: string, elapsed: number, language: LanguageId): TestRunSummary {
  if (!raw) {
    return {
      passedCount: 0,
      totalCount: 1,
      executionTimeMs: elapsed,
      cases: [{ name: "__execution__", passed: false, isEdgeCaseTrap: false, sanitizedTraceback: sanitizeTraceback(fallbackError, language) }],
    };
  }
  const traps = new Set(mutations.map((m) => m.linkedTestName));
  const cases = raw.cases.map((c) => ({
    name: c.name,
    passed: c.passed,
    isEdgeCaseTrap: traps.has(c.name),
    sanitizedTraceback: c.passed ? undefined : sanitizeTraceback(c.traceback, language),
  }));
  return {
    passedCount: cases.filter((c) => c.passed).length,
    totalCount: cases.length,
    executionTimeMs: raw.ms,
    cases,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Per-language runtime: which files go into the sandbox and which command runs the tests.
// ---------------------------------------------------------------------------------------------------------------
interface RunPlan {
  /** Support files (harness, test kit, helpers, run spec) written next to the solution and test files. */
  files: Record<string, string>;
  command: string;
}

interface Runtime {
  solutionFile: string;
  testFile: string;
  /** Floor for the whole run, since compiling (and starting a JVM per test) takes real time. */
  minTimeoutMs: number;
  /** Needs the custom sandbox image (E2B_TEMPLATE) because the toolchain is not in the default one. */
  requiresImage?: boolean;
  plan: (memoryMb: number, perTestSec: number) => RunPlan;
}

const pyRuntime = (solutionFile: string, extra: Record<string, string> = {}): Runtime => ({
  solutionFile,
  testFile: "test_suite.py",
  minTimeoutMs: 0,
  plan: (m, p) => ({ files: { "run_tests.py": PY_HARNESS, ...extra }, command: `python3 run_tests.py ${m} ${p}` }),
});

const nodeRuntime = (ts: boolean): Runtime => ({
  solutionFile: ts ? "solution.ts" : "solution.mjs",
  testFile: ts ? "test_suite.ts" : "test_suite.mjs",
  minTimeoutMs: 0,
  plan: (m, p) => ({
    files: { "run_tests.mjs": JS_HARNESS, ...(ts ? { "prepare_ts.cjs": PREPARE_TS, "sucrase.cjs": SUCRASE_BUNDLE } : {}) },
    command: `${ts ? "node prepare_ts.cjs && " : ""}node run_tests.mjs ${m} ${p}`,
  }),
});

function procRuntime(o: {
  solutionFile: string;
  testFile: string;
  support: Record<string, string>;
  compile: string[];
  list: string;
  run: string;
  memMode: "rlimit" | "flag" | "none";
  minTimeoutMs: number;
  compileTimeout: number;
  /** Environment for the compile and run commands (template-level variables do not reach sandbox commands). */
  env?: Record<string, string>;
  requiresImage?: boolean;
}): Runtime {
  return {
    solutionFile: o.solutionFile,
    testFile: o.testFile,
    minTimeoutMs: o.minTimeoutMs,
    requiresImage: o.requiresImage,
    plan: (m, p) => ({
      files: {
        "run_proc_tests.py": PROC_ORCHESTRATOR,
        "spec.json": JSON.stringify({ compile: o.compile, list: o.list, run: o.run, mem_mode: o.memMode, compile_timeout: o.compileTimeout, mem_mb: m, per_test: p, env: o.env ?? {} }),
        ...o.support,
      },
      command: "python3 run_proc_tests.py",
    }),
  };
}

const JAVA = "java -XX:+UseSerialGC";
const RUNTIMES: Record<LanguageId, Runtime> = {
  python: pyRuntime("solution.py"),
  html: pyRuntime("index.html", { "dom.py": DOM_PY }),
  sql: pyRuntime("solution.sql", { "sqlkit.py": SQLKIT_PY }),
  bash: pyRuntime("solution.sh", { "shkit.py": SHKIT_PY }),
  javascript: nodeRuntime(false),
  typescript: nodeRuntime(true),
  c: procRuntime({
    solutionFile: "solution.c", testFile: "test_suite.c", support: { "testkit.h": TESTKIT_C },
    compile: ["gcc -std=c11 -O2 -w -o test_bin test_suite.c -lm"], list: "./test_bin list", run: "./test_bin run {name}",
    memMode: "rlimit", minTimeoutMs: 45_000, compileTimeout: 40,
  }),
  cpp: procRuntime({
    solutionFile: "solution.cpp", testFile: "test_suite.cpp", support: { "testkit.hpp": TESTKIT_CPP },
    compile: ["g++ -std=c++17 -O2 -w -o test_bin test_suite.cpp"], list: "./test_bin list", run: "./test_bin run {name}",
    memMode: "rlimit", minTimeoutMs: 60_000, compileTimeout: 55,
  }),
  java: procRuntime({
    solutionFile: "Solution.java", testFile: "TestSuite.java", support: { "Assert.java": JAVA_ASSERT, "TestRunner.java": JAVA_RUNNER },
    compile: ["javac -nowarn -d out Solution.java TestSuite.java Assert.java TestRunner.java"],
    list: `${JAVA} -cp out TestRunner list`, run: `${JAVA} -Xmx{mem}m -cp out TestRunner run {name}`,
    memMode: "flag", minTimeoutMs: 90_000, compileTimeout: 60,
  }),
  go: procRuntime({
    solutionFile: "solution.go", testFile: "test_suite.go", support: { "testkit.go": GO_TESTKIT },
    compile: ["go build -o test_bin solution.go test_suite.go testkit.go"], list: "./test_bin list", run: "./test_bin run {name}",
    memMode: "none", minTimeoutMs: 120_000, compileTimeout: 100, requiresImage: true,
    env: { GOFLAGS: "-buildvcs=false", GO111MODULE: "off", CGO_ENABLED: "0" },
  }),
  rust: procRuntime({
    solutionFile: "solution.rs", testFile: "test_suite.rs", support: { "main.rs": RUST_MAIN, "testkit.rs": RUST_TESTKIT },
    compile: ["rustc --edition 2021 -C opt-level=2 -C overflow-checks=on -A warnings -o test_bin main.rs"], list: "./test_bin list", run: "./test_bin run {name}",
    memMode: "rlimit", minTimeoutMs: 120_000, compileTimeout: 100, requiresImage: true,
  }),
  csharp: procRuntime({
    solutionFile: "Solution.cs", testFile: "TestSuite.cs", support: { "test.csproj": CS_PROJ, "Assert.cs": CS_ASSERT, "TestRunner.cs": CS_RUNNER },
    compile: ["dotnet build test.csproj -c Release -o out --nologo -v q -clp:NoSummary"], list: "dotnet out/test.dll list", run: "dotnet out/test.dll run {name}",
    memMode: "none", minTimeoutMs: 180_000, compileTimeout: 150, requiresImage: true,
    env: { DOTNET_SYSTEM_GLOBALIZATION_INVARIANT: "1", DOTNET_CLI_TELEMETRY_OPTOUT: "1", DOTNET_NOLOGO: "1", DOTNET_SKIP_FIRST_TIME_EXPERIENCE: "1" },
  }),
  kotlin: procRuntime({
    solutionFile: "Solution.kt", testFile: "TestSuite.kt", support: { "testkit.kt": KOTLIN_TESTKIT },
    compile: ["kotlinc Solution.kt TestSuite.kt testkit.kt -nowarn -include-runtime -d test.jar"],
    list: `${JAVA} -cp test.jar TestkitKt list`, run: `${JAVA} -Xmx{mem}m -cp test.jar TestkitKt run {name}`,
    memMode: "flag", minTimeoutMs: 240_000, compileTimeout: 200, requiresImage: true,
  }),
  dart: procRuntime({
    solutionFile: "solution.dart", testFile: "test_suite.dart", support: { "testkit.dart": DART_TESTKIT },
    compile: ["dart compile exe test_suite.dart -o test_bin"], list: "./test_bin list", run: "./test_bin run {name}",
    memMode: "none", minTimeoutMs: 180_000, compileTimeout: 150, requiresImage: true,
    env: { DART_SUPPRESS_ANALYTICS: "true" },
  }),
  php: procRuntime({
    solutionFile: "solution.php", testFile: "test_suite.php", support: { "testkit.php": PHP_TESTKIT },
    compile: [], list: "php -d display_errors=stderr -d error_reporting=E_ALL test_suite.php list",
    run: "php -d display_errors=stderr -d error_reporting=E_ALL -d memory_limit={mem}M test_suite.php run {name}",
    memMode: "flag", minTimeoutMs: 30_000, compileTimeout: 0, requiresImage: true,
  }),
  ruby: procRuntime({
    solutionFile: "solution.rb", testFile: "test_suite.rb", support: { "testkit.rb": RUBY_TESTKIT },
    compile: [], list: "ruby test_suite.rb list", run: "ruby test_suite.rb run {name}",
    memMode: "none", minTimeoutMs: 30_000, compileTimeout: 0, requiresImage: true,
  }),
  // The tests are compiled free-format (our kit); the candidate's subprogram uses fixed format unless it says otherwise.
  cobol: procRuntime({
    solutionFile: "solution.cob", testFile: "test_suite.cob", support: { "tk_data.cpy": COBOL_TK_DATA, "tk_proc.cpy": COBOL_TK_PROC },
    compile: ["cobc -c -I . -o solution.o solution.cob", "cobc -x -free -I . -o test_bin test_suite.cob solution.o"],
    list: "./test_bin list", run: "./test_bin run {name}",
    memMode: "rlimit", minTimeoutMs: 60_000, compileTimeout: 50, requiresImage: true,
  }),
};

async function runInE2B(rt: Runtime, plan: RunPlan, code: string, tests: string, timeoutMs: number): Promise<{ stdout: string; stderr: string }> {
  // The sandbox must outlive the command (compiling can take a while), so size its lifetime from the command timeout.
  const opts = { apiKey: process.env.E2B_API_KEY, timeoutMs: Math.max(60_000, timeoutMs + 20_000), allowInternetAccess: false };
  const sandbox = rt.requiresImage ? await Sandbox.create(process.env.E2B_TEMPLATE as string, opts) : await Sandbox.create(opts);
  try {
    await Promise.all([
      sandbox.files.write(rt.solutionFile, code),
      sandbox.files.write(rt.testFile, tests),
      ...Object.entries(plan.files).map(([name, data]) => sandbox.files.write(name, data)),
    ]);
    try {
      const r = await sandbox.commands.run(plan.command, { timeoutMs });
      return { stdout: r.stdout, stderr: r.stderr };
    } catch (e) {
      // CommandExitError / timeout: surface whatever output exists.
      const err = e as { stdout?: string; stderr?: string; message?: string };
      return { stdout: err.stdout ?? "", stderr: err.stderr || err.message || "Execution failed or timed out." };
    }
  } finally {
    await sandbox.kill().catch(() => undefined);
  }
}

/**
 * DEV ONLY. Plain subprocess in a temp dir with a stripped environment. This is NOT a security
 * boundary (no network or filesystem isolation); never enabled outside NODE_ENV=development.
 */
async function runLocalDev(rt: Runtime, plan: RunPlan, code: string, tests: string, timeoutMs: number): Promise<{ stdout: string; stderr: string }> {
  const dir = await mkdtemp(path.join(tmpdir(), "interview-"));
  try {
    await Promise.all([
      writeFile(path.join(dir, rt.solutionFile), code),
      writeFile(path.join(dir, rt.testFile), tests),
      ...Object.entries(plan.files).map(([name, data]) => writeFile(path.join(dir, name), data)),
    ]);
    return await new Promise((resolve) => {
      const child = spawn("sh", ["-c", plan.command], {
        cwd: dir,
        env: { PATH: process.env.PATH ?? "" } as unknown as NodeJS.ProcessEnv,
      });
      let stdout = "";
      let stderr = "";
      const timer = setTimeout(() => {
        child.kill("SIGKILL");
        stderr += `\nExecution timed out after ${Math.round(timeoutMs / 1000)}s.`;
      }, timeoutMs);
      child.stdout.on("data", (d) => (stdout += d));
      child.stderr.on("data", (d) => (stderr += d));
      child.on("close", () => {
        clearTimeout(timer);
        resolve({ stdout, stderr });
      });
      child.on("error", (e) => {
        clearTimeout(timer);
        resolve({ stdout, stderr: String(e) });
      });
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function runTests(opts: {
  language: string;
  code: string;
  unitTestSuite: string;
  mutations: SeededMutation[];
  /** Hard run timeout. Defaults to 10s. */
  timeoutMs?: number;
  /** Address-space cap in MB (0/undefined = none). Only safe for single-threaded code. */
  memoryLimitMb?: number;
  /** Per-test wall-clock limit in seconds (0/undefined = none). A slow test fails alone instead of timing out the run. */
  perTestTimeoutSec?: number;
}): Promise<TestRunSummary> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const memoryMb = opts.memoryLimitMb ?? 0;
  const perTestSec = opts.perTestTimeoutSec ?? 0;
  const started = Date.now();
  if (!isLanguageId(opts.language)) {
    throw new Error(`Unsupported language "${opts.language}".`);
  }
  const language: LanguageId = opts.language;
  const rt = RUNTIMES[language];
  if (rt.requiresImage && process.env.E2B_API_KEY && !process.env.E2B_TEMPLATE) {
    throw new Error(`${language} needs the custom sandbox image: build it with scripts/build-sandbox-image.mjs and set E2B_TEMPLATE.`);
  }
  const plan = rt.plan(memoryMb, perTestSec);
  const runTimeout = Math.max(timeoutMs, rt.minTimeoutMs);
  let out: { stdout: string; stderr: string };
  if (process.env.E2B_API_KEY) {
    out = await runInE2B(rt, plan, opts.code, opts.unitTestSuite, runTimeout);
  } else if (process.env.NODE_ENV === "development") {
    console.warn("[sandbox] E2B_API_KEY unset: using UNISOLATED local dev runner.");
    out = await runLocalDev(rt, plan, opts.code, opts.unitTestSuite, runTimeout);
  } else {
    throw new Error("E2B_API_KEY is not configured; sandbox execution is unavailable.");
  }
  return toSummary(parseRaw(out.stdout), opts.mutations, out.stderr || out.stdout, Date.now() - started, language);
}

const MAX_PROBE_OUTPUT = 20_000;

/**
 * PR_AUDIT probe runner: runs the CANDIDATE's own test file against the code under review and returns the raw
 * combined stdout/stderr, nothing else. No parsing, no pass/fail, no scoring: the platform gives zero correctness feedback.
 */
export async function runProbe(opts: { code: string; tests: string; timeoutMs?: number }): Promise<string> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const cmd = "python3 -m unittest -v probe_test 2>&1";
  let output = "";

  if (process.env.E2B_API_KEY) {
    const sandbox = await Sandbox.create({ apiKey: process.env.E2B_API_KEY, timeoutMs: 60_000, allowInternetAccess: false });
    try {
      await sandbox.files.write("solution.py", opts.code);
      await sandbox.files.write("probe_test.py", opts.tests);
      try {
        const r = await sandbox.commands.run(cmd, { timeoutMs });
        output = r.stdout + r.stderr;
      } catch (e) {
        // A non-zero exit (failing tests) or a timeout still carries the output we want to show.
        const err = e as { stdout?: string; stderr?: string; message?: string };
        output = (err.stdout ?? "") + (err.stderr ?? "") || err.message || "Execution failed or timed out.";
      }
    } finally {
      await sandbox.kill().catch(() => undefined);
    }
  } else if (process.env.NODE_ENV === "development") {
    console.warn("[sandbox] E2B_API_KEY unset: using UNISOLATED local dev runner for probe tests.");
    const dir = await mkdtemp(path.join(tmpdir(), "probe-"));
    try {
      await Promise.all([writeFile(path.join(dir, "solution.py"), opts.code), writeFile(path.join(dir, "probe_test.py"), opts.tests)]);
      output = await new Promise<string>((resolve) => {
        const child = spawn("sh", ["-c", cmd], { cwd: dir, env: { PATH: process.env.PATH ?? "" } as unknown as NodeJS.ProcessEnv });
        let buf = "";
        const timer = setTimeout(() => {
          child.kill("SIGKILL");
          buf += `\n[timed out after ${Math.round(timeoutMs / 1000)}s]`;
        }, timeoutMs);
        child.stdout.on("data", (d) => (buf += d));
        child.stderr.on("data", (d) => (buf += d));
        child.on("close", () => {
          clearTimeout(timer);
          resolve(buf);
        });
        child.on("error", (e) => {
          clearTimeout(timer);
          resolve(buf + String(e));
        });
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  } else {
    throw new Error("E2B_API_KEY is not configured; sandbox execution is unavailable.");
  }
  output = output.trim();
  return output.length > MAX_PROBE_OUTPUT ? `${output.slice(0, MAX_PROBE_OUTPUT)}\n…(output truncated)` : output || "(no output)";
}
