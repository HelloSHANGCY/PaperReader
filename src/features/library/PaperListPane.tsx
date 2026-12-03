import {
  ArrowDown, ArrowUp, FileText, FolderOpen, PanelRight, Plus, Search, Star, Trash2, Upload,
} from "lucide-react";
import { useEffect, useState, type ComponentPropsWithoutRef } from "react";
import { Badge, Button, EmptyState, Input, ScrollArea } from "@/components/ui";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { fieldClassName } from "@/components/ui/fieldStyles";
import {
  errorMessage, useAssignPaperToFolders, useDeletePapers, useExportBibtex, useFolders, usePapers,
  useRestorePapers, useTags, useUpdatePaperMetadata,
} from "@/hooks/useLibraryQueries";
import { formatAuthors } from "@/lib/format";
import { isTauriRuntime, type PaperSortBy, type PaperSummary_Serialize, type TagItem } from "@/lib/ipc";
import { fulltextStatusLabels, readStatusLabels } from "@/lib/paperPresentation";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { collectionQuery, collectionTitle, PAPER_DRAG_TYPE } from "./libraryView";
import { usePaperPointerDrag } from "./usePaperPointerDrag";

const sorts = [
  ["addedAt", "添加时间"], ["year", "年份"], ["title", "标题"], ["updatedAt", "更新时间"],
] as const satisfies ReadonlyArray<readonly [PaperSortBy, string]>;

interface PaperListPaneProps {
  onImport: () => void;
  onSearch: (query?: string) => void;
}

export function PaperListPane({ onImport, onSearch }: PaperListPaneProps) {
  const filter = useWorkspaceStore((state) => state.navFilter);
  const sortBy = useWorkspaceStore((state) => state.sortBy);
  const sortOrder = useWorkspaceStore((state) => state.sortOrder);
  const setSortBy = useWorkspaceStore((state) => state.setSortBy);
  const setSortOrder = useWorkspaceStore((state) => state.setSortOrder);
  const inspectorOpen = useWorkspaceStore((state) => state.inspectorOpen);
  const toggleInspector = useWorkspaceStore((state) => state.toggleInspector);
  const selected = useWorkspaceStore((state) => state.selectedPaperIds);
  const clearSelection = useWorkspaceStore((state) => state.clearSelection);
  const [quickFilter, setQuickFilter] = useState("");
  const { data: folders } = useFolders();
  const { data: tags } = useTags();
  const { mutate: assign } = useAssignPaperToFolders();
  const pointerDrag = usePaperPointerDrag((paperIds, folderId) => assign({ paperIds, folderIds: [folderId] }));
  const papers = usePapers({ ...collectionQuery(filter), sortBy, sortOrder });
  const title = collectionTitle(filter, folders ?? [], tags ?? []);
  const needle = quickFilter.trim().toLocaleLowerCase();
  const trash = filter.kind === "trash";
  const tagMap = new Map(tags?.map((tag) => [tag.id, tag]));
  const visible = (papers.data?.items ?? []).filter((paper) =>
    !needle || [paper.title, ...paper.authors.map(({ name }) => name), paper.venue, paper.year,
      paper.originalFilename, paper.doi, paper.arxivId, ...paper.tagIds.map((id) => tagMap.get(id)?.name)]
      .some((value) => value != null && String(value).toLocaleLowerCase().includes(needle)),
  );

  useEffect(() => {
    if (!papers.data) return;
    const available = new Set(papers.data.items.map(({ id }) => id));
    const workspace = useWorkspaceStore.getState();
    workspace.removeFromSelection(workspace.selectedPaperIds.filter((id) => !available.has(id)));
  }, [papers.data]);

  const ImportIcon = isTauriRuntime() ? Upload : Plus;
  const DirectionIcon = sortOrder === "asc" ? ArrowUp : ArrowDown;
  const importLabel = isTauriRuntime() ? "导入 PDF" : "导入演示 PDF";

  return (
    <section aria-labelledby="collection-title" className="flex h-full min-h-0 min-w-0 flex-col bg-background">
      <header className="shrink-0 border-b border-border bg-surface px-4 pt-4 pb-3 xl:px-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <h1 id="collection-title" title={title} className="truncate text-xl font-semibold tracking-tight">{title}</h1>
            {papers.data && <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
              {needle ? `${visible.length} / ${papers.data.total}` : papers.data.total} 篇
            </span>}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button variant="ghost" size="sm" title={importLabel} className="text-accent" onClick={onImport}>
              <ImportIcon aria-hidden="true" />{importLabel}
            </Button>
            <Button variant="ghost" size="icon" className={cn("size-8 text-muted-foreground", inspectorOpen && "bg-muted text-foreground")}
              title={inspectorOpen ? "隐藏文献详情" : "显示文献详情"} aria-label="切换文献详情"
              aria-pressed={inspectorOpen} onClick={toggleInspector}
            >
              <PanelRight aria-hidden="true" />
            </Button>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <form className="relative min-w-0 flex-1" onSubmit={(event) => {
            event.preventDefault();
            onSearch(quickFilter.trim());
          }}>
            <Search aria-hidden="true" className="pointer-events-none absolute top-2 left-2.5 size-3.5 text-muted-foreground" />
            <Input type="search" value={quickFilter} aria-label="筛选当前列表" placeholder="筛选当前列表…"
              className="h-8 border-border bg-background pl-8 text-xs"
              onChange={(event) => { setQuickFilter(event.target.value); clearSelection(); }}
            />
          </form>
          <div className="flex shrink-0 items-center gap-0.5">
            <select aria-label="排序字段" value={sortBy}
              className={cn(fieldClassName, "h-8 w-auto cursor-pointer border-border bg-background py-0 pl-2 text-xs")}
              onChange={(event) => {
                const value = sorts.find(([key]) => key === event.target.value)?.[0];
                if (value) setSortBy(value);
              }}
            >
              {sorts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <Button variant="ghost" size="icon" className="size-8 text-muted-foreground"
              aria-label={`排序方向：${sortOrder === "asc" ? "升序" : "降序"}`}
              title={sortOrder === "asc" ? "改为降序" : "改为升序"}
              onClick={() => setSortOrder(sortOrder === "asc" ? "desc" : "asc")}
            >
              <DirectionIcon aria-hidden="true" />
            </Button>
          </div>
        </div>
      </header>
      {(selected.length > 1 || (trash && selected.length > 0)) && <BulkActions paperIds={selected} trash={trash} />}
      <ScrollArea aria-label="文献列表" tabIndex={-1} className="flex-1">
        {papers.isPending ? <EmptyState role="status" title="正在加载文献…" />
          : papers.isError ? <EmptyState title="无法加载文献" description={errorMessage(papers.error)}
            action={<Button variant="outline" size="sm" onClick={() => void papers.refetch()}>重试</Button>} />
          : visible.length > 0 ? (
            <ul className="divide-y divide-border">
              {visible.map((paper) => (
                <PaperRow key={paper.id} paper={paper} trash={trash} tags={tagMap}
                  selected={selected.includes(paper.id)} selectedIds={selected}
                  pointerHandlers={trash ? undefined : pointerDrag?.(selected.includes(paper.id) ? selected : [paper.id])} />
              ))}
            </ul>
          ) : (
            <EmptyState
              className="mt-6"
              icon={trash ? <Trash2 /> : filter.kind === "folder" ? <FolderOpen /> : <FileText />}
              title={needle ? "没有匹配的文献" : trash ? "回收站为空" : filter.kind === "all" ? "文献库为空" : "此分类暂无文献"}
              description={needle ? "可修改筛选词，或搜索整个文献库。" : filter.kind === "all" ? "导入 PDF 开始整理你的文献。" : undefined}
              action={needle
                ? <Button variant="outline" size="sm" onClick={() => onSearch(quickFilter.trim())}>搜索全文</Button>
                : filter.kind === "all" || filter.kind === "folder"
                  ? <Button size="sm" onClick={onImport}><ImportIcon aria-hidden="true" />{importLabel}</Button>
                  : undefined}
            />
          )}
      </ScrollArea>
    </section>
  );
}

function PaperRow({ paper, trash, tags, selected, selectedIds, pointerHandlers }: {
  paper: PaperSummary_Serialize;
  trash: boolean;
  tags: ReadonlyMap<string, TagItem>;
  selected: boolean;
  selectedIds: string[];
  pointerHandlers?: ComponentPropsWithoutRef<"button">;
}) {
  const select = useWorkspaceStore((state) => state.selectPaper);
  const open = useWorkspaceStore((state) => state.openPaperTab);
  const update = useUpdatePaperMetadata(paper.id);
  const read = () => {
    if (!trash) open(paper.id, paper.title);
  };
  const authors = formatAuthors(paper.authors.map(({ name }) => name));
  const publication = [paper.venue, paper.year].filter((value) => value != null).join(" · ");
  const status = readStatusLabels[paper.readStatus];

  return (
    <li className={cn(
      "group relative flex min-w-0 border-l-2 border-l-transparent bg-surface-elevated motion-safe:transition-colors hover:bg-muted/50",
      selected && "border-l-accent bg-accent/8 hover:bg-accent/10",
    )}
    draggable={!trash && !pointerHandlers}
    onDragStart={(event) => {
      if (trash) return;
      event.dataTransfer.effectAllowed = "copy";
      event.dataTransfer.setData(PAPER_DRAG_TYPE, JSON.stringify(selected ? selectedIds : [paper.id]));
    }}
    >
      <div className="flex w-10 shrink-0 items-start justify-center pt-3.5 xl:w-12">
        <Button variant="ghost" size="icon" className={cn("size-7 text-muted-foreground", paper.starred && "text-accent")}
          aria-label={`${paper.starred ? "取消星标" : "添加星标"} ${paper.title}`}
          aria-pressed={paper.starred} disabled={trash || update.isPending}
          onClick={() => update.mutate({ starred: !paper.starred })}
        >
          <Star aria-hidden="true" className={paper.starred ? "fill-current" : undefined} />
        </Button>
      </div>
      <button {...pointerHandlers} type="button"
        className={cn("min-w-0 flex-1 cursor-pointer py-3.5 pr-4 text-left focus-visible:outline-offset-[-3px] xl:pr-6",
          pointerHandlers && "select-none")}
        aria-label={paper.title}
        aria-pressed={selected}
        onClick={(event) => select(paper.id, event.metaKey || event.ctrlKey)}
        onDoubleClick={(event) => { if (!event.metaKey && !event.ctrlKey) read(); }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            select(paper.id);
            read();
          }
        }}
      >
        <span className="flex items-start justify-between gap-2.5">
          <span className="line-clamp-2 text-[15px] leading-snug font-semibold tracking-[-0.012em]" title={paper.title}>
            {paper.title}
          </span>
          <span className="mt-0.5 flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
            <span aria-hidden="true" className={cn(
              "size-1.5 rounded-full",
              paper.readStatus === "unread" ? "border border-current" : paper.readStatus === "reading" ? "bg-accent" : "bg-current",
            )} />
            {status}
          </span>
        </span>
        {(authors || publication) && (
          <span className="mt-1 block space-y-0.5 text-xs leading-5 text-muted-foreground">
            {authors && <span className="block truncate" title={authors}>{authors}</span>}
            {publication && <span className="block truncate" title={publication}>{publication}</span>}
          </span>
        )}
        <span className="mt-2 flex flex-wrap items-center gap-1.5">
          {paper.tagIds.map((id) => {
            const tag = tags.get(id);
            return tag && <Badge key={id} color={tag.color}>{tag.name}</Badge>;
          })}
          <span className={cn("rounded border border-border px-1.5 text-[11px] leading-5",
            paper.fulltextStatus === "failed" ? "text-destructive" : "text-muted-foreground",
          )}>{fulltextStatusLabels[paper.fulltextStatus]}</span>
          {paper.doi && <PaperLabel>DOI</PaperLabel>}
          {paper.arxivId && <PaperLabel>arXiv</PaperLabel>}
          {paper.pageCount > 0 && <PaperLabel>{paper.pageCount} 页</PaperLabel>}
        </span>
      </button>
    </li>
  );
}

function PaperLabel({ children }: { children: React.ReactNode }) {
  return <span className="px-1 text-[11px] leading-5 tabular-nums text-muted-foreground">{children}</span>;
}

function BulkActions({ paperIds, trash }: { paperIds: string[]; trash: boolean }) {
  const restore = useRestorePapers();
  const remove = useDeletePapers();
  const copy = useExportBibtex();
  const [confirmIds, setConfirmIds] = useState<string[] | null>(null);
  const busy = restore.isPending || remove.isPending;

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border bg-accent/7 px-4 py-2 xl:px-6">
      <span className="mr-auto text-xs font-semibold text-accent">{paperIds.length} 篇已选</span>
      <Button variant="ghost" size="sm" disabled={copy.isPending || busy} onClick={() => copy.mutate(paperIds)}>复制 BibTeX</Button>
      {trash ? (
        <>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => restore.mutate(paperIds)}>恢复</Button>
          <Button variant="ghost" size="sm" className="text-destructive" disabled={busy}
            onClick={() => { remove.reset(); setConfirmIds(paperIds); }}>永久删除</Button>
        </>
      ) : (
        <Button variant="ghost" size="sm" className="text-destructive" disabled={busy}
          onClick={() => remove.mutate({ paperIds })}>移入回收站</Button>
      )}
      {confirmIds && (
        <ConfirmDialog open onOpenChange={() => setConfirmIds(null)} title={`永久删除 ${confirmIds.length} 篇文献？`}
          description="文献记录及对应的托管文件将被删除，此操作无法撤销。"
          confirmLabel="永久删除" pending={remove.isPending}
          error={remove.isError ? errorMessage(remove.error) : undefined}
          onConfirm={() => remove.mutate({ paperIds: confirmIds, permanent: true }, { onSuccess: () => setConfirmIds(null) })}
        />
      )}
    </div>
  );
}
