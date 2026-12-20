import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { getCurrentCompany } from "@/lib/admin";
import { PrMetadataSchema } from "@/lib/audit";
import { SeededMutationsSchema } from "@/lib/types";
import { availableLanguageIds, isLanguageId } from "@/lib/languages";
import { AssessmentForm } from "@/components/admin/AssessmentForm";
import type { BuilderMode, ModuleDraft } from "@/components/admin/ModuleBuilder";

export const dynamic = "force-dynamic";

export default async function EditAssessmentPage({ params }: { params: Promise<{ assessmentId: string }> }) {
  const { assessmentId } = await params;
  const company = await getCurrentCompany();
  const a = await db.assessment.findFirst({
    where: { id: assessmentId, orgId: company.id },
    include: { modules: { orderBy: { orderIndex: "asc" } }, _count: { select: { sessions: true } } },
  });
  if (!a) notFound();

  const modules: ModuleDraft[] = a.modules.map((m) => {
    const pr = PrMetadataSchema.safeParse(m.prMetadata);
    return {
      mode: m.mode as BuilderMode,
      title: m.title,
      description: m.description ?? "",
      language: isLanguageId(m.language) ? m.language : "python",
      authoring: "manual" as const,
      aiSummary: "",
      aiChecks: [],
      timeLimitSec: m.timeLimitSec,
      maxTurns: m.maxTurns,
      timeoutMs: m.timeoutMs,
      memoryLimitMb: m.memoryLimitMb,
      problemMarkdown: m.problemMarkdown,
      starterCode: m.starterCode,
      testSuiteCode: m.testSuiteCode,
      publicTestSuiteCode: m.publicTestSuiteCode,
      solutionReference: m.solutionReference ?? "",
      seededMutations: SeededMutationsSchema.catch([]).parse(m.seededMutations),
      proposedCode: pr.success ? pr.data.proposedCode : "",
      isActuallyProductionReady: pr.success ? pr.data.isActuallyProductionReady : false,
      flawCategory: (pr.success && pr.data.flawCategory) || "",
      flawExplanation: (pr.success && pr.data.flawExplanation) || "",
      allowPatchStage: pr.success ? pr.data.allowPatchStage : true,
    };
  });

  return (
    <AssessmentForm
      assessmentId={a.id}
      locked={a._count.sessions > 0}
      availableLanguages={availableLanguageIds(!!process.env.E2B_TEMPLATE)}
      initial={{
        title: a.title,
        description: a.description ?? "",
        totalMinutes: a.totalTimeLimitMinutes,
        proctoringEnabled: a.proctoringEnabled,
        introMessage: a.introMessage ?? "",
        modules,
      }}
    />
  );
}
