import { Button } from "./Button";
import { Dialog } from "./Dialog";

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  pending?: boolean;
  error?: string;
  onConfirm: () => void;
}

export function ConfirmDialog({
  open, onOpenChange, title, description, confirmLabel, pending, error, onConfirm,
}: ConfirmDialogProps) {
  return (
    <Dialog open={open} title={title} description={description} closeLabel="关闭对话框"
      onOpenChange={(next) => { if (!pending) onOpenChange(next); }}
    >
      {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
      <div className="flex justify-end gap-2">
        <Button autoFocus variant="ghost" disabled={pending} onClick={() => onOpenChange(false)}>取消</Button>
        <Button variant="destructive" disabled={pending} onClick={onConfirm}>
          {pending ? "处理中…" : confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
