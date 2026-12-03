import { X } from "lucide-react";
import { type ReactNode, useId, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { Button } from "./Button";

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: ReactNode;
  description?: ReactNode;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  closeLabel?: string;
  className?: string;
  dialogClassName?: string;
  children: ReactNode;
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  "aria-label": label,
  "aria-labelledby": labelledBy,
  closeLabel = "Close dialog",
  className,
  dialogClassName,
  children,
}: DialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const backdropPressed = useRef(false);
  const titleId = useId();
  const descriptionId = useId();

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      if (dialog?.open) dialog.close();
    };
  }, []);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || open === dialog.open) return;
    backdropPressed.current = false;
    if (open) dialog.showModal();
    else dialog.close();
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      aria-labelledby={labelledBy ?? (title != null ? titleId : undefined)}
      aria-describedby={description != null ? descriptionId : undefined}
      className={cn(
        "m-auto max-h-[calc(100%-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-visible bg-transparent p-0 text-foreground backdrop:bg-scrim",
        dialogClassName,
      )}
      onCancel={(event) => {
        event.preventDefault();
        onOpenChange(false);
      }}
      onClose={(event) => {
        if (open && !event.currentTarget.open) onOpenChange(false);
      }}
      onPointerDown={(event) => {
        backdropPressed.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        if (backdropPressed.current && event.target === event.currentTarget) onOpenChange(false);
        backdropPressed.current = false;
      }}
    >
      <div
        className={cn(
          "relative max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl border border-border bg-surface-elevated p-5 pt-12 shadow-xl",
          title != null && "pt-5",
          className,
        )}
      >
        <Button
          aria-label={closeLabel}
          variant="ghost"
          size="icon"
          className="absolute top-2.5 right-2.5"
          onClick={() => onOpenChange(false)}
        >
          <X aria-hidden="true" />
        </Button>
        {title != null && <h2 id={titleId} className="pr-10 text-base font-semibold">{title}</h2>}
        {description != null && (
          <p id={descriptionId} className="mt-1 pr-10 text-sm text-muted-foreground">
            {description}
          </p>
        )}
        <div className={title != null || description != null ? "mt-4" : undefined}>
          {children}
        </div>
      </div>
    </dialog>
  );
}
