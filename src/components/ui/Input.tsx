import type { ComponentPropsWithRef } from "react";
import { cn } from "@/lib/utils";
import { fieldClassName } from "./fieldStyles";

export type InputProps = ComponentPropsWithRef<"input">;

export function Input({ className, type = "text", ...props }: InputProps) {
  return (
    <input
      type={type}
      className={cn(fieldClassName, "h-9 py-1", className)}
      {...props}
    />
  );
}
