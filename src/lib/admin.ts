import { auth, currentUser } from "@clerk/nextjs/server";
import type { Company } from "@prisma/client";
import { db } from "@/lib/db";
import { notifyOwner } from "@/lib/notify";

/**
 * Resolves the tenant for the signed-in admin. Company.id IS the Clerk Organization ID (`orgId`);
 * a user without an active organization falls back to their personal userId. The Company row is
 * created on first access. Every admin query must filter by the returned company's id.
 */
export async function getCurrentCompany(): Promise<Company> {
  const { userId, orgId } = await auth();
  const tenantId = orgId ?? userId;
  if (!tenantId) throw new Error("Unauthenticated");
  const existing = await db.company.findUnique({ where: { id: tenantId } });
  if (existing) return existing;
  // First visit. Anyone can sign up, so a new company starts unapproved (see lib/approval.ts); the platform owner's own
  // accounts are approved on creation.
  const approved = await isPlatformOwner();
  try {
    const created = await db.company.create({ data: { id: tenantId, name: orgId ? "Organization" : "Personal workspace", approved } });
    if (!approved) await notifyOwner("New SpecRank company waiting for approval", `A new company workspace (${tenantId}) signed up and is waiting for approval. Review it on the Companies page.`);
    return created;
  } catch (e) {
    // Two first requests at once: the other one created it.
    const again = await db.company.findUnique({ where: { id: tenantId } });
    if (again) return again;
    throw e;
  }
}

/**
 * Developer-only tools (the proctor debug screen). Allowed only for a signed-in user whose VERIFIED email is listed in
 * DEBUG_ALLOWED_EMAILS (comma separated). Unset or empty means nobody, so it fails closed. Being an org admin is not enough.
 */
export async function isDebugUser(): Promise<boolean> {
  const allowed = (process.env.DEBUG_ALLOWED_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (allowed.length === 0) return false;
  const user = await currentUser();
  if (!user) return false;
  return user.emailAddresses.some((e) => e.verification?.status === "verified" && allowed.includes(e.emailAddress.toLowerCase()));
}

/** The platform owner: the only person who can change keys, billing mode and models, and who sees leads and all companies. */
export const isPlatformOwner = isDebugUser;
