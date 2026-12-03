import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CircleAlert } from "lucide-react";
import { Component, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { Button, EmptyState } from "@/components/ui";
import { PaperInspector } from "@/features/inspector/PaperInspector";
import { LibrarySidebar } from "@/features/library/LibrarySidebar";
import { PaperListPane } from "@/features/library/PaperListPane";
import { SearchDialog } from "@/features/search/SearchDialog";
import { useBackendEvents } from "@/hooks/useBackendEvents";
import { useImportAction } from "@/hooks/useImportAction";
import { DesktopShell, LibraryLayout } from "@/layouts/DesktopShell";
import { isTauriRuntime } from "@/lib/ipc";
import { cn } from "@/lib/utils";
import { useWorkspaceStore } from "@/stores/workspaceStore";

const ReaderWorkspace = lazy(() => import("@/features/reader/ReaderWorkspace"));

export function App() {
  const [client] = useState(() => new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false },
    },
  }));

  return (
    <QueryClientProvider client={client}>
      <WorkspaceErrorBoundary>
        <ThemeManager />
        <Workspace />
      </WorkspaceErrorBoundary>
    </QueryClientProvider>
  );
}

function Workspace() {
  const readerTabs = useWorkspaceStore((state) => state.readerTabs);
  const activeTab = useWorkspaceStore((state) => state.activeTabId);
  const activate = useWorkspaceStore((state) => state.activateTab);
  const close = useWorkspaceStore((state) => state.closeTab);
  const inspectorOpen = useWorkspaceStore((state) => state.inspectorOpen);
  const searchOpen = useWorkspaceStore((state) => state.searchOpen);
  const setSearchOpen = useWorkspaceStore((state) => state.setSearchOpen);
  const theme = useWorkspaceStore((state) => state.theme);
  const setTheme = useWorkspaceStore((state) => state.setTheme);
  const [searchSeed, setSearchSeed] = useState("");
  const dropActive = useBackendEvents();
  const importPdfs = useImportAction();
  const browserPreview = !isTauriRuntime();
  const openSearch = useCallback((value = "") => {
    if (!useWorkspaceStore.getState().searchOpen) {
      setSearchSeed(value);
      setSearchOpen(true);
    }
  }, [setSearchOpen]);

  useEffect(() => {
    function shortcuts(event: KeyboardEvent) {
      if ((!event.metaKey && !event.ctrlKey) || event.altKey || event.shiftKey || event.isComposing) return;
      const key = event.key.toLowerCase();
      if (key === "k") {
        event.preventDefault();
        openSearch();
      } else if (key === "w") {
        const { activeTabId } = useWorkspaceStore.getState();
        if (activeTabId !== "library") {
          event.preventDefault();
          close(activeTabId);
        }
      } else if (key === "1") {
        event.preventDefault();
        activate("library");
      } else if (key === "o" && !browserPreview) {
        event.preventDefault();
        void importPdfs();
      }
    }
    window.addEventListener("keydown", shortcuts);
    return () => window.removeEventListener("keydown", shortcuts);
  }, [activate, browserPreview, close, importPdfs, openSearch]);

  return (
    <DesktopShell
      tabs={{
        readerTabs, activeTabId: activeTab, onActivate: activate, onClose: close,
        onSearch: () => openSearch(), onImport: importPdfs, theme, onThemeChange: setTheme, browserPreview,
      }}
      dropActive={dropActive}
      search={searchOpen && <SearchDialog initialQuery={searchSeed} onClose={() => setSearchOpen(false)} />}
    >
      <div role="tabpanel" id="workspace-library" aria-labelledby="tab-library"
        hidden={activeTab !== "library"} className={cn("h-full min-h-0", activeTab !== "library" && "hidden")}>
        <LibraryLayout
          sidebar={<LibrarySidebar />}
          list={<PaperListPane onImport={importPdfs} onSearch={openSearch} />}
          inspector={inspectorOpen && <PaperInspector />}
        />
      </div>
      {readerTabs.map((tab) => (
        <div key={tab.id} role="tabpanel" id={`workspace-${tab.id}`} aria-labelledby={`tab-${tab.id}`}
          hidden={activeTab !== tab.id} className={cn("h-full min-h-0", activeTab !== tab.id && "hidden")}>
          <WorkspaceErrorBoundary>
            <Suspense fallback={<EmptyState role="status" title="正在加载阅读器…" />}>
              <ReaderWorkspace tab={tab} />
            </Suspense>
          </WorkspaceErrorBoundary>
        </div>
      ))}
    </DesktopShell>
  );
}

function ThemeManager() {
  const theme = useWorkspaceStore((state) => state.theme);
  useLayoutEffect(() => {
    const system = window.matchMedia?.("(prefers-color-scheme: dark)");
    const sync = () => document.documentElement.classList.toggle("dark", theme === "dark" || (theme === "system" && !!system?.matches));
    sync();
    if (theme === "system") system?.addEventListener?.("change", sync);
    return () => system?.removeEventListener?.("change", sync);
  }, [theme]);
  return null;
}

class WorkspaceErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return <EmptyState role="alert" className="pt-16" icon={<CircleAlert />}
        title="工作区遇到错误" description={this.state.error.message}
        action={<Button onClick={() => this.setState({ error: null })}>重新加载</Button>} />;
    }
    return this.props.children;
  }
}

export default App;
