import type { FulltextStatus, MetadataStatus, ReadStatus } from "@/lib/ipc";

export const readStatusLabels = {
  unread: "未读",
  reading: "在读",
  read: "已读",
} satisfies Record<ReadStatus, string>;

export const fulltextStatusLabels = {
  pending: "索引中",
  indexed: "已索引",
  failed: "索引失败",
} satisfies Record<FulltextStatus, string>;

export const metadataStatusLabels = {
  pending: "待补全",
  enriched: "已补全",
  manual: "手动编辑",
  failed: "补全失败",
} satisfies Record<MetadataStatus, string>;

export function doiUrl(doi: string): string {
  return "https://doi.org/" + doi.split("/").map(encodeURIComponent).join("/");
}

export function arxivUrl(arxivId: string): string {
  return "https://arxiv.org/abs/" + arxivId.split("/").map(encodeURIComponent).join("/");
}
