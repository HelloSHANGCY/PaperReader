import { LibraryBig } from "lucide-react";
import { ScrollArea } from "@/components/ui";
import { useFolders, useLibraryRoot, useLibraryStats, useTags } from "@/hooks/useLibraryQueries";
import { formatFileSize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { FolderTree } from "./FolderTree";
import { collectionKeys, collections } from "./libraryView";
import { TagsPanel } from "./TagsPanel";

export function LibrarySidebar() {
  const statsQuery = useLibraryStats();
  const stats = statsQuery.data;
  const folders = useFolders();
  const tags = useTags();
  const { data: root } = useLibraryRoot();
  const filter = useWorkspaceStore((state) => state.navFilter);
  const setFilter = useWorkspaceStore((state) => state.setNavFilter);

  return (
    <aside aria-label="文献库导航" className="flex h-full min-h-0 flex-col bg-surface">
      <div className="flex shrink-0 items-center gap-3 px-4 pt-5 pb-4">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent/12 text-accent">
          <LibraryBig aria-hidden="true" className="size-4.5" />
        </span>
        <span className="text-[15px] font-semibold tracking-tight">PaperReader</span>
      </div>
      <ScrollArea tabIndex={-1} className="flex-1 px-3 pb-4">
        <nav aria-label="智能分类" className="space-y-0.5">
          {collectionKeys.map((kind) => {
            const { label, icon: Icon, count } = collections[kind];
            const active = filter.kind === kind;
            return (
              <button key={kind} type="button" aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-8 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 text-left text-sm hover:bg-muted",
                  active && "bg-accent/10 font-semibold text-accent hover:bg-accent/15",
                )}
                onClick={() => { if (!active) setFilter({ kind }); }}
              >
                <Icon aria-hidden="true" className="size-4 shrink-0" />
                <span className="flex-1 truncate">{label}</span>
                {stats && <span className="rounded bg-muted/70 px-1.5 py-0.5 text-[11px] leading-none tabular-nums text-muted-foreground">{stats[count]}</span>}
              </button>
            );
          })}
        </nav>
        <div className="mt-4 space-y-4 border-t border-border pt-3">
          {folders.isError
            ? <p className="px-2 text-xs text-destructive">文件夹加载失败</p>
            : <FolderTree folders={folders.data ?? []} />}
          {tags.isError
            ? <p className="px-2 text-xs text-destructive">标签加载失败</p>
            : <TagsPanel tags={tags.data ?? []} />}
        </div>
      </ScrollArea>
      {stats && (
        <footer className="shrink-0 border-t border-border px-4 py-3 text-xs text-muted-foreground" title={root}>
          <div className="flex justify-between gap-2 tabular-nums">
            <span>{stats.totalPapers} 篇文献</span>
            <span>{stats.totalStorageBytes === null ? "—" : formatFileSize(stats.totalStorageBytes)}</span>
          </div>
          <div className="mt-1.5 flex items-center gap-1.5">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-accent/70" />
            <span>{stats.indexedPapers} 篇已索引</span>
          </div>
        </footer>
      )}
      {!stats && <div role="status" className="px-4 py-3 text-xs text-muted-foreground">
        {statsQuery.isPending ? "正在加载文献库…" : "文献库统计暂不可用"}
      </div>}
    </aside>
  );
}
