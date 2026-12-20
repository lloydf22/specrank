/**
 * Languages a module can be written and tested in. Pure data so the browser, server and tests all agree.
 * The runner (lib/sandbox/runner.ts) has a matching entry per language that says how to compile and run it.
 */
export const LANGUAGE_IDS = ["python", "javascript", "typescript", "java", "c", "cpp", "html", "sql", "bash", "go", "rust", "csharp", "kotlin", "dart", "php", "ruby", "cobol"] as const;
export type LanguageId = (typeof LANGUAGE_IDS)[number];

export interface LanguageInfo {
  label: string;
  /** Monaco language id. */
  monaco: string;
  solutionFile: string;
  testFile: string;
  /** How hidden tests must be written for this language's harness (shown to admins and given to the AI drafter). */
  testConventions: string;
  /** Example of a valid hidden test file, shown in the admin UI. */
  testExample: string;
  /** Extra instruction for the AI coder that writes the solution file (steering and hybrid modules). */
  coderHint: string;
  /** True when the language needs the custom sandbox image (E2B_TEMPLATE) because its compiler is not in the default one. */
  requiresImage?: boolean;
}

export const LANGUAGES: Record<LanguageId, LanguageInfo> = {
  python: {
    label: "Python",
    monaco: "python",
    solutionFile: "solution.py",
    testFile: "test_suite.py",
    testConventions:
      "Write a standard `unittest` module. Import the code under test with `from solution import ...`. Define one or more `unittest.TestCase` classes whose test methods are named `test_<behaviour>`. Do not use pytest, and do not call `unittest.main()`.",
    testExample: "import unittest\nfrom solution import top_k\n\nclass TestTopK(unittest.TestCase):\n    def test_basic(self):\n        self.assertEqual(top_k([1, 1, 2], 1), [1])\n",
    coderHint: "",
  },
  javascript: {
    label: "JavaScript (Node)",
    monaco: "javascript",
    solutionFile: "solution.mjs",
    testFile: "test_suite.mjs",
    testConventions:
      "Write an ES module. Import assertions with `import assert from \"node:assert/strict\";` and the code under test with `import { ... } from \"./solution.mjs\";`. Export a single object named `tests` whose keys are test names starting with `test_` and whose values are (optionally async) functions that throw on failure, for example `export const tests = { test_basic() { assert.deepEqual(topK([1,1,2], 1), [1]); } };`. Always pass a message to assert calls where possible. Do not use any test framework.",
    testExample: 'import assert from "node:assert/strict";\nimport { topK } from "./solution.mjs";\n\nexport const tests = {\n  test_basic() {\n    assert.deepEqual(topK([1, 1, 2], 1), [1]);\n  },\n};\n',
    coderHint: "Use ES module syntax: `export` the functions and classes the architect names (no CommonJS `require` or `module.exports`).",
  },
  typescript: {
    label: "TypeScript",
    monaco: "typescript",
    solutionFile: "solution.ts",
    testFile: "test_suite.ts",
    testConventions:
      "Write TypeScript as an ES module. Import assertions with `import assert from \"node:assert/strict\";` and the code under test with `import { ... } from \"./solution\";` (no file extension). Export a single object named `tests` whose keys start with `test_` and whose values are (optionally async) functions that throw on failure, for example `export const tests = { test_basic() { assert.deepEqual(topK([1,1,2], 1), [1]); } };`. Always pass a message to assert calls where possible. Types are removed before running (code is not type-checked), so the tests check behaviour.",
    testExample: 'import assert from "node:assert/strict";\nimport { topK } from "./solution";\n\nexport const tests = {\n  test_basic() {\n    assert.deepEqual(topK([1, 1, 2], 1), [1]);\n  },\n};\n',
    coderHint: "Use ES module syntax: `export` the functions and classes the architect names, with type annotations (no CommonJS `require` or `module.exports`).",
  },
  java: {
    label: "Java (11)",
    monaco: "java",
    solutionFile: "Solution.java",
    testFile: "TestSuite.java",
    testConventions:
      "Write Java 11 (no records, no switch expressions, no text blocks) with no package declaration. Create `public class TestSuite` in `TestSuite.java`. Each test is a `public static void test_<behaviour>()` method that throws on failure. Call the candidate's code as `Solution.method(...)` (the candidate writes `public class Solution` with public static methods). Use the provided `Assert` class: `Assert.isTrue(cond, msg)`, `Assert.equals(actual, expected, msg)` (deep equality for arrays and objects), `Assert.near(actual, expected, tolerance, msg)`, `Assert.throwsException(() -> ..., msg)`. Always give a message. Do not use JUnit or define `main`.",
    testExample: 'public class TestSuite {\n    public static void test_basic() {\n        Assert.equals(Solution.maxSubarraySum(new int[]{1, -2, 3, 4}), 7, "basic case");\n    }\n}\n',
    coderHint: "Write one Java 11 file: `public class Solution` containing `public static` methods, no package declaration, no main method. Java 11 syntax only.",
  },
  c: {
    label: "C (C11)",
    monaco: "c",
    solutionFile: "solution.c",
    testFile: "test_suite.c",
    testConventions:
      "Write a C11 file. Start with `#include \"solution.c\"` (the candidate's code is compiled into the same file, so it must not define `main`), then `#include \"testkit.h\"`. Define tests with `TEST(test_<behaviour>) { ... }`. Assertions: `ASSERT_TRUE(cond, \"msg\")`, `ASSERT_EQ_INT(actual, expected, \"msg\")`, `ASSERT_EQ_STR(actual, expected, \"msg\")`, `ASSERT_EQ_DOUBLE(actual, expected, tolerance, \"msg\")`. Always give a message string. Do not define `main`. Compiled with `gcc -std=c11 -O2` and linked with `-lm`.",
    testExample: '#include "solution.c"\n#include "testkit.h"\n\nTEST(test_basic) {\n    int nums[] = {1, -2, 3, 4};\n    ASSERT_EQ_INT(max_subarray_sum(nums, 4), 7, "basic case");\n}\n',
    coderHint: "Write plain C11 with the exact function signatures the architect specifies. Do not define a main function. Include the standard headers you use.",
  },
  cpp: {
    label: "C++ (C++17)",
    monaco: "cpp",
    solutionFile: "solution.cpp",
    testFile: "test_suite.cpp",
    testConventions:
      "Write a C++17 file. Start with `#include \"solution.cpp\"` (the candidate's code is compiled into the same file, so it must not define `main`), then `#include \"testkit.hpp\"`. Define tests with `TEST(test_<behaviour>) { ... }`. Assertions: `ASSERT_TRUE(cond, \"msg\")`, `ASSERT_EQ(actual, expected, \"msg\")` (works for numbers, strings, vectors, pairs), `ASSERT_NEAR(actual, expected, tolerance, \"msg\")`, `ASSERT_THROWS(statement, \"msg\")`. Always give a message string. Do not define `main`. Compiled with `g++ -std=c++17 -O2`.",
    testExample: '#include "solution.cpp"\n#include "testkit.hpp"\n\nTEST(test_basic) {\n    ASSERT_EQ(maxSubarraySum({1, -2, 3, 4}), 7, "basic case");\n}\n',
    coderHint: "Write C++17 with the exact function signatures the architect specifies. Do not define a main function. Include the headers you use.",
  },
  html: {
    label: "HTML / CSS",
    monaco: "html",
    solutionFile: "index.html",
    testFile: "test_suite.py",
    testConventions:
      "Write a Python `unittest` module that checks the candidate's page structurally (the page is parsed, not rendered, so layout and visual appearance cannot be tested). Use the provided helper: `from dom import load` then `doc = load()`. `doc.select(\"css selector\")` returns a list of nodes and `doc.select_one(selector)` returns one node or None. Supported selectors: tag, `.class`, `#id`, `[attr]`, `[attr=value]`, descendant (space), child (`>`), and comma lists. Nodes have `.tag`, `.attrs` (dict), `.get(\"attr\")`, `.text()` (all text inside), `.children`, `.has_class(\"x\")`. `doc.title` and `doc.lang` are available, and `doc.css_rules()` returns the page's `<style>` rules as a list of `(selector, {property: value})`. Test methods are named `test_<behaviour>`. Do not call `unittest.main()`.",
    testExample: 'import unittest\nfrom dom import load\n\nclass TestPage(unittest.TestCase):\n    def test_has_labelled_email_field(self):\n        doc = load()\n        field = doc.select_one("input[type=email]")\n        self.assertIsNotNone(field, "needs an email input")\n        self.assertTrue(doc.select("label[for=%s]" % field.get("id")), "email input needs a label")\n',
    coderHint: "Write a complete, valid HTML5 document for `index.html`. Put any CSS in a <style> tag and any script inline; use no external resources.",
  },
  sql: {
    label: "SQL (SQLite)",
    monaco: "sql",
    solutionFile: "solution.sql",
    testFile: "test_suite.py",
    testConventions:
      "Write a Python `unittest` module that runs the candidate's SQL against an in-memory SQLite database. Use the provided helper: `from sqlkit import run`. `run(setup_sql)` creates a fresh database, executes `setup_sql` (schema and sample data), then executes the candidate's `solution.sql` (several statements are allowed; the LAST statement must be the SELECT whose result is checked) and returns a result with `.rows` (list of tuples), `.columns` (list of names) and `.dicts()` (list of dicts). Compare `.rows` (sort them in the test unless the question requires an order). The dialect is SQLite, so avoid vendor-specific syntax. Test methods are named `test_<behaviour>`. Do not call `unittest.main()`.",
    testExample: "import unittest\nfrom sqlkit import run\n\nSETUP = \"CREATE TABLE t (id INTEGER, amount INTEGER); INSERT INTO t VALUES (1, 10), (1, 5), (2, 7);\"\n\nclass TestQuery(unittest.TestCase):\n    def test_totals_per_id(self):\n        r = run(SETUP)\n        self.assertEqual(sorted(r.rows), [(1, 15), (2, 7)])\n",
    coderHint: "Write SQLite SQL. The file may contain several statements, but the last statement must be the SELECT that produces the answer.",
  },
  bash: {
    label: "Bash",
    monaco: "shell",
    solutionFile: "solution.sh",
    testFile: "test_suite.py",
    testConventions:
      "Write a Python `unittest` module that runs the candidate's bash script. Use the provided helper: `from shkit import run_script, call`. `run_script(args=[], stdin=\"\")` runs `bash solution.sh` and returns an object with `.rc`, `.out` and `.err`. `call(\"function_name\", *args, stdin=\"\")` sources `solution.sh` and calls that function. Both time out after a few seconds. Test methods are named `test_<behaviour>`. Do not call `unittest.main()`.",
    testExample: 'import unittest\nfrom shkit import run_script\n\nclass TestScript(unittest.TestCase):\n    def test_counts_lines(self):\n        r = run_script(stdin="a\\nb\\n")\n        self.assertEqual(r.out.strip(), "2")\n',
    coderHint: "Write a bash 5 script. Define the functions the architect names, or read stdin and arguments exactly as specified. Do not rely on external programs other than standard coreutils.",
  },
  go: {
    label: "Go",
    monaco: "go",
    solutionFile: "solution.go",
    testFile: "test_suite.go",
    requiresImage: true,
    testConventions:
      "Write Go in `package main` (file `test_suite.go`). Register each test in an `init` function with `Test(\"test_<behaviour>\", func() { ... })`. Call the candidate's functions directly (same package). Assertions: `AssertTrue(cond, \"msg\")`, `AssertEqual(actual, expected, \"msg\")` (deep equality for slices, maps and structs; integer types compare by value), `AssertNear(actual, expected, tolerance, \"msg\")`, `AssertPanics(func() { ... }, \"msg\")`. Always give a message. Do not define `main` and do not import the `testing` package. Standard library only (Go 1.24).",
    testExample: 'package main\n\nfunc init() {\n\tTest("test_basic", func() {\n\t\tAssertEqual(MaxSubarraySum([]int{1, -2, 3, 4}), 7, "basic case")\n\t})\n}\n',
    coderHint: "Write Go in `package main` with the exact function names and signatures specified. Do not define `func main`. Standard library only.",
  },
  rust: {
    label: "Rust",
    monaco: "rust",
    solutionFile: "solution.rs",
    testFile: "test_suite.rs",
    requiresImage: true,
    testConventions:
      "Write Rust 2021 (standard library only) in `test_suite.rs`. Begin with `use crate::*;` and `use crate::testkit::*;`. The candidate's code is included at the crate root, so call its functions directly (it must not define `main`). Define each test as a plain `fn test_<behaviour>() { ... }` and list them all at the end with `tests! { test_a, test_b }`. Assertions: `assert_true(cond, \"msg\")`, `assert_eq_msg(actual, expected, \"msg\")` (both sides must have the same type), `assert_near(actual, expected, tolerance, \"msg\")`, `assert_panics(|| { ... }, \"msg\")`. Always give a message.",
    testExample: 'use crate::*;\nuse crate::testkit::*;\n\nfn test_basic() {\n    assert_eq_msg(max_subarray_sum(&[1, -2, 3, 4]), 7, "basic case");\n}\n\ntests! { test_basic }\n',
    coderHint: "Write Rust 2021 using only the standard library, with the exact function names and signatures specified. Do not define `fn main` and do not add inner attributes (`#![...]`).",
  },
  csharp: {
    label: "C# (.NET 8)",
    monaco: "csharp",
    solutionFile: "Solution.cs",
    testFile: "TestSuite.cs",
    requiresImage: true,
    testConventions:
      "Write C# 12 for .NET 8 (implicit usings are on, so System, System.Linq and System.Collections.Generic are available) with no namespace. Put the tests in `public static class TestSuite` in `TestSuite.cs`; each test is a `public static void test_<behaviour>()`. Call the candidate's code as `Solution.Method(...)` (the candidate writes `public static class Solution`). Use the provided `Assert` class: `Assert.IsTrue(cond, msg)`, `Assert.Equal(actual, expected, msg)` (deep equality for arrays and collections; numbers compare by value), `Assert.Near(actual, expected, tolerance, msg)`, `Assert.Throws(() => ..., msg)`. Always give a message. Do not define `Main`.",
    testExample: 'public static class TestSuite\n{\n    public static void test_basic()\n    {\n        Assert.Equal(Solution.MaxSubarraySum(new[] { 1, -2, 3, 4 }), 7, "basic case");\n    }\n}\n',
    coderHint: "Write C# 12 for .NET 8 with no namespace: one `public static class Solution` containing `public static` methods with the exact names and signatures specified. Do not define `Main`.",
  },
  kotlin: {
    label: "Kotlin",
    monaco: "kotlin",
    solutionFile: "Solution.kt",
    testFile: "TestSuite.kt",
    requiresImage: true,
    testConventions:
      "Write Kotlin (JVM) with no package declaration. Put the tests in `TestSuite.kt` as top-level functions `fun test_<behaviour>() { ... }`. The candidate's code is in `Solution.kt` as top-level functions in the same (default) package, so call them directly. Assertions: `isTrue(cond, \"msg\")`, `assertEquals(actual, expected, \"msg\")` (deep equality; numbers compare by value; arrays, lists and maps compare by content), `near(actual, expected, tolerance, \"msg\")`, `throwsException({ ... }, \"msg\")`. Always give a message. Do not define `main`.",
    testExample: 'fun test_basic() {\n    assertEquals(maxSubarraySum(intArrayOf(1, -2, 3, 4)), 7, "basic case")\n}\n',
    coderHint: "Write Kotlin (JVM) with no package declaration, as top-level functions with the exact names and signatures specified. Do not define `main`.",
  },
  dart: {
    label: "Dart",
    monaco: "dart",
    solutionFile: "solution.dart",
    testFile: "test_suite.dart",
    requiresImage: true,
    testConventions:
      "Write Dart 3 in `test_suite.dart`. Import the candidate's code with `import 'solution.dart';` and the helpers with `import 'testkit.dart';`. Define `void main(List<String> args) => runTests({ 'test_<behaviour>': () { ... }, ... }, args);`. Assertions: `assertTrue(cond, 'msg')`, `assertEqual(actual, expected, 'msg')` (deep equality for lists, maps and sets), `assertNear(actual, expected, tolerance, 'msg')`, `assertThrows(() { ... }, 'msg')`. Always give a message. Do not use the `test` package.",
    testExample: "import 'solution.dart';\nimport 'testkit.dart';\n\nvoid main(List<String> args) => runTests({\n  'test_basic': () {\n    assertEqual(maxSubarraySum([1, -2, 3, 4]), 7, 'basic case');\n  },\n}, args);\n",
    coderHint: "Write Dart 3 as top-level functions with the exact names and signatures specified. Do not define `main`.",
  },
  php: {
    label: "PHP",
    monaco: "php",
    solutionFile: "solution.php",
    testFile: "test_suite.php",
    requiresImage: true,
    testConventions:
      "Write PHP 8 in `test_suite.php`, starting with `<?php`. Begin with `require_once 'solution.php'; require_once 'testkit.php';`. Register each test with `test('test_<behaviour>', function () { ... });` and finish the file with `run_tests($argv);`. Assertions: `assert_true($cond, 'msg')`, `assert_equals($actual, $expected, 'msg')` (deep equality for arrays; ints and floats compare by value), `assert_near($actual, $expected, $tolerance, 'msg')`, `assert_throws(function () { ... }, 'msg')`. Always give a message.",
    testExample: "<?php\nrequire_once 'solution.php';\nrequire_once 'testkit.php';\n\ntest('test_basic', function () {\n    assert_equals(max_subarray_sum([1, -2, 3, 4]), 7, 'basic case');\n});\n\nrun_tests($argv);\n",
    coderHint: "Write PHP 8 for `solution.php`, starting with `<?php`, defining the functions with the exact names and signatures specified. Print nothing at the top level.",
  },
  ruby: {
    label: "Ruby",
    monaco: "ruby",
    solutionFile: "solution.rb",
    testFile: "test_suite.rb",
    requiresImage: true,
    testConventions:
      "Write Ruby 3 in `test_suite.rb`. Begin with `require_relative 'solution'` and `require_relative 'testkit'`. Register each test with `test 'test_<behaviour>' do ... end` and finish the file with `run_tests(ARGV)`. Assertions: `assert_true(cond, 'msg')`, `assert_equal(actual, expected, 'msg')` (deep equality for arrays and hashes; numbers compare by value), `assert_near(actual, expected, tolerance, 'msg')`, `assert_raises('msg') { ... }`. Always give a message. Do not use minitest or rspec.",
    testExample: "require_relative 'solution'\nrequire_relative 'testkit'\n\ntest 'test_basic' do\n  assert_equal(max_subarray_sum([1, -2, 3, 4]), 7, 'basic case')\nend\n\nrun_tests(ARGV)\n",
    coderHint: "Write Ruby 3 defining the methods with the exact names and signatures specified, at the top level. Print nothing at the top level.",
  },
  cobol: {
    label: "COBOL (GnuCOBOL)",
    monaco: "plaintext",
    solutionFile: "solution.cob",
    testFile: "test_suite.cob",
    requiresImage: true,
    testConventions:
      "Write the tests as a FREE-format GnuCOBOL main program `PROGRAM-ID. TEST-SUITE.` in `test_suite.cob`. Put `COPY \"tk_data.cpy\".` in WORKING-STORAGE and `COPY \"tk_proc.cpy\".` as the LAST thing in the PROCEDURE DIVISION. Start the main paragraph with `PERFORM TK-GET-ARGS`; if `TK-MODE-LIST` is true, DISPLAY each test name (one per line, names start with `test_`) and `STOP RUN`; otherwise `EVALUATE TK-TEST-NAME` with one `WHEN \"test_x\" PERFORM TEST-X` per test and `WHEN OTHER PERFORM TK-NO-SUCH-TEST`, then `STOP RUN`. Each test is a paragraph that sets typed WORKING-STORAGE fields (matching the candidate's LINKAGE pictures exactly), `CALL \"PROGRAM-NAME\" USING ...` the candidate's subprogram, then asserts: move the expected value to `TK-EXPECTED-NUM` and the actual to `TK-ACTUAL-NUM`, a description to `TK-MSG`, and `PERFORM TK-ASSERT-NUM` (or the same with `TK-EXPECTED-STR`/`TK-ACTUAL-STR` and `TK-ASSERT-STR`; `TK-FAIL` fails with `TK-MSG`). Numeric assertions compare 18 integer digits and 6 decimals exactly. The candidate's `solution.cob` is a subprogram compiled in fixed format (columns 8-72, or free after `>>SOURCE FORMAT IS FREE`).",
    testExample: `       IDENTIFICATION DIVISION.
       PROGRAM-ID. TEST-SUITE.
       DATA DIVISION.
       WORKING-STORAGE SECTION.
       COPY "tk_data.cpy".
       01 WS-A     PIC 9(5).
       01 WS-B     PIC 9(5).
       01 WS-SUM   PIC 9(6).
       PROCEDURE DIVISION.
       MAIN-PARA.
           PERFORM TK-GET-ARGS
           IF TK-MODE-LIST
               DISPLAY "test_basic"
               STOP RUN
           END-IF
           EVALUATE TK-TEST-NAME
               WHEN "test_basic" PERFORM TEST-BASIC
               WHEN OTHER PERFORM TK-NO-SUCH-TEST
           END-EVALUATE
           STOP RUN.
       TEST-BASIC.
           MOVE 2 TO WS-A
           MOVE 3 TO WS-B
           CALL "ADD-NUMS" USING WS-A WS-B WS-SUM
           MOVE 5 TO TK-EXPECTED-NUM
           MOVE WS-SUM TO TK-ACTUAL-NUM
           MOVE "2 plus 3" TO TK-MSG
           PERFORM TK-ASSERT-NUM.
       COPY "tk_proc.cpy".
`,
    coderHint: "Write a fixed-format GnuCOBOL subprogram (code in columns 8-72) with the exact PROGRAM-ID and LINKAGE SECTION pictures specified, ending the procedure with GOBACK. Do not use STOP RUN.",
  },
};

export function isLanguageId(value: unknown): value is LanguageId {
  return typeof value === "string" && (LANGUAGE_IDS as readonly string[]).includes(value);
}

/** Unknown or legacy values fall back to Python, the original language. */
export function languageInfo(id: string | null | undefined): LanguageInfo {
  return isLanguageId(id) ? LANGUAGES[id] : LANGUAGES.python;
}

/** Languages usable right now: those needing the custom sandbox image only count when E2B_TEMPLATE is configured. */
export function availableLanguageIds(templateConfigured: boolean): LanguageId[] {
  return LANGUAGE_IDS.filter((id) => templateConfigured || !LANGUAGES[id].requiresImage);
}
