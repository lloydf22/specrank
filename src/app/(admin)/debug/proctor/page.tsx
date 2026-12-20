import { notFound } from "next/navigation";
import { isDebugUser } from "@/lib/admin";
import { ProctorDebugScreen } from "@/components/admin/ProctorDebugScreen";

export const dynamic = "force-dynamic";

export default async function ProctorDebugPage() {
  if (!(await isDebugUser())) notFound();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Proctor debug</h1>
        <p className="text-sm text-muted-foreground">
          Live view of the phone detector and head-pose math used in real exams. Uses your camera only; nothing is recorded, stored or sent to an AI reviewer.
        </p>
      </div>
      <ProctorDebugScreen />
    </div>
  );
}
