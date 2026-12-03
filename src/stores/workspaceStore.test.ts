import { beforeEach, describe, expect, it } from "vitest";
import { useWorkspaceStore } from "./workspaceStore";

const state = useWorkspaceStore.getState;

beforeEach(() => {
  localStorage.clear();
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

describe("workspace tabs", () => {
  it("opens and reuses a reader tab while issuing a fresh jump for identical targets", () => {
    const target = { page: 7, scroll: 0.25, highlightQuery: "retrieval" };
    state().openPaperTab("paper", "Paper title", target);
    const [first] = state().readerTabs;
    expect(state().activeTabId).toBe(first.id);
    expect(first).toMatchObject({ paperId: "paper", title: "Paper title", targetPage: 7,
      targetScroll: 0.25, highlightQuery: "retrieval" });

    state().activateTab("library");
    state().openPaperTab("paper", "Paper title", target);
    expect(state().readerTabs).toEqual([{ ...first, jumpToken: first.jumpToken + 1 }]);
    expect(state().activeTabId).toBe(first.id);

    state().openPaperTab("paper", "Paper title", { page: 3 });
    expect(state().readerTabs[0]).toMatchObject({
      targetPage: 3, targetScroll: undefined, highlightQuery: undefined, jumpToken: first.jumpToken + 2,
    });
    state().updateTabTitle("paper", "Updated title");
    expect(state().readerTabs[0].title).toBe("Updated title");
  });

  it("chooses adjacent tabs when closing and keeps the library pinned", () => {
    for (const id of ["a", "b", "c", "d"]) state().openPaperTab(id, id.toUpperCase());
    const [a, b, c, d] = state().readerTabs;
    state().activateTab(b.id);
    state().closeTab(a.id);
    expect(state().activeTabId).toBe(b.id);
    state().closeTab(b.id);
    expect(state().activeTabId).toBe(c.id);
    state().activateTab(d.id);
    state().closeTab(d.id);
    expect(state().activeTabId).toBe(c.id);
    state().closeTab(c.id);
    state().closeTab("library");
    state().activateTab("missing");
    expect(state()).toMatchObject({ activeTabId: "library", readerTabs: [] });
  });
});

describe("library state", () => {
  it("maintains selection and focus and resets both when the collection changes", () => {
    state().selectPaper("a");
    state().selectPaper("b", true);
    expect(state()).toMatchObject({ selectedPaperIds: ["a", "b"], focusedPaperId: "b" });
    state().selectPaper("b", true);
    expect(state()).toMatchObject({ selectedPaperIds: ["a"], focusedPaperId: "a" });
    state().setNavFilter({ kind: "folder", folderId: "research" });
    expect(state()).toMatchObject({ navFilter: { kind: "folder", folderId: "research" }, selectedPaperIds: [], focusedPaperId: null });
    state().selectPaper("c");
    state().setNavFilter({ kind: "tag", tagId: "review" });
    expect(state()).toMatchObject({ navFilter: { kind: "tag", tagId: "review" }, selectedPaperIds: [], focusedPaperId: null });
  });

  it("updates sort, inspector visibility, and persisted theme", () => {
    expect(state().inspectorOpen).toBe(true);
    state().toggleInspector();
    state().setSortBy("year");
    state().setSortOrder("asc");
    state().setTheme("dark");
    expect(state()).toMatchObject({ inspectorOpen: false, sortBy: "year", sortOrder: "asc", theme: "dark" });
    expect(localStorage.getItem("paperreader.theme")).toBe("dark");
  });
});
