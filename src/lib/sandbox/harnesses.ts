/**
 * Source text of everything that runs INSIDE the sandbox: the per-language test harnesses, their test kits and helpers.
 * Kept as strings so they ship with the app and are written into each sandbox run.
 */
export const RESULT_MARKER = "__TEST_RESULTS__";

/**
 * In-sandbox harness. Loads test_suite.py with unittest, runs each test individually and prints a
 * JSON line. Traceback frames from test_suite.py are dropped here (first line of defence); the host
 * sanitizes again in `sanitizeTraceback`.
 */
export const PY_HARNESS = `
import json, sys, time, traceback, unittest, importlib.util

# Optional per-test wall-clock limit in seconds passed as argv[2] (algorithmic modules). A test that exceeds it
# fails on its own, so a too-slow solution still earns credit for the tests it passes.
PER_TEST_SECONDS = int(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[2].isdigit() else 0
if PER_TEST_SECONDS > 0:
    import signal

    def _on_alarm(signum, frame):
        raise TimeoutError("Test exceeded the %ds time limit" % PER_TEST_SECONDS)

    signal.signal(signal.SIGALRM, _on_alarm)

# Optional address-space cap (MB) passed as argv[1]; only used for single-threaded algorithmic modules.
if len(sys.argv) > 1 and sys.argv[1].isdigit() and int(sys.argv[1]) > 0:
    try:
        import resource
        limit = int(sys.argv[1]) * 1024 * 1024
        resource.setrlimit(resource.RLIMIT_AS, (limit, limit))
    except Exception:
        pass

def load():
    spec = importlib.util.spec_from_file_location("test_suite", "test_suite.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

def clean(tb_text):
    out = []
    skip_source = False
    for line in tb_text.splitlines():
        if "test_suite.py" in line:
            # Drop the frame header AND the source/caret lines under it (they are lines of the hidden test).
            skip_source = True
            continue
        if skip_source and line.startswith("    "):
            continue
        skip_source = False
        out.append(line)
    return "\\n".join(out)

def flatten(suite):
    for t in suite:
        if isinstance(t, unittest.TestSuite):
            yield from flatten(t)
        else:
            yield t

start = time.time()
cases = []
try:
    mod = load()
    suite = unittest.defaultTestLoader.loadTestsFromModule(mod)
    for test in flatten(suite):
        name = test.id().split(".")[-1]
        res = unittest.TestResult()
        if PER_TEST_SECONDS > 0:
            signal.alarm(PER_TEST_SECONDS)
        try:
            test.run(res)
        finally:
            if PER_TEST_SECONDS > 0:
                signal.alarm(0)
        problems = res.failures + res.errors
        if problems:
            cases.append({"name": name, "passed": False, "traceback": clean(problems[0][1])})
        else:
            cases.append({"name": name, "passed": True})
except BaseException:
    cases.append({"name": "__load_error__", "passed": False, "traceback": clean(traceback.format_exc())})
print("${RESULT_MARKER}" + json.dumps({"cases": cases, "ms": int((time.time() - start) * 1000)}))
`;

/**
 * In-sandbox harness for JavaScript (Node 20+). Each test runs in its own worker thread, so a slow or looping solution
 * fails only that test (like the Python harness) and module state never leaks between tests. The parent never imports
 * candidate code. Tracebacks keep only non-test frames, and `assert.ok`-style messages that would print the failing line of
 * the hidden test are replaced.
 */
export const JS_HARNESS = String.raw`
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { pathToFileURL } from "node:url";
import path from "node:path";

const MEMORY_MB = Number(process.argv[2]) || 0;
const PER_TEST_S = Number(process.argv[3]) || 0;

function clean(err) {
  const name = (err && err.name) || "Error";
  const raw = String((err && err.message) || err);
  // Node's assert.ok/assert() messages quote the source of the failing call, which is a line of the hidden test.
  const message = /expression evaluated to a falsy value/i.test(raw) ? "assertion failed (expression hidden)" : raw;
  const frames = String((err && err.stack) || "").split("\n").filter(function (l) {
    return /^\s+at /.test(l) && l.indexOf("test_suite.mjs") < 0 && l.indexOf("run_tests.mjs") < 0 && l.indexOf("node:") < 0;
  });
  return [name + ": " + message].concat(frames).join("\n");
}

if (!isMainThread) {
  try {
    const mod = await import(pathToFileURL(workerData.file).href);
    const tests = mod.tests;
    if (!tests || typeof tests !== "object") throw new Error("test_suite.mjs must export a 'tests' object of test functions");
    if (workerData.name === null) {
      parentPort.postMessage({ kind: "list", names: Object.keys(tests).filter(function (k) { return typeof tests[k] === "function"; }) });
    } else {
      await tests[workerData.name]();
      parentPort.postMessage({ kind: "pass" });
    }
  } catch (e) {
    parentPort.postMessage({ kind: "fail", traceback: clean(e) });
  }
} else {
  const file = path.resolve("test_suite.mjs");
  const runWorker = function (name, timeoutS) {
    return new Promise(function (resolve) {
      const limits = MEMORY_MB > 0 ? { maxOldGenerationSizeMb: MEMORY_MB } : undefined;
      const w = new Worker(new URL(import.meta.url), { workerData: { file: file, name: name }, resourceLimits: limits, stdout: true, stderr: true });
      w.stdout.on("data", function () {});
      w.stderr.on("data", function () {});
      let done = false;
      const finish = function (r) { if (!done) { done = true; clearTimeout(timer); resolve(r); } };
      const timer = setTimeout(function () {
        w.terminate();
        finish({ kind: "fail", traceback: "TimeoutError: Test exceeded the " + timeoutS + "s time limit" });
      }, timeoutS * 1000);
      w.on("message", function (m) { finish(m); w.terminate(); });
      w.on("error", function (e) { finish({ kind: "fail", traceback: clean(e) }); });
      w.on("exit", function () { finish({ kind: "fail", traceback: "Error: the test ended without a result" }); });
    });
  };

  const started = Date.now();
  const cases = [];
  const listed = await runWorker(null, 15);
  if (listed.kind !== "list") {
    cases.push({ name: "__load_error__", passed: false, traceback: listed.traceback || "Could not load the tests" });
  } else {
    for (const name of listed.names) {
      const r = await runWorker(name, PER_TEST_S > 0 ? PER_TEST_S : 30);
      cases.push(r.kind === "pass" ? { name: name, passed: true } : { name: name, passed: false, traceback: r.traceback });
    }
  }
  console.log("__TEST_RESULTS__" + JSON.stringify({ cases: cases, ms: Date.now() - started }));
  process.exit(0);
}
`;


// ---------------------------------------------------------------------------------------------------------------
// Process-based harness for compiled languages (C, C++, Java). One Python orchestrator compiles once, asks the test
// binary for its test names, then runs each test as its own process (hard time limit, memory cap, killed as a group).
// The test binary protocol: `<bin> list` prints test names; `<bin> run <name>` exits 0 on pass, non-zero with the
// failure message on stderr.
// ---------------------------------------------------------------------------------------------------------------
export const PROC_ORCHESTRATOR = String.raw`
import json, os, re, resource, signal, subprocess, sys, time

spec = json.load(open("spec.json"))
os.environ.update(spec.get("env", {}))
MARK = "__TEST_RESULTS__"
MB = 1024 * 1024
cases = []
started = time.time()

def finish():
    print(MARK + json.dumps({"cases": cases, "ms": int((time.time() - started) * 1000)}))
    sys.exit(0)

def load_error(text):
    cases.append({"name": "__load_error__", "passed": False, "traceback": text[:6000]})  # first errors matter most: later ones are usually cascades
    finish()

def sh(cmd, timeout):
    return subprocess.run(cmd, shell=True, capture_output=True, text=True, errors="replace", timeout=timeout)

for cmd in spec["compile"]:
    try:
        r = sh(cmd, spec["compile_timeout"])
    except subprocess.TimeoutExpired:
        load_error("Compilation timed out after %ds" % spec["compile_timeout"])
    if r.returncode != 0:
        load_error((r.stderr or "") + (r.stdout or "") or "Compilation failed")

try:
    r = sh(spec["list"], 30)
except subprocess.TimeoutExpired:
    load_error("Listing the tests timed out")
names = [l.strip() for l in (r.stdout or "").splitlines() if re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", l.strip())]
if r.returncode != 0 or not names:
    load_error((r.stderr or "") or "No tests were found (test names must start with test_)")

per_test = spec["per_test"] if spec["per_test"] > 0 else 30
mem = spec["mem_mb"]
run_tpl = spec["run"].replace("{mem}", str(mem if mem > 0 else 512))

def limits():
    os.setsid()
    if spec["mem_mode"] == "rlimit" and mem > 0:
        resource.setrlimit(resource.RLIMIT_AS, (mem * MB, mem * MB))

for name in names:
    cmd = run_tpl.replace("{name}", name)
    p = subprocess.Popen("exec " + cmd, shell=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, errors="replace", preexec_fn=limits)
    try:
        out, err = p.communicate(timeout=per_test)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except Exception:
            pass
        p.communicate()
        cases.append({"name": name, "passed": False, "traceback": "TimeoutError: Test exceeded the %ds time limit" % per_test})
        continue
    if p.returncode == 0:
        cases.append({"name": name, "passed": True})
    else:
        text = (err or "").strip() or (out or "").strip()
        sig = -p.returncode if p.returncode < 0 else (p.returncode - 128 if p.returncode > 128 else 0)
        if sig == 9:
            text = "Killed (out of memory or time)"
        elif sig:
            text = "Crashed with signal %d" % sig
        cases.append({"name": name, "passed": False, "traceback": text[-3000:] or "Test failed"})
finish()
`;

export const TESTKIT_C = String.raw`
#ifndef TESTKIT_H
#define TESTKIT_H
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
typedef void (*tk_fn)(void);
typedef struct { const char *name; tk_fn fn; } tk_case;
static tk_case tk_cases[1024];
static int tk_count = 0;
static void tk_register(const char *name, tk_fn fn) {
  if (tk_count < 1024) { tk_cases[tk_count].name = name; tk_cases[tk_count].fn = fn; tk_count++; }
}
#define TEST(name) static void name(void); __attribute__((constructor)) static void tk_reg_##name(void) { tk_register(#name, name); } static void name(void)
#define TK_FAIL(...) do { fprintf(stderr, __VA_ARGS__); fprintf(stderr, "\n"); fflush(stderr); exit(1); } while (0)
#define ASSERT_TRUE(cond, msg) do { if (!(cond)) TK_FAIL("AssertionError: %s", (msg)); } while (0)
#define ASSERT_EQ_INT(actual, expected, msg) do { long long tk_a = (long long)(actual); long long tk_e = (long long)(expected); if (tk_a != tk_e) TK_FAIL("AssertionError: %s (expected %lld, got %lld)", (msg), tk_e, tk_a); } while (0)
#define ASSERT_EQ_STR(actual, expected, msg) do { const char *tk_a = (actual); const char *tk_e = (expected); int tk_bad = (tk_a == NULL || tk_e == NULL) ? (tk_a != tk_e) : (strcmp(tk_a, tk_e) != 0); if (tk_bad) TK_FAIL("AssertionError: %s (expected \"%s\", got \"%s\")", (msg), tk_e ? tk_e : "(null)", tk_a ? tk_a : "(null)"); } while (0)
#define ASSERT_EQ_DOUBLE(actual, expected, tol, msg) do { double tk_a = (double)(actual); double tk_e = (double)(expected); if (!(fabs(tk_a - tk_e) <= (tol))) TK_FAIL("AssertionError: %s (expected %g, got %g)", (msg), tk_e, tk_a); } while (0)
int main(int argc, char **argv) {
  if (argc > 1 && strcmp(argv[1], "list") == 0) { for (int i = 0; i < tk_count; i++) printf("%s\n", tk_cases[i].name); return 0; }
  if (argc > 2 && strcmp(argv[1], "run") == 0) {
    for (int i = 0; i < tk_count; i++) if (strcmp(tk_cases[i].name, argv[2]) == 0) { tk_cases[i].fn(); return 0; }
    fprintf(stderr, "no such test\n"); return 2;
  }
  return 2;
}
#endif
`;

export const TESTKIT_CPP = String.raw`
#pragma once
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <exception>
#include <functional>
#include <iostream>
#include <map>
#include <set>
#include <sstream>
#include <string>
#include <utility>
#include <vector>
namespace tk {
struct Failure { std::string msg; };
inline std::vector<std::pair<std::string, std::function<void()>>>& registry() { static std::vector<std::pair<std::string, std::function<void()>>> r; return r; }
struct Reg { Reg(const char* n, std::function<void()> f) { registry().emplace_back(n, f); } };

template <class T> std::string to_s(const T& v);
inline std::string to_s(const std::string& s);
inline std::string to_s(const char* s);
inline std::string to_s(bool b);
template <class A, class B> std::string to_s(const std::pair<A, B>& p);
template <class T, class Al> std::string to_s(const std::vector<T, Al>& v);
template <class T> std::string to_s(const std::set<T>& v);
template <class K, class V> std::string to_s(const std::map<K, V>& m);

template <class T> std::string to_s(const T& v) { std::ostringstream o; o << v; return o.str(); }
inline std::string to_s(const std::string& s) { return "\"" + s + "\""; }
inline std::string to_s(const char* s) { return std::string("\"") + s + "\""; }
inline std::string to_s(bool b) { return b ? "true" : "false"; }
template <class A, class B> std::string to_s(const std::pair<A, B>& p) { return "(" + to_s(p.first) + ", " + to_s(p.second) + ")"; }
template <class T, class Al> std::string to_s(const std::vector<T, Al>& v) { std::string s = "["; for (size_t i = 0; i < v.size(); i++) { if (i) s += ", "; s += to_s(v[i]); } return s + "]"; }
template <class T> std::string to_s(const std::set<T>& v) { std::string s = "{"; bool f = true; for (const auto& x : v) { if (!f) s += ", "; f = false; s += to_s(x); } return s + "}"; }
template <class K, class V> std::string to_s(const std::map<K, V>& m) { std::string s = "{"; bool f = true; for (const auto& kv : m) { if (!f) s += ", "; f = false; s += to_s(kv.first) + ": " + to_s(kv.second); } return s + "}"; }
}
#define TEST(name) static void name(); static tk::Reg tk_reg_##name(#name, name); static void name()
#define ASSERT_TRUE(cond, msg) do { if (!(cond)) throw tk::Failure{std::string("AssertionError: ") + (msg)}; } while (0)
#define ASSERT_EQ(actual, expected, msg) do { auto tk_a = (actual); auto tk_e = (expected); if (!(tk_a == tk_e)) throw tk::Failure{std::string("AssertionError: ") + (msg) + " (expected " + tk::to_s(tk_e) + ", got " + tk::to_s(tk_a) + ")"}; } while (0)
#define ASSERT_NEAR(actual, expected, tol, msg) do { double tk_a = (double)(actual); double tk_e = (double)(expected); if (!(std::fabs(tk_a - tk_e) <= (tol))) throw tk::Failure{std::string("AssertionError: ") + (msg) + " (expected " + std::to_string(tk_e) + ", got " + std::to_string(tk_a) + ")"}; } while (0)
#define ASSERT_THROWS(stmt, msg) do { bool tk_threw = false; try { stmt; } catch (...) { tk_threw = true; } if (!tk_threw) throw tk::Failure{std::string("AssertionError: ") + (msg) + " (expected an exception)"}; } while (0)
int main(int argc, char** argv) {
  auto& r = tk::registry();
  if (argc > 1 && std::string(argv[1]) == "list") { for (auto& c : r) std::cout << c.first << "\n"; return 0; }
  if (argc > 2 && std::string(argv[1]) == "run") {
    for (auto& c : r) if (c.first == argv[2]) {
      try { c.second(); return 0; }
      catch (const tk::Failure& f) { std::cerr << f.msg << "\n"; return 1; }
      catch (const std::exception& e) { std::cerr << "Exception: " << e.what() << "\n"; return 1; }
      catch (...) { std::cerr << "Unknown exception\n"; return 1; }
    }
    std::cerr << "no such test\n"; return 2;
  }
  return 2;
}
`;

export const JAVA_ASSERT = String.raw`
import java.util.Arrays;

public final class Assert {
  private Assert() {}

  public static void isTrue(boolean cond, String msg) {
    if (!cond) throw new AssertionError(msg);
  }

  private static String str(Object o) {
    if (o == null) return "null";
    if (o instanceof Object[]) return Arrays.deepToString((Object[]) o);
    if (o instanceof int[]) return Arrays.toString((int[]) o);
    if (o instanceof long[]) return Arrays.toString((long[]) o);
    if (o instanceof double[]) return Arrays.toString((double[]) o);
    if (o instanceof char[]) return Arrays.toString((char[]) o);
    if (o instanceof boolean[]) return Arrays.toString((boolean[]) o);
    if (o instanceof byte[]) return Arrays.toString((byte[]) o);
    if (o instanceof short[]) return Arrays.toString((short[]) o);
    if (o instanceof float[]) return Arrays.toString((float[]) o);
    if (o instanceof String) return "\"" + o + "\"";
    return String.valueOf(o);
  }

  private static boolean deepEq(Object a, Object e) {
    if (a == e) return true;
    if (a == null || e == null) return false;
    return Arrays.deepEquals(new Object[] {a}, new Object[] {e});
  }

  public static void equals(Object actual, Object expected, String msg) {
    if (!deepEq(actual, expected)) throw new AssertionError(msg + " (expected " + str(expected) + ", got " + str(actual) + ")");
  }

  public static void equals(long actual, long expected, String msg) {
    if (actual != expected) throw new AssertionError(msg + " (expected " + expected + ", got " + actual + ")");
  }

  public static void equals(boolean actual, boolean expected, String msg) {
    if (actual != expected) throw new AssertionError(msg + " (expected " + expected + ", got " + actual + ")");
  }

  public static void equals(double actual, double expected, String msg) {
    if (Double.compare(actual, expected) != 0) throw new AssertionError(msg + " (expected " + expected + ", got " + actual + ")");
  }

  public static void near(double actual, double expected, double tolerance, String msg) {
    if (!(Math.abs(actual - expected) <= tolerance)) throw new AssertionError(msg + " (expected " + expected + ", got " + actual + ")");
  }

  public static void throwsException(Runnable r, String msg) {
    try {
      r.run();
    } catch (Throwable t) {
      return;
    }
    throw new AssertionError(msg + " (expected an exception)");
  }
}
`;

export const JAVA_RUNNER = String.raw`
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

public class TestRunner {
  public static void main(String[] args) throws Exception {
    Class<?> suite;
    try {
      suite = Class.forName("TestSuite");
    } catch (Throwable t) {
      System.err.println("Could not load the tests: " + t);
      System.exit(2);
      return;
    }
    List<Method> tests = new ArrayList<>();
    for (Method m : suite.getDeclaredMethods()) {
      if (Modifier.isStatic(m.getModifiers()) && m.getParameterCount() == 0 && m.getName().startsWith("test")) tests.add(m);
    }
    tests.sort(Comparator.comparing(Method::getName));
    if (args.length > 0 && args[0].equals("list")) {
      for (Method m : tests) System.out.println(m.getName());
      return;
    }
    if (args.length > 1 && args[0].equals("run")) {
      for (Method m : tests) {
        if (m.getName().equals(args[1])) {
          try {
            m.setAccessible(true);
            m.invoke(null);
            System.exit(0);
          } catch (InvocationTargetException e) {
            report(e.getCause());
            System.exit(1);
          }
        }
      }
      System.err.println("no such test");
      System.exit(2);
    }
    System.exit(2);
  }

  static void report(Throwable t) {
    if (t instanceof AssertionError) System.err.println("AssertionError: " + t.getMessage());
    else System.err.println(String.valueOf(t));
    for (StackTraceElement f : t.getStackTrace()) {
      String c = f.getClassName();
      if (c.equals("TestSuite") || c.equals("TestRunner") || c.equals("Assert") || c.startsWith("java.") || c.startsWith("jdk.") || c.startsWith("sun.")) continue;
      System.err.println("    at " + f);
    }
  }
}
`;

// ---------------------------------------------------------------------------------------------------------------
// Helpers for tests written in Python against non-Python artefacts (HTML, SQL, Bash). They run inside the Python harness.
// ---------------------------------------------------------------------------------------------------------------
export const DOM_PY = String.raw`
import re
from html.parser import HTMLParser

VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}


class Node:
    def __init__(self, tag, attrs=None, parent=None):
        self.tag = tag
        self.attrs = dict(attrs or {})
        self.parent = parent
        self.nodes = []  # elements and text strings in document order

    @property
    def children(self):
        return [n for n in self.nodes if isinstance(n, Node)]

    def get(self, name, default=None):
        return self.attrs.get(name, default)

    def has_class(self, name):
        return name in (self.attrs.get("class") or "").split()

    def text(self):
        parts = []

        def walk(n):
            for c in n.nodes:
                if isinstance(c, Node):
                    if c.tag not in ("script", "style"):
                        walk(c)
                else:
                    parts.append(c)

        walk(self)
        return " ".join("".join(parts).split())

    def descendants(self):
        for c in self.children:
            yield c
            yield from c.descendants()

    def select(self, selector):
        return _select(self, selector)

    def select_one(self, selector):
        found = _select(self, selector)
        return found[0] if found else None

    def __repr__(self):
        return "<%s %r>" % (self.tag, self.attrs)


class _Builder(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("#document")
        self.cur = self.root

    def handle_starttag(self, tag, attrs):
        node = Node(tag, {k: (v if v is not None else "") for k, v in attrs}, self.cur)
        self.cur.nodes.append(node)
        if tag not in VOID:
            self.cur = node

    def handle_startendtag(self, tag, attrs):
        node = Node(tag, {k: (v if v is not None else "") for k, v in attrs}, self.cur)
        self.cur.nodes.append(node)

    def handle_endtag(self, tag):
        n = self.cur
        while n is not None and n.tag != tag:
            n = n.parent
        if n is not None and n.parent is not None:
            self.cur = n.parent

    def handle_data(self, data):
        self.cur.nodes.append(data)


_ATTR = re.compile(r"\[\s*([\w:-]+)\s*(?:=\s*(\"[^\"]*\"|'[^']*'|[^\]\s]+))?\s*\]")
_PART = re.compile(r"#[\w-]+|\.[\w-]+|\[[^\]]+\]")


def _parse_compound(tok):
    m = re.match(r"^(\*|[a-zA-Z][\w-]*)?", tok)
    tag = m.group(1) or "*"
    rest = tok[len(m.group(0)):]
    ids, classes, attrs = [], [], []
    for part in _PART.findall(rest):
        if part[0] == "#":
            ids.append(part[1:])
        elif part[0] == ".":
            classes.append(part[1:])
        else:
            am = _ATTR.match(part)
            if am:
                val = am.group(2)
                if val is not None and val[:1] in "\"'":
                    val = val[1:-1]
                attrs.append((am.group(1), val))
    return (tag.lower(), ids, classes, attrs)


def _match_compound(node, comp):
    tag, ids, classes, attrs = comp
    if tag != "*" and node.tag != tag:
        return False
    if any(node.attrs.get("id") != i for i in ids):
        return False
    if any(not node.has_class(c) for c in classes):
        return False
    for name, val in attrs:
        if name not in node.attrs:
            return False
        if val is not None and node.attrs[name] != val:
            return False
    return True


def _parse_selector(group):
    tokens = group.replace(">", " > ").split()
    parts = []  # list of (combinator_to_previous, compound)
    comb = " "
    for t in tokens:
        if t == ">":
            comb = ">"
        else:
            parts.append((comb, _parse_compound(t)))
            comb = " "
    return parts


def _match_complex(node, parts, idx):
    comb, comp = parts[idx]
    if not _match_compound(node, comp):
        return False
    if idx == 0:
        return True
    parent = node.parent
    if comb == ">":
        return parent is not None and parent.tag != "#document" and _match_complex(parent, parts, idx - 1)
    while parent is not None and parent.tag != "#document":
        if _match_complex(parent, parts, idx - 1):
            return True
        parent = parent.parent
    return False


def _select(root, selector):
    groups = [_parse_selector(g) for g in selector.split(",") if g.strip()]
    out = []
    for n in root.descendants():
        if any(g and _match_complex(n, g, len(g) - 1) for g in groups):
            out.append(n)
    return out


class Document(Node):
    @property
    def title(self):
        t = self.select_one("title")
        return t.text() if t else ""

    @property
    def lang(self):
        h = self.select_one("html")
        return h.get("lang", "") if h else ""

    def css_rules(self):
        css = " ".join(n.text_raw() if hasattr(n, "text_raw") else "".join(x for x in n.nodes if isinstance(x, str)) for n in self.select("style"))
        css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
        rules = []
        for sel, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css):
            decls = {}
            for d in body.split(";"):
                if ":" in d:
                    k, v = d.split(":", 1)
                    decls[k.strip().lower()] = v.strip()
            for s in sel.split(","):
                if s.strip():
                    rules.append((s.strip(), decls))
        return rules


def load(path="index.html"):
    with open(path, encoding="utf-8", errors="replace") as f:
        src = f.read()
    b = _Builder()
    b.feed(src)
    b.close()
    doc = Document("#document")
    doc.nodes = b.root.nodes
    for n in doc.nodes:
        if isinstance(n, Node):
            n.parent = doc
    return doc
`;

export const SQLKIT_PY = String.raw`
import re
import sqlite3


class Result:
    def __init__(self, rows, columns):
        self.rows = rows
        self.columns = columns

    def dicts(self):
        return [dict(zip(self.columns, r)) for r in self.rows]


def _blank(stmt):
    return not re.sub(r"--[^\n]*|/\*.*?\*/", "", stmt, flags=re.S).strip().strip(";").strip()


def _statements(sql):
    stmts, buf = [], ""
    for line in sql.splitlines(True):
        buf += line
        if sqlite3.complete_statement(buf):
            stmts.append(buf.strip())
            buf = ""
    if buf.strip():
        stmts.append(buf.strip())
    return [s for s in stmts if not _blank(s)]


def run(setup="", path="solution.sql"):
    conn = sqlite3.connect(":memory:")
    conn.executescript(setup)
    with open(path, encoding="utf-8", errors="replace") as f:
        stmts = _statements(f.read())
    if not stmts:
        raise AssertionError("solution.sql has no SQL statements")
    for s in stmts[:-1]:
        conn.execute(s)
    cur = conn.execute(stmts[-1])
    cols = [d[0] for d in cur.description] if cur.description else []
    return Result(cur.fetchall(), cols)
`;

export const SHKIT_PY = String.raw`
import subprocess


class Out:
    def __init__(self, rc, out, err):
        self.rc = rc
        self.out = out
        self.err = err


def _run(cmd, stdin, timeout):
    try:
        p = subprocess.run(cmd, input=stdin, capture_output=True, text=True, errors="replace", timeout=timeout)
        return Out(p.returncode, p.stdout, p.stderr)
    except subprocess.TimeoutExpired:
        raise AssertionError("the script did not finish within %s seconds" % timeout)


def run_script(args=None, stdin="", timeout=5):
    return _run(["bash", "solution.sh"] + list(args or []), stdin, timeout)


def call(fn, *args, stdin="", timeout=5):
    return _run(["bash", "-c", 'source ./solution.sh; "$@"', "_", fn] + list(args), stdin, timeout)
`;

export const PREPARE_TS = String.raw`
const fs = require("fs");
const { transform } = require("./sucrase.cjs");

function fixImports(code) {
  return code
    .replace(/(from\s+["'])\.\/solution(?:\.(?:ts|js|mjs))?(["'])/g, "$1./solution.mjs$2")
    .replace(/(import\s*\(\s*["'])\.\/solution(?:\.(?:ts|js|mjs))?(["']\s*\))/g, "$1./solution.mjs$2");
}

try {
  const pairs = [["solution.ts", "solution.mjs"], ["test_suite.ts", "test_suite.mjs"]];
  for (const [src, dst] of pairs) {
    const r = transform(fs.readFileSync(src, "utf8"), { transforms: ["typescript"], disableESTransforms: true });
    fs.writeFileSync(dst, fixImports(r.code));
  }
} catch (e) {
  const msg = e && e.message ? e.message : String(e);
  console.log("__TEST_RESULTS__" + JSON.stringify({ cases: [{ name: "__load_error__", passed: false, traceback: "SyntaxError: " + msg }], ms: 0 }));
  process.exit(99);
}
`;

// ---------------------------------------------------------------------------------------------------------------
// Test kits for languages that need the custom sandbox image (Go, Rust, C#, Kotlin, Dart, PHP, Ruby).
// ---------------------------------------------------------------------------------------------------------------
export const GO_TESTKIT = String.raw`
package main

import (
	"fmt"
	"math"
	"os"
	"reflect"
)

type tkCase struct {
	name string
	fn   func()
}

var tkCases []tkCase

// Test registers a test. Call it from an init function in the test file.
func Test(name string, fn func()) { tkCases = append(tkCases, tkCase{name, fn}) }

func tkFail(format string, args ...interface{}) {
	fmt.Fprintf(os.Stderr, "AssertionError: "+format+"\n", args...)
	os.Exit(1)
}

func tkIsInt(k reflect.Kind) bool {
	return k >= reflect.Int && k <= reflect.Uint64
}

func tkEq(a, b interface{}) bool {
	va, vb := reflect.ValueOf(a), reflect.ValueOf(b)
	if va.IsValid() && vb.IsValid() && tkIsInt(va.Kind()) && tkIsInt(vb.Kind()) {
		return fmt.Sprint(a) == fmt.Sprint(b)
	}
	return reflect.DeepEqual(a, b)
}

func AssertTrue(cond bool, msg string) {
	if !cond {
		tkFail("%s", msg)
	}
}

func AssertEqual(actual, expected interface{}, msg string) {
	if !tkEq(actual, expected) {
		tkFail("%s (expected %v, got %v)", msg, expected, actual)
	}
}

func AssertNear(actual, expected, tol float64, msg string) {
	if !(math.Abs(actual-expected) <= tol) {
		tkFail("%s (expected %v, got %v)", msg, expected, actual)
	}
}

func AssertPanics(fn func(), msg string) {
	panicked := false
	func() {
		defer func() {
			if recover() != nil {
				panicked = true
			}
		}()
		fn()
	}()
	if !panicked {
		tkFail("%s (expected a panic)", msg)
	}
}

func main() {
	args := os.Args[1:]
	if len(args) > 0 && args[0] == "list" {
		for _, c := range tkCases {
			fmt.Println(c.name)
		}
		return
	}
	if len(args) > 1 && args[0] == "run" {
		for _, c := range tkCases {
			if c.name == args[1] {
				func() {
					defer func() {
						if r := recover(); r != nil {
							fmt.Fprintf(os.Stderr, "panic: %v\n", r)
							os.Exit(1)
						}
					}()
					c.fn()
				}()
				return
			}
		}
		fmt.Fprintln(os.Stderr, "no such test")
		os.Exit(2)
	}
	os.Exit(2)
}
`;

export const RUST_MAIN = String.raw`
#![allow(dead_code, unused, unused_imports)]
include!("solution.rs");
mod testkit;
mod test_suite;
fn main() {
    testkit::run(test_suite::tests());
}
`;

export const RUST_TESTKIT = String.raw`
use std::fmt::Debug;
use std::panic;

pub fn fail(msg: String) -> ! {
    eprintln!("AssertionError: {}", msg);
    std::process::exit(1)
}

pub fn assert_true(cond: bool, msg: &str) {
    if !cond {
        fail(msg.to_string())
    }
}

pub fn assert_eq_msg<T: PartialEq + Debug>(actual: T, expected: T, msg: &str) {
    if actual != expected {
        fail(format!("{} (expected {:?}, got {:?})", msg, expected, actual))
    }
}

pub fn assert_near(actual: f64, expected: f64, tol: f64, msg: &str) {
    if !((actual - expected).abs() <= tol) {
        fail(format!("{} (expected {}, got {})", msg, expected, actual))
    }
}

pub fn assert_panics<F: FnOnce() + panic::UnwindSafe>(f: F, msg: &str) {
    let prev = panic::take_hook();
    panic::set_hook(Box::new(|_| {}));
    let r = panic::catch_unwind(f);
    panic::set_hook(prev);
    if r.is_ok() {
        fail(format!("{} (expected a panic)", msg))
    }
}

macro_rules! tests {
    ($($name:ident),* $(,)?) => {
        pub fn tests() -> Vec<(&'static str, fn())> {
            vec![$((stringify!($name), $name as fn())),*]
        }
    };
}
pub(crate) use tests;

pub fn run(tests: Vec<(&'static str, fn())>) {
    let args: Vec<String> = std::env::args().collect();
    if args.len() > 1 && args[1] == "list" {
        for (n, _) in &tests {
            println!("{}", n);
        }
        return;
    }
    if args.len() > 2 && args[1] == "run" {
        for (n, f) in &tests {
            if *n == args[2] {
                panic::set_hook(Box::new(|info| {
                    let p = info.payload();
                    let m = if let Some(s) = p.downcast_ref::<&str>() {
                        s.to_string()
                    } else if let Some(s) = p.downcast_ref::<String>() {
                        s.clone()
                    } else {
                        "panic".to_string()
                    };
                    eprintln!("panic: {}", m);
                }));
                let f = *f;
                if panic::catch_unwind(f).is_err() {
                    std::process::exit(1);
                }
                return;
            }
        }
        eprintln!("no such test");
        std::process::exit(2);
    }
    std::process::exit(2);
}
`;

export const CS_PROJ = String.raw`<Project Sdk="Microsoft.NET.Sdk">
  <PropertyGroup>
    <OutputType>Exe</OutputType>
    <TargetFramework>net8.0</TargetFramework>
    <ImplicitUsings>enable</ImplicitUsings>
    <Nullable>disable</Nullable>
    <AssemblyName>test</AssemblyName>
    <InvariantGlobalization>true</InvariantGlobalization>
    <StartupObject>TestRunner</StartupObject>
    <EnableDefaultCompileItems>false</EnableDefaultCompileItems>
    <NoWarn>CS8632;CS0168;CS0219;CS1591;CS0162</NoWarn>
  </PropertyGroup>
  <ItemGroup>
    <Compile Include="Solution.cs;TestSuite.cs;Assert.cs;TestRunner.cs" />
  </ItemGroup>
</Project>
`;

export const CS_ASSERT = String.raw`
using System.Collections;
using System.Text;

public class AssertionException : Exception
{
    public AssertionException(string message) : base(message) {}
}

public static class Assert
{
    public static void IsTrue(bool cond, string msg)
    {
        if (!cond) throw new AssertionException(msg);
    }

    static string Show(object o)
    {
        if (o == null) return "null";
        if (o is string) return "\"" + o + "\"";
        if (o is IEnumerable e)
        {
            var sb = new StringBuilder("[");
            bool first = true;
            foreach (var x in e) { if (!first) sb.Append(", "); first = false; sb.Append(Show(x)); }
            return sb.Append("]").ToString();
        }
        return o.ToString();
    }

    static bool Eq(object a, object e)
    {
        if (a == null || e == null) return a == null && e == null;
        if (a is string || e is string) return a.Equals(e);
        if (a is IEnumerable ea && e is IEnumerable ee)
        {
            var la = ea.Cast<object>().ToList();
            var le = ee.Cast<object>().ToList();
            if (la.Count != le.Count) return false;
            for (int i = 0; i < la.Count; i++) if (!Eq(la[i], le[i])) return false;
            return true;
        }
        if (a is bool || e is bool || a is char || e is char) return a.Equals(e);
        if (a is IConvertible && e is IConvertible)
        {
            try { return Convert.ToDouble(a) == Convert.ToDouble(e); } catch { }
        }
        return a.Equals(e);
    }

    public static void Equal(object actual, object expected, string msg)
    {
        if (!Eq(actual, expected)) throw new AssertionException(msg + " (expected " + Show(expected) + ", got " + Show(actual) + ")");
    }

    public static void Near(double actual, double expected, double tol, string msg)
    {
        if (!(Math.Abs(actual - expected) <= tol)) throw new AssertionException(msg + " (expected " + expected + ", got " + actual + ")");
    }

    public static void Throws(Action a, string msg)
    {
        try { a(); } catch (Exception) { return; }
        throw new AssertionException(msg + " (expected an exception)");
    }
}
`;

export const CS_RUNNER = String.raw`
using System.Reflection;

class TestRunner
{
    static int Main(string[] args)
    {
        var suite = Type.GetType("TestSuite");
        if (suite == null) { Console.Error.WriteLine("Could not find class TestSuite"); return 2; }
        var tests = suite.GetMethods(BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic)
            .Where(m => m.GetParameters().Length == 0 && m.Name.StartsWith("test"))
            .OrderBy(m => m.Name, StringComparer.Ordinal).ToList();
        if (args.Length > 0 && args[0] == "list") { foreach (var m in tests) Console.WriteLine(m.Name); return 0; }
        if (args.Length > 1 && args[0] == "run")
        {
            var t = tests.FirstOrDefault(m => m.Name == args[1]);
            if (t == null) { Console.Error.WriteLine("no such test"); return 2; }
            try { t.Invoke(null, null); return 0; }
            catch (TargetInvocationException e) { Report(e.InnerException); return 1; }
        }
        return 2;
    }

    static void Report(Exception e)
    {
        Console.Error.WriteLine(e is AssertionException ? "AssertionError: " + e.Message : e.GetType().Name + ": " + e.Message);
        foreach (var line in (e.StackTrace ?? "").Split('\n'))
        {
            var l = line.Trim();
            if (l.Length == 0 || l.Contains("TestSuite") || l.Contains("TestRunner") || l.Contains("Assert.") || l.Contains("System.Reflection")) continue;
            Console.Error.WriteLine("    " + l);
        }
    }
}
`;

export const KOTLIN_TESTKIT = String.raw`
class AssertionFailure(message: String) : RuntimeException(message)

fun isTrue(cond: Boolean, msg: String) {
    if (!cond) throw AssertionFailure(msg)
}

private fun show(x: Any?): String = when (x) {
    null -> "null"
    is String -> "\"" + x + "\""
    is IntArray -> x.contentToString()
    is LongArray -> x.contentToString()
    is DoubleArray -> x.contentToString()
    is CharArray -> x.contentToString()
    is BooleanArray -> x.contentToString()
    is Array<*> -> x.contentDeepToString()
    else -> x.toString()
}

private fun same(a: Any?, e: Any?): Boolean {
    if (a is Number && e is Number) {
        return if (a is Double || a is Float || e is Double || e is Float) a.toDouble() == e.toDouble() else a.toLong() == e.toLong()
    }
    if (a is IntArray && e is IntArray) return a.contentEquals(e)
    if (a is LongArray && e is LongArray) return a.contentEquals(e)
    if (a is DoubleArray && e is DoubleArray) return a.contentEquals(e)
    if (a is CharArray && e is CharArray) return a.contentEquals(e)
    if (a is BooleanArray && e is BooleanArray) return a.contentEquals(e)
    if (a is Array<*> && e is Array<*>) return a.contentDeepEquals(e)
    if (a is List<*> && e is List<*>) return a.size == e.size && a.indices.all { same(a[it], e[it]) }
    if (a is Map<*, *> && e is Map<*, *>) return a.size == e.size && e.all { (k, v) -> a.containsKey(k) && same(a[k], v) }
    return a == e
}

fun assertEquals(actual: Any?, expected: Any?, msg: String) {
    if (!same(actual, expected)) throw AssertionFailure(msg + " (expected " + show(expected) + ", got " + show(actual) + ")")
}

fun near(actual: Double, expected: Double, tol: Double, msg: String) {
    if (!(Math.abs(actual - expected) <= tol)) throw AssertionFailure(msg + " (expected " + expected + ", got " + actual + ")")
}

fun throwsException(block: () -> Unit, msg: String) {
    try {
        block()
    } catch (t: Throwable) {
        return
    }
    throw AssertionFailure(msg + " (expected an exception)")
}

private fun report(t: Throwable) {
    System.err.println(if (t is AssertionFailure) "AssertionError: " + t.message else t.toString())
    for (f in t.stackTrace) {
        val c = f.className
        if (c == "TestSuiteKt" || c == "TestkitKt" || c == "AssertionFailure" || c.startsWith("java.") || c.startsWith("jdk.") || c.startsWith("sun.") || c.startsWith("kotlin.")) continue
        System.err.println("    at " + f)
    }
}

fun main(args: Array<String>) {
    val suite = try { Class.forName("TestSuiteKt") } catch (t: Throwable) { System.err.println("Could not load the tests: " + t); System.exit(2); return }
    val tests = suite.declaredMethods.filter { java.lang.reflect.Modifier.isStatic(it.modifiers) && it.parameterCount == 0 && it.name.startsWith("test") }.sortedBy { it.name }
    if (args.isNotEmpty() && args[0] == "list") { for (m in tests) println(m.name); return }
    if (args.size > 1 && args[0] == "run") {
        val m = tests.firstOrNull { it.name == args[1] }
        if (m == null) { System.err.println("no such test"); System.exit(2); return }
        try {
            m.isAccessible = true
            m.invoke(null)
            System.exit(0)
        } catch (e: java.lang.reflect.InvocationTargetException) {
            report(e.cause ?: e)
            System.exit(1)
        }
    }
    System.exit(2)
}
`;

export const DART_TESTKIT = String.raw`
import 'dart:io';

class AssertionFailure implements Exception {
  final String message;
  AssertionFailure(this.message);
}

String _show(dynamic x) => x is String ? '"' + x + '"' : x.toString();

bool _eq(dynamic a, dynamic e) {
  if (a is num && e is num) return a == e;
  if (a is List && e is List) {
    if (a.length != e.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (!_eq(a[i], e[i])) return false;
    }
    return true;
  }
  if (a is Map && e is Map) {
    if (a.length != e.length) return false;
    for (var k in a.keys) {
      if (!e.containsKey(k) || !_eq(a[k], e[k])) return false;
    }
    return true;
  }
  if (a is Set && e is Set) return a.length == e.length && a.containsAll(e);
  return a == e;
}

void assertTrue(bool cond, String msg) {
  if (!cond) throw AssertionFailure(msg);
}

void assertEqual(dynamic actual, dynamic expected, String msg) {
  if (!_eq(actual, expected)) {
    throw AssertionFailure(msg + ' (expected ' + _show(expected) + ', got ' + _show(actual) + ')');
  }
}

void assertNear(num actual, num expected, num tol, String msg) {
  if (!((actual - expected).abs() <= tol)) {
    throw AssertionFailure(msg + ' (expected ' + expected.toString() + ', got ' + actual.toString() + ')');
  }
}

void assertThrows(void Function() fn, String msg) {
  try {
    fn();
  } catch (_) {
    return;
  }
  throw AssertionFailure(msg + ' (expected an exception)');
}

void runTests(Map<String, void Function()> tests, List<String> args) {
  if (args.isNotEmpty && args[0] == 'list') {
    for (var k in tests.keys) {
      print(k);
    }
    return;
  }
  if (args.length > 1 && args[0] == 'run') {
    final fn = tests[args[1]];
    if (fn == null) {
      stderr.writeln('no such test');
      exit(2);
    }
    try {
      fn();
    } on AssertionFailure catch (e) {
      stderr.writeln('AssertionError: ' + e.message);
      exit(1);
    } catch (e) {
      stderr.writeln(e.runtimeType.toString() + ': ' + e.toString());
      exit(1);
    }
    return;
  }
  exit(2);
}
`;

export const PHP_TESTKIT = String.raw`<?php
$GLOBALS['tk_tests'] = [];

class AssertionFailure extends Exception {}

function test(string $name, callable $fn): void { $GLOBALS['tk_tests'][$name] = $fn; }

function tk_show($x): string {
    return is_string($x) ? '"' . $x . '"' : json_encode($x, JSON_PRESERVE_ZERO_FRACTION | JSON_UNESCAPED_SLASHES);
}

function tk_eq($a, $e): bool {
    if ((is_int($a) || is_float($a)) && (is_int($e) || is_float($e))) return $a == $e;
    if (is_array($a) && is_array($e)) {
        if (count($a) !== count($e)) return false;
        foreach ($e as $k => $v) {
            if (!array_key_exists($k, $a) || !tk_eq($a[$k], $v)) return false;
        }
        return true;
    }
    return $a === $e;
}

function assert_true($cond, string $msg): void { if (!$cond) throw new AssertionFailure($msg); }

function assert_equals($actual, $expected, string $msg): void {
    if (!tk_eq($actual, $expected)) throw new AssertionFailure($msg . ' (expected ' . tk_show($expected) . ', got ' . tk_show($actual) . ')');
}

function assert_near(float $actual, float $expected, float $tol, string $msg): void {
    if (!(abs($actual - $expected) <= $tol)) throw new AssertionFailure($msg . ' (expected ' . $expected . ', got ' . $actual . ')');
}

function assert_throws(callable $fn, string $msg): void {
    try { $fn(); } catch (Throwable $t) { return; }
    throw new AssertionFailure($msg . ' (expected an exception)');
}

function run_tests(array $argv): void {
    $tests = $GLOBALS['tk_tests'];
    if (($argv[1] ?? '') === 'list') { foreach (array_keys($tests) as $n) echo $n, "\n"; return; }
    if (($argv[1] ?? '') === 'run' && isset($argv[2])) {
        if (!isset($tests[$argv[2]])) { fwrite(STDERR, "no such test\n"); exit(2); }
        try { $tests[$argv[2]](); }
        catch (AssertionFailure $e) { fwrite(STDERR, 'AssertionError: ' . $e->getMessage() . "\n"); exit(1); }
        catch (Throwable $e) {
            fwrite(STDERR, get_class($e) . ': ' . $e->getMessage() . "\n");
            foreach ($e->getTrace() as $f) {
                $file = basename($f['file'] ?? '');
                if ($file === 'test_suite.php' || $file === 'testkit.php') continue;
                fwrite(STDERR, '    at ' . ($f['function'] ?? '?') . '() (' . $file . ':' . ($f['line'] ?? '?') . ")\n");
            }
            exit(1);
        }
        return;
    }
    exit(2);
}
`;

export const RUBY_TESTKIT = String.raw`
class AssertionFailure < StandardError; end

$tk_tests = {}

def test(name, &blk)
  $tk_tests[name] = blk
end

def tk_show(x)
  x.is_a?(String) ? "\"" + x + "\"" : x.inspect
end

def tk_eq(a, e)
  return a == e if a.is_a?(Numeric) && e.is_a?(Numeric)
  if a.is_a?(Array) && e.is_a?(Array)
    return a.size == e.size && a.zip(e).all? { |x, y| tk_eq(x, y) }
  end
  if a.is_a?(Hash) && e.is_a?(Hash)
    return a.size == e.size && e.all? { |k, v| a.key?(k) && tk_eq(a[k], v) }
  end
  a == e
end

def assert_true(cond, msg)
  raise AssertionFailure, msg unless cond
end

def assert_equal(actual, expected, msg)
  raise AssertionFailure, msg + " (expected " + tk_show(expected) + ", got " + tk_show(actual) + ")" unless tk_eq(actual, expected)
end

def assert_near(actual, expected, tol, msg)
  raise AssertionFailure, msg + " (expected " + expected.to_s + ", got " + actual.to_s + ")" unless (actual - expected).abs <= tol
end

def assert_raises(msg)
  begin
    yield
  rescue StandardError
    return
  end
  raise AssertionFailure, msg + " (expected an exception)"
end

def run_tests(argv)
  if argv[0] == "list"
    puts $tk_tests.keys
    return
  end
  if argv[0] == "run" && argv[1]
    blk = $tk_tests[argv[1]]
    unless blk
      warn "no such test"
      exit 2
    end
    begin
      blk.call
    rescue AssertionFailure => e
      warn "AssertionError: " + e.message
      exit 1
    rescue StandardError, ScriptError, SystemStackError, NoMemoryError => e
      warn e.class.to_s + ": " + e.message
      (e.backtrace || []).reject { |l| l.include?("test_suite.rb") || l.include?("testkit.rb") }.each { |l| warn "    at " + l }
      exit 1
    end
    return
  end
  exit 2
end
`;

// COBOL test kit (GnuCOBOL). Free-format copybooks included by the hidden test program. They fail a test by writing the
// message to stderr and exiting with RETURN-CODE 1; the failing values are shown, never the test source.
export const COBOL_TK_DATA = String.raw`
01 TK-CMD            PIC X(16).
01 TK-TEST-NAME      PIC X(80).
01 TK-MODE           PIC X VALUE "X".
   88 TK-MODE-LIST   VALUE "L".
   88 TK-MODE-RUN    VALUE "R".
01 TK-MSG            PIC X(120).
01 TK-EXPECTED-NUM   PIC S9(18)V9(6).
01 TK-ACTUAL-NUM     PIC S9(18)V9(6).
01 TK-EXPECTED-STR   PIC X(200).
01 TK-ACTUAL-STR     PIC X(200).
01 TK-SHOW-E         PIC -(18)9.9(6).
01 TK-SHOW-A         PIC -(18)9.9(6).
`;

export const COBOL_TK_PROC = String.raw`
TK-GET-ARGS.
    MOVE SPACES TO TK-CMD TK-TEST-NAME
    ACCEPT TK-CMD FROM ARGUMENT-VALUE
    EVALUATE TK-CMD
        WHEN "list"
            SET TK-MODE-LIST TO TRUE
        WHEN "run"
            SET TK-MODE-RUN TO TRUE
            ACCEPT TK-TEST-NAME FROM ARGUMENT-VALUE
        WHEN OTHER
            MOVE 2 TO RETURN-CODE
            STOP RUN
    END-EVALUATE.

TK-NO-SUCH-TEST.
    DISPLAY "no such test" UPON SYSERR
    MOVE 2 TO RETURN-CODE
    STOP RUN.

TK-FAIL.
    DISPLAY "AssertionError: " FUNCTION TRIM(TK-MSG) UPON SYSERR
    MOVE 1 TO RETURN-CODE
    STOP RUN.

TK-ASSERT-NUM.
    IF TK-ACTUAL-NUM NOT = TK-EXPECTED-NUM
        MOVE TK-EXPECTED-NUM TO TK-SHOW-E
        MOVE TK-ACTUAL-NUM TO TK-SHOW-A
        DISPLAY "AssertionError: " FUNCTION TRIM(TK-MSG) " (expected "
            FUNCTION TRIM(TK-SHOW-E) ", got " FUNCTION TRIM(TK-SHOW-A) ")" UPON SYSERR
        MOVE 1 TO RETURN-CODE
        STOP RUN
    END-IF.

TK-ASSERT-STR.
    IF TK-ACTUAL-STR NOT = TK-EXPECTED-STR
        DISPLAY "AssertionError: " FUNCTION TRIM(TK-MSG) " (expected '"
            FUNCTION TRIM(TK-EXPECTED-STR) "', got '" FUNCTION TRIM(TK-ACTUAL-STR) "')" UPON SYSERR
        MOVE 1 TO RETURN-CODE
        STOP RUN
    END-IF.
`;
