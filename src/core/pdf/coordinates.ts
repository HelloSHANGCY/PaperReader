import type { NormalizedRect, PdfPageDimensions, PdfZoomMode } from "./types";

interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function clampNormalized(value: number): number {
  return Number.isNaN(value) ? 0 : Math.min(1, Math.max(0, value));
}

function clipToPage(rect: NormalizedRect): NormalizedRect {
  const x = clampNormalized(rect.x);
  const y = clampNormalized(rect.y);
  const right = clampNormalized(rect.x + Math.max(0, rect.w));
  const bottom = clampNormalized(rect.y + Math.max(0, rect.h));
  return { x, y, w: Math.max(0, right - x), h: Math.max(0, bottom - y) };
}

function isPositive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

export function pixelRectToNormalized(
  rect: PixelRect,
  { width, height }: PdfPageDimensions,
): NormalizedRect {
  const hasWidth = isPositive(width);
  const hasHeight = isPositive(height);
  return clipToPage({
    x: hasWidth ? rect.x / width : 0,
    y: hasHeight ? rect.y / height : 0,
    w: hasWidth ? rect.w / width : 0,
    h: hasHeight ? rect.h / height : 0,
  });
}

export function normalizedRectToPixel(
  rect: NormalizedRect,
  { width, height }: PdfPageDimensions,
): PixelRect {
  const { x, y, w, h } = clipToPage(rect);
  const pixelWidth = isPositive(width) ? width : 0;
  const pixelHeight = isPositive(height) ? height : 0;
  return { x: x * pixelWidth, y: y * pixelHeight, w: w * pixelWidth, h: h * pixelHeight };
}

export function computeScaleForZoomMode(
  mode: PdfZoomMode,
  page: PdfPageDimensions,
  viewport: PdfPageDimensions,
  zoom = 1,
): number {
  const fallback = isPositive(zoom) ? zoom : 1;
  if (mode === "custom") return fallback;

  const widthScale = isPositive(page.width) ? viewport.width / page.width : 0;
  if (!isPositive(widthScale)) return fallback;
  if (mode === "fit-width") return widthScale;

  const heightScale = isPositive(page.height) ? viewport.height / page.height : 0;
  return isPositive(heightScale) ? Math.min(widthScale, heightScale) : fallback;
}
