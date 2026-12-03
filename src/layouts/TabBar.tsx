import { BookOpen, FileText, Monitor, Moon, Search, Sun, Upload, X } from "lucide-react";
import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { Button } from "@/components/ui";
import { getPlatformShortcutLabel } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ReaderTab, Theme } from "@/stores/workspaceStore";

const themes = {
  system: { label: "跟随系统", icon: Monitor, next: "light" },
  light: { label: "浅色", icon: Sun, next: "dark" },
  dark: { label: "深色", icon: Moon, next: "system" },
} as const;

interface TabBarProps {
  readerTabs: ReaderTab[];
  activeTabId: string;
  onActivate: (tabId: string) => void;
  onClose: (tabId: string) => void;
  onSearch: () => void;
  onImport: () => void;
  theme: Theme;
  onThemeChange: (theme: Theme) => void;
  browserPreview: boolean;
}

export function TabBar({
  readerTabs, activeTabId, onActivate, onClose, onSearch, onImport, theme, onThemeChange, browserPreview,
}: TabBarProps) {
  const activeButton = useRef<HTMLButtonElement>(null);
  const { icon: ThemeIcon, label: themeLabel, next } = themes[theme];

  useLayoutEffect(() => {
    activeButton.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [activeTabId]);

  function navigate(event: KeyboardEvent<HTMLButtonElement>, id: string) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    const ids = ["library", ...readerTabs.map((tab) => tab.id)];
    const index = ids.indexOf(id);
    const target = event.key === "Home" ? 0 : event.key === "End" ? ids.length - 1
      : (index + (event.key === "ArrowLeft" ? -1 : 1) + ids.length) % ids.length;
    event.preventDefault();
    onActivate(ids[target]);
    document.getElementById(`tab-${ids[target]}`)?.focus();
  }

  const tabStyle = "relative flex h-full min-w-0 cursor-pointer items-center gap-2 border-t-2 border-t-transparent px-3 text-sm focus-visible:outline-offset-[-3px]";
  const activeStyle = "border-t-accent bg-surface-elevated font-semibold text-foreground";
  const inactiveStyle = "text-muted-foreground hover:bg-muted hover:text-foreground";

  return (
    <header className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border bg-background pr-2.5">
      <div role="tablist" aria-label="工作区标签页" className="flex h-full min-w-0 flex-1 items-stretch">
        <button ref={activeTabId === "library" ? activeButton : undefined} type="button" role="tab"
          id="tab-library" aria-controls="workspace-library" aria-selected={activeTabId === "library"}
          tabIndex={activeTabId === "library" ? 0 : -1}
          className={cn(tabStyle, "shrink-0 border-r border-r-border pr-4 pl-4",
            activeTabId === "library" ? activeStyle : inactiveStyle,
          )}
          onClick={() => onActivate("library")} onKeyDown={(event) => navigate(event, "library")}
        >
          <BookOpen aria-hidden="true" className="size-4 shrink-0 text-accent" />文献库
        </button>
        <div className="flex min-w-0 overflow-x-auto overflow-y-hidden [scrollbar-width:none]">
          {readerTabs.map((tab) => {
            const active = activeTabId === tab.id;
            return (
              <div key={tab.id}
                className={cn("group flex w-41 shrink-0 items-center border-r border-r-border pr-1.5 xl:w-48",
                  active ? "bg-surface-elevated" : "hover:bg-muted",
                )}
                onMouseDown={(event) => { if (event.button === 1) event.preventDefault(); }}
                onAuxClick={(event) => {
                  if (event.button === 1) { event.preventDefault(); onClose(tab.id); }
                }}
              >
                <button ref={active ? activeButton : undefined} type="button" role="tab" id={`tab-${tab.id}`}
                  aria-controls={`workspace-${tab.id}`} aria-selected={active} tabIndex={active ? 0 : -1}
                  className={cn(tabStyle, "flex-1 pr-1", active ? activeStyle : inactiveStyle)}
                  title={tab.title} onClick={() => onActivate(tab.id)} onKeyDown={(event) => navigate(event, tab.id)}
                >
                  <FileText aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="min-w-0 truncate">{tab.title}</span>
                </button>
                <Button variant="ghost" size="icon" className="size-6 text-muted-foreground"
                  aria-label={`关闭 ${tab.title}`} title="关闭标签页" onClick={() => onClose(tab.id)}>
                  <X aria-hidden="true" className="size-3.5!" />
                </Button>
              </div>
            );
          })}
        </div>
      </div>
      <div aria-label="工作区工具" className="flex shrink-0 items-center gap-1.5">
        {browserPreview && <span className="mr-1 hidden rounded border border-border px-1.5 py-0.5 text-[11px] text-muted-foreground min-[750px]:inline">浏览器预览模式</span>}
        <Button size="sm" variant="ghost" className="h-7 rounded-full border border-border bg-surface px-2.5 text-muted-foreground"
          onClick={onSearch} aria-label="搜索文献">
          <Search aria-hidden="true" /><span>搜索文献…</span>
          <kbd className="ml-1 hidden rounded bg-muted px-1 py-0.5 text-[10px] leading-none min-[700px]:inline">
            {getPlatformShortcutLabel("K")}
          </kbd>
        </Button>
        <Button size="sm" className="h-7" onClick={onImport} title={browserPreview ? "导入演示 PDF" : undefined}>
          <Upload aria-hidden="true" />导入 PDF
        </Button>
        <Button variant="ghost" size="icon" className="size-7 text-muted-foreground"
          title={`主题：${themeLabel}。切换为${themes[next].label}`}
          aria-label={`主题：${themeLabel}，切换为${themes[next].label}`} onClick={() => onThemeChange(next)}>
          <ThemeIcon aria-hidden="true" />
        </Button>
      </div>
    </header>
  );
}
