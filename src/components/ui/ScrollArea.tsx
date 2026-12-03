import type { ComponentPropsWithRef } from "react";
import { cn } from "@/lib/utils";

export type ScrollAreaProps = ComponentPropsWithRef<"div">;

export function ScrollArea({ className, tabIndex = 0, role, ...props }: ScrollAreaProps) {
  const labelled = props["aria-label"] || props["aria-labelledby"];

  return (
    <div
      role={role ?? (labelled ? "region" : undefined)}
      tabIndex={tabIndex}
      className={cn("min-h-0 min-w-0 overflow-auto overscroll-contain focus-visible:outline-offset-[-2px]", className)}
      {...props}
    />
  );
}
