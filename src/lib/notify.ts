/**
 * Email the platform owner about things that need attention (new demo request, new company waiting for approval).
 * Uses Resend's HTTP API and does nothing unless RESEND_API_KEY and NOTIFY_FROM are set. Recipients: OWNER_NOTIFY_EMAIL,
 * else DEBUG_ALLOWED_EMAILS. Never throws and never waits more than a few seconds, so it cannot break a request.
 */
export async function notifyOwner(subject: string, text: string): Promise<void> {
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.NOTIFY_FROM?.trim();
  const to = (process.env.OWNER_NOTIFY_EMAIL || process.env.DEBUG_ALLOWED_EMAILS || "").split(",").map((e) => e.trim()).filter(Boolean);
  if (!key || !from || to.length === 0) return;
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, subject: subject.replace(/[\r\n]+/g, " ").slice(0, 200), text: text.slice(0, 5000) }),
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) console.error("[notify] email failed", res.status);
  } catch (e) {
    console.error("[notify] email error", e instanceof Error ? e.message : e);
  }
}
