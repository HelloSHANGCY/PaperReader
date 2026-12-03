import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PdfDocumentViewerProps } from "@/core/pdf";
import { ipc } from "@/lib/ipc";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { App } from "./App";

vi.mock("@/core/pdf", async () => {
  const { clampNormalized } = await import("@/core/pdf/coordinates");
  return {
    clampNormalized,
    PdfDocumentViewer: ({ targetPage, targetScroll, jumpToken, onViewportChange }: PdfDocumentViewerProps) => (
      <div aria-label="PDF 视图" data-page={targetPage} data-scroll={targetScroll} data-jump-token={jumpToken}
        onDoubleClick={() => onViewportChange?.(2, 0.42)} />
    ),
  };
});

beforeAll(() => {
  if (typeof HTMLDialogElement.prototype.showModal === "function") return;
  // jsdom does not implement the dialog methods that manage the browser's top layer.
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true; } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false; } },
  });
});

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

describe("PaperReader desktop preview", () => {
  const retrievalTitle = "Calibrating Retrieval-Augmented Language Models under Corpus Shift";

  it("renders seeded papers and loads the focused paper in the inspector", async () => {
    render(<App />);

    expect(screen.getByText("浏览器预览模式")).toBeInTheDocument();
    const list = screen.getByRole("region", { name: "文献列表" });
    const retrieval = await within(list).findByRole("button", { name: retrievalTitle });
    expect(within(list).getAllByRole("listitem")).toHaveLength(4);
    expect(within(list).getByRole("button", { name: "面向中文学术语料的跨领域文献检索" })).toBeInTheDocument();
    expect(screen.getByText("选择一篇文献")).toBeInTheDocument();

    fireEvent.click(retrieval);
    const inspector = screen.getByRole("complementary", { name: "文献详情" });
    expect(await within(inspector).findByDisplayValue(retrievalTitle)).toBeInTheDocument();
    expect(within(inspector).getByLabelText("作者")).toHaveValue("Maya Feldman; Daniel Park; Priya Raman");
    expect(within(inspector).getByLabelText("DOI", { exact: true })).toHaveValue("10.5555/paperreader.2024.001");
  });

  it("shows a debounced page hit, opens it from the keyboard, and repeats the jump in the same tab", async () => {
    render(<App />);

    async function search(openFrom: "button" | "keyboard") {
      if (openFrom === "keyboard") fireEvent.keyDown(window, { key: "k", ctrlKey: true });
      else fireEvent.click(screen.getByRole("button", { name: "搜索文献" }));
      const dialog = screen.getByRole("dialog", { name: "搜索文献" });
      const input = within(dialog).getByRole("combobox", { name: "搜索文献" });
      expect(input).toHaveFocus();
      fireEvent.change(input, { target: { value: "Temperature scaling" } });
      const hit = await within(dialog).findByRole("option");
      expect(within(hit).getByText("第 2 页")).toBeInTheDocument();
      expect(hit.querySelectorAll("mark")).toHaveLength(2);
      fireEvent.keyDown(input, { key: "Enter" });
      expect(screen.queryByRole("dialog", { name: "搜索文献" })).not.toBeInTheDocument();
    }

    await search("keyboard");
    const view = await screen.findByLabelText("PDF 视图");
    expect(view).toHaveAttribute("data-page", "2");
    expect(view).toHaveAttribute("data-scroll", "0");
    expect(screen.getByRole("searchbox", { name: "在文档内高亮" })).toHaveValue("Temperature scaling");
    const firstToken = Number(view.getAttribute("data-jump-token"));

    await search("button");
    await waitFor(() => expect(view).toHaveAttribute("data-jump-token", String(firstToken + 1)));
    expect(screen.getAllByRole("tab")).toHaveLength(2);
    expect(screen.getByRole("tab", { name: retrievalTitle })).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(window, { key: "1", ctrlKey: true });
    expect(screen.getByRole("tab", { name: "文献库" })).toHaveAttribute("aria-selected", "true");
    fireEvent.click(screen.getByRole("tab", { name: retrievalTitle }));
    fireEvent.keyDown(window, { key: "w", ctrlKey: true });
    expect(screen.getAllByRole("tab")).toHaveLength(1);
  });

  it("clears nullable metadata without overwriting authors", async () => {
    render(<App />);
    const list = screen.getByRole("region", { name: "文献列表" });
    fireEvent.click(await within(list).findByRole("button", { name: "Uncertainty-Aware Segmentation of Habitat Boundaries" }));
    const inspector = screen.getByRole("complementary", { name: "文献详情" });
    const doi = await within(inspector).findByLabelText("DOI", { exact: true });
    expect(doi).toHaveValue("10.5555/paperreader.2025.003");
    fireEvent.change(doi, { target: { value: "" } });
    fireEvent.click(within(inspector).getByRole("button", { name: "保存" }));

    expect(await screen.findByText("元数据已保存")).toBeInTheDocument();
    await expect(ipc.getPaperDetail("demo-3")).resolves.toMatchObject({
      doi: null,
      authors: [{ name: "Sofia Almeida" }, { name: "Johann Weber" }, { name: "Mei Tan" }],
    });
  });

  it("saves normalized progress, advances unread status, and restores the position after closing", async () => {
    render(<App />);
    const list = screen.getByRole("region", { name: "文献列表" });
    const row = await within(list).findByRole("button", { name: "Measuring the Energy Cost of Replica Placement at the Edge" });
    fireEvent.doubleClick(row);
    const view = await screen.findByLabelText("PDF 视图");
    expect(view).toHaveAttribute("data-page", "1");

    fireEvent.doubleClick(view);
    await waitFor(() => expect(screen.getByRole("combobox", { name: "阅读状态" })).toHaveValue("reading"));
    await expect(ipc.getPaperDetail("demo-2")).resolves.toMatchObject({ lastReadPage: 2, lastReadScroll: 0.42 });

    fireEvent.keyDown(window, { key: "w", ctrlKey: true });
    fireEvent.doubleClick(row);
    const reopened = await screen.findByLabelText("PDF 视图");
    expect(reopened).toHaveAttribute("data-page", "2");
    expect(reopened).toHaveAttribute("data-scroll", "0.42");
  });
});
