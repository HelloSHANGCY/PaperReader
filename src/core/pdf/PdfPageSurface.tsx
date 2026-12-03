import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { TextLayer, type PDFDocumentProxy, type PDFPageProxy, type RenderTask } from "pdfjs-dist";
import { highlightTextLayer } from "./textHighlights";
import type { PdfPageDimensions } from "./types";

const MAX_CANVAS_PIXELS = 16_777_216;
const MAX_CANVAS_SIDE = 8192;

interface PdfPageSurfaceProps {
  document: PDFDocumentProxy;
  pageNum: number;
  scale: number;
  pixelRatio: number;
  highlightQuery: string;
  onDimensions: (pageNum: number, dimensions: PdfPageDimensions) => void;
  renderPageOverlay?: (pageNum: number, dimensions: PdfPageDimensions) => ReactNode;
}

export function PdfPageSurface({
  document,
  pageNum,
  scale,
  pixelRatio,
  highlightQuery,
  onDimensions,
  renderPageOverlay,
}: PdfPageSurfaceProps) {
  const [page, setPage] = useState<PDFPageProxy | null>(null);
  const [pageError, setPageError] = useState(false);
  const [renderError, setRenderError] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textContainerRef = useRef<HTMLDivElement>(null);
  const renderedText = useRef<TextLayer | null>(null);
  const query = useRef("");

  useLayoutEffect(() => {
    query.current = highlightQuery;
    if (renderedText.current) highlightTextLayer(renderedText.current, highlightQuery);
  }, [highlightQuery]);

  useEffect(() => {
    let active = true;
    void document.getPage(pageNum).then((loadedPage) => {
      if (!active) return;
      const { width, height } = loadedPage.getViewport({ scale: 1 });
      onDimensions(pageNum, { width, height });
      setPage(loadedPage);
    }).catch(() => {
      if (active) setPageError(true);
    });

    return () => {
      active = false;
    };
  }, [document, pageNum, onDimensions]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const textContainer = textContainerRef.current;
    if (!page || !canvas || !textContainer) return;

    const viewport = page.getViewport({ scale });
    const { width, height } = viewport;
    const outputScale = Math.min(
      pixelRatio,
      MAX_CANVAS_SIDE / Math.max(width, height),
      Math.sqrt(MAX_CANVAS_PIXELS / (width * height)),
    );
    const pixelWidth = Math.max(1, Math.floor(width * outputScale));
    const pixelHeight = Math.max(1, Math.floor(height * outputScale));
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    setRenderError(false);

    let active = true;
    let canvasTask: RenderTask | undefined;
    let textTask: TextLayer | undefined;

    try {
      canvasTask = page.render({
        canvas,
        viewport,
        transform: [pixelWidth / width, 0, 0, pixelHeight / height, 0, 0],
      });
      void canvasTask.promise.then(() => {
        canvasTask = undefined;
        if (active) canvas.style.visibility = "visible";
      }, () => {
        canvasTask = undefined;
        if (active) setRenderError(true);
      });
    } catch {
      setRenderError(true);
    }

    try {
      textContainer.style.setProperty("--total-scale-factor", String(viewport.scale * viewport.userUnit));
      const layer = new TextLayer({
        textContentSource: page.streamTextContent({ includeMarkedContent: true }),
        container: textContainer,
        viewport,
      });
      textTask = layer;
      void layer.render().then(() => {
        textTask = undefined;
        if (!active) return;
        renderedText.current = layer;
        highlightTextLayer(layer, query.current);
      }).catch(() => {
        textTask = undefined;
        if (active) textContainer.replaceChildren();
      });
    } catch {
      textContainer.replaceChildren();
    }

    return () => {
      active = false;
      canvasTask?.cancel();
      textTask?.cancel();
      renderedText.current = null;
      textContainer.replaceChildren();
      canvas.style.visibility = "hidden";
      canvas.width = 0;
      canvas.height = 0;
    };
  }, [page, scale, pixelRatio]);

  useEffect(() => () => {
    page?.cleanup();
  }, [page]);

  const dimensions = page?.getViewport({ scale });

  return (
    <>
      <canvas
        ref={canvasRef}
        width={0}
        height={0}
        aria-hidden="true"
        className="absolute inset-0 size-full"
        style={{ visibility: "hidden" }}
      />
      <div ref={textContainerRef} className="pdf-text-layer" />
      {dimensions && renderPageOverlay && (
        <div className="pointer-events-none absolute inset-0">
          {renderPageOverlay(pageNum, { width: dimensions.width, height: dimensions.height })}
        </div>
      )}
      {(pageError || renderError) && (
        <p role="status" className="absolute inset-x-0 top-0 bg-surface px-3 py-2 text-center text-sm text-foreground">
          Could not render page {pageNum}.
        </p>
      )}
    </>
  );
}
