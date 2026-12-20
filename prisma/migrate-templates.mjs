// One-off, idempotent: converts legacy InterviewTemplates into single-module Assessments and
// re-points their positions and sessions. Safe to re-run. Usage: npm run db:migrate-templates
import fs from "fs";
import { PrismaClient } from "@prisma/client";

if (fs.existsSync(".env")) {
  for (const l of fs.readFileSync(".env", "utf8").split("\n")) {
    const m = l.match(/^([A-Z_]+)="([^"]*)"/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}
const db = new PrismaClient();

const templates = await db.interviewTemplate.findMany();
for (const t of templates) {
  const id = `asm_${t.id}`;
  await db.assessment.upsert({
    where: { id },
    update: {},
    create: {
      id,
      orgId: t.companyId,
      title: t.title,
      totalTimeLimitMinutes: t.timeLimitMinutes,
      modules: {
        create: {
          orderIndex: 0,
          title: t.title,
          mode: "STEERING_ONLY",
          timeLimitSec: t.timeLimitMinutes * 60,
          allowCodeEdit: false,
          allowModelChat: true,
          maxTurns: t.maxTurns,
          language: t.language,
          problemMarkdown: t.scenarioMarkdown,
          starterCode: t.starterCode,
          testSuiteCode: t.unitTestSuite,
          seededMutations: t.seededMutations,
          canaryToken: t.canaryToken,
          orchestratorModel: t.orchestratorModel,
          coderModel: t.coderModel,
          tokenCeiling: t.tokenCeiling,
        },
      },
    },
  });
  const p = await db.position.updateMany({ where: { templateId: t.id, assessmentId: null }, data: { assessmentId: id } });
  const s = await db.interviewSession.updateMany({ where: { templateId: t.id, assessmentId: null }, data: { assessmentId: id } });
  console.log(`template "${t.title}" -> ${id} (positions: ${p.count}, sessions: ${s.count})`);
}
// In-flight sessions keep their running module clock.
await db.interviewSession.updateMany({ where: { status: "IN_PROGRESS", moduleStartedAt: null, startedAt: { not: null } }, data: { moduleStartedAt: new Date() } });
console.log(`Migrated ${templates.length} template(s).`);
await db.$disconnect();
