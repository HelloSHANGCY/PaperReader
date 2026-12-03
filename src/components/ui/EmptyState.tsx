import type { ComponentPropsWithRef, ReactNode } from "react";
import { cn } from "@/lib/utils";

export type EmptyStateProps = Omit<ComponentPropsWithRef<"div">, "title"> & {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  action?: ReactNode;
};

export function EmptyState({
  title,
  description,
  icon,
  action,
  className,
  children,
  ...props
}: EmptyStateProps) {
  return (
    <div
      className={cn("mx-auto flex max-w-sm flex-col items-center px-5 py-10 text-center", className)}
      {...props}
    >
      {icon != null && (
        <div
          aria-hidden="true"
          className="mb-3 grid size-10 place-items-center rounded-lg border border-border bg-muted text-muted-foreground [&_svg]:size-5"
        >
          {icon}
        </div>
      )}
      <p className="text-sm font-semibold">{title}</p>
      {description != null && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      {(action != null || children != null) && <div className="mt-4">{action}{children}</div>}
    </div>
  );
}
