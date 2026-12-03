import type { PDFDocumentProxy } from "pdfjs-dist";
import type { PdfOutlineItem } from "./types";

interface OutlineNode {
  title: string;
  dest: string | unknown[] | null;
  items: OutlineNode[];
}

export async function readPdfOutline(document: PDFDocumentProxy): Promise<PdfOutlineItem[]> {
  async function resolvePage(destination: OutlineNode["dest"]): Promise<number | null> {
    try {
      const explicit = typeof destination === "string"
        ? await document.getDestination(destination)
        : destination;
      const ref: unknown = explicit?.[0];
      let pageIndex: number;
      if (typeof ref === "number") {
        pageIndex = ref;
      } else if (
        ref && typeof ref === "object" &&
        "num" in ref && typeof ref.num === "number" &&
        "gen" in ref && typeof ref.gen === "number"
      ) {
        pageIndex = await document.getPageIndex({ num: ref.num, gen: ref.gen });
      } else {
        return null;
      }
      return Number.isInteger(pageIndex) && pageIndex >= 0 && pageIndex < document.numPages
        ? pageIndex + 1
        : null;
    } catch {
      return null;
    }
  }

  async function readItem(node: OutlineNode): Promise<PdfOutlineItem> {
    const [pageNum, children] = await Promise.all([
      resolvePage(node.dest),
      Promise.all(node.items.map(readItem)),
    ]);
    return { title: node.title, pageNum, children };
  }

  const outline: OutlineNode[] = (await document.getOutline()) ?? [];
  return Promise.all(outline.map(readItem));
}
