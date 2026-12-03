import { isTauri } from "@tauri-apps/api/core";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { commands, events } from "@/bindings";
import type {
  ApiError,
  FolderNode_Serialize,
  FolderSummary_Serialize,
  ImportBatchResult_Serialize,
  ImportProgressEvent,
  LibraryStats,
  MetadataIdentifier,
  PaperDetail_Serialize,
  PaperIndexedEvent_Serialize,
  PaperListQuery,
  PaperListResponse_Serialize,
  PaperMetadataPatch,
  PaperSummary_Serialize,
  PaperUpdatedEvent,
  ReadStatus,
  SearchHit_Serialize,
  SearchQuery,
  SearchResponse_Serialize,
  TagItem,
} from "@/bindings";
import type { PdfLoadSource } from "@/core/pdf/types";

export type * from "@/bindings";

export function isTauriRuntime(): boolean {
  return isTauri();
}

export function getPaperPdfSource(paperId: string, platform?: string): PdfLoadSource {
  if (!isTauriRuntime()) return { data: demo.pdfBytes(paperId) };

  const os = platform ?? (typeof navigator === "undefined" ? "" : navigator.platform);
  const origin = /^win(?:32|64|dows)?\b/i.test(os)
    ? "http://paper-pdf.localhost/"
    : "paper-pdf://localhost/";
  return { url: origin + encodeURIComponent(paperId) };
}

export async function pickPdfFiles(): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  const paths = await open({
    multiple: true,
    directory: false,
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  return paths ?? [];
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    await openUrl(url);
    return;
  }
  if (!["http:", "https:", "mailto:", "tel:"].includes(new URL(url).protocol)) {
    throw apiError("validation", "Unsupported external URL scheme");
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

type PaperRecord = Omit<PaperDetail_Serialize, "folders" | "tags">;
type DemoPaper = {
  record: PaperRecord;
  sourcePath: string;
  pages: string[][];
  pdf: Uint8Array;
};
type DemoSeed = Pick<PaperRecord, "title" | "venue" | "year" | "doi" | "arxivId" | "abstractText" | "folderIds" | "tagIds">
  & { authors: string[]; pages: string[][]; readStatus: ReadStatus; starred?: boolean };

const seeds: DemoSeed[] = [
  {
    title: "Calibrating Retrieval-Augmented Language Models under Corpus Shift",
    authors: ["Maya Feldman", "Daniel Park", "Priya Raman"],
    venue: "Transactions of the Association for Computational Linguistics",
    year: 2024, doi: "10.5555/paperreader.2024.001", arxivId: null,
    abstractText: "A study of confidence calibration and citation accuracy when a retrieval corpus changes between training and deployment.",
    folderIds: ["ml", "retrieval"], tagIds: ["nlp", "methods"], readStatus: "reading", starred: true,
    pages: [
      [
        "Calibrating Retrieval-Augmented Language Models",
        "Maya Feldman, Daniel Park, and Priya Raman",
        "Abstract",
        "We evaluate citation accuracy after replacing a curated corpus",
        "with a collection of technical reports from a different domain.",
        "Corpus shift changes the reliability of token-level confidence.",
      ],
      [
        "2. Experimental design",
        "Temperature scaling is fitted on a held-out development split.",
        "Calibration error is measured against human citation judgments.",
        "The retriever and generator are evaluated on identical queries.",
      ],
      [
        "3. Results",
        "Reranking improves citation precision in the shifted corpus.",
        "An abstention threshold reduces the number of unsupported claims.",
      ],
    ],
  },
  {
    title: "Measuring the Energy Cost of Replica Placement at the Edge",
    authors: ["Eleanor Hayes", "Omar Nasser"],
    venue: "ACM Symposium on Cloud Computing",
    year: 2023, doi: "10.5555/paperreader.2023.002", arxivId: null,
    abstractText: "A trace-driven evaluation of replica placement strategies across small edge clusters with different power budgets.",
    folderIds: ["systems"], tagIds: ["methods"], readStatus: "unread",
    pages: [
      [
        "Measuring the Energy Cost of Replica Placement at the Edge",
        "Eleanor Hayes and Omar Nasser",
        "Abstract",
        "This study compares placement policies on heterogeneous edge nodes.",
        "We record power draw and tail latency under changing request rates.",
      ],
      [
        "2. Findings",
        "Demand-aware scheduling consolidates replicas during quiet periods.",
        "Cold starts account for most of the tail latency during bursts.",
        "A minimum warm pool preserves availability during regional outages.",
      ],
    ],
  },
  {
    title: "Uncertainty-Aware Segmentation of Habitat Boundaries",
    authors: ["Sofia Almeida", "Johann Weber", "Mei Tan"],
    venue: "IEEE Transactions on Geoscience and Remote Sensing",
    year: 2025, doi: "10.5555/paperreader.2025.003", arxivId: "2510.12345",
    abstractText: "An evaluation of uncertainty estimates for wetland segmentation across seasons and satellite sensors.",
    folderIds: ["ml"], tagIds: ["vision"], readStatus: "read", starred: true,
    pages: [
      [
        "Uncertainty-Aware Segmentation of Habitat Boundaries",
        "Sofia Almeida, Johann Weber, and Mei Tan",
        "Abstract",
        "We estimate confidence intervals for mapped wetland boundaries.",
        "The evaluation spans three seasons and two satellite sensors.",
      ],
      [
        "2. Evaluation",
        "Spatial cross-validation separates nearby tiles into distinct folds.",
        "An ensemble captures disagreement along narrow habitat boundaries.",
        "We report intersection over union and shoreline displacement.",
      ],
    ],
  },
  {
    title: "面向中文学术语料的跨领域文献检索",
    authors: ["林晓", "周宁", "冯佳"],
    venue: "中文信息学报",
    year: 2024, doi: "10.5555/paperreader.2024.004", arxivId: null,
    abstractText: "本文比较稀疏检索与稠密向量检索在跨领域中文学术文献中的表现，并分析术语变化对召回率的影响。",
    folderIds: ["ml", "retrieval"], tagIds: ["nlp"], readStatus: "unread",
    pages: [
      [
        "面向中文学术语料的跨领域文献检索",
        "林晓，周宁，冯佳",
        "摘要",
        "本文构建跨学科中文学术语料，分析领域变化对检索性能的影响。",
        "数据覆盖计算机科学、生态学和材料科学。",
      ],
      [
        "二、实验方法",
        "我们比较关键词检索、语义检索与混合排序策略。",
        "采用人工相关性标注评估向量检索的召回率。",
        "结果显示，领域术语会改变模型的排序表现。",
      ],
      [
        "三、误差分析",
        "引文上下文有助于区分缩写相同但含义不同的术语。",
        "跨领域的检索评估应同时报告召回率与排序质量。",
      ],
    ],
  },
];

const seedDate = Date.UTC(2026, 0, 15);
const defaultTagColor = "#64748b";

function apiError(code: string, message: string): ApiError {
  return { code, message };
}

function requireItem<T>(items: Map<string, T>, id: string, kind: string): T {
  const item = items.get(id);
  if (item === undefined) throw apiError("notFound", `${kind} ${id} was not found`);
  return item;
}

function nonempty(name: string, kind: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw apiError("validation", `${kind} cannot be empty`);
  return trimmed;
}

function compareNames(a: string, b: string): number {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  return left < right ? -1 : left > right ? 1 : 0;
}

function paperSummary({ abstractText, url, ...summary }: PaperRecord): PaperSummary_Serialize {
  return structuredClone(summary);
}

function makePaper(
  id: string, sourcePath: string, title: string, pages: string[][], time: number,
  metadata: Partial<PaperRecord> = {},
): DemoPaper {
  const pdf = makePdf(pages);
  return {
    pdf, pages, sourcePath,
    record: {
      id, fileHash: id, fileSize: pdf.length, originalFilename: sourcePath.split(/[\\/]/).at(-1) ?? "",
      title, authors: [], venue: null, year: null, doi: null, arxivId: null, abstractText: null,
      url: null, folderIds: [], tagIds: [], fulltextStatus: "indexed", metadataStatus: "pending",
      pageCount: pages.length, lastReadPage: 1, lastReadScroll: 0, readStatus: "unread",
      starred: false, addedAt: time, updatedAt: time, deletedAt: null,
      ...metadata,
    },
  };
}

class DemoEvent<T extends object> {
  private listeners = new Set<(payload: T) => void>();

  async listen(listener: (payload: T) => void): Promise<UnlistenFn> {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  emit(payload: T): void {
    for (const listener of this.listeners) {
      queueMicrotask(() => {
        if (this.listeners.has(listener)) listener({ ...payload });
      });
    }
  }
}

export class DemoLibraryBackend {
  private papers = new Map<string, DemoPaper>();
  private folders = new Map<string, FolderSummary_Serialize>();
  private tags = new Map<string, TagItem>();
  private tagNames = new Set<string>();
  private nextId = 5;

  readonly paperUpdated = new DemoEvent<PaperUpdatedEvent>();
  readonly paperIndexed = new DemoEvent<PaperIndexedEvent_Serialize>();
  readonly importProgress = new DemoEvent<ImportProgressEvent>();

  constructor() {
    const folders = [
      { id: "ml", name: "Machine Learning", parentId: null, sortOrder: 0 },
      { id: "retrieval", name: "Information Retrieval", parentId: "ml", sortOrder: 0 },
      { id: "systems", name: "Distributed Systems", parentId: null, sortOrder: 1 },
    ];
    const tags = [
      { id: "nlp", name: "NLP", color: "#2563eb" },
      { id: "methods", name: "Methods", color: "#0f766e" },
      { id: "vision", name: "Geospatial", color: "#7c3aed" },
    ];
    const timestamps = { paperCount: 0, createdAt: seedDate, updatedAt: seedDate };
    folders.forEach((folder) => this.folders.set(folder.id, { ...folder, ...timestamps }));
    tags.forEach((tag) => {
      this.tagNames.add(tag.name.toLowerCase());
      this.tags.set(tag.id, { ...tag, ...timestamps });
    });
    seeds.forEach(({ title, authors, pages, ...metadata }, index) => {
      const id = `demo-${index + 1}`;
      this.papers.set(id, makePaper(id, `${title}.pdf`, title, pages, seedDate + index, {
        ...structuredClone(metadata),
        authors: authors.map((name) => ({ name, orcid: null })),
        url: metadata.doi ? `https://doi.org/${metadata.doi}` : null,
        metadataStatus: "enriched",
        lastReadPage: metadata.readStatus === "unread" ? 1 : 2,
        lastReadScroll: metadata.readStatus === "reading" ? 0.35 : 0,
      }));
    });
  }

  pdfBytes(paperId: string): Uint8Array {
    return new Uint8Array(requireItem(this.papers, paperId, "Paper").pdf);
  }

  async importPdfs(paths: string[], folderId: string | null = null): Promise<ImportBatchResult_Serialize> {
    const batch: ImportBatchResult_Serialize = { imported: 0, duplicates: 0, failed: 0, items: [] };
    const indexed: DemoPaper[] = [];

    for (const sourcePath of paths) {
      const filename = sourcePath.split(/[\\/]/).at(-1) ?? "";
      const title = filename.replace(/\.pdf$/i, "").trim();
      let error = null;
      if (folderId !== null && !this.folders.has(folderId)) {
        error = `Folder ${folderId} was not found`;
      } else if (!/\.pdf$/i.test(filename) || !title) {
        error = "Choose a PDF file";
      }
      if (error) {
        batch.failed++;
        batch.items.push({ sourcePath, status: "failed", paper: null, error });
      } else {
        const existing = [...this.papers.values()].find((paper) => paper.sourcePath === sourcePath);
        if (existing) {
          const paper = existing.record;
          if (folderId !== null && !paper.folderIds.includes(folderId)) {
            paper.folderIds = [...paper.folderIds, folderId].sort();
            paper.updatedAt = Date.now();
          }
          batch.duplicates++;
          batch.items.push({ sourcePath, status: "duplicate", paper: paperSummary(paper), error });
          this.updated(paper.id, "duplicate");
        } else {
          const id = `demo-${this.nextId++}`;
          const pages = [[title, "Imported preview"], ["Reading notes", "This page is available for testing reading progress."]];
          const paper = makePaper(id, sourcePath, title, pages, Date.now(), {
            folderIds: folderId === null ? [] : [folderId],
            fulltextStatus: "pending",
            pageCount: 0,
          });
          this.papers.set(id, paper);
          batch.imported++;
          batch.items.push({ sourcePath, status: "imported", paper: paperSummary(paper.record), error });
          this.updated(id, "imported");
          indexed.push(paper);
        }
      }
      this.importProgress.emit({ completed: batch.items.length, total: paths.length, currentFile: sourcePath });
    }
    for (const paper of indexed) this.index(paper);
    return batch;
  }

  async listPapers(query: PaperListQuery = {}): Promise<PaperListResponse_Serialize> {
    const matching = [...this.papers.values()].map(({ record }) => record).filter((paper) =>
      (query.onlyDeleted ? paper.deletedAt !== null : query.includeDeleted || paper.deletedAt === null)
      && (query.folderId == null || paper.folderIds.includes(query.folderId))
      && (query.tagId == null || paper.tagIds.includes(query.tagId))
      && (query.readStatus == null || paper.readStatus === query.readStatus)
      && (!query.starredOnly || paper.starred),
    );
    const sortBy = query.sortBy ?? "addedAt";
    const direction = query.sortOrder === "asc" ? 1 : -1;
    matching.sort((a, b) => {
      const left = a[sortBy];
      const right = b[sortBy];
      if (left === null || right === null) return Number(left === null) - Number(right === null) || a.id.localeCompare(b.id);
      const result = typeof left === "string" && typeof right === "string"
        ? compareNames(left, right)
        : Number(left) - Number(right);
      return direction * result || a.id.localeCompare(b.id);
    });
    const offset = query.offset ?? 0;
    const items = matching.slice(offset, query.limit == null ? undefined : offset + query.limit);
    return { items: items.map(paperSummary), total: matching.length };
  }

  async getPaperDetail(id: string): Promise<PaperDetail_Serialize> {
    return this.detail(requireItem(this.papers, id, "Paper").record);
  }

  async updatePaperMetadata(id: string, patch: PaperMetadataPatch): Promise<PaperDetail_Serialize> {
    const paper = this.activePaper(id).record;
    const title = patch.title == null ? paper.title : nonempty(patch.title, "Paper title");
    const authors = patch.authors == null ? paper.authors : patch.authors.map(({ name, orcid }) => {
      nonempty(name, "Author name");
      return { name, orcid: orcid ?? null };
    });
    const bibliography = {
      abstractText: patch.abstractText === undefined ? paper.abstractText : patch.abstractText,
      venue: patch.venue === undefined ? paper.venue : patch.venue,
      year: patch.year === undefined ? paper.year : patch.year,
      doi: patch.doi === undefined ? paper.doi : patch.doi,
      arxivId: patch.arxivId === undefined ? paper.arxivId : patch.arxivId,
      url: patch.url === undefined ? paper.url : patch.url,
    };
    if (patch.title != null || patch.authors != null || Object.keys(bibliography).some(
      (key) => patch[key as keyof typeof bibliography] !== undefined,
    )) {
      Object.assign(paper, bibliography, { title, authors, metadataStatus: "manual" });
      paper.updatedAt = Date.now();
    }
    if (patch.starred != null || patch.readStatus != null) {
      paper.starred = patch.starred ?? paper.starred;
      paper.readStatus = patch.readStatus ?? paper.readStatus;
      paper.updatedAt = Date.now();
    }
    this.updated(id, "metadata");
    return this.detail(paper);
  }

  async enrichPaperMetadata(id: string, identifier: MetadataIdentifier | null = null, force = false): Promise<PaperDetail_Serialize> {
    const paper = this.activePaper(id).record;
    if (force || paper.metadataStatus !== "manual") {
      const doi = identifier ? identifier.doi : paper.doi;
      const arxiv = identifier ? identifier.arxiv : paper.doi ? null : paper.arxivId;
      const value = (doi ?? arxiv)?.trim();
      if (!value) throw apiError("validation", "The paper has no DOI or arXiv identifier");
      if (doi != null) paper.doi = value;
      else paper.arxivId = value;
      paper.url = doi != null ? `https://doi.org/${value}` : `https://arxiv.org/abs/${value}`;
      paper.metadataStatus = "enriched";
      paper.updatedAt = Date.now();
    }
    this.updated(id, "enriched");
    return this.detail(paper);
  }

  async reindexPaper(id: string): Promise<PaperDetail_Serialize> {
    const paper = this.activePaper(id);
    this.index(paper);
    return this.detail(paper.record);
  }

  async updateReadingProgress(id: string, page: number, scroll: number, readStatus: ReadStatus | null = null): Promise<PaperDetail_Serialize> {
    const paper = this.activePaper(id).record;
    if (!Number.isInteger(page) || page < 1 || !(scroll >= 0 && scroll <= 1)) {
      throw apiError("validation", "Reading progress requires a page starting at 1 and a scroll position from 0 to 1");
    }
    if (paper.pageCount > 0 && page > paper.pageCount) throw apiError("validation", "Page exceeds the PDF page count");
    Object.assign(paper, {
      lastReadPage: page, lastReadScroll: scroll, readStatus: readStatus ?? paper.readStatus, updatedAt: Date.now(),
    });
    return this.detail(paper);
  }

  async deletePapers(paperIds: string[], permanent = false): Promise<null> {
    for (const id of new Set(paperIds)) {
      const { record } = requireItem(this.papers, id, "Paper");
      if (permanent) this.papers.delete(id);
      else if (record.deletedAt === null) record.deletedAt = record.updatedAt = Date.now();
      this.updated(id, "deleted");
    }
    return null;
  }

  async restorePapers(paperIds: string[]): Promise<null> {
    for (const id of new Set(paperIds)) {
      const { record } = requireItem(this.papers, id, "Paper");
      if (record.deletedAt !== null) {
        record.deletedAt = null;
        record.updatedAt = Date.now();
      }
      this.updated(id, "restored");
    }
    return null;
  }

  async exportBibtex(paperIds: string[]): Promise<string> {
    const keys = new Set<string>();
    return paperIds.map((id) => {
      const { record: paper } = requireItem(this.papers, id, "Paper");
      const family = paper.authors[0]?.name.trim().split(/\s+/).at(-1) ?? "Unknown";
      const firstWord = paper.title.match(/[\p{L}\p{N}]+/u)?.[0] ?? "Paper";
      const base = `${family.replace(/[^\p{L}\p{N}]/gu, "") || "Unknown"}${paper.year ?? "nd"}${firstWord}`;
      let key = base;
      for (let suffix = 2; keys.has(key); suffix++) key = `${base}${suffix}`;
      keys.add(key);
      const author = paper.authors.map(({ name }) => bibtexEscape(name).replaceAll(" and ", " {and} ")).join(" and ");
      const fields = [
        ["title", paper.title], ["year", paper.year], ["journal", paper.venue],
        ["doi", paper.doi], ["url", paper.url], ["eprint", paper.arxivId],
        ["archivePrefix", paper.arxivId === null ? null : "arXiv"],
      ].filter(([, value]) => value != null && String(value).trim()).map(
        ([name, value]) => `  ${name} = {${bibtexEscape(String(value))}},\n`,
      );
      if (author) fields.splice(1, 0, `  author = {${author}},\n`);
      return `@${paper.venue === null ? "misc" : "article"}{${key},\n${fields.join("")}}\n\n`;
    }).join("");
  }

  async listFolders(): Promise<FolderNode_Serialize[]> {
    const folders = [...this.folders.values()].sort(
      (a, b) => a.sortOrder - b.sortOrder || compareNames(a.name, b.name) || a.id.localeCompare(b.id),
    );
    const tree = (parentId: string | null): FolderNode_Serialize[] =>
      folders.filter((folder) => folder.parentId === parentId).map((folder) => ({
        ...this.folderSummary(folder),
        children: tree(folder.id),
      }));
    return tree(null);
  }

  async createFolder(name: string, parentId: string | null = null): Promise<FolderSummary_Serialize> {
    if (parentId !== null) requireItem(this.folders, parentId, "Folder");
    const now = Date.now();
    const folder: FolderSummary_Serialize = {
      id: `folder-${this.nextId++}`, name: nonempty(name, "Folder"), parentId,
      sortOrder: this.folderOrder(parentId), paperCount: 0, createdAt: now, updatedAt: now,
    };
    this.folders.set(folder.id, folder);
    return this.folderSummary(folder);
  }

  async renameFolder(id: string, name: string): Promise<FolderSummary_Serialize> {
    const folder = requireItem(this.folders, id, "Folder");
    folder.name = nonempty(name, "Folder");
    folder.updatedAt = Date.now();
    return this.folderSummary(folder);
  }

  async moveFolder(id: string, parentId: string | null = null): Promise<FolderSummary_Serialize> {
    const folder = requireItem(this.folders, id, "Folder");
    if (folder.parentId === parentId) return this.folderSummary(folder);
    for (let ancestor = parentId; ancestor !== null; ancestor = requireItem(this.folders, ancestor, "Folder").parentId) {
      if (ancestor === id) throw apiError("validation", "A folder cannot be moved into itself or its descendants");
    }
    folder.sortOrder = this.folderOrder(parentId);
    folder.parentId = parentId;
    folder.updatedAt = Date.now();
    return this.folderSummary(folder);
  }

  async deleteFolder(id: string): Promise<null> {
    requireItem(this.folders, id, "Folder");
    const removedIds = new Set([id]);
    for (const parentId of removedIds) {
      for (const folder of this.folders.values()) {
        if (folder.parentId === parentId) removedIds.add(folder.id);
      }
      this.folders.delete(parentId);
    }
    for (const { record } of this.papers.values()) {
      const folderIds = record.folderIds.filter((folderId) => !removedIds.has(folderId));
      if (folderIds.length !== record.folderIds.length) Object.assign(record, { folderIds, updatedAt: Date.now() });
    }
    return null;
  }

  async setPaperFolders(id: string, folderIds: string[]): Promise<null> {
    const paper = this.activePaper(id).record;
    for (const folderId of folderIds) requireItem(this.folders, folderId, "Folder");
    Object.assign(paper, { folderIds: [...new Set(folderIds)].sort(), updatedAt: Date.now() });
    this.updated(id, "folders");
    return null;
  }

  async assignPaperToFolders(id: string, folderIds: string[]): Promise<null> {
    const paper = this.activePaper(id).record;
    return this.setPaperFolders(id, [...paper.folderIds, ...folderIds]);
  }

  async listTags(): Promise<TagItem[]> {
    return [...this.tags.values()].sort((a, b) => compareNames(a.name, b.name)).map((tag) => this.tagItem(tag));
  }

  async createTag(name: string, color: string | null = null): Promise<TagItem> {
    name = nonempty(name, "Tag");
    color = nonempty(color ?? defaultTagColor, "Tag color");
    this.checkTagName(name);
    const now = Date.now();
    const tag = { id: `tag-${this.nextId++}`, name, color, paperCount: 0, createdAt: now, updatedAt: now };
    this.tagNames.add(name.toLowerCase());
    this.tags.set(tag.id, tag);
    return this.tagItem(tag);
  }

  async updateTag(id: string, name: string | null = null, color: string | null = null): Promise<TagItem> {
    const tag = requireItem(this.tags, id, "Tag");
    const newName = nonempty(name ?? tag.name, "Tag");
    const newColor = nonempty(color ?? tag.color, "Tag color");
    if (newName.toLowerCase() !== tag.name.toLowerCase()) {
      this.checkTagName(newName);
      this.tagNames.delete(tag.name.toLowerCase());
      this.tagNames.add(newName.toLowerCase());
    }
    if (newName !== tag.name || newColor !== tag.color) {
      Object.assign(tag, { name: newName, color: newColor, updatedAt: Date.now() });
    }
    return this.tagItem(tag);
  }

  async deleteTag(id: string): Promise<null> {
    requireItem(this.tags, id, "Tag");
    this.tags.delete(id);
    for (const { record } of this.papers.values()) {
      if (record.tagIds.includes(id)) {
        Object.assign(record, { tagIds: record.tagIds.filter((tagId) => tagId !== id), updatedAt: Date.now() });
      }
    }
    return null;
  }

  async setPaperTags(id: string, tagIds: string[]): Promise<null> {
    const paper = this.activePaper(id).record;
    for (const tagId of tagIds) requireItem(this.tags, tagId, "Tag");
    Object.assign(paper, { tagIds: [...new Set(tagIds)].sort(), updatedAt: Date.now() });
    this.updated(id, "tags");
    return null;
  }

  async searchLibrary(query: SearchQuery): Promise<SearchResponse_Serialize> {
    const terms = [...query.query.matchAll(/"([^"]+)"|[^\s"]+/gu)]
      .map((match) => (match[1] ?? match[0]).trim().replace(/\s+/gu, " "))
      .filter((term) => /[\p{L}\p{N}]/u.test(term));
    if (terms.length > 128) throw apiError("validation", "Search supports up to 128 terms");
    const limit = query.limit ?? 100;
    const hits: SearchHit_Serialize[] = [];
    if (terms.length === 0 || limit === 0) return { query: query.query, hits };

    const patterns = terms.sort((a, b) => b.length - a.length).map(searchPattern);
    const termMatchers = patterns.map((pattern) => new RegExp(pattern, "iu"));
    const highlight = new RegExp(patterns.join("|"), "giu");
    for (const { record, pages } of this.papers.values()) {
      if (record.deletedAt !== null
        || (query.folderId != null && !record.folderIds.includes(query.folderId))
        || (query.tagId != null && !record.tagIds.includes(query.tagId))) continue;

      const addHit = (text: string, pageNum: number) => {
        if (!termMatchers.every((matcher) => matcher.test(text))) return;
        hits.push({
          paperId: record.id, paperTitle: record.title, authors: structuredClone(record.authors),
          year: record.year, venue: record.venue,
          hitType: pageNum === 0 ? "metadata" : "page", pageNum,
          snippet: searchSnippet(text, highlight), score: pageNum === 0 ? 2 : 1,
        });
      };
      if (query.scope !== "fulltext") {
        addHit([
          record.title, ...record.authors.map(({ name }) => name), record.abstractText, record.venue,
          record.year, record.doi, record.arxivId, record.url,
        ].filter((value) => value != null).join(" "), 0);
      }
      if (query.scope !== "metadata" && record.fulltextStatus === "indexed") {
        pages.forEach((page, index) => addHit(page.join(" "), index + 1));
      }
    }
    hits.sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || a.paperId.localeCompare(b.paperId) || a.pageNum - b.pageNum);
    return { query: query.query, hits: hits.slice(0, limit) };
  }

  async getLibraryStats(): Promise<LibraryStats> {
    const all = [...this.papers.values()].map(({ record }) => record);
    const active = all.filter((paper) => paper.deletedAt === null);
    return {
      totalPapers: active.length,
      unreadPapers: active.filter((paper) => paper.readStatus === "unread").length,
      readingPapers: active.filter((paper) => paper.readStatus === "reading").length,
      readPapers: active.filter((paper) => paper.readStatus === "read").length,
      starredPapers: active.filter((paper) => paper.starred).length,
      trashPapers: all.length - active.length,
      indexedPapers: active.filter((paper) => paper.fulltextStatus === "indexed").length,
      totalFolders: this.folders.size,
      totalTags: this.tags.size,
      totalStorageBytes: all.reduce((total, paper) => total + (paper.fileSize ?? 0), 0),
    };
  }

  async getLibraryRoot(): Promise<string> {
    return "demo://library";
  }

  private activePaper(id: string): DemoPaper {
    const paper = requireItem(this.papers, id, "Paper");
    if (paper.record.deletedAt !== null) throw apiError("notFound", `Paper ${id} was not found`);
    return paper;
  }

  private detail(record: PaperRecord): PaperDetail_Serialize {
    const folders = record.folderIds.map((id) => this.folderSummary(requireItem(this.folders, id, "Folder")))
      .sort((a, b) => a.sortOrder - b.sortOrder || compareNames(a.name, b.name));
    const tags = record.tagIds.map((id) => this.tagItem(requireItem(this.tags, id, "Tag")))
      .sort((a, b) => compareNames(a.name, b.name));
    return { ...structuredClone(record), folders, tags };
  }

  private index({ record, pages }: DemoPaper): void {
    Object.assign(record, { fulltextStatus: "indexed", pageCount: pages.length, updatedAt: Date.now() });
    this.paperIndexed.emit({ paperId: record.id, status: "indexed", pageCount: pages.length, error: null });
    this.updated(record.id, "indexed");
  }

  private updated(paperId: string, reason: string): void {
    this.paperUpdated.emit({ paperId, reason });
  }

  private folderOrder(parentId: string | null): number {
    const siblings = [...this.folders.values()].filter((folder) => folder.parentId === parentId);
    return Math.max(-1, ...siblings.map((folder) => folder.sortOrder)) + 1;
  }

  private folderSummary(folder: FolderSummary_Serialize): FolderSummary_Serialize {
    return { ...folder, paperCount: this.countAssignments("folderIds", folder.id) };
  }

  private tagItem(tag: TagItem): TagItem {
    return { ...tag, paperCount: this.countAssignments("tagIds", tag.id) };
  }

  private checkTagName(name: string): void {
    if (this.tagNames.has(name.toLowerCase())) throw apiError("validation", "A tag with that name already exists");
  }

  private countAssignments(field: "folderIds" | "tagIds", id: string): number {
    return [...this.papers.values()].filter(({ record }) => record.deletedAt === null && record[field].includes(id)).length;
  }
}

function bibtexEscape(text: string): string {
  return text.replace(/[\\~^{}&%$#_\r\n\t]/g, (character) => {
    switch (character) {
      case "\\": return "\\textbackslash{}";
      case "~": return "\\textasciitilde{}";
      case "^": return "\\textasciicircum{}";
      case "\r":
      case "\n":
      case "\t": return " ";
      default: return "\\" + character;
    }
  });
}

function searchPattern(term: string): string {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const start = /^[a-z0-9]/i.test(term) ? "(?<![a-z0-9])" : "";
  const end = /[a-z0-9]$/i.test(term) ? "(?![a-z0-9])" : "";
  return start + escaped + end;
}

function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function searchSnippet(text: string, highlight: RegExp): string {
  const matches = [...text.matchAll(highlight)];
  const first = matches[0];
  const start = Math.max(0, first.index - 60);
  const end = Math.min(text.length, first.index + first[0].length + 135);
  let snippet = start > 0 ? "…" : "";
  let cursor = start;
  for (const match of matches) {
    if (match.index + match[0].length > end) break;
    snippet += escapeHtml(text.slice(cursor, match.index)) + `<mark>${escapeHtml(match[0])}</mark>`;
    cursor = match.index + match[0].length;
  }
  return snippet + escapeHtml(text.slice(cursor, end)) + (end < text.length ? "…" : "");
}

// All PDF syntax is ASCII, including UTF-16BE hex strings for CJK text, so string
// lengths are byte offsets for both content streams and the cross-reference table.
function makePdf(pages: string[][]): Uint8Array {
  const stream = (text: string) => `<< /Length ${text.length} >>\nstream\n${text}\nendstream`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light /Encoding /Identity-H /DescendantFonts [5 0 R] /ToUnicode 7 0 R >>",
    "<< /Type /Font /Subtype /CIDFontType2 /BaseFont /STSong-Light /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 6 0 R /DW 1000 /W [32 126 500] /CIDToGIDMap /Identity >>",
    "<< /Type /FontDescriptor /FontName /STSong-Light /Flags 4 /FontBBox [0 -200 1000 900] /ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 680 /StemV 80 >>",
    stream([
      "/CIDInit /ProcSet findresource begin",
      "12 dict begin begincmap",
      "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
      "/CMapName /PaperReader-UCS def /CMapType 2 def",
      "1 begincodespacerange <0000> <FFFF> endcodespacerange",
      "1 beginbfrange <0000> <FFFF> <0000> endbfrange",
      "endcmap CMapName currentdict /CMap defineresource pop end end",
    ].join("\n")),
  ];
  const pageRefs: string[] = [];
  for (const page of pages) {
    const contents = page.map((line, index) => {
      const unicode = /[^\x20-\x7e]/.test(line);
      const text = unicode
        ? "<" + line.split("").map((character) => character.charCodeAt(0).toString(16).padStart(4, "0")).join("") + ">"
        : "(" + line.replace(/[\\()]/gu, "\\$&") + ")";
      return `BT /${unicode ? "CJK" : "Latin"} ${index === 0 ? 16 : 12} Tf 54 ${732 - index * 25} Td ${text} Tj ET`;
    }).join("\n");
    const pageObject = objects.length + 1;
    pageRefs.push(`${pageObject} 0 R`);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /Latin 3 0 R /CJK 4 0 R >> >> /Contents ${pageObject + 1} 0 R >>`,
      stream(contents),
    );
  }
  objects[1] = `<< /Type /Pages /Count ${pages.length} /Kids [${pageRefs.join(" ")}] >>`;

  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset.toString().padStart(10, "0") + " 00000 n \n";
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join("")}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

const demo = new DemoLibraryBackend();
const backend = () => isTauriRuntime() ? commands : demo;

export const ipc = {
  importPdfs: (paths: string[], folderId: string | null = null) => backend().importPdfs(paths, folderId),
  listPapers: (query: PaperListQuery = {}) => backend().listPapers(query),
  getPaperDetail: (paperId: string) => backend().getPaperDetail(paperId),
  updatePaperMetadata: (paperId: string, patch: PaperMetadataPatch) => backend().updatePaperMetadata(paperId, patch),
  enrichPaperMetadata: (paperId: string, identifier: MetadataIdentifier | null = null, force = false) =>
    backend().enrichPaperMetadata(paperId, identifier, force),
  reindexPaper: (paperId: string) => backend().reindexPaper(paperId),
  updateReadingProgress: (paperId: string, page: number, scroll: number, readStatus: ReadStatus | null = null) =>
    backend().updateReadingProgress(paperId, page, scroll, readStatus),
  deletePapers: (paperIds: string[], permanent = false) => backend().deletePapers(paperIds, permanent),
  restorePapers: (paperIds: string[]) => backend().restorePapers(paperIds),
  exportBibtex: (paperIds: string[]) => backend().exportBibtex(paperIds),
  listFolders: () => backend().listFolders(),
  createFolder: (name: string, parentId: string | null = null) => backend().createFolder(name, parentId),
  renameFolder: (folderId: string, name: string) => backend().renameFolder(folderId, name),
  moveFolder: (folderId: string, parentId: string | null = null) => backend().moveFolder(folderId, parentId),
  deleteFolder: (folderId: string) => backend().deleteFolder(folderId),
  setPaperFolders: (paperId: string, folderIds: string[]) => backend().setPaperFolders(paperId, folderIds),
  assignPaperToFolders: (paperId: string, folderIds: string[]) => backend().assignPaperToFolders(paperId, folderIds),
  listTags: () => backend().listTags(),
  createTag: (name: string, color: string | null = null) => backend().createTag(name, color),
  updateTag: (tagId: string, name: string | null = null, color: string | null = null) =>
    backend().updateTag(tagId, name, color),
  deleteTag: (tagId: string) => backend().deleteTag(tagId),
  setPaperTags: (paperId: string, tagIds: string[]) => backend().setPaperTags(paperId, tagIds),
  searchLibrary: (query: SearchQuery) => backend().searchLibrary(query),
  getLibraryStats: () => backend().getLibraryStats(),
  getLibraryRoot: () => backend().getLibraryRoot(),
  onPaperUpdated: (listener: (payload: PaperUpdatedEvent) => void) => isTauriRuntime()
    ? events.paperUpdatedEvent.listen(({ payload }) => listener(payload))
    : demo.paperUpdated.listen(listener),
  onPaperIndexed: (listener: (payload: PaperIndexedEvent_Serialize) => void) => isTauriRuntime()
    ? events.paperIndexedEvent.listen(({ payload }) => listener(payload))
    : demo.paperIndexed.listen(listener),
  onImportProgress: (listener: (payload: ImportProgressEvent) => void) => isTauriRuntime()
    ? events.importProgressEvent.listen(({ payload }) => listener(payload))
    : demo.importProgress.listen(listener),
};
