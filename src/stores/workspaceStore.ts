import { create } from "zustand";
import { clampNormalized } from "@/core/pdf/coordinates";
import type { PaperSortBy, SortOrder } from "@/lib/ipc";

export type Theme = "system" | "light" | "dark";
export type NavFilter =
  | { kind: "all" | "unread" | "reading" | "read" | "starred" | "trash" }
  | { kind: "folder"; folderId: string }
  | { kind: "tag"; tagId: string };

export interface ReaderTab {
  id: string;
  paperId: string;
  title: string;
  targetPage?: number;
  targetScroll?: number;
  highlightQuery?: string;
  jumpToken: number;
}

interface TabTarget {
  page?: number;
  scroll?: number;
  highlightQuery?: string;
}

export interface ToastMessage {
  message: string;
  tone?: "success" | "error" | "info";
}

interface Toast extends ToastMessage {
  id: number;
}

interface ImportProgress {
  completed: number;
  total: number;
  currentFile: string;
}

interface WorkspaceState {
  readerTabs: ReaderTab[];
  activeTabId: string;
  activateTab: (tabId: string) => void;
  openPaperTab: (paperId: string, title: string, options?: TabTarget) => void;
  closeTab: (tabId: string) => void;
  updateTabTitle: (paperId: string, title: string) => void;
  navFilter: NavFilter;
  setNavFilter: (filter: NavFilter) => void;
  selectedPaperIds: string[];
  focusedPaperId: string | null;
  selectPaper: (paperId: string, toggle?: boolean) => void;
  clearSelection: () => void;
  removeFromSelection: (paperIds: string[]) => void;
  sortBy: PaperSortBy;
  sortOrder: SortOrder;
  setSortBy: (sortBy: PaperSortBy) => void;
  setSortOrder: (sortOrder: SortOrder) => void;
  inspectorOpen: boolean;
  toggleInspector: () => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  importProgress: ImportProgress | null;
  setImportProgress: (progress: ImportProgress | null) => void;
  toasts: Toast[];
  pushToast: (toast: ToastMessage) => void;
  dismissToast: (id: number) => void;
}

const THEME_KEY = "paperreader.theme";
const emptySelection = { selectedPaperIds: [], focusedPaperId: null };
let nextToastId = 0;

function storedTheme(): Theme {
  try {
    const value = window.localStorage.getItem(THEME_KEY);
    if (value === "light" || value === "dark") return value;
  } catch {
    // Storage can be unavailable in private or embedded sessions.
  }
  return "system";
}

export const useWorkspaceStore = create<WorkspaceState>((set) => ({
  readerTabs: [],
  activeTabId: "library",
  activateTab: (tabId) => set((state) => tabId === "library" || state.readerTabs.some(({ id }) => id === tabId)
    ? { activeTabId: tabId }
    : state),
  openPaperTab: (paperId, title, options) => set((state) => {
    const existing = state.readerTabs.find((tab) => tab.paperId === paperId);
    const tab: ReaderTab = {
      id: existing?.id ?? `reader-${paperId}`,
      paperId,
      title,
      targetPage: options?.page,
      targetScroll: options?.scroll === undefined ? undefined : clampNormalized(options.scroll),
      highlightQuery: options?.highlightQuery,
      jumpToken: (existing?.jumpToken ?? 0) + 1,
    };
    return {
      readerTabs: existing
        ? state.readerTabs.map((current) => current.id === tab.id ? tab : current)
        : [...state.readerTabs, tab],
      activeTabId: tab.id,
    };
  }),
  closeTab: (tabId) => set((state) => {
    const index = state.readerTabs.findIndex(({ id }) => id === tabId);
    if (index === -1) return state;
    const readerTabs = state.readerTabs.filter(({ id }) => id !== tabId);
    return {
      readerTabs,
      activeTabId: state.activeTabId === tabId
        ? readerTabs[index]?.id ?? readerTabs[index - 1]?.id ?? "library"
        : state.activeTabId,
    };
  }),
  updateTabTitle: (paperId, title) => set((state) => (
    state.readerTabs.some((tab) => tab.paperId === paperId && tab.title !== title)
      ? { readerTabs: state.readerTabs.map((tab) => tab.paperId === paperId ? { ...tab, title } : tab) }
      : state
  )),
  navFilter: { kind: "all" },
  setNavFilter: (navFilter) => set({ navFilter, ...emptySelection }),
  ...emptySelection,
  selectPaper: (paperId, toggle = false) => set((state) => {
    if (!toggle) return { selectedPaperIds: [paperId], focusedPaperId: paperId };
    if (!state.selectedPaperIds.includes(paperId)) {
      return { selectedPaperIds: [...state.selectedPaperIds, paperId], focusedPaperId: paperId };
    }
    const selectedPaperIds = state.selectedPaperIds.filter((id) => id !== paperId);
    const focusedPaperId = state.focusedPaperId === paperId
      ? selectedPaperIds.at(-1) ?? null
      : state.focusedPaperId;
    return { selectedPaperIds, focusedPaperId };
  }),
  clearSelection: () => set(emptySelection),
  removeFromSelection: (paperIds) => set((state) => {
    const removed = new Set(paperIds);
    const selectedPaperIds = state.selectedPaperIds.filter((id) => !removed.has(id));
    if (selectedPaperIds.length === state.selectedPaperIds.length) return state;
    return {
      selectedPaperIds,
      focusedPaperId: state.focusedPaperId && !removed.has(state.focusedPaperId)
        ? state.focusedPaperId : selectedPaperIds.at(-1) ?? null,
    };
  }),
  sortBy: "addedAt",
  sortOrder: "desc",
  setSortBy: (sortBy) => set({ sortBy }),
  setSortOrder: (sortOrder) => set({ sortOrder }),
  inspectorOpen: true,
  toggleInspector: () => set((state) => ({ inspectorOpen: !state.inspectorOpen })),
  searchOpen: false,
  setSearchOpen: (searchOpen) => set({ searchOpen }),
  theme: storedTheme(),
  setTheme: (theme) => {
    set({ theme });
    try {
      window.localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Theme changes still apply for the current session.
    }
  },
  importProgress: null,
  setImportProgress: (importProgress) => set({ importProgress }),
  toasts: [],
  pushToast: (toast) => set((state) => ({
    toasts: [...state.toasts.slice(-3), { ...toast, id: ++nextToastId }],
  })),
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
}));
