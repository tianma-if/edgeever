import {
  BOOKMARK_SYNC_DEBOUNCE_MS,
  ensureBookmarkTableMemo,
  getBookmarkSyncLocalState,
  getBookmarkTableSettings,
  syncBrowserBookmarksToTable,
  updateBookmarkTableRowFields,
  type BookmarkTableSettings,
} from "../bookmark-table-sync";
import { type BookmarkCategoryKey } from "../bookmark";
import { getSettings } from "../extension";

let listenersAttached = false;
let importingBookmarks = false;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let pendingResyncAfterRun = false;
let activeSyncPromise: Promise<unknown> | null = null;

async function hasBookmarksApiPermission(): Promise<boolean> {
  if (typeof chrome === "undefined" || !chrome.permissions?.contains) {
    return Boolean(chrome?.bookmarks?.getTree);
  }
  try {
    return await chrome.permissions.contains({ permissions: ["bookmarks"] });
  } catch {
    return false;
  }
}

function scheduleDebouncedBookmarkSync(delayMs = BOOKMARK_SYNC_DEBOUNCE_MS): void {
  if (importingBookmarks) return;
  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void triggerAutomaticBookmarkMirrorSync();
  }, delayMs);
}

async function triggerAutomaticBookmarkMirrorSync(): Promise<void> {
  if (importingBookmarks) return;
  const [settings, btSettings, permitted] = await Promise.all([
    getSettings(),
    getBookmarkTableSettings(),
    hasBookmarksApiPermission(),
  ]);
  if (
    !permitted ||
    !chrome.bookmarks?.getTree ||
    !settings.instanceUrl.trim() ||
    !settings.token.trim() ||
    !btSettings.enabled ||
    !btSettings.browserSyncEnabled
  ) {
    return;
  }

  if (btSettings.tableMemoId) {
    const localState = await getBookmarkSyncLocalState(settings.instanceUrl, btSettings.tableMemoId);
    if (localState.lastError?.paused) {
      // Halted by 401/402/403/429 circuit breaker until manual sync or settings update
      return;
    }
  }

  if (activeSyncPromise) {
    pendingResyncAfterRun = true;
    return;
  }

  activeSyncPromise = syncBrowserBookmarksToTable({ settings, btSettings })
    .catch(() => undefined)
    .finally(() => {
      activeSyncPromise = null;
      if (pendingResyncAfterRun) {
        pendingResyncAfterRun = false;
        scheduleDebouncedBookmarkSync(BOOKMARK_SYNC_DEBOUNCE_MS);
      }
    });
  await activeSyncPromise;
}

export function attachBookmarkMirrorListenersIfAvailable(): void {
  if (listenersAttached || typeof chrome === "undefined" || !chrome.bookmarks) {
    return;
  }
  listenersAttached = true;

  const onMutation = () => {
    scheduleDebouncedBookmarkSync(BOOKMARK_SYNC_DEBOUNCE_MS);
  };

  chrome.bookmarks.onCreated?.addListener(onMutation);
  chrome.bookmarks.onChanged?.addListener(onMutation);
  chrome.bookmarks.onMoved?.addListener(onMutation);
  chrome.bookmarks.onRemoved?.addListener(onMutation);
  chrome.bookmarks.onImportBegan?.addListener(() => {
    importingBookmarks = true;
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  });
  chrome.bookmarks.onImportEnded?.addListener(() => {
    importingBookmarks = false;
    scheduleDebouncedBookmarkSync(3_000);
  });
}

export function registerBookmarkDaemonLifecycle(): void {
  attachBookmarkMirrorListenersIfAvailable();
  chrome.permissions?.onAdded?.addListener?.((added: { permissions?: string[] }) => {
    if (added?.permissions?.includes("bookmarks")) {
      attachBookmarkMirrorListenersIfAvailable();
    }
  });
  chrome.runtime?.onStartup?.addListener?.(() => {
    attachBookmarkMirrorListenersIfAvailable();
    scheduleDebouncedBookmarkSync(5_000);
  });
}

export async function handleEnsureBookmarkTableMessage(options?: {
  forceCreateNew?: boolean;
}): Promise<{
  ok: true;
  tableMemoId: string;
  btSettings: BookmarkTableSettings;
  created: boolean;
}> {
  const [settings, btSettings] = await Promise.all([
    getSettings(),
    getBookmarkTableSettings(),
  ]);
  const ensured = await ensureBookmarkTableMemo(
    settings,
    { ...btSettings, enabled: true },
    { forceCreateNew: options?.forceCreateNew === true },
  );
  return {
    ok: true,
    tableMemoId: ensured.snapshot.memoId,
    btSettings: ensured.btSettings,
    created: ensured.created,
  };
}

export async function handleManualBookmarkTableSyncMessage(): Promise<{
  ok: boolean;
  tableMemoId: string;
  stats: {
    totalBrowserBookmarks: number;
    added: number;
    updated: number;
    removed: number;
    aiClassified: number;
  };
  error?: { code: string; message: string; upgradeUrl?: string | null };
}> {
  attachBookmarkMirrorListenersIfAvailable();
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (activeSyncPromise) {
    await activeSyncPromise.catch(() => undefined);
  }

  const [settings, btSettings, permitted] = await Promise.all([
    getSettings(),
    getBookmarkTableSettings(),
    hasBookmarksApiPermission(),
  ]);
  if (!permitted || !chrome.bookmarks?.getTree) {
    throw new Error("Bookmarks permission has not been granted.");
  }

  const runPromise = syncBrowserBookmarksToTable({
    settings,
    btSettings: { ...btSettings, enabled: true, browserSyncEnabled: true },
  });
  activeSyncPromise = runPromise;
  try {
    return await runPromise;
  } finally {
    activeSyncPromise = null;
  }
}

export async function handleUpdateBookmarkTableRowMessage(input: {
  tableMemoId: string;
  recordId: string;
  categoryKey: BookmarkCategoryKey;
  summary: string;
}): Promise<{ ok: true }> {
  const settings = await getSettings();
  await updateBookmarkTableRowFields({
    settings,
    tableMemoId: input.tableMemoId,
    recordId: input.recordId,
    categoryKey: input.categoryKey,
    summary: input.summary,
  });
  return { ok: true };
}
