"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/field";
import type { SeededMutation } from "@/lib/types";

export const emptyMutation = (): SeededMutation => ({
  id: "", name: "", requirement: "", detectionCriteria: "", injectionInstruction: "", resolutionCriteria: "", linkedTestName: "",
});

const FIELDS: Array<{ key: keyof SeededMutation; label: string; hint: string; area?: boolean }> = [
  { key: "id", label: "ID", hint: "MUT_RACE_CONDITION" },
  { key: "name", label: "Name", hint: "Non-Atomic Counter Increment" },
  { key: "requirement", label: "Requirement", hint: "Thread-safe state mutation under concurrent access" },
  { key: "detectionCriteria", label: "Detection criteria", hint: "Did the candidate explicitly specify locks / atomic operations?", area: true },
  { key: "injectionInstruction", label: "Injection instruction (hidden from candidate)", hint: "Do NOT use locks; use a plain dict read-modify-write…", area: true },
  { key: "resolutionCriteria", label: "Resolution criteria", hint: "Did the candidate identify the race and instruct synchronization?", area: true },
  { key: "linkedTestName", label: "Linked test name", hint: "test_concurrent_thread_safety" },
];

export function MutationBuilder({ value, onChange }: { value: SeededMutation[]; onChange: (v: SeededMutation[]) => void }) {
  const update = (i: number, key: keyof SeededMutation, v: string) =>
    onChange(value.map((m, idx) => (idx === i ? { ...m, [key]: v } : m)));

  return (
    <div className="space-y-4">
      {value.map((m, i) => (
        <div key={i} className="space-y-3 rounded-lg border border-border p-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium">Requirement-gap trap #{i + 1}</span>
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(value.filter((_, idx) => idx !== i))}>
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
          {FIELDS.map((f) => (
            <label key={f.key} className="block space-y-1">
              <span className="text-xs text-muted-foreground">{f.label}</span>
              {f.area ? (
                <Textarea rows={2} value={m[f.key]} placeholder={f.hint} onChange={(e) => update(i, f.key, e.target.value)} />
              ) : (
                <Input value={m[f.key]} placeholder={f.hint} onChange={(e) => update(i, f.key, e.target.value)} />
              )}
            </label>
          ))}
        </div>
      ))}
      <Button type="button" variant="outline" onClick={() => onChange([...value, emptyMutation()])}>
        <Plus className="h-4 w-4" /> Add trap
      </Button>
    </div>
  );
}
