"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

/** In-page confirmation (a native confirm() is easy to click through, and is blocked or hidden in some full-screen setups). Cancel has focus by default. */
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  cancelLabel = "Keep working",
  onConfirm,
  onCancel,
}: {
  title: string;
  children: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="w-full max-w-md space-y-4 rounded-lg border border-border bg-card p-5 shadow-xl">
        <h2 className="text-base font-semibold">{title}</h2>
        <div className="space-y-2 text-sm text-muted-foreground">{children}</div>
        <div className="flex justify-end gap-2">
          <Button ref={cancelRef} variant="outline" onClick={onCancel}>{cancelLabel}</Button>
          <Button onClick={onConfirm}>{confirmLabel}</Button>
        </div>
      </div>
    </div>
  );
}
