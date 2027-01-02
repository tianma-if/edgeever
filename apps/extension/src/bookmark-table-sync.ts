import {
  parseTableDocument,
  parseTableDocumentMetadata,
  type TableField,
  type TableRecord,
} from "@edgeever/shared/table";
import {
  bookmarkRecordId,
  classifyBookmarkByRule,
  normalizeBookmarkUrl,
  type BookmarkCategoryKey,
} from "./bookmark";
import {
  classifyBookmarksWithCloudAi,
  type CloudBookmarkAiInput,
} from "./bookmark-cloud-ai";
import {
  BOOKMARK_TABLE_FIELD_IDS,
  createBookmarkTableSeed,
  isCompatibleBookmarkTableFields,
  resolveBookmarkSchemaLocale,
  resolveCategoryKeyFromLabel,
  resolveCategoryOptionForFields,
  resolveKindOptionForFields,
  resolveSourceOptionForFields,
} from "./bookmark-table-schema";
import {
  BOOKMARK_SYNC_STATE_PREFIX,
  BOOKMARK_TABLE_SETTINGS_KEY,
  createEmptyBookmarkSyncState,
  DEFAULT_BOOKMARK_TABLE_SETTINGS,
  flattenBrowserBookmarkTree,
  formatLocalCalendarDate,
  getBookmarkSyncLocalState,
  getBookmarkTableSettings,
  normalizeBookmarkTableSettings,
  saveBookmarkSyncLocalState,
  saveBookmarkTableSettings,
  type BookmarkSyncErrorInfo,
  type BookmarkSyncLocalState,
  type BookmarkTableSettings,
  type BrowserBookmarkTreeNode,
  type FlattenedBrowserBookmarkGroup,
  type IndexedBrowserBookmarkNode,
} from "./bookmark-table-storage";
import { clipMemoTitle } from "./clip-title";
import {
  clipNotebookId,
  edgeEverRequest,
  listNotebooks,
  normalizeInstanceUrl,
  type ExtensionSettings,
} from "./extension";

export {
  BOOKMARK_SYNC_STATE_PREFIX,
  BOOKMARK_TABLE_SETTINGS_KEY,
  createEmptyBookmarkSyncState,
  DEFAULT_BOOKMARK_TABLE_SETTINGS,
  flattenBrowserBookmarkTree,
  formatLocalCalendarDate,
  getBookmarkSyncLocalState,
  getBookmarkTableSettings,
  normalizeBookmarkTableSettings,
  saveBookmarkSyncLocalState,
  saveBookmarkTableSettings,
  type BookmarkSyncErrorInfo,
  type BookmarkSyncLocalState,
  type BookmarkTableSettings,
  type BrowserBookmarkTreeNode,
  type FlattenedBrowserBookmarkGroup,
  type IndexedBrowserBookmarkNode,
};

export const TABLE_OPERATIONS_BATCH_SIZE = 50;
export const BOOKMARK_SYNC_DEBOUNCE_MS = 15_000;

export type TableRecordOperation =
  | { op: "add_record"; recordId: string; cells: Record<string, unknown> }
  | { op: "update_record"; recordId: string; cells: Record<string, unknown> }
  | { op: "remove_record"; recordId: string };

export interface SavedBookmarkTableRow {
  kind: "bookmark-table-row";
  tableMemoId: string;
  notebookId: string;
  recordId: string;
  title: string;
  url: string;
  categoryKey: BookmarkCategoryKey;
  summary: string;
  instanceUrl: string;
  isNew: boolean;
  aiExhausted?: boolean;
  aiUpgradeUrl?: string | null;
}

export interface RemoteBookmarkTableSnapshot {
  memoId: string;
  notebookId: string;
  revision: number;
  fields: TableField[];
  records: Map<string, Record<string, unknown>>;
}

interface RemoteMemoDetailResponse {
  memo: {
    id: string;
    notebookId: string;
    revision: number;
    contentMarkdown: string;
    tableTruncated?: boolean;
    sharedTableRevision?: number | null;
  };
}

interface RemoteTableQueryResponse {
  revision: number;
  records: TableRecord[];
  next?: string | null;
}

export async function fetchRemoteBookmarkTableSnapshot(
  settings: ExtensionSettings,
  tableMemoId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<RemoteBookmarkTableSnapshot | null> {
  const baseUrl = normalizeInstanceUrl(settings.instanceUrl);
  if (!baseUrl || !settings.token.trim() || !tableMemoId.trim()) return null;

  const detailRes = await fetchImpl(
    `${baseUrl}/api/v1/memos/${encodeURIComponent(tableMemoId)}?compactTable=1`,
    {
      method: "GET",
      headers: {
        Authorization: `Bearer ${settings.token}`,
        Accept: "application/json",
      },
    },
  );
  if (detailRes.status === 404) {
    return null;
  }
  if (!detailRes.ok) {
    const errBody = (await detailRes.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
    const err = new Error(errBody?.error?.message || `HTTP ${detailRes.status}`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = detailRes.status;
    err.code = errBody?.error?.code;
    throw err;
  }

  const { memo } = (await detailRes.json()) as RemoteMemoDetailResponse;
  const fullDoc = parseTableDocument(memo.contentMarkdown);
  const metaDoc = fullDoc ?? parseTableDocumentMetadata(memo.contentMarkdown);
  if (!metaDoc || !isCompatibleBookmarkTableFields(metaDoc.fields)) {
    return null;
  }

  const records = new Map<string, Record<string, unknown>>();
  if (fullDoc && !memo.tableTruncated && memo.sharedTableRevision == null) {
    for (const rec of fullDoc.records) {
      records.set(rec.id, rec.cells);
    }
    return {
      memoId: memo.id,
      notebookId: memo.notebookId,
      revision: memo.revision,
      fields: metaDoc.fields,
      records,
    };
  }

  // Shared/large table (>2,000 rows or compactTable): paginate /table/query
  let cursor: string | undefined;
  let pages = 0;
  while (pages < 120) {
    pages += 1;
    const queryRes = await fetchImpl(
      `${baseUrl}/api/v1/memos/${encodeURIComponent(tableMemoId)}/table/query`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${settings.token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          view: { match: "all", filters: [], sorts: [] },
          ...(cursor ? { cursor } : {}),
        }),
      },
    );
    if (!queryRes.ok) {
      break;
    }
    const pageData = (await queryRes.json()) as RemoteTableQueryResponse;
    for (const rec of pageData.records ?? []) {
      records.set(rec.id, rec.cells);
    }
    if (!pageData.next) break;
    cursor = pageData.next;
  }

  return {
    memoId: memo.id,
    notebookId: memo.notebookId,
    revision: memo.revision,
    fields: metaDoc.fields,
    records,
  };
}

export async function ensureBookmarkTableMemo(
  settings: ExtensionSettings,
  btSettings: BookmarkTableSettings,
  options: {
    forceCreateNew?: boolean;
    locale?: string;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<{
  snapshot: RemoteBookmarkTableSnapshot;
  btSettings: BookmarkTableSettings;
  created: boolean;
}> {
  if (!options.forceCreateNew && btSettings.tableMemoId) {
    const existing = await fetchRemoteBookmarkTableSnapshot(
      settings,
      btSettings.tableMemoId,
      options.fetchImpl,
    );
    if (existing) {
      const updatedSettings =
        btSettings.notebookId !== existing.notebookId
          ? { ...btSettings, notebookId: existing.notebookId }
          : btSettings;
      if (updatedSettings !== btSettings) {
        await saveBookmarkTableSettings(updatedSettings);
      }
      return { snapshot: existing, btSettings: updatedSettings, created: false };
    }
  }

  const { notebooks } = await listNotebooks(settings);
  const preferredNotebookId =
    clipNotebookId(btSettings.notebookId || settings.notebookId, notebooks) ||
    notebooks[0]?.id ||
    "";
  if (!preferredNotebookId) {
    throw new Error("No writable notebook available for Bookmark Table");
  }

  const locale = resolveBookmarkSchemaLocale(options.locale);
  const seed = createBookmarkTableSeed(locale);

  const createdRes = await edgeEverRequest<{
    memo: { id: string; notebookId: string; revision: number };
  }>(settings, "/api/v1/memos", {
    method: "POST",
    body: JSON.stringify({
      notebookId: preferredNotebookId,
      title: seed.title,
      contentMarkdown: seed.contentMarkdown,
      tags: seed.tags,
    }),
  });

  const nextBtSettings: BookmarkTableSettings = {
    ...btSettings,
    enabled: true,
    tableMemoId: createdRes.memo.id,
    notebookId: createdRes.memo.notebookId,
  };
  await saveBookmarkTableSettings(nextBtSettings);

  return {
    snapshot: {
      memoId: createdRes.memo.id,
      notebookId: createdRes.memo.notebookId,
      revision: createdRes.memo.revision,
      fields: seed.document.fields,
      records: new Map(),
    },
    btSettings: nextBtSettings,
    created: true,
  };
}

/**
 * Computes deterministic mirror operations from the browser's current bookmark tree:
 * - New bookmark URL -> `add_record` (rule-classified)
 * - Existing bookmark URL whose title or folder changed -> `update_record` (ONLY title/folder, preserving user/AI category & notes!)
 * - Bookmark URL previously synced by THIS browser that now has 0 remaining bookmark nodes -> `remove_record`
 * - Rows added via Popup "Save to bookmark table" (never in `previousNodes`) are strictly preserved.
 */
export function computeBookmarkMirrorDiff(input: {
  groups: ReadonlyMap<string, FlattenedBrowserBookmarkGroup>;
  previousNodes: Readonly<Record<string, IndexedBrowserBookmarkNode>>;
  remoteSnapshot: RemoteBookmarkTableSnapshot;
  locale?: string;
}): {
  operations: TableRecordOperation[];
  addedForAi: CloudBookmarkAiInput[];
  stats: { added: number; updated: number; removed: number };
} {
  const schemaLocale = resolveBookmarkSchemaLocale(input.locale);
  const { fields, records: remoteRecords } = input.remoteSnapshot;
  const operations: TableRecordOperation[] = [];
  const addedForAi: CloudBookmarkAiInput[] = [];
  let added = 0;
  let updated = 0;
  let removed = 0;

  // Track previous folder/title per normalizedUrl so we detect changes cleanly
  const previousByUrl = new Map<string, { title: string; folderPath: string; recordId: string }>();
  for (const prev of Object.values(input.previousNodes)) {
    if (!previousByUrl.has(prev.normalizedUrl)) {
      previousByUrl.set(prev.normalizedUrl, {
        title: prev.title,
        folderPath: prev.folderPath,
        recordId: prev.recordId,
      });
    }
  }

  // 1. Additions & non-destructive title/folder updates
  for (const group of input.groups.values()) {
    const remoteCells = remoteRecords.get(group.recordId);
    if (!remoteCells) {
      const rule = classifyBookmarkByRule({
        title: group.title,
        url: group.rawUrl,
        folderPath: group.folderPath,
      });
      operations.push({
        op: "add_record",
        recordId: group.recordId,
        cells: {
          [BOOKMARK_TABLE_FIELD_IDS.title]: group.title,
          [BOOKMARK_TABLE_FIELD_IDS.url]: group.rawUrl,
          [BOOKMARK_TABLE_FIELD_IDS.category]: resolveCategoryOptionForFields(
            fields,
            rule.categoryKey,
            schemaLocale,
          ),
          [BOOKMARK_TABLE_FIELD_IDS.kind]: resolveKindOptionForFields(
            fields,
            rule.kindKey,
            schemaLocale,
          ),
          [BOOKMARK_TABLE_FIELD_IDS.folder]: group.folderPath,
          [BOOKMARK_TABLE_FIELD_IDS.domain]: rule.domain,
          [BOOKMARK_TABLE_FIELD_IDS.source]: resolveSourceOptionForFields(
            fields,
            "browser",
            schemaLocale,
          ),
          [BOOKMARK_TABLE_FIELD_IDS.summary]: "",
          [BOOKMARK_TABLE_FIELD_IDS.addedAt]: group.addedDate,
        },
      });
      added += 1;
      addedForAi.push({
        id: group.recordId,
        title: group.title,
        url: group.rawUrl,
        ...(group.folderPath ? { folder: group.folderPath } : {}),
      });
    } else {
      const remoteTitle = String(remoteCells[BOOKMARK_TABLE_FIELD_IDS.title] ?? "");
      const remoteFolder = String(remoteCells[BOOKMARK_TABLE_FIELD_IDS.folder] ?? "");
      const prev = previousByUrl.get(group.normalizedUrl);
      const changedCells: Record<string, unknown> = {};
      if (group.title && group.title !== remoteTitle && (!prev || prev.title !== group.title)) {
        changedCells[BOOKMARK_TABLE_FIELD_IDS.title] = group.title;
      }
      if (group.folderPath !== remoteFolder && (!prev || prev.folderPath !== group.folderPath)) {
        changedCells[BOOKMARK_TABLE_FIELD_IDS.folder] = group.folderPath;
      }
      if (Object.keys(changedCells).length > 0) {
        operations.push({
          op: "update_record",
          recordId: group.recordId,
          cells: changedCells,
        });
        updated += 1;
      }
    }
  }

  // 2. Mirror Deletions: only remove rows that WERE synced from this browser's bookmark tree
  // and now have 0 remaining nodes in `input.groups`.
  const scheduledRemovals = new Set<string>();
  for (const prev of Object.values(input.previousNodes)) {
    if (input.groups.has(prev.normalizedUrl)) continue;
    if (scheduledRemovals.has(prev.recordId)) continue;
    if (!remoteRecords.has(prev.recordId)) continue;
    scheduledRemovals.add(prev.recordId);
    operations.push({
      op: "remove_record",
      recordId: prev.recordId,
    });
    removed += 1;
  }

  return {
    operations,
    addedForAi,
    stats: { added, updated, removed },
  };
}

export async function applyTableOperationsInBatches(
  settings: ExtensionSettings,
  tableMemoId: string,
  initialRevision: number,
  operations: readonly TableRecordOperation[],
  fetchImpl: typeof fetch = fetch,
): Promise<{ revision: number }> {
  const baseUrl = normalizeInstanceUrl(settings.instanceUrl);
  let revision = initialRevision;

  for (let offset = 0; offset < operations.length; offset += TABLE_OPERATIONS_BATCH_SIZE) {
    const batch = operations.slice(offset, offset + TABLE_OPERATIONS_BATCH_SIZE);
    const res = await fetchImpl(
      `${baseUrl}/api/v1/memos/${encodeURIComponent(tableMemoId)}/table/operations?compactTable=1`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${settings.token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          expectedRevision: revision,
          operations: batch,
        }),
      },
    );

    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as {
        error?: { code?: string; message?: string };
      } | null;
      const err = new Error(body?.error?.message || `HTTP ${res.status}`) as Error & {
        status?: number;
        code?: string;
        retryAfter?: string | null;
      };
      err.status = res.status;
      err.code = body?.error?.code;
      err.retryAfter = res.headers.get("retry-after");
      throw err;
    }

    const data = (await res.json()) as { memo: { revision: number } };
    revision = data.memo.revision;
  }

  return { revision };
}

export async function syncBrowserBookmarksToTable(input: {
  settings: ExtensionSettings;
  btSettings: BookmarkTableSettings;
  getTree?: () => Promise<BrowserBookmarkTreeNode[]>;
  fetchImpl?: typeof fetch;
  locale?: string;
}): Promise<{
  ok: boolean;
  tableMemoId: string;
  stats: {
    totalBrowserBookmarks: number;
    added: number;
    updated: number;
    removed: number;
    aiClassified: number;
  };
  error?: BookmarkSyncErrorInfo;
}> {
  const { settings } = input;
  const fetchFn = input.fetchImpl ?? fetch;
  const getTreeFn =
    input.getTree ??
    (async () => (await chrome.bookmarks.getTree()) as BrowserBookmarkTreeNode[]);

  const ensured = await ensureBookmarkTableMemo(settings, input.btSettings, {
    locale: input.locale,
    fetchImpl: fetchFn,
  });
  let snapshot = ensured.snapshot;
  const btSettings = ensured.btSettings;
  const localState = await getBookmarkSyncLocalState(settings.instanceUrl, snapshot.memoId);

  const tree = await getTreeFn();
  const { nodes: currentNodes, groups } = await flattenBrowserBookmarkTree(tree);

  let attempt = 0;
  let finalStats = { added: 0, updated: 0, removed: 0 };
  let addedForAi: CloudBookmarkAiInput[] = [];

  while (attempt < 3) {
    attempt += 1;
    const diff = computeBookmarkMirrorDiff({
      groups,
      previousNodes: localState.nodes,
      remoteSnapshot: snapshot,
      locale: input.locale,
    });
    finalStats = diff.stats;
    addedForAi = diff.addedForAi;

    if (diff.operations.length === 0) {
      break;
    }

    try {
      const applied = await applyTableOperationsInBatches(
        settings,
        snapshot.memoId,
        snapshot.revision,
        diff.operations,
        fetchFn,
      );
      snapshot = { ...snapshot, revision: applied.revision };
      break;
    } catch (err) {
      const status = (err as { status?: number })?.status ?? 0;
      const code = (err as { code?: string })?.code ?? "sync_failed";
      if ((status === 409 || code === "revision_conflict") && attempt < 3) {
        const refreshed = await fetchRemoteBookmarkTableSnapshot(
          settings,
          snapshot.memoId,
          fetchFn,
        );
        if (refreshed) {
          snapshot = refreshed;
          continue;
        }
      }
      const paused = status === 401 || status === 402 || status === 403 || status === 429;
      const errorInfo: BookmarkSyncErrorInfo = {
        code,
        message: err instanceof Error ? err.message : String(err),
        paused,
      };
      await saveBookmarkSyncLocalState(settings.instanceUrl, snapshot.memoId, {
        ...localState,
        lastError: errorInfo,
      });
      return {
        ok: false,
        tableMemoId: snapshot.memoId,
        stats: {
          totalBrowserBookmarks: groups.size,
          added: 0,
          updated: 0,
          removed: 0,
          aiClassified: 0,
        },
        error: errorInfo,
      };
    }
  }

  let aiClassified = 0;
  let aiError: BookmarkSyncErrorInfo | null = null;
  const nextAiClassifiedIds: Record<string, true> = { ...localState.aiClassifiedIds };

  if (btSettings.cloudAiEnabled && addedForAi.length > 0) {
    const candidates = addedForAi.filter((item) => !nextAiClassifiedIds[item.id]);
    if (candidates.length > 0) {
      const aiOutcome = await classifyBookmarksWithCloudAi(settings, candidates, {
        locale: input.locale,
        fetchImpl: fetchFn,
      });
      if (aiOutcome.results.length > 0) {
        const schemaLocale = resolveBookmarkSchemaLocale(input.locale);
        const aiOps: TableRecordOperation[] = aiOutcome.results.map((r) => {
          nextAiClassifiedIds[r.id] = true;
          return {
            op: "update_record",
            recordId: r.id,
            cells: {
              [BOOKMARK_TABLE_FIELD_IDS.category]: resolveCategoryOptionForFields(
                snapshot.fields,
                r.categoryKey,
                schemaLocale,
              ),
              ...(r.summary ? { [BOOKMARK_TABLE_FIELD_IDS.summary]: r.summary } : {}),
            },
          };
        });
        try {
          const appliedAi = await applyTableOperationsInBatches(
            settings,
            snapshot.memoId,
            snapshot.revision,
            aiOps,
            fetchFn,
          );
          snapshot = { ...snapshot, revision: appliedAi.revision };
          aiClassified = aiOutcome.results.length;
        } catch {
          // If the table changed concurrently while AI ran, retry once with fresh revision
          const refreshed = await fetchRemoteBookmarkTableSnapshot(
            settings,
            snapshot.memoId,
            fetchFn,
          ).catch(() => null);
          if (refreshed) {
            const validOps = aiOps.filter((op) => refreshed.records.has(op.recordId));
            if (validOps.length > 0) {
              await applyTableOperationsInBatches(
                settings,
                snapshot.memoId,
                refreshed.revision,
                validOps,
                fetchFn,
              ).catch(() => undefined);
              aiClassified = validOps.length;
            }
          }
        }
      }
      if (aiOutcome.exhausted) {
        aiError = {
          code: "ai_credits_exhausted",
          message: "AI credits exhausted",
          upgradeUrl: aiOutcome.upgradeUrl,
          paused: false,
        };
      }
    }
  }

  const nowIso = new Date().toISOString();
  const summary = {
    totalBrowserBookmarks: groups.size,
    ...finalStats,
    aiClassified,
  };
  await saveBookmarkSyncLocalState(settings.instanceUrl, snapshot.memoId, {
    nodes: currentNodes,
    aiClassifiedIds: nextAiClassifiedIds,
    lastSyncAt: nowIso,
    lastSyncSummary: summary,
    lastError: aiError,
  });

  return {
    ok: true,
    tableMemoId: snapshot.memoId,
    stats: summary,
    ...(aiError ? { error: aiError } : {}),
  };
}

export async function saveTabToBookmarkTable(input: {
  settings: ExtensionSettings;
  btSettings: BookmarkTableSettings;
  tab: { url?: string; title?: string };
  locale?: string;
  fetchImpl?: typeof fetch;
}): Promise<SavedBookmarkTableRow> {
  const { settings } = input;
  const fetchFn = input.fetchImpl ?? fetch;
  const rawUrl = input.tab.url?.trim() ?? "";
  const normalizedUrl = normalizeBookmarkUrl(rawUrl);
  if (!normalizedUrl) {
    throw new Error("Unsupported page URL");
  }

  const recordId = await bookmarkRecordId(normalizedUrl);
  const title = clipMemoTitle(input.tab.title ?? "", rawUrl);
  const schemaLocale = resolveBookmarkSchemaLocale(input.locale);

  const ensured = await ensureBookmarkTableMemo(settings, input.btSettings, {
    locale: input.locale,
    fetchImpl: fetchFn,
  });
  let snapshot = ensured.snapshot;
  const btSettings = ensured.btSettings;
  const existingCells = snapshot.records.get(recordId);

  const rule = classifyBookmarkByRule({ title, url: rawUrl });
  let categoryKey: BookmarkCategoryKey = existingCells
    ? resolveCategoryKeyFromLabel(existingCells[BOOKMARK_TABLE_FIELD_IDS.category])
    : rule.categoryKey;
  let summary = existingCells
    ? String(existingCells[BOOKMARK_TABLE_FIELD_IDS.summary] ?? "")
    : "";
  const isNew = !existingCells;

  const op: TableRecordOperation = isNew
    ? {
        op: "add_record",
        recordId,
        cells: {
          [BOOKMARK_TABLE_FIELD_IDS.title]: title,
          [BOOKMARK_TABLE_FIELD_IDS.url]: rawUrl,
          [BOOKMARK_TABLE_FIELD_IDS.category]: resolveCategoryOptionForFields(
            snapshot.fields,
            categoryKey,
            schemaLocale,
          ),
          [BOOKMARK_TABLE_FIELD_IDS.kind]: resolveKindOptionForFields(
            snapshot.fields,
            rule.kindKey,
            schemaLocale,
          ),
          [BOOKMARK_TABLE_FIELD_IDS.folder]: "",
          [BOOKMARK_TABLE_FIELD_IDS.domain]: rule.domain,
          [BOOKMARK_TABLE_FIELD_IDS.source]: resolveSourceOptionForFields(
            snapshot.fields,
            "clipper",
            schemaLocale,
          ),
          [BOOKMARK_TABLE_FIELD_IDS.summary]: "",
          [BOOKMARK_TABLE_FIELD_IDS.addedAt]: formatLocalCalendarDate(),
        },
      }
    : {
        op: "update_record",
        recordId,
        cells: {
          [BOOKMARK_TABLE_FIELD_IDS.title]: title,
        },
      };

  const applied = await applyTableOperationsInBatches(
    settings,
    snapshot.memoId,
    snapshot.revision,
    [op],
    fetchFn,
  );
  snapshot = { ...snapshot, revision: applied.revision };

  let aiExhausted = false;
  let aiUpgradeUrl: string | null = null;
  if (btSettings.cloudAiEnabled && (isNew || (!summary && categoryKey === "other"))) {
    const localState = await getBookmarkSyncLocalState(settings.instanceUrl, snapshot.memoId);
    if (!localState.aiClassifiedIds[recordId]) {
      const aiOutcome = await classifyBookmarksWithCloudAi(
        settings,
        [{ id: recordId, title, url: rawUrl }],
        { locale: input.locale, fetchImpl: fetchFn },
      );
      const hit = aiOutcome.results[0];
      if (hit) {
        categoryKey = hit.categoryKey;
        if (hit.summary) summary = hit.summary;
        await applyTableOperationsInBatches(
          settings,
          snapshot.memoId,
          snapshot.revision,
          [
            {
              op: "update_record",
              recordId,
              cells: {
                [BOOKMARK_TABLE_FIELD_IDS.category]: resolveCategoryOptionForFields(
                  snapshot.fields,
                  categoryKey,
                  schemaLocale,
                ),
                ...(summary ? { [BOOKMARK_TABLE_FIELD_IDS.summary]: summary } : {}),
              },
            },
          ],
          fetchFn,
        ).catch(() => undefined);
        await saveBookmarkSyncLocalState(settings.instanceUrl, snapshot.memoId, {
          ...localState,
          aiClassifiedIds: { ...localState.aiClassifiedIds, [recordId]: true },
        });
      }
      if (aiOutcome.exhausted) {
        aiExhausted = true;
        aiUpgradeUrl = aiOutcome.upgradeUrl;
      }
    }
  }

  return {
    kind: "bookmark-table-row",
    tableMemoId: snapshot.memoId,
    notebookId: snapshot.notebookId,
    recordId,
    title,
    url: rawUrl,
    categoryKey,
    summary,
    instanceUrl: settings.instanceUrl,
    isNew,
    aiExhausted,
    aiUpgradeUrl,
  };
}

export async function updateBookmarkTableRowFields(input: {
  settings: ExtensionSettings;
  tableMemoId: string;
  recordId: string;
  categoryKey: BookmarkCategoryKey;
  summary: string;
  locale?: string;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const fetchFn = input.fetchImpl ?? fetch;
  const snapshot = await fetchRemoteBookmarkTableSnapshot(
    input.settings,
    input.tableMemoId,
    fetchFn,
  );
  if (!snapshot || !snapshot.records.has(input.recordId)) {
    throw new Error("Bookmark table row not found");
  }
  const schemaLocale = resolveBookmarkSchemaLocale(input.locale);
  await applyTableOperationsInBatches(
    input.settings,
    input.tableMemoId,
    snapshot.revision,
    [
      {
        op: "update_record",
        recordId: input.recordId,
        cells: {
          [BOOKMARK_TABLE_FIELD_IDS.category]: resolveCategoryOptionForFields(
            snapshot.fields,
            input.categoryKey,
            schemaLocale,
          ),
          [BOOKMARK_TABLE_FIELD_IDS.summary]: input.summary.trim().slice(0, 500),
        },
      },
    ],
    fetchFn,
  );
  const localState = await getBookmarkSyncLocalState(input.settings.instanceUrl, input.tableMemoId);
  await saveBookmarkSyncLocalState(input.settings.instanceUrl, input.tableMemoId, {
    ...localState,
    aiClassifiedIds: { ...localState.aiClassifiedIds, [input.recordId]: true },
  });
}
