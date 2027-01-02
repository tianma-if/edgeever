import {
  bookmarkRecordId,
  normalizeBookmarkUrl,
} from "./bookmark";
import { clipMemoTitle } from "./clip-title";
import { normalizeInstanceUrl } from "./extension";

export const BOOKMARK_TABLE_SETTINGS_KEY = "bookmarkTableSettings" as const;
export const BOOKMARK_SYNC_STATE_PREFIX = "bookmarkTableSyncState:" as const;

export interface BookmarkTableSettings {
  enabled: boolean;
  tableMemoId: string;
  notebookId: string;
  browserSyncEnabled: boolean;
  cloudAiEnabled: boolean;
}

export const DEFAULT_BOOKMARK_TABLE_SETTINGS: BookmarkTableSettings = {
  enabled: false,
  tableMemoId: "",
  notebookId: "",
  browserSyncEnabled: false,
  cloudAiEnabled: false,
};

export interface BrowserBookmarkTreeNode {
  id: string;
  parentId?: string;
  title?: string;
  url?: string;
  dateAdded?: number;
  children?: BrowserBookmarkTreeNode[];
}

export interface IndexedBrowserBookmarkNode {
  normalizedUrl: string;
  recordId: string;
  title: string;
  folderPath: string;
  dateAdded?: number;
}

export interface BookmarkSyncErrorInfo {
  code: string;
  message: string;
  upgradeUrl?: string | null;
  paused?: boolean;
}

export interface BookmarkSyncLocalState {
  nodes: Record<string, IndexedBrowserBookmarkNode>;
  aiClassifiedIds: Record<string, true>;
  lastSyncAt: string | null;
  lastSyncSummary: {
    totalBrowserBookmarks: number;
    added: number;
    updated: number;
    removed: number;
    aiClassified: number;
  } | null;
  lastError: BookmarkSyncErrorInfo | null;
}

export interface FlattenedBrowserBookmarkGroup {
  normalizedUrl: string;
  rawUrl: string;
  recordId: string;
  title: string;
  folderPath: string;
  addedDate: string;
  nodeIds: string[];
}

export function normalizeBookmarkTableSettings(raw: unknown): BookmarkTableSettings {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_BOOKMARK_TABLE_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    enabled: obj.enabled === true,
    tableMemoId: typeof obj.tableMemoId === "string" ? obj.tableMemoId.trim() : "",
    notebookId: typeof obj.notebookId === "string" ? obj.notebookId.trim() : "",
    browserSyncEnabled: obj.browserSyncEnabled === true,
    cloudAiEnabled: obj.cloudAiEnabled === true,
  };
}

export async function getBookmarkTableSettings(): Promise<BookmarkTableSettings> {
  const stored = await chrome.storage.local.get(BOOKMARK_TABLE_SETTINGS_KEY);
  return normalizeBookmarkTableSettings(stored?.[BOOKMARK_TABLE_SETTINGS_KEY]);
}

export async function saveBookmarkTableSettings(next: BookmarkTableSettings): Promise<void> {
  await chrome.storage.local.set({
    [BOOKMARK_TABLE_SETTINGS_KEY]: normalizeBookmarkTableSettings(next),
  });
}

function buildSyncStateKey(instanceUrl: string, tableMemoId: string): string {
  return `${BOOKMARK_SYNC_STATE_PREFIX}${normalizeInstanceUrl(instanceUrl)}::${tableMemoId.trim()}`;
}

export function createEmptyBookmarkSyncState(): BookmarkSyncLocalState {
  return {
    nodes: {},
    aiClassifiedIds: {},
    lastSyncAt: null,
    lastSyncSummary: null,
    lastError: null,
  };
}

export async function getBookmarkSyncLocalState(
  instanceUrl: string,
  tableMemoId: string,
): Promise<BookmarkSyncLocalState> {
  if (!instanceUrl.trim() || !tableMemoId.trim()) {
    return createEmptyBookmarkSyncState();
  }
  const key = buildSyncStateKey(instanceUrl, tableMemoId);
  const stored = await chrome.storage.local.get(key);
  const raw = stored?.[key];
  if (!raw || typeof raw !== "object") {
    return createEmptyBookmarkSyncState();
  }
  const obj = raw as Partial<BookmarkSyncLocalState>;
  return {
    nodes: obj.nodes && typeof obj.nodes === "object" ? obj.nodes : {},
    aiClassifiedIds:
      obj.aiClassifiedIds && typeof obj.aiClassifiedIds === "object" ? obj.aiClassifiedIds : {},
    lastSyncAt: typeof obj.lastSyncAt === "string" ? obj.lastSyncAt : null,
    lastSyncSummary: obj.lastSyncSummary ?? null,
    lastError: obj.lastError ?? null,
  };
}

export async function saveBookmarkSyncLocalState(
  instanceUrl: string,
  tableMemoId: string,
  state: BookmarkSyncLocalState,
): Promise<void> {
  if (!instanceUrl.trim() || !tableMemoId.trim()) return;
  const key = buildSyncStateKey(instanceUrl, tableMemoId);
  await chrome.storage.local.set({ [key]: state });
}

export function formatLocalCalendarDate(timestampMs?: number): string {
  const date =
    typeof timestampMs === "number" && Number.isFinite(timestampMs) && timestampMs > 0
      ? new Date(timestampMs)
      : new Date();
  const y = String(date.getFullYear()).padStart(4, "0");
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export async function flattenBrowserBookmarkTree(
  roots: readonly BrowserBookmarkTreeNode[],
): Promise<{
  nodes: Record<string, IndexedBrowserBookmarkNode>;
  groups: Map<string, FlattenedBrowserBookmarkGroup>;
}> {
  const nodes: Record<string, IndexedBrowserBookmarkNode> = {};
  const groups = new Map<string, FlattenedBrowserBookmarkGroup>();

  const visit = async (node: BrowserBookmarkTreeNode, ancestors: string[], isSyntheticRoot: boolean) => {
    const cleanTitle = (node.title ?? "").replace(/\s+/g, " ").trim();
    if (Array.isArray(node.children)) {
      const nextAncestors = !isSyntheticRoot && cleanTitle ? [...ancestors, cleanTitle] : ancestors;
      for (const child of node.children) {
        await visit(child, nextAncestors, false);
      }
      return;
    }

    const normalizedUrl = normalizeBookmarkUrl(node.url);
    if (!normalizedUrl || !node.url) return;
    const recordId = await bookmarkRecordId(normalizedUrl);
    const title = clipMemoTitle(cleanTitle, normalizedUrl);
    const folderPath = ancestors.join(" / ");

    nodes[node.id] = {
      normalizedUrl,
      recordId,
      title,
      folderPath,
      ...(typeof node.dateAdded === "number" ? { dateAdded: node.dateAdded } : {}),
    };

    const existing = groups.get(normalizedUrl);
    if (!existing) {
      groups.set(normalizedUrl, {
        normalizedUrl,
        rawUrl: node.url.trim(),
        recordId,
        title,
        folderPath,
        addedDate: formatLocalCalendarDate(node.dateAdded),
        nodeIds: [node.id],
      });
    } else {
      existing.nodeIds.push(node.id);
      if (!existing.folderPath && folderPath) {
        existing.folderPath = folderPath;
      } else if (folderPath && existing.folderPath && !existing.folderPath.split(" · ").includes(folderPath)) {
        const merged = `${existing.folderPath} · ${folderPath}`;
        if (merged.length <= 240) existing.folderPath = merged;
      }
      if ((!existing.title || existing.title === existing.normalizedUrl) && title) {
        existing.title = title;
      }
    }
  };

  for (const root of roots) {
    await visit(root, [], root.id === "0" || !root.title);
  }

  return { nodes, groups };
}
