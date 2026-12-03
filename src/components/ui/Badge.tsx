import type { ComponentPropsWithRef, CSSProperties } from "react";
import { cn } from "@/lib/utils";

export type BadgeProps = Omit<ComponentPropsWithRef<"span">, "color"> & {
  color?: string;
};

export function Badge({ children, className, color, style, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium leading-4",
        color
          ? "border-[color-mix(in_srgb,var(--tag-color)_35%,var(--border))] bg-[color-mix(in_srgb,var(--tag-color)_12%,var(--surface))] text-foreground"
          : "border-border bg-muted text-muted-foreground",
        className,
      )}
      style={color ? ({ ...style, "--tag-color": color } as CSSProperties) : style}
      {...props}
    >
      {color && <span className="size-1.5 shrink-0 rounded-full bg-(--tag-color)" aria-hidden="true" />}
      <span className="truncate">{children}</span>
    </span>
  );
}
