import { CornerDownLeft, FileSearch, Search } from "lucide-react";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Badge, Button, Dialog, EmptyState, Input, ScrollArea } from "@/components/ui";
import { errorMessage, useSearchLibrary } from "@/hooks/useLibraryQueries";
import { formatAuthors } from "@/lib/format";
import type { SearchHit_Serialize, SearchScope } from "@/lib/ipc";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { HighlightedSnippet } from "./snippet";

const scopes: ReadonlyArray<readonly [SearchScope, string]> = [
  ["all", "全部"], ["metadata", "仅元数据"], ["fulltext", "仅正文"],
];

export function SearchDialog({ initialQuery = "", onClose }: { initialQuery?: string; onClose: () => void }) {
  const filter = useWorkspaceStore((state) => state.navFilter);
  const openPaper = useWorkspaceStore((state) => state.openPaperTab);
  const [query, setQuery] = useState(initialQuery);
  const [debounced, setDebounced] = useState("");
  const [scope, setScope] = useState<SearchScope>("all");
  const [restricted, setRestricted] = useState(false);
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const applicable = filter.kind === "folder" || filter.kind === "tag";
  const settled = query.trim() === debounced;
  const search = useSearchLibrary({
    query: debounced,
    scope,
    folderId: restricted && filter.kind === "folder" ? filter.folderId : undefined,
    tagId: restricted && filter.kind === "tag" ? filter.tagId : undefined,
  }, settled);
  const hits = settled ? search.data?.hits ?? [] : [];
  const active = Math.min(index, hits.length - 1);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 180);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: "nearest" });
  }, [active, search.data]);

  function openHit(hit: SearchHit_Serialize) {
    openPaper(hit.paperId, hit.paperTitle, {
      page: hit.hitType === "page" ? hit.pageNum : 1,
      scroll: 0,
      highlightQuery: debounced,
    });
    onClose();
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!hits.length) return;
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      setIndex((active + delta + hits.length) % hits.length);
      inputRef.current?.focus({ preventScroll: true });
    }
    if (event.key === "Enter" && event.target === inputRef.current && hits[active]) {
      event.preventDefault();
      openHit(hits[active]);
    }
  }

  return (
    <Dialog open onOpenChange={onClose} title="搜索文献" closeLabel="关闭搜索" dialogClassName="max-w-[44rem]"
      className="p-0 pt-4 [&>h2]:px-5">
      <div onKeyDown={navigate}>
        <div className="space-y-3 border-b border-border px-5 pb-3">
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground" />
            <Input ref={inputRef} autoFocus type="search" role="combobox" aria-label="搜索文献"
              aria-autocomplete="list" aria-expanded={hits.length > 0}
              aria-controls={hits.length > 0 ? listId : undefined}
              aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
              className="border-border bg-background pl-9" placeholder="搜索标题、作者或 PDF 正文…"
              value={query} onChange={(event) => { setQuery(event.target.value); setIndex(0); }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div role="group" aria-label="搜索范围" className="flex gap-0.5 rounded-md border border-border bg-background p-0.5">
              {scopes.map(([value, label]) => (
                <Button key={value} variant="ghost" size="sm" className={cn("h-6 text-muted-foreground", value === scope && "bg-accent/12 text-accent")}
                  aria-pressed={value === scope} onClick={() => { setScope(value); setIndex(0); }}>
                  {label}
                </Button>
              ))}
            </div>
            {applicable && (
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground">
                <input type="checkbox" className="accent-accent" checked={restricted}
                  onChange={(event) => { setRestricted(event.target.checked); setIndex(0); }} />
                {filter.kind === "folder" ? "限定当前目录" : "限定当前标签"}
              </label>
            )}
          </div>
        </div>
        {hits.length > 0 ? (
          <>
            <ScrollArea aria-label="搜索结果" tabIndex={-1} className="max-h-[min(48vh,26rem)] p-2">
              <ul id={listId} role="listbox" aria-label="命中的文献或页面" className="space-y-1">
                {hits.map((hit, position) => (
                  <li key={`${hit.paperId}-${hit.hitType}-${hit.pageNum}`} role="presentation">
                    <button type="button" role="option" tabIndex={-1}
                      id={`${listId}-${position}`} aria-selected={position === active}
                      ref={position === active ? activeRef : undefined}
                      className={cn("block w-full cursor-pointer rounded-md border border-transparent px-3 py-2.5 text-left hover:bg-muted/60",
                        position === active && "border-accent/30 bg-accent/8 hover:bg-accent/12",
                      )}
                      onClick={() => openHit(hit)}
                    >
                      <span className="flex items-start justify-between gap-2">
                        <span className="min-w-0 text-sm font-semibold">{hit.paperTitle}</span>
                        <Badge className="shrink-0">{hit.hitType === "page" ? `第 ${hit.pageNum} 页` : "元数据"}</Badge>
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                        {[formatAuthors(hit.authors.map(({ name }) => name)), hit.year].filter(Boolean).join(" · ")}
                      </span>
                      <span className="mt-1.5 block wrap-anywhere text-xs leading-relaxed text-muted-foreground">
                        <HighlightedSnippet snippet={hit.snippet} />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </ScrollArea>
            <div className="flex items-center justify-between gap-2 border-t border-border px-5 py-2.5 text-xs text-muted-foreground">
              <span role="status">{hits.length} 条结果</span>
              <span className="flex items-center gap-2"><kbd>↑ ↓</kbd> 选择 <CornerDownLeft aria-hidden="true" className="size-3" /> 打开</span>
            </div>
          </>
        ) : !query.trim() ? (
          <EmptyState icon={<FileSearch />} title="输入关键词开始搜索" />
        ) : !settled || search.isPending || search.isFetching ? (
          <EmptyState role="status" title="正在搜索…" />
        ) : search.isError ? (
          <EmptyState title="搜索失败" description={errorMessage(search.error)}
            action={<Button variant="outline" size="sm" onClick={() => void search.refetch()}>重试</Button>} />
        ) : (
          <EmptyState role="status" icon={<FileSearch />} title="没有匹配的结果" />
        )}
      </div>
    </Dialog>
  );
}
