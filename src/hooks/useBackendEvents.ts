import { useQueryClient } from "@tanstack/react-query";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useEffect, useState } from "react";
import { ipc, isTauriRuntime } from "@/lib/ipc";
import { useWorkspaceStore } from "@/stores/workspaceStore";
import { invalidatePaperQueries, notifyError, useImportPdfs } from "./useLibraryQueries";

const isPdfPath = (path: string) => /\.pdf$/i.test(path);

export function useBackendEvents(): boolean {
  const client = useQueryClient();
  const [dropActive, setDropActive] = useState(false);
  const { mutate: importPdfs } = useImportPdfs();

  useEffect(() => {
    let disposed = false;
    const cleanups: (() => void)[] = [];
    const subscribe = (register: () => Promise<() => void>) => {
      void Promise.resolve().then(register).then((unlisten) => {
        if (disposed) unlisten();
        else cleanups.push(unlisten);
      }).catch((error: unknown) => {
        if (!disposed) notifyError(error);
      });
    };

    subscribe(() => ipc.onPaperUpdated(({ paperId, reason }) => {
      if (disposed) return;
      const workspace = useWorkspaceStore.getState();
      if (reason === "deleted" || reason === "restored") workspace.removeFromSelection([paperId]);
      if (reason === "deleted") {
        const tab = workspace.readerTabs.find((candidate) => candidate.paperId === paperId);
        if (tab) workspace.closeTab(tab.id);
      }
      void invalidatePaperQueries(client, [paperId]);
    }));
    subscribe(() => ipc.onPaperIndexed(({ paperId }) => {
      if (!disposed) void invalidatePaperQueries(client, [paperId]);
    }));
    subscribe(() => ipc.onImportProgress((progress) => {
      if (disposed) return;
      useWorkspaceStore.getState().setImportProgress(progress.completed < progress.total ? progress : null);
    }));

    if (isTauriRuntime()) {
      subscribe(() => getCurrentWebview().onDragDropEvent(({ payload }) => {
        if (disposed || payload.type === "over") return;
        if (payload.type === "enter") {
          setDropActive(payload.paths.some(isPdfPath));
          return;
        }
        setDropActive(false);
        if (payload.type === "drop") {
          const paths = payload.paths.filter(isPdfPath);
          const { navFilter } = useWorkspaceStore.getState();
          if (paths.length) importPdfs({ paths, folderId: navFilter.kind === "folder" ? navFilter.folderId : null });
        }
      }));
    }

    return () => {
      disposed = true;
      for (const unlisten of cleanups) unlisten();
    };
  }, [client, importPdfs]);

  return dropActive;
}
