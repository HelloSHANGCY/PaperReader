import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  DemoLibraryBackend,
  getPaperPdfSource,
  ipc,
  isTauriRuntime,
  openExternalUrl,
  pickPdfFiles,
} from "./ipc";

afterEach(() => {
  clearMocks();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("IPC runtime routing", () => {
  it.each([
    ["Win32", "http://paper-pdf.localhost/"],
    ["Windows", "http://paper-pdf.localhost/"],
    ["MacIntel", "paper-pdf://localhost/"],
    ["Linux x86_64", "paper-pdf://localhost/"],
  ])("formats the PDF protocol URL for %s", (platform, origin) => {
    vi.stubGlobal("isTauri", true);
    expect(isTauriRuntime()).toBe(true);
    expect(getPaperPdfSource("paper / 中文?#%", platform)).toEqual({
      url: origin + "paper%20%2F%20%E4%B8%AD%E6%96%87%3F%23%25",
    });
  });

  it("invokes generated commands and the desktop plugins with camelCase arguments", async () => {
    vi.stubGlobal("isTauri", true);
    const rejection = { code: "notFound", message: "Missing paper" };
    const invoke = vi.fn((command: string) => {
      switch (command) {
        case "get_library_root": return "/test/library";
        case "plugin:dialog|open": return ["/test/article.pdf"];
        case "get_paper_detail": throw rejection;
        default: return null;
      }
    });
    mockIPC(invoke);
    await expect(ipc.getLibraryRoot()).resolves.toBe("/test/library");
    await expect(ipc.getPaperDetail("absent")).rejects.toEqual(rejection);
    await ipc.updateReadingProgress("paper-1", 2, 0.5, "reading");
    expect(invoke).toHaveBeenCalledWith("update_reading_progress", {
      paperId: "paper-1", page: 2, scroll: 0.5, readStatus: "reading",
    });
    await ipc.importPdfs(["/test/article.pdf"]);
    expect(invoke).toHaveBeenCalledWith("import_pdfs", { paths: ["/test/article.pdf"], folderId: null });
    await expect(pickPdfFiles()).resolves.toEqual(["/test/article.pdf"]);
    expect(invoke).toHaveBeenCalledWith("plugin:dialog|open", {
      options: { multiple: true, directory: false, filters: [{ name: "PDF", extensions: ["pdf"] }] },
    });
    await openExternalUrl("https://example.org/article");
    expect(invoke).toHaveBeenCalledWith("plugin:opener|open_url", {
      url: "https://example.org/article", with: undefined,
    });
  });

  it("forwards the three desktop event payloads and supports unsubscribe", async () => {
    vi.stubGlobal("isTauri", true);
    mockIPC(() => null, { shouldMockEvents: true });
    const updated = vi.fn();
    const indexed = vi.fn();
    const progress = vi.fn();
    const unlisten = await ipc.onPaperUpdated(updated);
    const unlistenIndexed = await ipc.onPaperIndexed(indexed);
    const unlistenProgress = await ipc.onImportProgress(progress);
    const update = { paperId: "paper-1", reason: "indexed" };
    const index = { paperId: "paper-1", status: "indexed", pageCount: 2, error: null };
    const step = { completed: 1, total: 1, currentFile: "/article.pdf" };
    await emit("paper-updated-event", update);
    await emit("paper-indexed-event", index);
    await emit("import-progress-event", step);
    expect(updated).toHaveBeenCalledWith(update);
    expect(indexed).toHaveBeenCalledWith(index);
    expect(progress).toHaveBeenCalledWith(step);

    await unlisten();
    await unlistenIndexed();
    await unlistenProgress();
    await emit("paper-updated-event", update);
    expect(updated).toHaveBeenCalledTimes(1);
  });

  it("uses the demo library and browser link handling without a desktop runtime", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    expect(isTauriRuntime()).toBe(false);
    await expect(ipc.getLibraryRoot()).resolves.toBe("demo://library");
    await expect(ipc.listPapers()).resolves.toMatchObject({ total: 4 });
    await expect(pickPdfFiles()).resolves.toEqual([]);
    await openExternalUrl("https://example.org/paper");
    expect(open).toHaveBeenCalledWith("https://example.org/paper", "_blank", "noopener,noreferrer");
    await expect(openExternalUrl("javascript:void(0)")).rejects.toMatchObject({ code: "validation" });
    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe("browser demo library", () => {
  it("lists four independent papers and filters and paginates with the pre-pagination count", async () => {
    const demo = new DemoLibraryBackend();
    const list = await demo.listPapers();
    expect(list.total).toBe(4);
    expect(list.items.filter(({ title }) => /\p{Script=Han}/u.test(title))).toHaveLength(1);
    expect(list.items.every(({ authors, doi, pageCount }) => authors.length > 0 && doi && pageCount >= 2)).toBe(true);

    const filtered = await demo.listPapers({ folderId: "ml", tagId: "nlp" });
    expect(filtered.items.map(({ id }) => id)).toEqual(["demo-4", "demo-1"]);
    await expect(demo.listPapers({ readStatus: "reading", starredOnly: true })).resolves.toMatchObject({
      total: 1, items: [{ id: "demo-1" }],
    });
    await expect(demo.listPapers({ sortBy: "year", sortOrder: "asc", offset: 1, limit: 1 })).resolves.toMatchObject({
      total: 4, items: [{ id: "demo-1" }],
    });

    list.items[0].authors[0].name = "Caller edit";
    expect((await demo.getPaperDetail("demo-4")).authors[0].name).not.toBe("Caller edit");
    await demo.deletePapers(["demo-1"]);
    await expect(new DemoLibraryBackend().listPapers()).resolves.toMatchObject({ total: 4 });
  });

  it("manages nested folders, rejects cycles, and updates links and counts", async () => {
    const demo = new DemoLibraryBackend();
    const top = await demo.createFolder("Thesis");
    const child = await demo.createFolder("References", top.id);
    const nested = await demo.createFolder("To read", child.id);
    await demo.renameFolder(child.id, "Sources");

    await expect(demo.moveFolder(top.id, nested.id)).rejects.toMatchObject({ code: "validation" });
    await expect(demo.moveFolder(nested.id, nested.id)).rejects.toMatchObject({ code: "validation" });
    await expect(demo.moveFolder(child.id, "unknown")).rejects.toMatchObject({ code: "notFound" });
    await expect(demo.listFolders()).resolves.toEqual(expect.arrayContaining([
      expect.objectContaining({ id: top.id, children: [expect.objectContaining({ id: child.id, name: "Sources" })] }),
    ]));

    await demo.assignPaperToFolders("demo-1", [child.id, child.id]);
    expect((await demo.getPaperDetail("demo-1")).folderIds).toEqual([child.id, "ml", "retrieval"]);
    await expect(demo.setPaperFolders("demo-1", [top.id, "absent"])).rejects.toMatchObject({ code: "notFound" });
    await demo.moveFolder(child.id, null);
    await demo.setPaperFolders("demo-1", [nested.id]);
    const folders = await demo.listFolders();
    expect(folders.find(({ id }) => id === child.id)?.children).toMatchObject([{ id: nested.id, paperCount: 1 }]);
    await demo.deleteFolder(child.id);
    expect((await demo.getPaperDetail("demo-1")).folderIds).toEqual([]);
    expect((await demo.listFolders()).some(({ id }) => id === child.id)).toBe(false);
  });

  it("creates, validates, updates, assigns, and deletes tags", async () => {
    const demo = new DemoLibraryBackend();
    const tag = await demo.createTag("  Survey  ");
    expect(tag).toMatchObject({ name: "Survey", color: "#64748b", paperCount: 0 });
    await expect(demo.createTag("SURVEY")).rejects.toMatchObject({ code: "validation" });
    await expect(demo.updateTag(tag.id, "NLP", "#123456")).rejects.toMatchObject({ code: "validation" });
    await demo.setPaperTags("demo-2", [tag.id, tag.id]);
    await expect(demo.setPaperTags("demo-2", ["missing"])).rejects.toMatchObject({ code: "notFound" });
    await expect(demo.updateTag(tag.id, "Review", "#123456")).resolves.toMatchObject({
      name: "Review", color: "#123456", paperCount: 1,
    });
    await expect(demo.listPapers({ tagId: tag.id })).resolves.toMatchObject({ total: 1 });
    await demo.deleteTag(tag.id);
    expect((await demo.getPaperDetail("demo-2")).tags).toEqual([]);
    expect((await demo.listTags()).map(({ id }) => id)).not.toContain(tag.id);
  });

  it("patches and clears nullable metadata and validates normalized reading progress", async () => {
    const demo = new DemoLibraryBackend();
    const before = await demo.getPaperDetail("demo-1");
    await expect(demo.updatePaperMetadata("demo-1", {
      title: "  Citation & Calibration  ", venue: null, abstractText: null,
      authors: [{ name: "Maya Feldman" }], starred: false,
    })).resolves.toMatchObject({
      title: "Citation & Calibration", venue: null, abstractText: null,
      authors: [{ name: "Maya Feldman", orcid: null }], year: before.year, doi: before.doi,
      starred: false, metadataStatus: "manual",
    });
    await expect(demo.updatePaperMetadata("demo-1", { title: "" })).rejects.toMatchObject({ code: "validation" });
    await expect(demo.enrichPaperMetadata("demo-1", { arxiv: "2510.12345" })).resolves.toMatchObject({ metadataStatus: "manual" });
    await expect(demo.enrichPaperMetadata("demo-1", { arxiv: "2510.12345" }, true)).resolves.toMatchObject({
      metadataStatus: "enriched", arxivId: "2510.12345", url: "https://arxiv.org/abs/2510.12345",
    });
    await expect(demo.updateReadingProgress("demo-1", 2, 0.75, "read")).resolves.toMatchObject({
      lastReadPage: 2, lastReadScroll: 0.75, readStatus: "read",
    });
    await expect(demo.updateReadingProgress("demo-1", 99, 0)).rejects.toMatchObject({ code: "validation" });
    await expect(demo.updateReadingProgress("demo-1", 2, -0.1)).rejects.toMatchObject({ code: "validation" });
    await expect(demo.getPaperDetail("demo-1")).resolves.toMatchObject({ lastReadPage: 2, lastReadScroll: 0.75 });
  });

  it("moves papers to trash, restores search visibility, and removes them permanently", async () => {
    const demo = new DemoLibraryBackend();
    await demo.deletePapers(["demo-1"]);
    await expect(demo.listPapers()).resolves.toMatchObject({ total: 3 });
    await expect(demo.listPapers({ includeDeleted: true })).resolves.toMatchObject({ total: 4 });
    await expect(demo.listPapers({ onlyDeleted: true })).resolves.toMatchObject({
      total: 1, items: [{ id: "demo-1", deletedAt: expect.any(Number) }],
    });
    await expect(demo.searchLibrary({ query: "temperature scaling", scope: "fulltext" })).resolves.toMatchObject({ hits: [] });
    await expect(demo.getLibraryStats()).resolves.toMatchObject({ totalPapers: 3, trashPapers: 1, indexedPapers: 3 });
    await demo.restorePapers(["demo-1"]);
    await expect(demo.getPaperDetail("demo-1")).resolves.toMatchObject({ deletedAt: null });
    await expect(demo.searchLibrary({ query: "temperature scaling", scope: "fulltext" })).resolves.toMatchObject({
      hits: [{ paperId: "demo-1", pageNum: 2 }],
    });
    await demo.deletePapers(["demo-1", "demo-1"], true);
    await expect(demo.restorePapers(["demo-1"])).rejects.toMatchObject({ code: "notFound" });
    expect(() => demo.pdfBytes("demo-1")).toThrow();
  });

  it("exports escaped BibTeX with authors, identifiers, and unique citation keys", async () => {
    const demo = new DemoLibraryBackend();
    await demo.updatePaperMetadata("demo-1", { title: "Calibration & Citations" });
    const bibtex = await demo.exportBibtex(["demo-1", "demo-1", "demo-3", "demo-4"]);
    expect(bibtex).toContain("@article{Feldman2024Calibration,");
    expect(bibtex).toContain("@article{Feldman2024Calibration2,");
    expect(bibtex).toContain("title = {Calibration \\& Citations}");
    expect(bibtex).toContain("author = {Maya Feldman and Daniel Park and Priya Raman}");
    expect(bibtex).toContain("doi = {10.5555/paperreader.2024.001}");
    expect(bibtex).toContain("eprint = {2510.12345}");
    expect(bibtex).toContain("面向中文学术语料的跨领域文献检索");
  });

  it("finds English and Chinese page hits, filters by metadata and folder, and escapes snippets", async () => {
    const demo = new DemoLibraryBackend();
    await expect(demo.searchLibrary({ query: '"Temperature scaling"', scope: "fulltext", folderId: "retrieval" }))
      .resolves.toMatchObject({
        hits: [{ paperId: "demo-1", pageNum: 2, hitType: "page", snippet: expect.stringContaining("<mark>Temperature scaling</mark>") }],
      });
    await expect(demo.searchLibrary({ query: "向量检索", scope: "fulltext", tagId: "nlp" }))
      .resolves.toMatchObject({
        hits: [{ paperId: "demo-4", pageNum: 2, hitType: "page", snippet: expect.stringContaining("<mark>向量检索</mark>") }],
      });
    await expect(demo.searchLibrary({ query: "向量检索", scope: "fulltext", folderId: "systems" }))
      .resolves.toMatchObject({ hits: [] });
    await demo.updatePaperMetadata("demo-2", { title: "Edges <script> & latency" });
    await expect(demo.searchLibrary({ query: "latency", scope: "metadata", limit: 1 }))
      .resolves.toMatchObject({
        hits: [{ hitType: "metadata", paperId: "demo-2", pageNum: 0, snippet: expect.stringContaining("&lt;script&gt; &amp; <mark>latency</mark>") }],
      });
  });

  it("simulates import results, per-file progress, background indexing, and updates", async () => {
    const demo = new DemoLibraryBackend();
    const updated = vi.fn();
    const progress = vi.fn();
    const indexed = vi.fn();
    const stop = await demo.paperUpdated.listen(updated);
    await demo.importProgress.listen(progress);
    await demo.paperIndexed.listen(indexed);
    const path = "C:\\Papers\\Experiment.pdf";
    const batch = await demo.importPdfs([path, path, "notes.txt"], "systems");
    expect(batch).toMatchObject({
      imported: 1, duplicates: 1, failed: 1,
      items: [
        { status: "imported", paper: { title: "Experiment", fulltextStatus: "pending" } },
        { status: "duplicate" },
        { status: "failed", paper: null },
      ],
    });
    const id = batch.items[0].paper!.id;
    expect(progress.mock.calls.map(([step]) => step.completed)).toEqual([1, 2, 3]);
    expect(progress).toHaveBeenLastCalledWith({ completed: 3, total: 3, currentFile: "notes.txt" });
    expect(indexed).toHaveBeenCalledExactlyOnceWith({ paperId: id, status: "indexed", pageCount: 2, error: null });
    expect(updated.mock.calls.map(([event]) => event.reason)).toEqual(["imported", "duplicate", "indexed"]);
    stop();
    await expect(demo.reindexPaper(id)).resolves.toMatchObject({ fulltextStatus: "indexed", pageCount: 2 });
    expect(updated).toHaveBeenCalledTimes(3);
  });

  it("serves fresh multi-page PDF bytes with a valid cross-reference table", async () => {
    for (const paper of (await ipc.listPapers()).items) {
      const source = getPaperPdfSource(paper.id);
      expect(source).toHaveProperty("data", expect.any(Uint8Array));
      if (!("data" in source)) throw new Error("Missing browser PDF data");
      const pdf = new TextDecoder().decode(source.data);
      expect(pdf.startsWith("%PDF-1.4\n")).toBe(true);
      expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(paper.pageCount);
      const startXref = Number(pdf.match(/startxref\n(\d+)\n%%EOF/)?.[1]);
      expect(pdf.slice(startXref, startXref + 5)).toBe("xref\n");
      const entries = [...pdf.matchAll(/^(\d{10}) 00000 n /gm)];
      expect(entries.length).toBeGreaterThan(paper.pageCount);
      entries.forEach((entry, index) => {
        expect(pdf.slice(Number(entry[1]))).toMatch(new RegExp(`^${index + 1} 0 obj\\n`));
      });
      source.data.fill(0);
      expect(getPaperPdfSource(paper.id)).toHaveProperty("data.0", 37);
    }
  });
});
