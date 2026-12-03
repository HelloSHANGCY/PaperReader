import { skipToken, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { clampNormalized } from "@/core/pdf/coordinates";
import {
  ipc,
  type FolderNode_Serialize,
  type MetadataIdentifier,
  type PaperDetail_Serialize,
  type PaperListQuery,
  type PaperMetadataPatch_Deserialize,
  type ReadStatus,
  type SearchQuery,
} from "@/lib/ipc";
import { useWorkspaceStore } from "@/stores/workspaceStore";

export const libraryKeys = {
  all: ["library"] as const,
  stats: ["library", "stats"] as const,
  folders: ["library", "folders"] as const,
  tags: ["library", "tags"] as const,
  papers: ["library", "papers"] as const,
  details: ["library", "detail"] as const,
  detail: (paperId: string | null) => ["library", "detail", paperId] as const,
  search: ["library", "search"] as const,
  root: ["library", "root"] as const,
};

export function useLibraryStats() {
  return useQuery({ queryKey: libraryKeys.stats, queryFn: ipc.getLibraryStats });
}

export function useFolders() {
  return useQuery({ queryKey: libraryKeys.folders, queryFn: ipc.listFolders });
}

export function useTags() {
  return useQuery({ queryKey: libraryKeys.tags, queryFn: ipc.listTags });
}

export function usePapers(query: PaperListQuery) {
  return useQuery({ queryKey: [...libraryKeys.papers, query], queryFn: () => ipc.listPapers(query) });
}

export function usePaperDetail(paperId: string | null) {
  return useQuery({
    queryKey: libraryKeys.detail(paperId),
    queryFn: paperId === null ? skipToken : () => ipc.getPaperDetail(paperId),
  });
}

export function useSearchLibrary(query: SearchQuery, enabled: boolean) {
  return useQuery({
    queryKey: [...libraryKeys.search, query],
    queryFn: () => ipc.searchLibrary(query),
    enabled: enabled && !!query.query.trim(),
  });
}

export function useLibraryRoot() {
  return useQuery({ queryKey: libraryKeys.root, queryFn: ipc.getLibraryRoot, staleTime: Infinity });
}

export function errorMessage(error: unknown): string {
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    return error.message;
  }
  return "操作失败，请重试";
}

function notify(message: string, tone: "success" | "error" | "info" = "success") {
  useWorkspaceStore.getState().pushToast({ message, tone });
}

export function notifyError(error: unknown) {
  notify(errorMessage(error), "error");
}

export function invalidatePaperQueries(client: QueryClient, ids?: string[]) {
  const detailKeys = ids ? ids.map(libraryKeys.detail) : [libraryKeys.details];
  return Promise.all([
    libraryKeys.papers, libraryKeys.stats, libraryKeys.search,
    libraryKeys.folders, libraryKeys.tags, ...detailKeys,
  ].map((queryKey) => client.invalidateQueries({ queryKey })));
}

function syncPaper(client: QueryClient, paper: PaperDetail_Serialize) {
  client.setQueryData(libraryKeys.detail(paper.id), paper);
  useWorkspaceStore.getState().updateTabTitle(paper.id, paper.title);
}

export function useImportPdfs() {
  const client = useQueryClient();
  return useMutation({
    scope: { id: "pdf-import" },
    mutationFn: async ({ paths, folderId }: { paths: string[]; folderId: string | null }) => {
      const { setImportProgress } = useWorkspaceStore.getState();
      setImportProgress({ completed: 0, total: paths.length, currentFile: paths[0] ?? "" });
      try {
        return await ipc.importPdfs(paths, folderId);
      } finally {
        setImportProgress(null);
      }
    },
    onSuccess: (result) => {
      const summary = `已导入 ${result.imported} 篇 · 重复 ${result.duplicates} 篇 · 失败 ${result.failed} 篇`;
      const firstError = result.items.find((item) => item.status === "failed")?.error;
      notify(firstError ? `${summary}\n${firstError}` : summary, result.failed ? "error" : "success");
    },
    onError: notifyError,
    onSettled: () => invalidatePaperQueries(client),
  });
}

function useMetadataMutation<T>(
  mutationFn: (variables: T) => Promise<PaperDetail_Serialize>,
  success: string | ((variables: T, paper: PaperDetail_Serialize) => string | undefined),
  scope?: { id: string },
) {
  const client = useQueryClient();
  return useMutation({
    scope,
    mutationFn,
    onSuccess: (paper, variables) => {
      syncPaper(client, paper);
      const message = typeof success === "string" ? success : success(variables, paper);
      if (message) notify(message);
      return invalidatePaperQueries(client, [paper.id]);
    },
    onError: notifyError,
  });
}

const paperWriteScope = (paperId: string) => ({ id: `paper-write:${paperId}` });

export function useUpdatePaperMetadata(paperId: string) {
  return useMetadataMutation(
    (patch: PaperMetadataPatch_Deserialize) => ipc.updatePaperMetadata(paperId, patch),
    (patch) => {
      if (patch.starred !== undefined) return patch.starred ? "已添加星标" : "已取消星标";
      if (patch.readStatus !== undefined) return "阅读状态已更新";
      return "元数据已保存";
    },
    paperWriteScope(paperId),
  );
}

export function useEnrichPaperMetadata() {
  return useMetadataMutation(
    ({ paperId, identifier, force }: { paperId: string; identifier: MetadataIdentifier | null; force: boolean }) =>
      ipc.enrichPaperMetadata(paperId, identifier, force),
    (_, paper) => paper.metadataStatus === "manual" ? "已保留手动编辑的元数据" : "已补全元数据",
  );
}

export function useReindexPaper() {
  return useMetadataMutation(
    ipc.reindexPaper,
    (_, paper) => {
      if (paper.fulltextStatus === "failed") {
        notify("正文索引失败", "error");
        return;
      }
      return paper.fulltextStatus === "indexed" ? "正文索引已更新" : "已请求重新索引";
    },
  );
}

export interface ReadingProgress {
  page: number;
  scroll: number;
  readStatus?: ReadStatus;
}

export function useUpdateReadingProgress(paperId: string) {
  const client = useQueryClient();
  const queryKey = libraryKeys.detail(paperId);
  return useMutation({
    scope: paperWriteScope(paperId),
    mutationFn: ({ page, scroll, readStatus }: ReadingProgress) => {
      const current = client.getQueryData<PaperDetail_Serialize>(queryKey);
      const nextStatus = readStatus ?? (page > 1 && current?.readStatus === "unread" ? "reading" : null);
      return ipc.updateReadingProgress(paperId, page, clampNormalized(scroll), nextStatus);
    },
    onSuccess: (paper, { readStatus }) => {
      client.setQueryData<PaperDetail_Serialize>(queryKey, (current) => current ? {
        ...current,
        lastReadPage: paper.lastReadPage,
        lastReadScroll: paper.lastReadScroll,
        readStatus: paper.readStatus,
        updatedAt: paper.updatedAt,
      } : paper);
      if (readStatus !== undefined) notify("阅读状态已更新");
      return Promise.all([
        client.invalidateQueries({ queryKey: libraryKeys.papers }),
        client.invalidateQueries({ queryKey: libraryKeys.stats }),
      ]);
    },
    onError: notifyError,
  });
}

function usePaperCollectionMutation<T>(
  mutationFn: (variables: T) => Promise<unknown>,
  message: string | ((variables: T) => string),
  onSuccess?: (variables: T) => void,
  affectedPapers?: (variables: T) => string[],
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (_result, variables) => {
      onSuccess?.(variables);
      notify(typeof message === "string" ? message : message(variables));
    },
    onError: notifyError,
    onSettled: (_result, _error, variables) => invalidatePaperQueries(client, affectedPapers?.(variables)),
  });
}

export function useDeletePapers() {
  return usePaperCollectionMutation(
    ({ paperIds, permanent }: { paperIds: string[]; permanent?: boolean }) => ipc.deletePapers(paperIds, permanent),
    ({ permanent }) => permanent ? "文献已永久删除" : "文献已移入回收站",
    ({ paperIds }) => {
      const workspace = useWorkspaceStore.getState();
      workspace.removeFromSelection(paperIds);
      for (const tab of workspace.readerTabs) {
        if (paperIds.includes(tab.paperId)) workspace.closeTab(tab.id);
      }
    },
    ({ paperIds }) => paperIds,
  );
}

export function useRestorePapers() {
  return usePaperCollectionMutation(
    ipc.restorePapers,
    "文献已恢复",
    (paperIds) => useWorkspaceStore.getState().removeFromSelection(paperIds),
    (paperIds) => paperIds,
  );
}

export function useExportBibtex() {
  return useMutation({
    mutationFn: async (paperIds: string[]) => {
      const bibtex = await ipc.exportBibtex(paperIds);
      await copyText(bibtex);
      return bibtex;
    },
    onSuccess: () => notify("BibTeX 已复制"),
    onError: notifyError,
  });
}

async function copyText(text: string) {
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Embedded webviews may expose the API but reject an asynchronous write.
    }
  }
  const focused = document.activeElement;
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  field.className = "fixed -left-full top-0";
  field.tabIndex = -1;
  document.body.append(field);
  try {
    field.select();
    if (!document.execCommand?.("copy")) throw new Error("无法访问剪贴板");
  } finally {
    field.remove();
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  }
}

export function useCreateFolder() {
  return usePaperCollectionMutation(
    ({ name, parentId }: { name: string; parentId: string | null }) => ipc.createFolder(name, parentId),
    "文件夹已创建",
  );
}

export function useRenameFolder() {
  return usePaperCollectionMutation(
    ({ folderId, name }: { folderId: string; name: string }) => ipc.renameFolder(folderId, name),
    "文件夹已重命名",
  );
}

export function useMoveFolder() {
  return usePaperCollectionMutation(
    ({ folderId, parentId }: { folderId: string; parentId: string | null }) => ipc.moveFolder(folderId, parentId),
    "文件夹已移动",
  );
}

export function useDeleteFolder() {
  const client = useQueryClient();
  return usePaperCollectionMutation(ipc.deleteFolder, "文件夹已删除", (folderId) => {
    const workspace = useWorkspaceStore.getState();
    const { navFilter } = workspace;
    if (navFilter.kind !== "folder") return;
    const folders = client.getQueryData<FolderNode_Serialize[]>(libraryKeys.folders) ?? [];
    const contains = (nodes: FolderNode_Serialize[], id: string): boolean =>
      nodes.some((node) => node.id === id || contains(node.children, id));
    const find = (nodes: FolderNode_Serialize[]): FolderNode_Serialize | undefined => {
      for (const node of nodes) {
        if (node.id === folderId) return node;
        const child = find(node.children);
        if (child) return child;
      }
    };
    const subtree = find(folders);
    if (folderId === navFilter.folderId || (subtree && contains(subtree.children, navFilter.folderId))) {
      workspace.setNavFilter({ kind: "all" });
    }
  });
}

export function useAssignPaperToFolders() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ paperIds, folderIds }: { paperIds: string[]; folderIds: string[] }) => {
      const results = await Promise.allSettled(paperIds.map((id) => ipc.assignPaperToFolders(id, folderIds)));
      const failures = results.filter((result) => result.status === "rejected");
      if (failures.length === 1 && paperIds.length === 1) throw failures[0].reason;
      if (failures.length) throw new Error(`已添加 ${paperIds.length - failures.length} 篇，${failures.length} 篇添加失败`);
    },
    onSuccess: () => notify("已添加到文件夹"),
    onError: notifyError,
    onSettled: (_, __, { paperIds }) => invalidatePaperQueries(client, paperIds),
  });
}

export function useSetPaperFolders() {
  return usePaperCollectionMutation(
    ({ paperId, folderIds }: { paperId: string; folderIds: string[] }) => ipc.setPaperFolders(paperId, folderIds),
    "所属文件夹已更新", undefined, ({ paperId }) => [paperId],
  );
}

export function useCreateTag() {
  return usePaperCollectionMutation(
    ({ name, color }: { name: string; color: string }) => ipc.createTag(name, color),
    "标签已创建",
  );
}

export function useUpdateTag() {
  return usePaperCollectionMutation(
    ({ tagId, name, color }: { tagId: string; name?: string; color?: string }) => ipc.updateTag(tagId, name, color),
    "标签已更新",
  );
}

export function useDeleteTag() {
  return usePaperCollectionMutation(ipc.deleteTag, "标签已删除", (tagId) => {
    const workspace = useWorkspaceStore.getState();
    if (workspace.navFilter.kind === "tag" && workspace.navFilter.tagId === tagId) {
      workspace.setNavFilter({ kind: "all" });
    }
  });
}

export function useSetPaperTags() {
  return usePaperCollectionMutation(
    ({ paperId, tagIds }: { paperId: string; tagIds: string[] }) => ipc.setPaperTags(paperId, tagIds),
    "文献标签已更新", undefined, ({ paperId }) => [paperId],
  );
}
