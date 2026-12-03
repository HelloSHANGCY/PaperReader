import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { getDocument, type PDFDocumentLoadingTask, type PDFDocumentProxy } from "pdfjs-dist";
import { ScrollArea } from "@/components/ui/ScrollArea";
import { cn } from "@/lib/utils";
import { clampNormalized, computeScaleForZoomMode } from "./coordinates";
import { readPdfOutline } from "./outline";
import { PdfPageSurface } from "./PdfPageSurface";
import type { PdfLoadSource, PdfOutlineItem, PdfPageDimensions, PdfZoomMode } from "./types";
import { configurePdfWorker } from "./worker";

const PAGE_GUTTER = 16;
const PAGE_GAP = 16;
const OVERSCAN = 2;
const VIEWPORT_DELAY = 120;
const EMPTY_RANGE = { first: 0, last: -1 };

interface PageLayout extends PdfPageDimensions {
  top: number;
  scale: number;
}

interface ReadingPosition {
  pageIndex: number;
  offset: number;
}

interface LoadedPdf {
  document: PDFDocumentProxy;
  firstPageDimensions: PdfPageDimensions;
}

export interface PdfDocumentViewerProps {
  source: PdfLoadSource;
  zoom?: number;
  zoomMode?: PdfZoomMode;
  /** One-based page number. Changes to this prop or targetScroll request a jump. */
  targetPage?: number;
  /** Top-edge offset within targetPage in [0, 1], subject to the scroll extent. */
  targetScroll?: number;
  /** Change to repeat a jump even when the target page and offset are identical. */
  jumpToken?: number;
  highlightQuery?: string;
  onPageCountLoaded?: (pageCount: number) => void;
  onOutlineLoaded?: (outline: PdfOutlineItem[]) => void;
  onZoomChange?: (scale: number) => void;
  onViewportChange?: (pageNum: number, normalizedScroll: number) => void;
  /** Page dimensions are in CSS pixels. Overlay controls can opt into pointer events. */
  renderPageOverlay?: (pageNum: number, dimensions: PdfPageDimensions) => ReactNode;
  className?: string;
}

type LoadResult = {
  request: PdfLoadSource;
  value: LoadedPdf | { error: string };
};

export function PdfDocumentViewer({
  source,
  onPageCountLoaded,
  onOutlineLoaded,
  className,
  ...props
}: PdfDocumentViewerProps) {
  const [result, setResult] = useState<LoadResult | null>(null);
  const outlineCallback = useRef(onOutlineLoaded);
  const pageCountCallback = useRef(onPageCountLoaded);
  const bytes = "data" in source ? source.data : undefined;
  const url = "url" in source ? source.url : "";
  const headers = "httpHeaders" in source && source.httpHeaders
    ? JSON.stringify(Object.entries(source.httpHeaders).sort())
    : "";
  const request = useMemo<PdfLoadSource>(() => bytes
    ? { data: bytes }
    : { url, ...(headers && { httpHeaders: Object.fromEntries(JSON.parse(headers)) }) },
  [bytes, url, headers]);

  useLayoutEffect(() => {
    outlineCallback.current = onOutlineLoaded;
    pageCountCallback.current = onPageCountLoaded;
  }, [onOutlineLoaded, onPageCountLoaded]);

  useEffect(() => {
    let active = true;
    let task: PDFDocumentLoadingTask | undefined;
    let document: PDFDocumentProxy | undefined;

    async function load() {
      try {
        configurePdfWorker();
        // The worker transfers the copy, so callers can reuse bytes across mounts and tabs.
        task = getDocument("data" in request ? { data: new Uint8Array(request.data) } : request);
        document = await task.promise;
        if (!active) return;
        const page = await document.getPage(1);
        if (!active) return;
        const { width, height } = page.getViewport({ scale: 1 });
        setResult({
          request,
          value: { document, firstPageDimensions: { width, height } },
        });
        pageCountCallback.current?.(document.numPages);
      } catch (reason) {
        if (active) {
          const message = reason instanceof Error ? reason.message : "";
          setResult({ request, value: { error: message } });
        }
        return;
      }

      const outline = await readPdfOutline(document).catch(() => []);
      if (active) outlineCallback.current?.(outline);
    }

    void load();
    return () => {
      active = false;
      void (document?.destroy() ?? task?.destroy())?.catch(() => {});
    };
  }, [request]);

  const value = result?.request === request ? result.value : null;
  if (value && !("error" in value)) {
    return <LoadedPdfViewer {...props} {...value} className={className} />;
  }

  return (
    <div className={cn("grid h-full min-h-0 place-items-center bg-reader-background px-5", className)}>
      {value && "error" in value ? (
        <div role="alert" className="max-w-sm text-center">
          <p className="text-sm font-semibold">Could not open this PDF.</p>
          {value.error && <p className="mt-1 wrap-anywhere text-sm text-muted-foreground">{value.error}</p>}
        </div>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">Loading PDF…</p>
      )}
    </div>
  );
}

type LoadedPdfViewerProps = LoadedPdf & Omit<PdfDocumentViewerProps, "source" | "onOutlineLoaded" | "onPageCountLoaded">;

/** Find the last page whose top edge is at or before the given offset. */
function pageAtOffset(pages: readonly PageLayout[], offset: number): number {
  let low = 0;
  let high = pages.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (pages[middle].top <= offset) low = middle;
    else high = middle - 1;
  }
  return low;
}

function LoadedPdfViewer({
  document,
  firstPageDimensions,
  zoom = 1,
  zoomMode = "fit-width",
  targetPage,
  targetScroll,
  jumpToken,
  highlightQuery = "",
  onZoomChange,
  onViewportChange,
  renderPageOverlay,
  className,
}: LoadedPdfViewerProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<readonly PageLayout[]>([]);
  const positionRef = useRef<ReadingPosition>({ pageIndex: 0, offset: 0 });
  const viewportCallback = useRef(onViewportChange);
  const zoomCallback = useRef(onZoomChange);
  const jumpRef = useRef<{ page?: number; offset?: number; token?: number } | null>(null);
  const lastReport = useRef<ReadingPosition | null>(null);
  const reportTimer = useRef<number | undefined>(undefined);
  const [viewport, setViewport] = useState({ width: 0, height: 0, pixelRatio: 1 });
  const [range, setRange] = useState(EMPTY_RANGE);
  const [dimensions, setDimensions] = useState<ReadonlyMap<number, PdfPageDimensions>>(
    () => new Map([[1, firstPageDimensions]]),
  );

  const pages = useMemo(() => {
    const available = {
      width: viewport.width > 0 ? Math.max(1, viewport.width - 2 * PAGE_GUTTER) : 0,
      height: viewport.height > 0 ? Math.max(1, viewport.height - 2 * PAGE_GUTTER) : 0,
    };
    let top = PAGE_GUTTER;
    return Array.from({ length: document.numPages }, (_, index): PageLayout => {
      const natural = dimensions.get(index + 1) ?? firstPageDimensions;
      const scale = computeScaleForZoomMode(zoomMode, natural, available, zoom);
      const width = natural.width * scale;
      const height = natural.height * scale;
      const layout = { top, width, height, scale };
      top += height + PAGE_GAP;
      return layout;
    });
  }, [document.numPages, dimensions, firstPageDimensions, viewport.width, viewport.height, zoomMode, zoom]);

  const recordDimensions = useCallback((pageNum: number, measured: PdfPageDimensions) => {
    setDimensions((known) => {
      const previous = known.get(pageNum) ?? firstPageDimensions;
      if (previous.width === measured.width && previous.height === measured.height) return known;
      return new Map(known).set(pageNum, measured);
    });
  }, [firstPageDimensions]);

  useLayoutEffect(() => {
    viewportCallback.current = onViewportChange;
    zoomCallback.current = onZoomChange;
  }, [onViewportChange, onZoomChange]);

  const syncVisiblePages = useCallback(() => {
    const root = scrollRef.current;
    const layout = pagesRef.current;
    if (!root?.clientWidth || !root.clientHeight || !layout.length) {
      setRange(EMPTY_RANGE);
      return;
    }
    const top = root.scrollTop;
    const candidate = pageAtOffset(layout, top);
    const first = layout[candidate].top + layout[candidate].height <= top
      ? Math.min(candidate + 1, layout.length - 1)
      : candidate;
    const last = pageAtOffset(layout, top + root.clientHeight - 0.01);
    const nextFirst = Math.max(0, first - OVERSCAN);
    const nextLast = Math.min(layout.length - 1, last + OVERSCAN);
    setRange((previous) => previous.first === nextFirst && previous.last === nextLast
      ? previous
      : { first: nextFirst, last: nextLast });
  }, []);

  const reportPosition = useCallback(() => {
    const root = scrollRef.current;
    const layout = pagesRef.current;
    if (!root?.clientHeight || !layout.length) return;

    const offsetAtGutter = root.scrollTop + PAGE_GUTTER;
    const pageIndex = pageAtOffset(layout, offsetAtGutter + 0.5);
    const page = layout[pageIndex];
    zoomCallback.current?.(page.scale);
    positionRef.current = {
      pageIndex,
      offset: clampNormalized((offsetAtGutter - page.top) / page.height),
    };

    window.clearTimeout(reportTimer.current);
    reportTimer.current = window.setTimeout(() => {
      const position = positionRef.current;
      const last = lastReport.current;
      const callback = viewportCallback.current;
      if (!callback || (last?.pageIndex === position.pageIndex && last.offset === position.offset)) return;

      lastReport.current = position;
      callback(position.pageIndex + 1, position.offset);
    }, VIEWPORT_DELAY);
  }, []);

  useLayoutEffect(() => {
    const root = scrollRef.current;
    if (!root) return;

    let resolution: MediaQueryList | undefined;
    function measure() {
      if (!root) return;
      const width = root.clientWidth;
      const height = root.clientHeight;
      const pixelRatio = window.devicePixelRatio || 1;
      setViewport((previous) => (
        previous.width === width && previous.height === height && previous.pixelRatio === pixelRatio
          ? previous
          : { width, height, pixelRatio }
      ));
    }
    function watchResolution() {
      resolution?.removeEventListener("change", watchResolution);
      resolution = window.matchMedia?.(`(resolution: ${window.devicePixelRatio}dppx)`);
      resolution?.addEventListener("change", watchResolution);
      measure();
    }

    const resizes = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    resizes?.observe(root);
    window.addEventListener("resize", measure);
    watchResolution();

    return () => {
      resizes?.disconnect();
      resolution?.removeEventListener("change", watchResolution);
      window.removeEventListener("resize", measure);
      window.clearTimeout(reportTimer.current);
    };
  }, []);

  useLayoutEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const layoutChanged = pagesRef.current !== pages;
    pagesRef.current = pages;
    if (viewport.width <= 0 || viewport.height <= 0) {
      syncVisiblePages();
      return;
    }

    const priorJump = jumpRef.current;
    const jumpChanged = !priorJump || !Object.is(priorJump.page, targetPage) ||
      !Object.is(priorJump.offset, targetScroll) || !Object.is(priorJump.token, jumpToken);
    jumpRef.current = { page: targetPage, offset: targetScroll, token: jumpToken };
    if (jumpChanged && targetPage !== undefined && Number.isFinite(targetPage)) {
      positionRef.current = {
        pageIndex: Math.min(pages.length - 1, Math.max(0, Math.trunc(targetPage) - 1)),
        offset: clampNormalized(targetScroll ?? 0),
      };
    }

    if (layoutChanged || jumpChanged) {
      // Correct the scroll position when estimated sizes are replaced or fit zoom changes.
      const { pageIndex, offset } = positionRef.current;
      const page = pages[pageIndex];
      root.scrollTop = page.top - PAGE_GUTTER + page.height * offset;
    }
    syncVisiblePages();
    reportPosition();
  }, [pages, targetPage, targetScroll, jumpToken, viewport.width, viewport.height, syncVisiblePages, reportPosition]);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(syncVisiblePages, { root });
    for (const page of root.querySelectorAll("[data-pdf-page]")) observer.observe(page);
    return () => observer.disconnect();
  }, [syncVisiblePages]);

  return (
    <ScrollArea
      ref={scrollRef}
      aria-label="PDF document"
      className={cn("h-full bg-reader-background [overflow-anchor:none] [scrollbar-gutter:stable]", className)}
      onScroll={() => {
        if (typeof IntersectionObserver === "undefined") syncVisiblePages();
        reportPosition();
      }}
    >
      <div
        className="flex w-max min-w-full flex-col items-center"
        style={{
          gap: PAGE_GAP,
          padding: PAGE_GUTTER,
          paddingBottom: Math.max(
            PAGE_GUTTER,
            viewport.height - PAGE_GUTTER - (pages.at(-1)?.height ?? 0),
          ),
        }}
      >
        {pages.map((page, index) => (
          <div
            key={index}
            role="group"
            aria-label={`Page ${index + 1} of ${pages.length}`}
            data-pdf-page={index + 1}
            className="relative shrink-0 bg-paper shadow-sm ring-1 ring-border"
            style={{ width: page.width, height: page.height }}
          >
            {index >= range.first && index <= range.last && (
              <PdfPageSurface
                document={document}
                pageNum={index + 1}
                scale={page.scale}
                pixelRatio={viewport.pixelRatio}
                highlightQuery={highlightQuery}
                onDimensions={recordDimensions}
                renderPageOverlay={renderPageOverlay}
              />
            )}
          </div>
        ))}
      </div>
    </ScrollArea>
  );
}
