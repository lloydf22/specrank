import { describe, expect, it } from "vitest";
import { sanitizeTraceback } from "@/lib/sandbox/runner";
import { LANGUAGES } from "@/lib/languages";

describe("COBOL diagnostics", () => {
  it("drops the libcob version warning and keeps the failure message", () => {
    const tb = "Warning: program compiled against libxml 212 using older 209\nAssertionError: Three items (expected 30.000000, got 0.000000)";
    expect(sanitizeTraceback(tb, "cobol")).toBe("AssertionError: Three items (expected 30.000000, got 0.000000)");
  });
  it("keeps compiler errors in the candidate's file and hides the hidden test file's lines", () => {
    const tb = [
      "solution.cob:29: error: syntax error, unexpected Identifier",
      "   29 >            GOBACK BOGUS-WORD.",
      "test_suite.cob:14: error: 'ORDER-TOTALS' is not defined",
      "   14 |    CALL \"ORDER-TOTALS\" USING WS-QTY",
    ].join("\n");
    const out = sanitizeTraceback(tb, "cobol")!;
    expect(out).toContain("solution.cob:29: error");
    expect(out).not.toContain("test_suite.cob");
    expect(out).not.toContain("CALL \"ORDER-TOTALS\"");
    expect(out).toContain("'ORDER-TOTALS' is not defined");
  });
  it("is registered with the custom image and explains the kit to the AI drafter", () => {
    expect(LANGUAGES.cobol.requiresImage).toBe(true);
    expect(LANGUAGES.cobol.testConventions).toContain("TK-ASSERT-NUM");
    expect(LANGUAGES.cobol.solutionFile).toBe("solution.cob");
  });
});
