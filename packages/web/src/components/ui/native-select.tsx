import { ChevronDown } from "lucide-react";
import * as React from "react";
import { cn } from "../../lib/utils";

export interface NativeSelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  wrapperClassName?: string;
}

/**
 * Accessible shadcn-styled native `<select>` wrapper.
 * Preserves full native keyboard navigation, mobile OS pickers, and standard
 * HTMLSelectElement semantics while providing consistent modern styling and
 * comfortable 40px touch targets.
 */
const NativeSelect = React.forwardRef<HTMLSelectElement, NativeSelectProps>(
  ({ className, wrapperClassName, children, ...props }, ref) => {
    return (
      <div className={cn("relative inline-flex items-center", wrapperClassName)}>
        <select
          ref={ref}
          className={cn(
            "h-10 w-full appearance-none rounded-lg border border-input bg-background/85 pl-3.5 pr-9 text-sm font-medium text-foreground shadow-sm transition-colors hover:border-slate-500/80 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50",
            className,
          )}
          {...props}
        >
          {children}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-2.5 h-4 w-4 text-muted-foreground"
          aria-hidden="true"
        />
      </div>
    );
  },
);
NativeSelect.displayName = "NativeSelect";

export { NativeSelect };
