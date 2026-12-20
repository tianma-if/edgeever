import {
  MAX_EDITABLE_TEXT_BYTES,
  type AssetCategory,
  type Resource,
  type ResourceFolder,
  type ResourceListItem,
  type ResourceStorageSummary,
} from "@edgeever/shared";
import type { ResourceInUseDetails } from "@/lib/asset-delete-references";
import type { AssetUploadItem } from "@/lib/asset-upload-batch";

export type AssetTab = "all" | AssetCategory;
export type LayoutMode = "grid" | "list";

export const ASSETS_LAYOUT_STORAGE_KEY = "assets_layout_mode";
export const ASSETS_NARROW_VIEWPORT_QUERY = "(max-width: 1023px)";
export const ASSET_SEARCH_HIT_LIMIT = 50;

export const readStoredLayoutMode = (): LayoutMode | null => {
  try {
    const stored = localStorage.getItem(ASSETS_LAYOUT_STORAGE_KEY);
    return stored === "grid" || stored === "list" ? stored : null;
  } catch {
    return null;
  }
};

// Without an explicit choice, narrow screens read better as a list and wide screens as a grid.
export const resolveLayoutMode = (): LayoutMode => {
  const stored = readStoredLayoutMode();
  if (stored) return stored;
  try {
    return window.matchMedia(ASSETS_NARROW_VIEWPORT_QUERY).matches ? "list" : "grid";
  } catch {
    return "grid";
  }
};

export type AssetEntry =
  | { type: "folder"; folder: ResourceFolder }
  | { type: "resource"; resource: ResourceListItem };
export type NameDialogState =
  | { mode: "create-folder"; parentId: string }
  | { mode: "rename-folder"; folder: ResourceFolder }
  | { mode: "rename-resource"; resource: ResourceListItem };
export type TextDocumentState = {
  resource: ResourceListItem;
  mode: "preview" | "edit";
};
export type ResourceDeleteBlock = {
  entry: Extract<AssetEntry, { type: "resource" }>;
  details: ResourceInUseDetails;
};
export type BlockedResourceDeleteState = {
  blocks: ResourceDeleteBlock[];
  otherFailureCount: number;
};

export const entryKey = (entry: AssetEntry) => `${entry.type}:${entry.type === "folder" ? entry.folder.id : entry.resource.id}`;
export const EMPTY_SUMMARY: ResourceStorageSummary = {
  totalCount: 0, totalBytes: 0, imageCount: 0, attachmentCount: 0, documentCount: 0, otherCount: 0,
};
export const canEditResource = (resource: ResourceListItem) => resource.editable && resource.byteSize <= MAX_EDITABLE_TEXT_BYTES;
export const countAssetUploadItems = (items: AssetUploadItem[]) => {
  const counts: Record<AssetUploadItem["status"], number> = {
    queued: 0, uploading: 0, succeeded: 0, failed: 0, skipped: 0,
  };
  for (const item of items) counts[item.status] += 1;
  return counts;
};
export const getUploadErrorMessage = (error: unknown) => {
  if (error instanceof Error) return error.message.trim() || null;
  if (typeof error === "string") return error.trim() || null;
  return null;
};
export const toResourceListItem = (resource: Resource): ResourceListItem => ({
  ...resource, memoTitle: null, memoExcerpt: null, memoDeleted: false,
});
