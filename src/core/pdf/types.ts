/** A rectangle in top-left-origin page coordinates, normalized to [0, 1]. */
export interface NormalizedRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PdfOutlineItem {
  title: string;
  pageNum: number | null;
  children: PdfOutlineItem[];
}

export type PdfZoomMode = "custom" | "fit-width" | "fit-page";

export type PdfLoadSource =
  | { url: string; httpHeaders?: Record<string, string> }
  | { data: Uint8Array };

export interface PdfPageDimensions {
  width: number;
  height: number;
}
