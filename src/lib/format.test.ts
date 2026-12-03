import { describe, expect, it } from "vitest";
import {
  formatAuthors,
  formatFileSize,
  formatRelativeDate,
  getPlatformShortcutLabel,
  truncateMiddle,
} from "./format";

describe("formatAuthors", () => {
  it("preserves the paper's author order and removes blank names", () => {
    expect(formatAuthors([" Ada Lovelace ", "", " Alan Turing "])).toBe(
      "Ada Lovelace, Alan Turing",
    );
    expect(formatAuthors(undefined)).toBe("");
  });

  it("uses et al. after the requested number of authors", () => {
    const names = ["Ada Lovelace", "Alan Turing", "Grace Hopper", "Katherine Johnson"];
    expect(formatAuthors(names)).toBe("Ada Lovelace, Alan Turing, Grace Hopper, et al.");
    expect(formatAuthors(names, 1)).toBe("Ada Lovelace et al.");
    expect(formatAuthors(names, 4)).toBe(names.join(", "));
  });
});

describe("formatFileSize", () => {
  it("uses 1024-byte units and limits fractional digits", () => {
    expect(formatFileSize(999)).toBe("999 B");
    expect(formatFileSize(1024)).toBe("1 KB");
    expect(formatFileSize(1536)).toBe("1.5 KB");
    expect(formatFileSize(2 ** 20)).toBe("1 MB");
    expect(formatFileSize(2 ** 40 * 1.25)).toBe("1.3 TB");
  });

  it("formats empty and invalid byte counts as zero", () => {
    for (const value of [0, -1, NaN, Infinity]) {
      expect(formatFileSize(value)).toBe("0 B");
    }
  });
});

describe("formatRelativeDate", () => {
  const now = new Date("2026-12-03T12:00:00Z");

  it("formats past and future dates against an explicit reference time", () => {
    expect(formatRelativeDate(now, now, "en")).toBe("now");
    expect(formatRelativeDate(now.getTime() - 30_000, now, "en")).toBe("30 seconds ago");
    expect(formatRelativeDate("2026-12-02T12:00:00Z", now, "en")).toBe("yesterday");
    expect(formatRelativeDate("2026-12-03T14:00:00Z", now, "en")).toBe("in 2 hours");
    expect(formatRelativeDate("2025-12-03T12:00:00Z", now, "en")).toBe("last year");
  });

  it("handles an invalid date", () => {
    expect(formatRelativeDate("unknown", now)).toBe("");
  });
});

describe("truncateMiddle", () => {
  it("fits the length limit and retains both ends where space allows", () => {
    expect(truncateMiddle("research-note.pdf", 9)).toBe("rese….pdf");
    expect(truncateMiddle("abc", 1)).toBe("…");
    expect(truncateMiddle("abc", 0)).toBe("");
    expect(truncateMiddle("abc", 3)).toBe("abc");
  });

  it("keeps grapheme clusters intact", () => {
    expect(truncateMiddle("👩🏽‍🔬abc文", 3)).toBe("👩🏽‍🔬…文");
    expect(truncateMiddle("e\u0301", 1)).toBe("e\u0301");
  });
});

describe("getPlatformShortcutLabel", () => {
  it("formats both the modifier and the full shortcut", () => {
    expect(getPlatformShortcutLabel("", "MacIntel")).toBe("⌘");
    expect(getPlatformShortcutLabel("K", "MacIntel")).toBe("⌘K");
    expect(getPlatformShortcutLabel("", "Win32")).toBe("Ctrl");
    expect(getPlatformShortcutLabel("K", "Linux x86_64")).toBe("Ctrl+K");
  });
});
