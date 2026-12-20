import { AssessmentForm } from "@/components/admin/AssessmentForm";
import { availableLanguageIds } from "@/lib/languages";

export const dynamic = "force-dynamic";

export default function NewAssessmentPage() {
  return <AssessmentForm availableLanguages={availableLanguageIds(!!process.env.E2B_TEMPLATE)} />;
}
