import type { ComponentPropsWithRef } from "react";
import { cn } from "@/lib/utils";
import { fieldClassName } from "./fieldStyles";

export type TextareaProps = ComponentPropsWithRef<"textarea">;

export function Textarea({ className, ...props }: TextareaProps) {
  return (
    <textarea
      className={cn(fieldClassName, "min-h-20 resize-y py-2", className)}
      {...props}
    />
  );
}
