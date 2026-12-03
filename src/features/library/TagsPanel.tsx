import { Plus, X } from "lucide-react";
import { useState } from "react";
import { Button, Dialog, Input } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { errorMessage, useCreateTag, useDeleteTag } from "@/hooks/useLibraryQueries";
import type { TagItem } from "@/lib/ipc";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/stores/workspaceStore";

const colors = [
  ["靛蓝", "#6676cb"], ["远山蓝", "#4985ba"], ["青绿", "#3a9988"],
  ["苔绿", "#758e48"], ["赭金", "#ad7837"], ["玫瑰", "#bd637a"], ["灰紫", "#906cae"],
] as const;

export function TagsPanel({ tags }: { tags: TagItem[] }) {
  const filter = useWorkspaceStore((state) => state.navFilter);
  const setFilter = useWorkspaceStore((state) => state.setNavFilter);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<TagItem | null>(null);
  const remove = useDeleteTag();

  return (
    <section aria-label="标签">
      <div className="mb-1 flex items-center justify-between px-2">
        <h2 className="text-xs font-semibold text-muted-foreground">标签</h2>
        <Button variant="ghost" size="icon" className="size-6 text-muted-foreground" title="新建标签"
          aria-label="新建标签" onClick={() => setCreating(true)}
        >
          <Plus aria-hidden="true" />
        </Button>
      </div>
      {tags.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">暂无标签</p>}
      <ul className="space-y-0.5">
        {tags.map((tag) => {
          const active = filter.kind === "tag" && filter.tagId === tag.id;
          return (
            <li key={tag.id} className={cn("group flex h-8 items-center rounded-md pl-2 hover:bg-muted",
              active && "bg-accent/10 text-accent hover:bg-accent/15")}>
              <button type="button" aria-current={active ? "true" : undefined}
                className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 text-left text-sm"
                onClick={() => setFilter({ kind: "tag", tagId: tag.id })}
              >
                <span aria-hidden="true" className="size-2 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
                <span className="min-w-0 flex-1 truncate" title={tag.name}>{tag.name}</span>
                <span className="text-xs tabular-nums text-muted-foreground">{tag.paperCount}</span>
              </button>
              <Button variant="ghost" size="icon"
                className="mx-0.5 size-6 text-current opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                aria-label={`删除标签 ${tag.name}`} onClick={() => { remove.reset(); setDeleting(tag); }}
              >
                <X aria-hidden="true" className="size-3!"/>
              </Button>
            </li>
          );
        })}
      </ul>
      {creating && <NewTagDialog onClose={() => setCreating(false)} />}
      {deleting && (
        <ConfirmDialog open onOpenChange={() => setDeleting(null)} title={`删除标签「${deleting.name}」？`}
          description="该标签会从所有文献上移除。" confirmLabel="删除标签"
          pending={remove.isPending} error={remove.isError ? errorMessage(remove.error) : undefined}
          onConfirm={() => remove.mutate(deleting.id, { onSuccess: () => setDeleting(null) })}
        />
      )}
    </section>
  );
}

function NewTagDialog({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(colors[0][1]);
  const create = useCreateTag();

  return (
    <Dialog open onOpenChange={() => { if (!create.isPending) onClose(); }} title="新建标签" closeLabel="关闭对话框">
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() && !create.isPending) create.mutate({ name: name.trim(), color }, { onSuccess: onClose });
      }}>
        <label className="block space-y-1.5 text-sm">
          <span>标签名称</span>
          <Input autoFocus required value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <fieldset className="space-y-2">
          <legend className="text-sm">颜色</legend>
          <div className="flex flex-wrap gap-2">
            {colors.map(([label, value]) => (
              <label key={value} className="relative block size-8 cursor-pointer">
                <input type="radio" name="tag-color" aria-label={label} checked={color === value}
                  onChange={() => setColor(value)} className="peer sr-only" />
                <span title={label} className="absolute inset-1 rounded-full peer-checked:ring-2 peer-checked:ring-accent
                  peer-checked:ring-offset-2 peer-checked:ring-offset-surface-elevated peer-focus-visible:outline-2
                  peer-focus-visible:outline-offset-4 peer-focus-visible:outline-ring"
                  style={{ backgroundColor: value }} />
              </label>
            ))}
          </div>
        </fieldset>
        {create.isError && <p role="alert" className="text-sm text-destructive">{errorMessage(create.error)}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={create.isPending}>取消</Button>
          <Button type="submit" disabled={!name.trim() || create.isPending}>创建</Button>
        </div>
      </form>
    </Dialog>
  );
}
