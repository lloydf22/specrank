import { NextResponse } from "next/server";

/**
 * Gate for anything that creates or runs things. A company that signed up by itself is "unapproved" until the platform
 * owner approves it on the Companies page. Returns a 403 response to send back, or null if the company may proceed.
 */
export function approvalRequired(company: { approved: boolean }): NextResponse | null {
  if (company.approved) return null;
  return NextResponse.json(
    { error: "Your account is waiting for approval from the SpecRank team. You can look around, but creating assessments and inviting candidates unlocks once it is approved.", code: "NOT_APPROVED" },
    { status: 403 },
  );
}
