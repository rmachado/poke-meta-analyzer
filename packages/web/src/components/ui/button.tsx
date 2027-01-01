import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "../../lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 active:scale-[0.98]",
        success:
          "border border-emerald-500/45 bg-emerald-600 text-white shadow-sm hover:bg-emerald-500 active:scale-[0.98]",
        "success-soft":
          "border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25 hover:border-emerald-400/60",
        "primary-soft":
          "border border-sky-500/40 bg-sky-500/15 text-sky-100 hover:bg-sky-500/25 hover:border-sky-400/60",
        destructive:
          "bg-destructive text-destructive-foreground shadow-sm hover:bg-destructive/90",
        "destructive-soft":
          "border border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25 hover:border-rose-400/60",
        warning:
          "border border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25",
        outline:
          "border border-border bg-background/60 text-foreground hover:bg-accent hover:text-accent-foreground hover:border-slate-500/80",
        secondary:
          "bg-secondary text-secondary-foreground border border-border/70 hover:bg-secondary/80",
        ghost:
          "text-muted-foreground hover:bg-accent hover:text-foreground",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-4 py-2 text-sm",
        sm: "h-9 px-3.5 py-1.5 text-[13px]",
        xs: "h-8 px-2.5 py-1 text-xs",
        lg: "h-11 px-6 py-2.5 text-sm font-semibold",
        icon: "h-10 w-10 p-0",
        "icon-sm": "h-9 w-9 p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = "Button";

export { Button, buttonVariants };
