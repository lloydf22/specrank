import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentCompany } from "@/lib/admin";
import { getObject } from "@/lib/storage";

/** Authenticated proxy for proctoring media; the storage bucket itself stays private. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const sessionId = url.searchParams.get("sessionId") ?? "";
  const objectPath = url.searchParams.get("path") ?? "";
  if (!sessionId || !objectPath.startsWith(`${sessionId}/`)) return new NextResponse("Bad request", { status: 400 });

  const company = await getCurrentCompany();
  const session = await db.interviewSession.findFirst({
    where: { id: sessionId, assessment: { orgId: company.id } },
    select: { id: true },
  });
  if (!session) return new NextResponse("Not found", { status: 404 });

  const bytes = await getObject(objectPath).catch(() => null);
  if (!bytes) return new NextResponse("Not found", { status: 404 });
  const type = objectPath.endsWith(".webm") ? "video/webm" : "image/jpeg";
  return new NextResponse(new Uint8Array(bytes), { headers: { "Content-Type": type, "Cache-Control": "private, max-age=300" } });
}
