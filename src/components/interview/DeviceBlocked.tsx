import { Monitor } from "lucide-react";
import { DEVICE_MESSAGE, type DeviceProblem } from "@/lib/device";

/** Full-page notice for a phone, tablet or unsupported browser. Nothing is started or counted while this shows. */
export function DeviceBlocked({ problems }: { problems: DeviceProblem[] }) {
  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <div className="max-w-md space-y-4 rounded-lg border border-border bg-card p-6 text-center">
        <Monitor className="mx-auto h-8 w-8 text-primary" />
        <h1 className="text-lg font-semibold">Please use a computer</h1>
        <ul className="space-y-2 text-sm text-muted-foreground">
          {problems.map((p) => <li key={p}>{DEVICE_MESSAGE[p]}</li>)}
        </ul>
        <p className="text-xs text-muted-foreground">Your timer has not started and no attempt has been used. Open this same link on a computer when you are ready.</p>
      </div>
    </main>
  );
}
