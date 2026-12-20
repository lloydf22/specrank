/** How long an unused invitation link stays valid when the admin does not choose. */
export const DEFAULT_INVITE_DAYS = 14;

/** Expiry date for a new invitation: `days` from now, or null for "never". `undefined` means the default. */
export function inviteExpiryDate(days: number | null | undefined, now: Date = new Date()): Date | null {
  if (days === null) return null;
  return new Date(now.getTime() + (days ?? DEFAULT_INVITE_DAYS) * 86_400_000);
}

/** An invitation only expires while it is unused: once the exam has started, the exam's own clock rules apply. */
export function isInviteExpired(session: { status: string; inviteExpiresAt: Date | null }, now: Date = new Date()): boolean {
  return (session.status === "PENDING" || session.status === "LOBBY") && !!session.inviteExpiresAt && session.inviteExpiresAt.getTime() < now.getTime();
}

export const INVITE_EXPIRED_MESSAGE = "This invitation has expired. Please ask the hiring team for a new link.";
