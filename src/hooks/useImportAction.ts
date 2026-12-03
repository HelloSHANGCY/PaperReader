import { useCallback, useRef } from "react";
import { isTauriRuntime, pickPdfFiles } from "@/lib/ipc";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { notifyError, useImportPdfs } from "./useLibraryQueries";

export function useImportAction() {
  const { mutate: importPdfs } = useImportPdfs();
  const picking = useRef(false);

  return useCallback(async () => {
    if (picking.current) return;
    const { navFilter } = useWorkspaceStore.getState();
    const folderId = navFilter.kind === "folder" ? navFilter.folderId : null;
    picking.current = true;
    try {
      const paths = isTauriRuntime()
        ? await pickPdfFiles()
        : [`/demo/演示文献-${Date.now()}.pdf`];
      if (paths.length) importPdfs({ paths, folderId });
    } catch (error) {
      notifyError(error);
    } finally {
      picking.current = false;
    }
  }, [importPdfs]);
}
