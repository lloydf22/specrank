import { NextResponse } from "next/server";
import { generateObject } from "ai";
import { z } from "zod";
import { db } from "@/lib/db";
import { getLanguageModel } from "@/lib/ai/providers";
import { currentModule, loadSessionByToken } from "@/lib/session";
import { detectObjects } from "@/lib/proctor/detector";
import { putObject } from "@/lib/storage";
import { rateLimit } from "@/lib/rateLimit";
import { VerdictSchema, normalizeVerdict, personReviewReason } from "@/lib/proctor/verdict";

export const maxDuration = 60;

const MAX_IMAGE_BYTES = 400 * 1024;
const MAX_ESCALATIONS_PER_SESSION = 60;
// Cost control. A reviewer call that finds nothing must NOT lock out the next one: the cheap detector is noisy, and a real
// phone can appear seconds after a false alarm. Only a CONFIRMED violation is debounced (to avoid duplicate incidents).
const MIN_GAP_MS = 2_000; // between any two reviewer calls for a session
const CONFIRMED_DEBOUNCE_MS = 30_000;

const Body = z.object({
  token: z.string().min(1),
  image: z.string().min(100),
  signal: z.enum(["HEARTBEAT", "MOTION", "OFF_SCREEN_ATTENTION"]),
  /** SUSTAINED: continuous look-away while idle. REPEATED: frequent glances away over ~30s, even while typing. */
  pattern: z.enum(["SUSTAINED", "REPEATED"]).optional(),
  offScreenSeconds: z.number().min(0).max(3600).optional(),
  idleSeconds: z.number().min(0).max(3600).optional(),
});

const TIER2_SYSTEM = `You review a single webcam frame from an online technical assessment. The candidate is expected to be alone, at a
desk, looking at their screen, with no phone, second device or notes. Decide whether the frame shows a REAL integrity violation.

violation_type:
- OFF_SCREEN_ATTENTION: head/gaze clearly directed away from the screen (e.g. down toward a lap/desk where a device or notes may be).
  The candidate may be typing while doing this (reading from an off-camera phone or notes and transcribing); that still counts.
  Looking down briefly at the keyboard while typing does not.
- BANNED_DEVICE: a phone, tablet, smartwatch, second laptop, or earbuds/earpiece being used. A phone held up in view, pointed at the
  screen or camera (for example photographing the screen) counts.
- UNAUTHORIZED_PERSON: another real person visible (not just a poster/photo/reflection). Also set person_position:
  AT_DESK = right next to the candidate, seated beside them, leaning over their shoulder or into frame close to the screen,
  i.e. close enough to read the screen or help. BACKGROUND = in a doorway, walking in or past, standing across the room,
  or otherwise clearly not at the desk. When unsure between the two, choose BACKGROUND.
  For every other violation_type, person_position is NONE.
- NONE: nothing wrong.
Be conservative. Do NOT flag: coffee mugs, glasses or reflections, a brief glance at plain scratch paper, stretching, adjusting posture,
looking at a keyboard while typing, pets, or objects that merely resemble phones. A candidate absent for one frame is not a violation.
severity: LOW = ambiguous/minor, MEDIUM = likely violation, CRITICAL = clear device or person. If nothing is wrong, is_violation=false,
violation_type=NONE, person_position=NONE, severity=LOW. Rationale: one factual sentence about what is visible.`;

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const { token, signal, pattern, offScreenSeconds, idleSeconds } = parsed.data;
  const dev = process.env.NODE_ENV === "development";

  const image = Buffer.from(parsed.data.image.replace(/^data:image\/jpeg;base64,/, ""), "base64");
  if (image.length === 0 || image.length > MAX_IMAGE_BYTES) return NextResponse.json({ error: "Bad image." }, { status: 400 });

  const session = await loadSessionByToken(token);
  if (!session || session.status !== "IN_PROGRESS") return NextResponse.json({ ok: true });
  // Unrecorded (example) exams: frames are discarded unseen, never analyzed or stored.
  if (!session.assessment.proctoringEnabled) return NextResponse.json({ ok: true });

  // ── Tier 1: local object detector. Most frames end here at zero LLM cost. ──
  let detection;
  try {
    detection = await detectObjects(image);
  } catch (e) {
    console.error("[proctor] detector error:", e);
    detection = { available: false, persons: 0, phones: 0, maxPhoneConf: 0, phoneBest: 0 };
  }
  const reasons: string[] = [];
  if (signal === "OFF_SCREEN_ATTENTION") reasons.push("OFF_SCREEN_SIGNAL");
  if (dev) {
    console.log(
      `[proctor] t1 signal=${signal}${pattern ? `/${pattern}` : ""} persons=${detection.persons} phones=${detection.phones} phoneBest=${detection.phoneBest.toFixed(2)} available=${detection.available}`,
    );
  }
  if (detection.available) {
    if (detection.persons === 0) reasons.push("NO_PERSON");
    if (detection.persons >= 2) reasons.push("MULTIPLE_PEOPLE");
    if (detection.phones > 0) reasons.push("PHONE");
  }
  const debugInfo = dev
    ? { persons: detection.persons, phones: detection.phones, phoneBest: Number(detection.phoneBest.toFixed(2)), detector: detection.available, reasons }
    : undefined;
  if (reasons.length === 0) return NextResponse.json({ ok: true, debug: debugInfo });

  // ── Cost controls: per-session cap and per-reason debounce. ──
  if (session.proctorEscalations >= MAX_ESCALATIONS_PER_SESSION) return NextResponse.json({ ok: true });
  if (!(await rateLimit(`review:${session.id}`, 1, MIN_GAP_MS))) return NextResponse.json({ ok: true, debug: debugInfo });

  // ── Tier 2: multimodal review. ──
  const mod = currentModule(session);
  let verdict;
  try {
    const model = getLanguageModel(session.assessment.company, "ORCHESTRATOR", mod?.orchestratorModel);
    const { object } = await generateObject({
      model,
      temperature: 0,
      schema: VerdictSchema,
      system: TIER2_SYSTEM,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: `Automated pre-filter signals: ${reasons.join(", ")}. Detector counts: persons=${detection.persons}, phones=${detection.phones}.${
                signal === "OFF_SCREEN_ATTENTION"
                  ? pattern === "REPEATED"
                    ? ` Client observed the head repeatedly turned away from the screen: about ${Math.round(offScreenSeconds ?? 0)}s of the last 30s, while the candidate was ${(idleSeconds ?? 0) < 3 ? "actively typing" : "mostly not typing"}.`
                    : ` Client observed the head pitched away from the screen for ${Math.round(offScreenSeconds ?? 0)}s with ${Math.round(idleSeconds ?? 0)}s of no keyboard input.`
                  : ""
              }`,
            },
            { type: "image", image, mediaType: "image/jpeg" },
          ],
        },
      ],
    });
    verdict = normalizeVerdict(object);
  } catch (e) {
    console.error("[proctor] tier-2 verification failed:", e);
    return NextResponse.json({ ok: true });
  }

  await db.interviewSession.update({ where: { id: session.id }, data: { proctorEscalations: { increment: 1 } } });
  if (!verdict.is_violation || verdict.violation_type === "NONE") {
    return NextResponse.json({ ok: true, debug: dev ? { ...debugInfo, tier2: `no violation: ${verdict.rationale}` } : undefined });
  }

  // Confirmed incident: don't log the same incident type again within 30s.
  if (!(await rateLimit(`incident:${session.id}:${verdict.violation_type}`, 1, CONFIRMED_DEBOUNCE_MS))) return NextResponse.json({ ok: true });

  // Confirmed incident: archive the frame (non-violating frames are never kept) and annotate the timeline.
  const snapshotPath = `${session.id}/snapshots/${new Date().toISOString().replace(/[:.]/g, "-")}-${verdict.violation_type}.jpg`;
  const stored = await putObject(snapshotPath, image, "image/jpeg").catch(() => false);

  await db.telemetryEvent.create({
    data: {
      sessionId: session.id,
      eventType: verdict.violation_type,
      severity: verdict.severity,
      metadata: {
        source: "proctor_tier2",
        rationale: verdict.rationale.slice(0, 500),
        tier1: { reasons, persons: detection.persons, phones: detection.phones },
        ...(verdict.violation_type === "UNAUTHORIZED_PERSON" ? { personPosition: verdict.person_position } : {}),
        ...(stored ? { snapshotPath } : {}),
        ...(pattern ? { pattern } : {}),
        ...(offScreenSeconds !== undefined ? { offScreenSeconds: Math.round(offScreenSeconds) } : {}),
        ...(idleSeconds !== undefined ? { idleSeconds: Math.round(idleSeconds) } : {}),
      },
    },
  });

  // LOW severity is logged for the timeline only; MEDIUM and above sends the session to admin review.
  if (verdict.severity !== "LOW") {
    const reason =
      verdict.violation_type === "OFF_SCREEN_ATTENTION"
        ? pattern === "REPEATED"
          ? `User repeatedly directed attention away from the screen (about ${Math.round(offScreenSeconds ?? 0)}s of the last 30s) while typing, which may indicate transcribing from an off-camera device or materials.`
          : `User sustained attention directed below camera view (potential off-camera device or materials) for ${Math.round(offScreenSeconds ?? 0)}s with zero keyboard input.`
        : verdict.violation_type === "BANNED_DEVICE"
          ? `A prohibited device was visible on camera: ${verdict.rationale}`
          : personReviewReason(verdict);
    await db.interviewSession.update({
      where: { id: session.id },
      data: { needsReview: true, reviewReason: session.reviewReason ? `${session.reviewReason} | ${reason}` : reason },
    });
  }
  return NextResponse.json({ ok: true, debug: dev ? { ...debugInfo, tier2: `VIOLATION ${verdict.violation_type}/${verdict.severity}: ${verdict.rationale}` } : undefined });
}
