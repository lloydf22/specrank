// Dev utility: puts a candidate session back to a fresh pre-start state (lobby), clearing turns, telemetry,
// scores and strikes. Use for re-testing a session that was flagged/terminated or already finished.
// Usage: npm run db:reset-session -- <access-token>
import fs from "fs";
import { PrismaClient } from "@prisma/client";

if (fs.existsSync(".env")) {
  for (const l of fs.readFileSync(".env", "utf8").split("\n")) {
    const m = l.match(/^([A-Z_]+)="([^"]*)"/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
const token = process.argv[2];
if (!token) {
  console.error("Usage: npm run db:reset-session -- <access-token>");
  process.exit(1);
}
const db = new PrismaClient();
const s = await db.interviewSession.findUnique({ where: { accessToken: token } });
if (!s) {
  console.error("No session with that token.");
  process.exit(1);
}
await db.$transaction([
  db.sessionTurn.deleteMany({ where: { sessionId: s.id } }),
  db.telemetryEvent.deleteMany({ where: { sessionId: s.id } }),
  db.interviewSession.update({
    where: { id: s.id },
    data: {
      status: "LOBBY", startedAt: null, expiresAt: null, completedAt: null, moduleStartedAt: null,
      currentModuleIndex: 0, turnsUsed: 0, strikeCount: 0, totalTokensUsed: 0, activeMutationIds: [],
      latestCode: null, moduleResults: [], deterministicScore: null, qualitativeScore: null,
      integrityPenalty: 0, finalScore: null, evalReport: null, needsReview: false, reviewReason: null,
      proctorEscalations: 0, baselineSnapshotPath: null,
    },
  }),
]);
console.log(`Reset session for ${s.candidateName}. Reopen /screen/${token} to start again.`);
await db.$disconnect();
