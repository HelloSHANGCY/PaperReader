import {
  ClipboardCopy, ExternalLink, ListTree, Minus, PanelRight, Plus, Search, StickyNote,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, EmptyState, Input, ScrollArea, Separator } from "@/components/ui";
import { fieldClassName } from "@/components/ui/fieldStyles";
import { clampNormalized, PdfDocumentViewer, type PdfLoadSource, type PdfOutlineItem, type PdfZoomMode } from "@/core/pdf";
import {
  errorMessage, notifyError, useExportBibtex, usePaperDetail, useUpdateReadingProgress, type ReadingProgress,
} from "@/hooks/useLibraryQueries";
import { formatAuthors } from "@/lib/format";
import { getPaperPdfSource, openExternalUrl, type PaperDetail_Serialize, type ReadStatus } from "@/lib/ipc";
import { arxivUrl, doiUrl, readStatusLabels } from "@/lib/paperPresentation";
import { cn } from "@/lib/utils";
import { useWorkspaceStore, type ReaderTab } from "@/stores/workspaceStore";
import { OutlineSidebar } from "./OutlineSidebar";

const SAVE_DELAY = 350;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;

export default function ReaderWorkspace({ tab }: { tab: ReaderTab }) {
  const { paperId } = tab;
  const detail = usePaperDetail(paperId);
  const canRead = detail.data?.deletedAt === null;
  const source = useMemo(() => {
    if (!canRead) return null;
    try {
      return { pdf: getPaperPdfSource(paperId) };
    } catch (error) {
      return { error: errorMessage(error) };
    }
  }, [canRead, paperId]);
  const updateTitle = useWorkspaceStore((state) => state.updateTabTitle);
  const title = detail.data?.title;
  useEffect(() => {
    if (title) updateTitle(paperId, title);
  }, [paperId, title, updateTitle]);

  if (detail.data && source && "pdf" in source && source.pdf) {
    return <ReaderDocument tab={tab} paper={detail.data} source={source.pdf} />;
  }
  if (detail.isError || source?.error || detail.data?.deletedAt != null) {
    const message = source?.error ?? (detail.isError ? errorMessage(detail.error) : "文献已移入回收站。");
    return <EmptyState title="无法打开文献" description={message}
      action={detail.isError && <Button variant="outline" size="sm" onClick={() => void detail.refetch()}>重试</Button>} />;
  }
  return <EmptyState role="status" title="正在加载文献…" />;
}

function ReaderDocument({ tab, paper, source }: { tab: ReaderTab; paper: PaperDetail_Serialize; source: PdfLoadSource }) {
  const { mutate: updateProgress, isPending: saving } = useUpdateReadingProgress(paper.id);
  const [outline, setOutline] = useState<PdfOutlineItem[]>([]);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [loadedPageCount, setLoadedPageCount] = useState<number | null>(null);
  const [currentPage, setCurrentPage] = useState(tab.targetPage ?? paper.lastReadPage);
  const [pageDraft, setPageDraft] = useState<string | null>(null);
  const [highlight, setHighlight] = useState(tab.highlightQuery ?? "");
  const [zoom, setZoom] = useState({ mode: "fit-width" as PdfZoomMode, custom: 1 });
  const [visibleScale, setVisibleScale] = useState(1);
  const [jump, setJump] = useState(() => ({
    page: tab.targetPage ?? paper.lastReadPage,
    scroll: tab.targetScroll ?? paper.lastReadScroll ?? 0,
    token: 0,
  }));
  const observedTabJump = useRef(tab.jumpToken);
  const latestPosition = useRef<ReadingProgress>({ page: paper.lastReadPage, scroll: paper.lastReadScroll ?? 0 });
  const pendingPosition = useRef<ReadingProgress | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const pageCount = loadedPageCount ?? paper.pageCount;

  const jumpTo = useCallback((page: number, scroll = 0) => {
    const target = Math.max(1, pageCount > 0 ? Math.min(page, pageCount) : page);
    setPageDraft(null);
    setCurrentPage(target);
    setJump((request) => ({ page: target, scroll: clampNormalized(scroll), token: request.token + 1 }));
  }, [pageCount]);

  useLayoutEffect(() => {
    if (observedTabJump.current === tab.jumpToken) return;
    observedTabJump.current = tab.jumpToken;
    setHighlight(tab.highlightQuery ?? "");
    if (tab.targetPage !== undefined || tab.targetScroll !== undefined) {
      jumpTo(tab.targetPage ?? paper.lastReadPage, tab.targetScroll ?? paper.lastReadScroll ?? 0);
    }
  }, [tab.jumpToken, tab.targetPage, tab.targetScroll, tab.highlightQuery, paper.lastReadPage, paper.lastReadScroll, jumpTo]);

  const flushProgress = useCallback(() => {
    window.clearTimeout(timer.current);
    const pending = pendingPosition.current;
    pendingPosition.current = null;
    if (pending) updateProgress(pending);
  }, [updateProgress]);

  useEffect(() => () => flushProgress(), [flushProgress]);

  const viewportChanged = useCallback((page: number, scroll: number) => {
    const previous = latestPosition.current;
    const position = { page, scroll: clampNormalized(scroll) };
    latestPosition.current = position;
    setCurrentPage(page);
    if (previous.page === page && Math.abs(previous.scroll - position.scroll) < 0.0001
      && !(page > 1 && paper.readStatus === "unread")) return;
    pendingPosition.current = position;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flushProgress, SAVE_DELAY);
  }, [flushProgress, paper.readStatus]);

  function updateStatus(readStatus: ReadStatus) {
    if (readStatus === paper.readStatus) return;
    window.clearTimeout(timer.current);
    pendingPosition.current = null;
    updateProgress({ ...latestPosition.current, readStatus });
  }

  function changeZoom(direction: number) {
    const next = Math.round((visibleScale + direction * 0.15) * 100) / 100;
    setZoom({ mode: "custom", custom: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next)) });
  }

  return (
    <section aria-label="PDF 阅读工作区" className="flex h-full min-h-0 min-w-0 flex-col">
      <header className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-border bg-surface px-3 py-1.5">
        <div className="flex items-center gap-1.5">
          <Button variant="ghost" size="icon" className={cn("size-8 text-muted-foreground", outlineOpen && "bg-muted text-foreground")}
            aria-label="切换目录" title="切换目录" aria-pressed={outlineOpen} onClick={() => setOutlineOpen(!outlineOpen)}>
            <ListTree aria-hidden="true" />
          </Button>
          <Separator orientation="vertical" className="my-1" />
          <form className="ml-1 flex items-center gap-1.5 text-xs tabular-nums text-muted-foreground" onSubmit={(event) => {
            event.preventDefault();
            const page = Number(pageDraft ?? currentPage);
            if (Number.isInteger(page) && page > 0) jumpTo(page);
          }}>
            <Input aria-label="跳转页码" inputMode="numeric" pattern="[0-9]+"
              className="h-7 w-12 border-border bg-background px-1 text-center text-xs"
              value={pageDraft ?? currentPage} onChange={(event) => setPageDraft(event.target.value)}
              onFocus={(event) => event.currentTarget.select()} onBlur={() => setPageDraft(null)}
            />
            <span className="min-w-7 whitespace-nowrap">/ {pageCount || "—"}</span>
          </form>
          <Separator orientation="vertical" className="my-1" />
          <div role="group" aria-label="缩放" className="flex items-center gap-0.5">
            <Button variant="ghost" size="icon" className="size-7" aria-label="缩小" title="缩小"
              disabled={visibleScale <= MIN_ZOOM} onClick={() => changeZoom(-1)}><Minus aria-hidden="true" /></Button>
            <span className="w-11 text-center text-xs tabular-nums">{Math.round(visibleScale * 100)}%</span>
            <Button variant="ghost" size="icon" className="size-7" aria-label="放大" title="放大"
              disabled={visibleScale >= MAX_ZOOM} onClick={() => changeZoom(1)}><Plus aria-hidden="true" /></Button>
            <Button variant="ghost" size="sm" aria-pressed={zoom.mode === "fit-width"}
              className={cn("px-2", zoom.mode === "fit-width" && "bg-accent/10 text-accent")}
              onClick={() => setZoom({ ...zoom, mode: "fit-width" })}>适应宽度</Button>
            <Button variant="ghost" size="sm" aria-pressed={zoom.mode === "fit-page"}
              className={cn("px-2", zoom.mode === "fit-page" && "bg-accent/10 text-accent")}
              onClick={() => setZoom({ ...zoom, mode: "fit-page" })}>适应页面</Button>
          </div>
        </div>
        <div className="flex min-w-0 items-center gap-2">
          <div className="relative min-w-0">
            <Search aria-hidden="true" className="pointer-events-none absolute top-2 left-2 size-3.5 text-muted-foreground" />
            <Input type="search" aria-label="在文档内高亮" placeholder="在文档内查找…"
              className="h-8 w-36 border-border bg-background pl-7 text-xs xl:w-48"
              value={highlight} onChange={(event) => setHighlight(event.target.value)}
            />
          </div>
          <select aria-label="阅读状态" value={paper.readStatus} disabled={saving}
            className={cn(fieldClassName, "h-8 w-auto cursor-pointer border-border bg-background py-0 pl-2 text-xs")}
            onChange={(event) => {
              const value = event.target.value;
              if (value === "unread" || value === "reading" || value === "read") updateStatus(value);
            }}>
            {(Object.entries(readStatusLabels) as [ReadStatus, string][]).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          <Button variant="ghost" size="icon" className={cn("size-8 text-muted-foreground", infoOpen && "bg-muted text-foreground")}
            aria-label="切换文献信息" title="切换文献信息" aria-pressed={infoOpen} onClick={() => setInfoOpen(!infoOpen)}>
            <PanelRight aria-hidden="true" />
          </Button>
        </div>
      </header>
      <div className="flex min-h-0 min-w-0 flex-1">
        {outlineOpen && <OutlineSidebar items={outline} onJump={jumpTo} />}
        <div className="min-h-0 min-w-0 flex-1">
          <PdfDocumentViewer
            source={source}
            zoomMode={zoom.mode}
            zoom={zoom.custom}
            targetPage={jump.page}
            targetScroll={jump.scroll}
            jumpToken={jump.token}
            highlightQuery={highlight}
            onPageCountLoaded={setLoadedPageCount}
            onOutlineLoaded={setOutline}
            onZoomChange={setVisibleScale}
            onViewportChange={viewportChanged}
          />
        </div>
        {infoOpen && <ReaderInfo paper={paper} />}
      </div>
    </section>
  );
}

function ReaderInfo({ paper }: { paper: PaperDetail_Serialize }) {
  const copy = useExportBibtex();
  const publication = [paper.venue, paper.year].filter((value) => value != null).join(" · ");
  const authors = formatAuthors(paper.authors.map(({ name }) => name));
  const links = [
    { label: "DOI", url: paper.doi ? doiUrl(paper.doi) : null },
    { label: "arXiv", url: paper.arxivId ? arxivUrl(paper.arxivId) : null },
  ];

  return (
    <aside aria-label="文献信息" className="flex w-60 shrink-0 flex-col border-l border-border bg-surface xl:w-72">
      <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">文献信息</h2>
      <ScrollArea tabIndex={-1} className="flex-1 space-y-4 p-4">
        <div className="space-y-1.5">
          <h3 className="text-base leading-snug font-semibold wrap-anywhere">{paper.title}</h3>
          {authors && <p className="text-xs leading-relaxed text-muted-foreground">{authors}</p>}
          {publication && <p className="text-xs leading-relaxed text-muted-foreground">{publication}</p>}
          {paper.tags.length > 0 && <div className="flex flex-wrap gap-1.5 pt-1">
            {paper.tags.map((tag) => <Badge key={tag.id} color={tag.color}>{tag.name}</Badge>)}
          </div>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button variant="secondary" size="sm" disabled={copy.isPending} onClick={() => copy.mutate([paper.id])}>
            <ClipboardCopy aria-hidden="true" />复制 BibTeX
          </Button>
          {links.map(({ label, url }) => url && (
            <Button key={label} variant="ghost" size="sm" className="text-accent"
              onClick={() => void openExternalUrl(url).catch(notifyError)}>
              {label}<ExternalLink aria-hidden="true" />
            </Button>
          ))}
        </div>
        {paper.abstractText && (
          <div className="space-y-2 border-t border-border pt-3">
            <h3 className="text-sm font-semibold">摘要</h3>
            <p className="text-sm leading-relaxed wrap-anywhere text-muted-foreground">{paper.abstractText}</p>
          </div>
        )}
        <section className="space-y-2 rounded-lg border border-dashed border-border bg-background p-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold">
            <StickyNote aria-hidden="true" className="size-4 text-muted-foreground" />笔记
          </h3>
          <p className="text-xs leading-relaxed text-muted-foreground">批注 / Markdown 反链笔记 / AI 伴读将在下一阶段接入。</p>
        </section>
      </ScrollArea>
    </aside>
  );
}
