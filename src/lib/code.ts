/**
 * Strip accidental markdown fences from model output. Shared by server and client.
 * Only leading blank lines and trailing whitespace are removed: the first line keeps its indentation, because a
 * fixed-format COBOL file starts in column 8 and one starting in column 1 is read as free format.
 */
export function extractCode(raw: string): string {
  const fenced = raw.match(/```[a-zA-Z]*\n([\s\S]*?)```/);
  return (fenced ? fenced[1] : raw).replace(/^(?:[ \t]*\r?\n)+/, "").trimEnd() + "\n";
}
