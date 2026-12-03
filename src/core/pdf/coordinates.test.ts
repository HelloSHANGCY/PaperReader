import { describe, expect, it } from "vitest";
import {
  clampNormalized,
  computeScaleForZoomMode,
  normalizedRectToPixel,
  pixelRectToNormalized,
} from "./coordinates";

describe("clampNormalized", () => {
  it.each([
    [-0.1, 0],
    [0, 0],
    [0.25, 0.25],
    [1, 1],
    [1.1, 1],
    [Number.NaN, 0],
    [Number.NEGATIVE_INFINITY, 0],
    [Number.POSITIVE_INFINITY, 1],
  ])("clamps %s to %s", (value, expected) => {
    expect(clampNormalized(value)).toBe(expected);
  });
});

describe("normalized page coordinates", () => {
  const page = { width: 800, height: 1200 };

  it("round trips fractional coordinates on the same page", () => {
    const rect = { x: 12.75, y: 100.5, w: 70.25, h: 200.125 };
    const pixels = normalizedRectToPixel(pixelRectToNormalized(rect, page), page);
    expect(pixels.x).toBeCloseTo(rect.x);
    expect(pixels.y).toBeCloseTo(rect.y);
    expect(pixels.w).toBeCloseTo(rect.w);
    expect(pixels.h).toBeCloseTo(rect.h);
  });

  it("preserves the proportional position at a different display size", () => {
    const rect = { x: 200, y: 150, w: 400, h: 300 };
    const normalized = pixelRectToNormalized(rect, page);
    expect(normalized).toEqual({ x: 0.25, y: 0.125, w: 0.5, h: 0.25 });
    expect(normalizedRectToPixel(normalized, { width: 400, height: 600 })).toEqual({
      x: 100, y: 75, w: 200, h: 150,
    });
  });

  it("clips the intersection of a pixel rectangle with the page", () => {
    expect(pixelRectToNormalized({ x: -200, y: 900, w: 400, h: 600 }, page)).toEqual({
      x: 0, y: 0.75, w: 0.25, h: 0.25,
    });
    expect(pixelRectToNormalized({ x: 900, y: -200, w: 10, h: 100 }, page)).toEqual({
      x: 1, y: 0, w: 0, h: 0,
    });
  });

  it("clips out-of-range normalized rectangles", () => {
    expect(normalizedRectToPixel({ x: -0.25, y: 0.75, w: 0.5, h: 0.5 }, page)).toEqual({
      x: 0, y: 900, w: 200, h: 300,
    });
  });

  it("collapses negative sizes and handles invalid page dimensions per axis", () => {
    const rect = { x: 4, y: 300, w: -5, h: 600 };
    const dims = { width: 0, height: 1200 };
    expect(pixelRectToNormalized(rect, dims)).toEqual({ x: 0, y: 0.25, w: 0, h: 0.5 });
    expect(pixelRectToNormalized(rect, page).w).toBe(0);
    expect(normalizedRectToPixel({ x: 0.5, y: 0.25, w: 0.25, h: 0.5 }, {
      width: Number.POSITIVE_INFINITY,
      height: -1,
    })).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });
});

describe("computeScaleForZoomMode", () => {
  const page = { width: 600, height: 800 };
  const viewport = { width: 900, height: 600 };

  it("uses explicit valid custom zoom regardless of available space", () => {
    expect(computeScaleForZoomMode("custom", page, viewport, 2.25)).toBe(2.25);
    expect(computeScaleForZoomMode("custom", page, viewport, -2)).toBe(1);
  });

  it("fits the width even when the page extends below the viewport", () => {
    expect(computeScaleForZoomMode("fit-width", page, viewport)).toBe(1.5);
    expect(computeScaleForZoomMode("fit-width", page, { width: 300, height: 0 })).toBe(0.5);
  });

  it("fits the limiting axis for both portrait and landscape pages", () => {
    expect(computeScaleForZoomMode("fit-page", page, viewport)).toBe(0.75);
    expect(computeScaleForZoomMode("fit-page", { width: 1200, height: 500 }, viewport)).toBe(0.75);
  });

  it("falls back to custom or unit zoom while fit dimensions are invalid", () => {
    expect(computeScaleForZoomMode("fit-width", page, { width: 0, height: 600 }, 1.25)).toBe(1.25);
    expect(computeScaleForZoomMode("fit-page", page, { width: 900, height: 0 })).toBe(1);
    expect(computeScaleForZoomMode("fit-page", { width: NaN, height: 0 }, viewport, Infinity)).toBe(1);
  });
});
