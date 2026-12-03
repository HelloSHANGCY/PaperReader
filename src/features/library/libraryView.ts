import {
  BookOpen, Bookmark, BookOpenCheck, Circle, Star, Trash2,
} from "lucide-react";
import type { FolderNode_Serialize, LibraryStats, PaperListQuery, TagItem } from "@/lib/ipc";
import type { NavFilter } from "@/stores/workspaceStore";

type CollectionKey = Exclude<NavFilter["kind"], "folder" | "tag">;

export const collections = {
  all: { label: "全部文献", icon: BookOpen, count: "totalPapers" },
  unread: { label: "未读", icon: Circle, count: "unreadPapers" },
  reading: { label: "在读", icon: Bookmark, count: "readingPapers" },
  read: { label: "已读", icon: BookOpenCheck, count: "readPapers" },
  starred: { label: "星标", icon: Star, count: "starredPapers" },
  trash: { label: "回收站", icon: Trash2, count: "trashPapers" },
} satisfies Record<CollectionKey, { label: string; icon: typeof BookOpen; count: keyof LibraryStats }>;

export const collectionKeys: CollectionKey[] = ["all", "unread", "reading", "read", "starred", "trash"];

export function flattenFolders(nodes: FolderNode_Serialize[], prefix = ""): { id: string; label: string }[] {
  return nodes.flatMap((node) => {
    const label = prefix ? `${prefix} / ${node.name}` : node.name;
    return [{ id: node.id, label }, ...flattenFolders(node.children, label)];
  });
}

export function collectionTitle(filter: NavFilter, folders: FolderNode_Serialize[], tags: TagItem[]) {
  switch (filter.kind) {
    case "folder": return flattenFolders(folders).find(({ id }) => id === filter.folderId)?.label ?? "文件夹";
    case "tag": return tags.find(({ id }) => id === filter.tagId)?.name ?? "标签";
    default: return collections[filter.kind].label;
  }
}

export function collectionQuery(filter: NavFilter): PaperListQuery {
  switch (filter.kind) {
    case "folder": return { folderId: filter.folderId };
    case "tag": return { tagId: filter.tagId };
    case "starred": return { starredOnly: true };
    case "trash": return { onlyDeleted: true };
    case "all": return {};
    default: return { readStatus: filter.kind };
  }
}

export const PAPER_DRAG_TYPE = "application/x-paperreader-paper-ids";

export function readDraggedPaperIds(transfer: DataTransfer): string[] {
  try {
    const value: unknown = JSON.parse(transfer.getData(PAPER_DRAG_TYPE));
    return Array.isArray(value)
      ? [...new Set(value.filter((id): id is string => typeof id === "string" && id.length > 0))]
      : [];
  } catch {
    return [];
  }
}
