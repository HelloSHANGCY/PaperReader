import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react";
import { isTauriRuntime } from "@/lib/ipc";

interface PaperDrag {
  pointerId: number;
  startX: number;
  startY: number;
  paperIds: string[];
  active: boolean;
  folder: HTMLElement | null;
}

function folderAt(x: number, y: number): HTMLElement | null {
  return document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-paper-drop-folder]") ?? null;
}

function highlightFolder(drag: PaperDrag, folder: HTMLElement | null) {
  if (drag.folder === folder) return;
  drag.folder?.removeAttribute("data-paper-drop-active");
  folder?.setAttribute("data-paper-drop-active", "true");
  drag.folder = folder;
}

export function usePaperPointerDrag(assign: (paperIds: string[], folderId: string) => void) {
  const dragRef = useRef<PaperDrag | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => () => {
    if (dragRef.current) highlightFolder(dragRef.current, null);
  }, []);

  // Tauri replaces WebView2's HTML5 drop target to receive files from Explorer.
  if (!isTauriRuntime() || !/^win/i.test(navigator.platform)) return null;

  function finish(event: PointerEvent<HTMLButtonElement>, cancelled = false) {
    const drag = dragRef.current;
    if (drag?.pointerId !== event.pointerId) return;
    dragRef.current = null;
    highlightFolder(drag, null);
    if (!drag.active) return;
    suppressClick.current = true;
    if (cancelled) return;
    const folderId = folderAt(event.clientX, event.clientY)?.dataset.paperDropFolder;
    if (folderId) assign(drag.paperIds, folderId);
  }

  function ignoreDragClick(event: MouseEvent<HTMLButtonElement>) {
    if (event.detail && suppressClick.current) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  return (paperIds: string[]) => ({
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.button !== 0 || !event.isPrimary || dragRef.current) return;
      suppressClick.current = false;
      event.currentTarget.setPointerCapture(event.pointerId);
      dragRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        paperIds,
        active: false,
        folder: null,
      };
    },
    onPointerMove(event: PointerEvent<HTMLButtonElement>) {
      const drag = dragRef.current;
      if (drag?.pointerId !== event.pointerId) return;
      if (!drag.active && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return;
      drag.active = true;
      highlightFolder(drag, folderAt(event.clientX, event.clientY));
    },
    onPointerUp: finish,
    onPointerCancel: (event: PointerEvent<HTMLButtonElement>) => finish(event, true),
    onLostPointerCapture: (event: PointerEvent<HTMLButtonElement>) => finish(event, true),
    onClickCapture: ignoreDragClick,
    onDoubleClickCapture: ignoreDragClick,
  });
}
