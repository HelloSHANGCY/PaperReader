const fileSizeUnits = ["B", "KB", "MB", "GB", "TB", "PB"];
const relativeTimeUnits: ReadonlyArray<readonly [Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 365 * 86_400],
  ["month", 30 * 86_400],
  ["week", 7 * 86_400],
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
  ["second", 1],
];

export function formatAuthors(
  authors: readonly string[] | null | undefined,
  maxAuthors = 3,
): string {
  const names = authors?.map((name) => name.trim()).filter(Boolean) ?? [];
  const limit = Math.max(1, Math.trunc(maxAuthors) || 1);
  const visible = names.slice(0, limit);
  if (visible.length === names.length) return visible.join(", ");
  return visible.length === 1 ? `${visible[0]} et al.` : `${visible.join(", ")}, et al.`;
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";

  let size = bytes;
  let unit = 0;
  while (size >= 1024 && unit < fileSizeUnits.length - 1) {
    size /= 1024;
    unit += 1;
  }

  return `${Number(size.toFixed(unit === 0 ? 0 : 1))} ${fileSizeUnits[unit]}`;
}

export function formatRelativeDate(
  date: Date | number | string,
  now: Date | number = Date.now(),
  locale?: string,
): string {
  const timestamp = typeof date === "string" ? Date.parse(date) : Number(date);
  const seconds = (timestamp - Number(now)) / 1000;
  if (!Number.isFinite(seconds)) return "";

  const formatter = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  const unit = relativeTimeUnits.find(([, duration]) => Math.abs(seconds) >= duration);
  if (!unit) return formatter.format(0, "second");
  return formatter.format(Math.trunc(seconds / unit[1]), unit[0]);
}

export function truncateMiddle(value: string, maxLength: number): string {
  const limit = Math.floor(maxLength);
  if (!(limit > 0)) return "";
  if (value.length <= limit) return value;

  const characters = Array.from(
    new Intl.Segmenter().segment(value),
    ({ segment }) => segment,
  );
  if (characters.length <= limit) return value;

  const start = Math.ceil((limit - 1) / 2);
  const end = Math.floor((limit - 1) / 2);
  return `${characters.slice(0, start).join("")}…${characters.slice(characters.length - end).join("")}`;
}

export function getPlatformShortcutLabel(
  key = "",
  platform = typeof navigator === "undefined" ? "" : navigator.platform,
): string {
  if (/mac|iphone|ipad|ipod/i.test(platform)) return `⌘${key}`;
  return key ? `Ctrl+${key}` : "Ctrl";
}
