import { NextResponse } from "next/server";
import { loadSessionByToken } from "@/lib/session";
import { putObject } from "@/lib/storage";

const MAX_CHUNK_BYTES = 4 * 1024 * 1024; // stay under common serverless body limits (~4.5MB)

/** Archives one self-contained ~30s WebM chunk (webcam or screen). Token-gated, not admin. */
export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const token = String(form?.get("token") ?? "");
  const kind = String(form?.get("kind") ?? "");
  const seq = Number(form?.get("seq"));
  const file = form?.get("file");
  if (!token || !(file instanceof Blob) || !["webcam", "screen"].includes(kind) || !Number.isInteger(seq) || seq < 0) {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  if (file.size > MAX_CHUNK_BYTES) return NextResponse.json({ error: "Chunk too large." }, { status: 413 });

  const session = await loadSessionByToken(token);
  if (!session || session.status !== "IN_PROGRESS") return NextResponse.json({ ok: true, stored: false });
  // Unrecorded (example) exams never store media, even if a client sends it.
  if (!session.assessment.proctoringEnabled) return NextResponse.json({ ok: true, stored: false });

  try {
    const stored = await putObject(
      `${session.id}/video/${kind}-${String(seq).padStart(5, "0")}.webm`,
      Buffer.from(await file.arrayBuffer()),
      "video/webm",
    );
    return NextResponse.json({ ok: true, stored });
  } catch (e) {
    console.error("[proctor] chunk upload failed:", e);
    return NextResponse.json({ ok: false }, { status: 502 });
  }
}
