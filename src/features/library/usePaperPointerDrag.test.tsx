import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import * as ipc from "@/lib/ipc";
import { usePaperPointerDrag } from "./usePaperPointerDrag";

const originalHitTest = Object.getOwnPropertyDescriptor(document, "elementFromPoint");

afterEach(() => {
  vi.restoreAllMocks();
  if (originalHitTest) Object.defineProperty(document, "elementFromPoint", originalHitTest);
  else Reflect.deleteProperty(document, "elementFromPoint");
});

it("assigns the dragged selection in Windows Tauri and keeps ordinary clicks working", () => {
  vi.spyOn(ipc, "isTauriRuntime").mockReturnValue(true);
  vi.spyOn(navigator, "platform", "get").mockReturnValue("Win32");
  const assign = vi.fn();
  const select = vi.fn();

  function LibraryDragSurface() {
    const dragHandlers = usePaperPointerDrag(assign);
    return (
      <>
        <button type="button" {...dragHandlers?.(["a", "b"])} onClick={select}>已选文献</button>
        <div data-paper-drop-folder="folder-a"><span>文件夹</span></div>
      </>
    );
  }

  render(<LibraryDragSurface />);
  const row = screen.getByRole("button", { name: "已选文献" });
  const folderLabel = screen.getByText("文件夹");
  const folder = folderLabel.parentElement;
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: () => folderLabel });
  row.setPointerCapture = vi.fn();

  function pointer(type: string, x: number) {
    const event = new MouseEvent(type, { bubbles: true, button: 0, clientX: x });
    return fireEvent(row, Object.assign(event, { pointerId: 1, isPrimary: true }));
  }

  pointer("pointerdown", 100);
  pointer("pointermove", 97);
  expect(folder).not.toHaveAttribute("data-paper-drop-active");
  pointer("pointermove", 20);
  expect(folder).toHaveAttribute("data-paper-drop-active", "true");
  pointer("pointerup", 20);
  fireEvent.click(row, { detail: 1 });
  expect(assign).toHaveBeenCalledExactlyOnceWith(["a", "b"], "folder-a");
  expect(folder).not.toHaveAttribute("data-paper-drop-active");
  expect(select).not.toHaveBeenCalled();

  pointer("pointerdown", 100);
  pointer("pointerup", 100);
  fireEvent.click(row, { detail: 1 });
  expect(select).toHaveBeenCalledTimes(1);
});
