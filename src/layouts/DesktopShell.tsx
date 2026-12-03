import { CheckCircle2, CircleAlert, Info, UploadCloud, X } from "lucide-react";
import { useEffect, type ComponentProps, type ReactNode } from "react";
import { Button } from "@/components/ui";
import { truncateMiddle } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { TabBar } from "./TabBar";

interface DesktopShellProps {
  tabs: ComponentProps<typeof TabBar>;
  children: ReactNode;
  search?: ReactNode;
  dropActive: boolean;
}

export function DesktopShell({ tabs, children, search, dropActive }: DesktopShellProps) {
  const progress = useWorkspaceStore((state) => state.importProgress);
  const toasts = useWorkspaceStore((state) => state.toasts);
  const filename = progress?.currentFile.split(/[\\/]/).at(-1) ?? "";

  return (
    <div className="relative flex h-screen min-w-0 flex-col overflow-hidden bg-background text-foreground">
      <TabBar {...tabs} />
      {progress && (
        <div className="flex shrink-0 items-center gap-3 border-b border-border bg-accent/8 px-4 py-2 text-xs" role="status">
          <span className="shrink-0 font-semibold text-accent">正在导入 PDF</span>
          <progress aria-label="PDF 导入进度" max={Math.max(1, progress.total)} value={progress.completed}
            className="h-1.5 w-28 shrink-0 accent-accent" />
          <span className="shrink-0 tabular-nums text-muted-foreground">{progress.completed} / {progress.total}</span>
          <span title={progress.currentFile} className="min-w-0 truncate text-muted-foreground">{truncateMiddle(filename, 100)}</span>
        </div>
      )}
      <main className="min-h-0 min-w-0 flex-1">{children}</main>
      {dropActive && (
        <div className="pointer-events-none absolute inset-1 z-20 grid place-items-center rounded-lg border-2 border-dashed border-accent bg-scrim">
          <div role="status" className="flex items-center gap-3 rounded-xl border border-border bg-surface-elevated px-6 py-4 font-semibold shadow-lg">
            <UploadCloud aria-hidden="true" className="size-5 text-accent" />松开以导入 PDF
          </div>
        </div>
      )}
      {search}
      <div className="pointer-events-none absolute right-4 bottom-4 z-30 flex w-80 max-w-[calc(100%-2rem)] flex-col gap-2"
        aria-label="通知">
        {toasts.map((toast) => <Toast key={toast.id} {...toast} />)}
      </div>
    </div>
  );
}

export function LibraryLayout({ sidebar, list, inspector }: { sidebar: ReactNode; list: ReactNode; inspector?: ReactNode }) {
  return (
    <div className="flex h-full min-h-0 min-w-0">
      <div className="w-[clamp(10rem,17.35vw,14.75rem)] shrink-0 border-r border-border">{sidebar}</div>
      <div className="min-w-0 flex-1">{list}</div>
      {inspector && <div className="w-[clamp(15rem,25.75vw,22rem)] shrink-0 border-l border-border">{inspector}</div>}
    </div>
  );
}

type WorkspaceToast = ReturnType<typeof useWorkspaceStore.getState>["toasts"][number];

function Toast({ id, message, tone }: WorkspaceToast) {
  const dismiss = useWorkspaceStore((state) => state.dismissToast);
  const Icon = tone === "error" ? CircleAlert : tone === "success" ? CheckCircle2 : Info;

  useEffect(() => {
    const timeout = window.setTimeout(() => dismiss(id), tone === "error" ? 8000 : 4500);
    return () => window.clearTimeout(timeout);
  }, [dismiss, id, tone]);

  return (
    <div className="pointer-events-auto flex items-start gap-2.5 rounded-lg border border-border bg-surface-elevated px-3 py-2.5 shadow-md"
      role={tone === "error" ? "alert" : "status"}>
      <Icon aria-hidden="true" className={cn("mt-0.5 size-4 shrink-0", tone === "error" ? "text-destructive" : "text-accent")} />
      <p className="min-w-0 flex-1 text-sm wrap-anywhere whitespace-pre-line">{message}</p>
      <Button variant="ghost" size="icon" className="-mt-0.5 -mr-0.5 size-6 text-muted-foreground"
        aria-label="关闭通知" onClick={() => dismiss(id)}>
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}
