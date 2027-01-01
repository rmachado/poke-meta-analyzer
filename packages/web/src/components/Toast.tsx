import { X } from "lucide-react";
import type { ToastMessage } from "../state";

const TONE_CLASSES: Record<ToastMessage["tone"], string> = {
  success: "border-emerald-500/40 bg-emerald-950/90 text-emerald-100",
  info: "border-sky-500/40 bg-sky-950/90 text-sky-100",
  warning: "border-amber-500/40 bg-amber-950/90 text-amber-100",
  error: "border-rose-500/40 bg-rose-950/90 text-rose-100",
};

export default function Toast({
  toast,
  onDismiss,
}: {
  toast: ToastMessage | null;
  onDismiss: () => void;
}) {
  if (!toast) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-5 right-5 z-50 flex items-center gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xl backdrop-blur ${TONE_CLASSES[toast.tone]}`}
    >
      <span>{toast.message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="rounded p-0.5 opacity-75 hover:opacity-100"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
