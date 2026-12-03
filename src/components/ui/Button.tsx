import type { ComponentPropsWithRef } from "react";
import { cn } from "@/lib/utils";

const variants = {
  default: "bg-accent text-accent-foreground enabled:hover:bg-accent-hover enabled:active:bg-accent-hover",
  secondary: "bg-muted text-foreground enabled:hover:bg-border/70 enabled:active:bg-border",
  ghost: "text-foreground enabled:hover:bg-muted enabled:active:bg-border/70",
  outline: "border border-input bg-surface text-foreground enabled:hover:bg-muted enabled:active:bg-border/70",
  destructive: "bg-destructive text-destructive-foreground enabled:hover:bg-destructive-hover enabled:active:bg-destructive-hover",
};

const sizes = {
  sm: "h-7 px-2.5 text-xs",
  md: "h-9 px-3.5 text-sm",
  icon: "size-9",
};

export type ButtonProps = ComponentPropsWithRef<"button"> & {
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
};

export function Button({
  variant = "default",
  size = "md",
  type = "button",
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap",
        "motion-safe:transition-colors disabled:cursor-default disabled:opacity-55",
        "[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  );
}
