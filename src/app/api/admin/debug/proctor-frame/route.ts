import { NextResponse } from "next/server";
import { z } from "zod";
import { isDebugUser } from "@/lib/admin";
import { DETECTOR_THRESHOLDS, detectDetailed } from "@/lib/proctor/detector";

export const maxDuration = 30;

const MAX_IMAGE_BYTES = 600 * 1024;
const Body = z.object({ image: z.string().min(100) });

/**
 * Debug-user-only endpoint (DEBUG_ALLOWED_EMAILS) behind the live proctor debug screen. Runs the exact Tier-1 detector the exam uses and returns
 * every box above a low floor plus the live cutoffs. Nothing is stored and no LLM is called.
 */
export async function POST(req: Request) {
  // Developer-only: 404 (not 403) so other admins can't even tell the endpoint exists.
  if (!(await isDebugUser())) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const image = Buffer.from(parsed.data.image.replace(/^data:image\/jpeg;base64,/, ""), "base64");
  if (image.length === 0 || image.length > MAX_IMAGE_BYTES) return NextResponse.json({ error: "Bad image." }, { status: 400 });

  try {
    return NextResponse.json({ detection: await detectDetailed(image), thresholds: DETECTOR_THRESHOLDS });
  } catch (e) {
    console.error("[proctor-debug] detector error:", e);
    return NextResponse.json({ error: "Detector failed." }, { status: 500 });
  }
}
