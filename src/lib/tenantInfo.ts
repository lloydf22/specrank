import { clerkClient } from "@clerk/nextjs/server";

/** Who is behind a company row, for the owner console. Company.id is a Clerk organization ID or, without one, a user ID. */
export type TenantInfo = { name: string | null; emails: string[] };

export async function getTenantInfo(tenantId: string): Promise<TenantInfo> {
  try {
    const client = await clerkClient();
    if (tenantId.startsWith("org_")) {
      const [org, members] = await Promise.all([
        client.organizations.getOrganization({ organizationId: tenantId }),
        client.organizations.getOrganizationMembershipList({ organizationId: tenantId, limit: 5 }),
      ]);
      return { name: org.name, emails: members.data.flatMap((m) => m.publicUserData?.identifier ?? []) };
    }
    if (tenantId.startsWith("user_")) {
      const user = await client.users.getUser(tenantId);
      return { name: [user.firstName, user.lastName].filter(Boolean).join(" ") || null, emails: user.emailAddresses.map((e) => e.emailAddress) };
    }
  } catch (e) {
    // Deleted in Clerk, made under other Clerk keys, or Clerk unreachable: the page still has to load.
    console.warn(`[tenant] could not look up ${tenantId}:`, e instanceof Error ? e.message : e);
  }
  return { name: null, emails: [] };
}
