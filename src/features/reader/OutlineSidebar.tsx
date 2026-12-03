import { ChevronRight, ListTree } from "lucide-react";
import { useState } from "react";
import { Button, EmptyState, ScrollArea } from "@/components/ui";
import type { PdfOutlineItem } from "@/core/pdf";
import { cn } from "@/lib/utils";

export function OutlineSidebar({ items, onJump }: { items: PdfOutlineItem[]; onJump: (page: number) => void }) {
  return (
    <aside aria-label="PDF 目录" className="flex w-48 shrink-0 flex-col border-r border-border bg-surface xl:w-56">
      <h2 className="border-b border-border px-4 py-3 text-sm font-semibold">目录</h2>
      <ScrollArea tabIndex={-1} className="flex-1 px-2 py-2">
        {items.length > 0 ? <OutlineNodes items={items} onJump={onJump} /> : (
          <EmptyState icon={<ListTree />} title="暂无目录" className="px-2" />
        )}
      </ScrollArea>
    </aside>
  );
}

function OutlineNodes({ items, onJump }: { items: PdfOutlineItem[]; onJump: (page: number) => void }) {
  return (
    <ul className="space-y-0.5">
      {items.map((item, index) => (
        <OutlineNode key={index} item={item} onJump={onJump} />
      ))}
    </ul>
  );
}

function OutlineNode({ item, onJump }: { item: PdfOutlineItem; onJump: (page: number) => void }) {
  const [open, setOpen] = useState(true);
  const { pageNum } = item;
  return (
    <li>
      <div className="flex min-w-0 items-start rounded-md hover:bg-muted/70">
        {item.children.length > 0 ? (
          <Button size="icon" variant="ghost" className="size-7 text-muted-foreground"
            aria-expanded={open} aria-label={`${open ? "折叠" : "展开"}${item.title}`} onClick={() => setOpen(!open)}>
            <ChevronRight aria-hidden="true" className={cn("size-3! motion-safe:transition-transform", open && "rotate-90")} />
          </Button>
        ) : <span className="w-3 shrink-0" />}
        {pageNum !== null ? (
          <button type="button" className="min-w-0 flex-1 cursor-pointer rounded-md px-1.5 py-1.5 text-left text-xs"
            onClick={() => onJump(pageNum)}>
            <span className="flex items-start justify-between gap-2">
              <span className="wrap-anywhere">{item.title}</span>
              <span className="shrink-0 tabular-nums text-muted-foreground">{pageNum}</span>
            </span>
          </button>
        ) : <span className="min-w-0 flex-1 px-1.5 py-1.5 text-xs wrap-anywhere text-muted-foreground">{item.title}</span>}
      </div>
      {open && item.children.length > 0 && (
        <div className="ml-3 border-l border-border pl-1">
          <OutlineNodes items={item.children} onJump={onJump} />
        </div>
      )}
    </li>
  );
}
