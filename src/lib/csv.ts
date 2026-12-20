/**
 * Minimal RFC 4180 CSV writer. Cells that start with = + - @ (or a tab/CR) are prefixed with an apostrophe so a candidate-chosen
 * name like `=HYPERLINK(...)` cannot run as a formula when the file is opened in Excel or Sheets.
 */
export function csvCell(value: string | number | null | undefined): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: Array<Array<string | number | null | undefined>>): string {
  return [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
