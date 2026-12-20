import { describe, expect, it } from "vitest";
import { extractCode } from "@/lib/code";

describe("extractCode", () => {
  it("unwraps a fenced block and trims blank lines around it", () => {
    expect(extractCode("Here:\n```python\ndef f():\n    return 1\n```\nbye")).toBe("def f():\n    return 1\n");
    expect(extractCode("\n\nx = 1\n\n\n")).toBe("x = 1\n");
  });
  it("keeps the first line's indentation (fixed-format COBOL starts in column 8)", () => {
    expect(extractCode("       IDENTIFICATION DIVISION.\n       PROGRAM-ID. X.\n")).toBe("       IDENTIFICATION DIVISION.\n       PROGRAM-ID. X.\n");
    expect(extractCode("```cobol\n\n       IDENTIFICATION DIVISION.\n```")).toBe("       IDENTIFICATION DIVISION.\n");
  });
});
