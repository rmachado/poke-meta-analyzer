import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from "lucide-react";
import { cn } from "../lib/utils";
import type { ToastMessage } from "../state";
import { Button } from "./ui";

const TONE_CLASSES: Record<ToastMessage["tone"], string> = {
  success: "border-emerald-500/45 bg-emerald-950/92 text-emerald-100",
  info: "border-sky-500/45 bg-sky-950/92 text-sky-100",
  warning: "border-amber-500/45 bg-amber-950/92 text-amber-100",
  error: "border-rose-500/45 bg-rose-950/92 text-rose-100",
};

const TONE_ICONS = {
  success: CheckCircle2,
  info: Info,
  warning: TriangleAlert,
  error: AlertCircle,
};

export default function Toast({
  toast,
  onDismiss,
}: {
  toast: ToastMessage | null;
  onDismiss: () => void;
}) {
  if (!toast) return null;
  const Icon = TONE_ICONS[toast.tone];

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "fixed bottom-5 right-5 z-50 flex max-w-md items-center gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-2xl backdrop-blur-xl animate-in fade-in-0 slide-in-from-bottom-2",
        TONE_CLASSES[toast.tone],
      )}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className="flex-1">{toast.message}</span>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="h-8 w-8 text-current opacity-80 hover:bg-white/10 hover:text-current hover:opacity-100"
      >
        <X className="h-4 w-4" />
      </Button>
    </div>
  );
}
