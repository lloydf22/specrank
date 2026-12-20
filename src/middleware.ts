import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

// Admin surface only. Candidate routes (/screen/*, /api/interview/*) stay token-gated and unauthenticated.
const isAdminRoute = createRouteMatcher([
  "/dashboard(.*)",
  "/positions(.*)",
  "/assessments(.*)",
  "/reports(.*)",
  "/settings(.*)",
  "/debug(.*)",
  "/leads(.*)",
  "/companies(.*)",
  "/usage(.*)",
  "/api/admin(.*)",
]);

export default clerkMiddleware(async (auth, req) => {
  if (isAdminRoute(req)) await auth.protect();
});

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
