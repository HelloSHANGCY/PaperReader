import { ChevronRight, Folder, FolderOpen, FolderPlus, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button, Dialog, Input } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { errorMessage, useAssignPaperToFolders, useCreateFolder, useDeleteFolder, useRenameFolder } from "@/hooks/useLibraryQueries";
import type { FolderNode_Serialize } from "@/lib/ipc";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { PAPER_DRAG_TYPE, readDraggedPaperIds } from "./libraryView";

type FolderAction =
  | { kind: "create"; parent: FolderNode_Serialize | null }
  | { kind: "menu" | "rename" | "delete"; folder: FolderNode_Serialize };

export function FolderTree({ folders }: { folders: FolderNode_Serialize[] }) {
  const filter = useWorkspaceStore((state) => state.navFilter);
  const setFilter = useWorkspaceStore((state) => state.setNavFilter);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
  const [action, setAction] = useState<FolderAction | null>(null);
  const [dropId, setDropId] = useState<string | null>(null);
  const assign = useAssignPaperToFolders();

  function toggleFolder(id: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function renderFolders(nodes: FolderNode_Serialize[], depth = 0) {
    return (
      <ul className="space-y-0.5">
        {nodes.map((folder) => {
          const active = filter.kind === "folder" && filter.folderId === folder.id;
          const expanded = !collapsed.has(folder.id);
          const Icon = expanded && folder.children.length > 0 ? FolderOpen : Folder;
          return (
            <li key={folder.id}>
              <div
                data-paper-drop-folder={folder.id}
                className={cn(
                  "group flex h-8 min-w-0 items-center rounded-md hover:bg-muted",
                  "data-[paper-drop-active=true]:bg-accent/15 data-[paper-drop-active=true]:ring-1 data-[paper-drop-active=true]:ring-accent data-[paper-drop-active=true]:ring-inset",
                  active && "bg-accent/10 text-accent hover:bg-accent/15",
                  dropId === folder.id && "bg-accent/15 ring-1 ring-inset ring-accent",
                )}
                style={{ paddingInlineStart: 4 + Math.min(depth, 6) * 12 }}
                onDragOver={(event) => {
                  if (!event.dataTransfer.types.includes(PAPER_DRAG_TYPE)) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "copy";
                  setDropId(folder.id);
                }}
                onDragLeave={(event) => {
                  if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
                  setDropId((current) => current === folder.id ? null : current);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setDropId(null);
                  const paperIds = readDraggedPaperIds(event.dataTransfer);
                  if (paperIds.length) assign.mutate({ paperIds, folderIds: [folder.id] });
                }}
              >
                {folder.children.length > 0 ? (
                  <Button variant="ghost" size="icon" className="size-5 text-current"
                    aria-label={`${expanded ? "折叠" : "展开"}${folder.name}`}
                    aria-expanded={expanded} onClick={() => toggleFolder(folder.id)}
                  >
                    <ChevronRight aria-hidden="true" className={cn("size-3! motion-safe:transition-transform", expanded && "rotate-90")} />
                  </Button>
                ) : <span className="w-5 shrink-0" />}
                <button type="button" className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 text-left text-sm"
                  aria-current={active ? "true" : undefined}
                  onClick={() => setFilter({ kind: "folder", folderId: folder.id })}
                >
                  <Icon aria-hidden="true" className="size-3.5 shrink-0 opacity-80" />
                  <span className="min-w-0 flex-1 truncate" title={folder.name}>{folder.name}</span>
                  <span className="text-xs tabular-nums text-muted-foreground">{folder.paperCount}</span>
                </button>
                <Button variant="ghost" size="icon"
                  className="mx-0.5 size-6 text-current opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  aria-label={`${folder.name}的文件夹操作`}
                  onClick={() => setAction({ kind: "menu", folder })}
                >
                  <MoreHorizontal aria-hidden="true" />
                </Button>
              </div>
              {expanded && folder.children.length > 0 && renderFolders(folder.children, depth + 1)}
            </li>
          );
        })}
      </ul>
    );
  }

  return (
    <section aria-label="文件夹">
      <div className="mb-1 flex items-center justify-between px-2">
        <h2 className="text-xs font-semibold text-muted-foreground">文件夹</h2>
        <Button variant="ghost" size="icon" className="size-6 text-muted-foreground"
          title="新建文件夹" aria-label="新建文件夹" onClick={() => setAction({ kind: "create", parent: null })}
        >
          <Plus aria-hidden="true" />
        </Button>
      </div>
      {folders.length > 0 ? renderFolders(folders) : <p className="px-2 py-1 text-xs text-muted-foreground">暂无文件夹</p>}
      {action && <FolderDialog key={action.kind} action={action} setAction={setAction} />}
    </section>
  );
}

function FolderDialog({
  action, setAction,
}: { action: FolderAction; setAction: (action: FolderAction | null) => void }) {
  const create = useCreateFolder();
  const rename = useRenameFolder();
  const remove = useDeleteFolder();
  const [name, setName] = useState(action.kind === "rename" ? action.folder.name : "");
  const close = () => setAction(null);

  if (action.kind === "delete") {
    return <ConfirmDialog open onOpenChange={close} title={`删除「${action.folder.name}」？`}
      description="子文件夹也会被删除，文献仍保留在文献库中。" confirmLabel="删除文件夹"
      pending={remove.isPending}
      error={remove.isError ? errorMessage(remove.error) : undefined}
      onConfirm={() => remove.mutate(action.folder.id, { onSuccess: close })}
    />;
  }

  if (action.kind === "menu") {
    const { folder } = action;
    return (
      <Dialog open onOpenChange={close} title={folder.name} closeLabel="关闭文件夹操作">
        <div className="flex flex-col items-stretch gap-1">
          <Button variant="ghost" className="justify-start" onClick={() => setAction({ kind: "create", parent: folder })}>
            <FolderPlus aria-hidden="true" />新建子文件夹
          </Button>
          <Button variant="ghost" className="justify-start" onClick={() => setAction({ kind: "rename", folder })}>
            <Pencil aria-hidden="true" />重命名
          </Button>
          <Button variant="ghost" className="justify-start text-destructive" onClick={() => setAction({ kind: "delete", folder })}>
            <Trash2 aria-hidden="true" />删除文件夹
          </Button>
        </div>
      </Dialog>
    );
  }

  const isCreate = action.kind === "create";
  const mutation = isCreate ? create : rename;
  return (
    <Dialog open onOpenChange={() => { if (!mutation.isPending) close(); }}
      title={isCreate ? (action.parent ? "新建子文件夹" : "新建文件夹") : "重命名文件夹"}
      closeLabel="关闭对话框"
    >
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        const value = name.trim();
        if (!value || mutation.isPending) return;
        if (action.kind === "create") create.mutate({ name: value, parentId: action.parent?.id ?? null }, { onSuccess: close });
        if (action.kind === "rename") rename.mutate({ name: value, folderId: action.folder.id }, { onSuccess: close });
      }}>
        <label className="block space-y-1.5 text-sm">
          <span>文件夹名称</span>
          <Input autoFocus value={name} onChange={(event) => setName(event.target.value)} required />
        </label>
        {mutation.isError && <p role="alert" className="text-sm text-destructive">{errorMessage(mutation.error)}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={close} disabled={mutation.isPending}>取消</Button>
          <Button type="submit" disabled={!name.trim() || mutation.isPending}>{isCreate ? "创建" : "保存"}</Button>
        </div>
      </form>
    </Dialog>
  );
}
