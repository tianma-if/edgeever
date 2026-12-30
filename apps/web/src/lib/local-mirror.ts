import { ApiRequestError } from "@edgeever/client";
import { compareMemoTitleOrder } from "@edgeever/shared/memo-title";
import { materializeTableChanges } from "@/lib/table-sync";
import { clearAiBodyDraftScope } from "./ai-body-draft-store";
import {
  DEFAULT_MEMO_TITLE,
  createExcerpt,
  docToMarkdown,
  docToText,
  hasSyncCursorRewound,
  hasSyncStateReset,
  markdownToDoc,
  mergeMemoDocs,
  getDiagramSummary,
  getImageOnlyDocumentImages,
  getInfographicSummary,
  getPosterSummary,
  getWhiteboardSummary,
  getTableSummary,
  getTablePageField,
  parseTableDocumentMetadata,
  excludedNotebookIds,
  resolveMemoListScope,
  resolveMemoContentDoc,
  resolveMergedMemoTitle,
  type MemoDetail,
  type MemoListScope,
  type MemoSummary,
  type Notebook,
  type TagSummary,
  type TiptapDoc,
} from "@edgeever/shared";
import {
  buildClientSearchPlan,
  filterAndRankByClientSearchPlan,
} from "@edgeever/shared/search-segmentation";
import { isPinyinQuery, searchTitlePinyin } from "./title-search";
import Dexie, { liveQuery } from "dexie";
import type { MemoFilterMode, MemoSortMode } from "@/lib/app-helpers";
import { api, type SyncChangesResponse } from "@/lib/api";
import { localDb, selectNewestLocalDraft, type LocalDraft, type LocalMemo, type LocalNotebook } from "@/lib/local-db";
import { removeCachedLocalResourceBytes } from "@/lib/local-resource-cache";
import { isBrowserOffline } from "@/lib/network-status";
import { parseTagsText } from "@/lib/utils";
import { createClientUuid } from "@/lib/client-id";
import {
  getLocalNotebook,
  isProtectedInboxNotebook,
  readNotebookSyncGuards,
  reconcileLocalNotebooks,
} from "@/lib/local-mirror-entities";

export {
  createLocalNotebook,
  createLocalResource,
  createLocalTemplate,
  deleteLocalNotebook,
  deleteLocalNotebookTree,
  deleteLocalResource,
  deleteLocalTemplate,
  getLocalMemoRevision,
  getLocalNotebook,
  getLocalResource,
  listLocalMemoRevisions,
  listLocalNotebooks,
  listLocalResources,
  listLocalTemplates,
  putLocalMemoRevisions,
  putLocalNotebook,
  putLocalResource,
  putLocalTemplate,
  readNotebookSyncGuards,
  reconcileLocalNotebooks,
  renameLocalResource,
  replaceLocalResource,
  replaceLocalResources,
  updateLocalNotebook,
  updateLocalTemplate,
} from "@/lib/local-mirror-entities";

export type LocalMemoListParams = {
  scope?: MemoListScope;
  notebookId?: string | null;
  hideRowPages?: boolean;
  includeTotal?: boolean;
  /** Remote continuation token; local mirrors use offset instead. */
  cursor?: string | null;
  notebookIds?: string[];
  q?: string;
  tag?: string;
  trash?: boolean;
  sort?: MemoSortMode;
  filter?: MemoFilterMode;
  limit?: number;
  offset?: number;
};

export type LocalMemoListResponse = {
  memos: MemoSummary[];
  totalCount?: number;
  nextCursor: string | null;
};

const BOOTSTRAP_PAGE_SIZE = 200;
const CHANGE_PAGE_SIZE = 200;
const SYNC_CURSOR_KEY = "cursor";
const SYNC_IDENTITY_KEY = "identity";
const activeSyncs = new Map<string, Promise<{ bootstrapped: boolean; changed: number }>>();

export const createLocalDataScope = (baseUrl: string, userId?: string | null) =>
  `${baseUrl.trim().toLowerCase()}|${userId ?? "anonymous"}`;

const getMeta = async (scope: string, key: string) =>
  (await localDb.syncMeta.get([scope, key]))?.value ?? null;

export const hasLocalSyncCursorRewound = hasSyncCursorRewound;

export const isLocalMirrorInitialized = async (scope: string) => Boolean(await getMeta(scope, SYNC_IDENTITY_KEY));

export const hasLocalMirrorData = async (scope: string) =>
  (await localDb.memos.where("scope").equals(scope).count()) > 0 ||
  (await localDb.notebooks.where("scope").equals(scope).count()) > 0;

const setMeta = async (scope: string, key: string, value: string) => {
  await localDb.syncMeta.put({ scope, key, value, updatedAt: new Date().toISOString() });
};

const toSummary = (memo: MemoDetail): MemoSummary => ({
  id: memo.id,
  notebookId: memo.notebookId,
  title: memo.title,
  excerpt: memo.excerpt,
  ...getDiagramSummary(memo.contentMarkdown),
  ...getInfographicSummary(memo.contentMarkdown),
  ...getPosterSummary(memo.contentMarkdown),
  ...getWhiteboardSummary(memo.contentMarkdown),
  ...getTableSummary(memo.contentMarkdown),
  tags: memo.tags,
  isPinned: memo.isPinned,
  isArchived: memo.isArchived,
  isDeleted: memo.isDeleted,
  revision: memo.revision,
  createdAt: memo.createdAt,
  updatedAt: memo.updatedAt,
  deletedAt: memo.deletedAt,
});

// A search can race with an offline edit. Check before requesting the
// snapshot and again inside the write transaction before replacing notes.
const hasPendingWrites = async (scope: string) => {
  if (await localDb.syncQueue.filter(item => !item.scope || item.scope === scope).first()) return true;
  // A new memo is persisted just before its queue item is created.
  return Boolean(await localDb.memos.where("[scope+id]")
    .between([scope, "local_"], [scope, "local_\uffff"]).first());
};

const replaceScope = async (scope: string, notebooks: Notebook[], memos: MemoDetail[], searchOnly: boolean) => {
  return localDb.transaction("rw", [localDb.notebooks, localDb.memos, localDb.revisions, localDb.resources, localDb.syncQueue], async () => {
    if (searchOnly && await hasPendingWrites(scope)) return false;
    const pendingLocalResources = (await localDb.resources.where("scope").equals(scope).toArray())
      .filter((resource) => resource.id.startsWith("local_resource_"));
    const guards = await readNotebookSyncGuards(scope);
    await reconcileLocalNotebooks(scope, notebooks, guards.pendingDeleteIds, guards.pendingCreateIds, guards.pendingUpdateIds);
    await localDb.memos.where("scope").equals(scope).delete();
    await localDb.revisions.where("scope").equals(scope).delete();
    await localDb.resources.where("scope").equals(scope).delete();
    await localDb.memos.bulkPut(memos.map((memo) => ({ ...memo, scope })));
    await localDb.resources.bulkPut(pendingLocalResources);
    return true;
  });
};

const applyChanges = async (scope: string, changes: SyncChangesResponse["changes"]) => {
  await localDb.transaction("rw", [localDb.notebooks, localDb.memos, localDb.syncQueue], async () => {
    const guards = changes.some((change) => change.entityType === "notebook")
      ? await readNotebookSyncGuards(scope) : undefined;
    for (const change of changes) {
      if (change.entityType === "memo") {
        if (change.operation === "delete" || !change.memo) {
          await localDb.memos.delete([scope, change.entityId]);
        } else {
          await localDb.memos.put({ ...change.memo, scope });
        }
        continue;
      }

      if (change.operation === "delete" || !change.notebook) {
        await localDb.notebooks.delete([scope, change.entityId]);
      } else if (!guards?.pendingUpdateIds.has(change.entityId) && !guards?.pendingDeleteIds.has(change.entityId)) {
        await localDb.notebooks.put({ ...change.notebook, scope });
      }
    }
  });
};

const bootstrapScope = async (scope: string, searchOnly = false) => {
  let afterId: string | null = null;
  let firstPage = true;
  let snapshotCursor = 0;
  let syncIdentity: string | undefined;
  const notebooks: Notebook[] = [];
  const memos: MemoDetail[] = [];

  let compactBootstrap = false;
  do {
    let page;
    try {
      page = await api.syncBootstrap(
        compactBootstrap
          ? { afterId, limit: BOOTSTRAP_PAGE_SIZE, tableRecords: true }
          : { afterId, limit: BOOTSTRAP_PAGE_SIZE },
      );
    } catch (error) {
      if (!compactBootstrap && error instanceof ApiRequestError && error.code === "table_upgrade_required") {
        compactBootstrap = true;
        page = await api.syncBootstrap({ afterId, limit: BOOTSTRAP_PAGE_SIZE, tableRecords: true });
      } else {
        throw error;
      }
    }
    if (firstPage) {
      snapshotCursor = page.snapshotCursor;
      syncIdentity = page.syncIdentity;
    } else if (syncIdentity && page.syncIdentity && page.syncIdentity !== syncIdentity) {
      throw new Error("Workspace changed during sync bootstrap");
    }
    notebooks.push(...page.notebooks);
    memos.push(...page.memos);
    afterId = page.nextAfterId;
    firstPage = false;
  } while (afterId);

  if (!await replaceScope(scope, notebooks, memos, searchOnly)) {
    return { bootstrapped: false, changed: 0 };
  }
  await setMeta(scope, SYNC_CURSOR_KEY, String(snapshotCursor));
  if (syncIdentity) {
    await setMeta(scope, SYNC_IDENTITY_KEY, syncIdentity);
  }
  return { bootstrapped: true, changed: memos.length };
};

const performSyncLocalMirror = async (scope: string, searchOnly: boolean) => {
  if (isBrowserOffline()) {
    return { bootstrapped: false, changed: 0 };
  }

  const storedCursor = Number(await getMeta(scope, SYNC_CURSOR_KEY));
  const cursor = Number.isFinite(storedCursor) ? storedCursor : null;
  const storedIdentity = await getMeta(scope, SYNC_IDENTITY_KEY);
  let changed = 0;

  if (searchOnly && (storedIdentity || await hasPendingWrites(scope))) {
    return { bootstrapped: false, changed: 0 };
  }
  if (cursor === null || !storedIdentity) {
    return bootstrapScope(scope, searchOnly);
  }

  let currentCursor = cursor;
  let response = await api.syncChanges({ cursor: currentCursor, limit: CHANGE_PAGE_SIZE, tableRecords: true });

  if (hasSyncStateReset(
    { cursor: currentCursor, syncIdentity: storedIdentity },
    response,
  )) {
    // Restoring or clearing a server database can restart the change-log
    // sequence without replacing the workspace row. In that case the saved
    // browser cursor is ahead of the server and an incremental request looks
    // empty even though the IndexedDB mirror is stale. Rebuild from the
    // authoritative snapshot just as we do for a changed sync identity.
    return bootstrapScope(scope);
  }

  while (response.changes.length > 0) {
    const changes = await materializeTableChanges(response.changes, (id) => localDb.memos.get([scope, id]));
    await applyChanges(scope, changes);
    changed += response.changes.length;
    currentCursor = response.cursor;
    await setMeta(scope, SYNC_CURSOR_KEY, String(currentCursor));
    if (!response.hasMore) break;
    response = await api.syncChanges({ cursor: currentCursor, limit: CHANGE_PAGE_SIZE, tableRecords: true });
  }

  if (response.syncIdentity) {
    await setMeta(scope, SYNC_IDENTITY_KEY, response.syncIdentity);
  }
  if (
    typeof response.serverCursor === "number"
    && response.serverCursor > currentCursor
    && response.changes.length === 0
  ) {
    await setMeta(scope, SYNC_CURSOR_KEY, String(response.cursor));
  }
  return { bootstrapped: false, changed };
};

export const syncLocalMirror = (scope: string, options?: { initialSearch: boolean }) => {
  const active = activeSyncs.get(scope);
  if (active) return active;

  const operation = performSyncLocalMirror(scope, Boolean(options?.initialSearch)).finally(() => {
    activeSyncs.delete(scope);
  });
  activeSyncs.set(scope, operation);
  return operation;
};

// Search membership and rank may change after any memo write, including
// sync in a different tab. A stale ID list must not survive that write.
let memoGeneration = 0;
Dexie.on("storagemutated", parts => {
  if (Object.keys(parts).some(part => part.startsWith(`idb://${localDb.name}/memos/`))) memoGeneration++;
});

export type LocalMemoOrder = { key: string; ids: string[] };

export const listLocalMemos = async (
  scope: string, params: LocalMemoListParams, order?: LocalMemoOrder,
): Promise<LocalMemoListResponse> => {
  const listScope = resolveMemoListScope(params);
  const notebooks = listScope ? await localDb.notebooks.where("scope").equals(scope).toArray() : [];
  const excluded = new Set(excludedNotebookIds(listScope, notebooks));
  const notebookIds = params.notebookIds?.length ? params.notebookIds : (params.notebookId ? [params.notebookId] : null);
  const tag = params.tag?.trim().toLocaleLowerCase();
  const offset = Math.max(0, params.offset ?? (Number(params.cursor) || 0));
  const limit = params.limit ?? 50;
  const hideRows = params.hideRowPages && (listScope || notebookIds?.length) && !params.trash && !tag && !params.q?.trim();
  const sources = new Map<string, LocalMemo>();
  const enabled = new Map<string, boolean>();
  const hasEntry = (id: string) => {
    if (!enabled.has(id)) enabled.set(id, Boolean(getTablePageField(parseTableDocumentMetadata(sources.get(id)?.contentMarkdown))));
    return enabled.get(id);
  };
  const pageResult = (page: LocalMemo[], totalCount: number) => ({
    memos: page.map(memo => {
      const parent = memo.rowPage && sources.get(memo.rowPage.tableId);
      const summary = toSummary(memo);
      if (parent && !parent.isDeleted) summary.rowSource = { id: parent.id, title: parent.title };
      return summary;
    }),
    ...(params.includeTotal === false ? {} : { totalCount }),
    nextCursor: offset + page.length < totalCount ? String(offset + page.length) : null,
  });

  const matches = (memo: LocalMemo) => {
    if (memo.isDeleted !== Boolean(params.trash)) return false;
    if (hideRows && memo.rowPage && hasEntry(memo.rowPage.tableId)) return false;
    if (excluded.has(memo.notebookId)) return false;
    if (notebookIds?.length && !notebookIds.includes(memo.notebookId)) return false;
    if (tag && !memo.tags.some((memoTag) => memoTag.toLocaleLowerCase() === tag)) return false;
    if (params.filter === "tagged" && memo.tags.length === 0) return false;
    if (params.filter === "untagged" && memo.tags.length > 0) return false;
    if (params.filter === "pinned" && !memo.isPinned) return false;
    return true;
  };

  // Keep only the ordered IDs between pages. A first-page refresh always rebuilds the order.
  const query = params.q?.trim().toLowerCase() ?? "";
  const pinyinQuery = isPinyinQuery(query);
  const orderKey = (pinyinQuery || listScope || hideRows) && JSON.stringify([
    scope, listScope, notebookIds, params.sort, params.filter, hideRows, Array.from(excluded),
    pinyinQuery ? [query, tag, params.trash, memoGeneration] : null,
  ]);
  if (order && order.key === orderKey && offset > 0) {
    const keys = order.ids.slice(offset, offset + limit).map((id): [string, string] => [scope, id]);
    const page = await localDb.memos.bulkGet(keys);
    const ids = new Set(page.flatMap(memo => memo?.rowPage ? [memo.rowPage.tableId] : []));
    if (ids.size) {
      const parents = await localDb.memos.bulkGet(Array.from(ids, (id): [string, string] => [scope, id]));
      for (const parent of parents) if (parent && !parent.isDeleted) sources.set(parent.id, parent);
    }
    if (page.every((memo): memo is LocalMemo => Boolean(memo && matches(memo)))) {
      return pageResult(page, order.ids.length);
    }
  }
  const all = await localDb.memos.where("scope").equals(scope).toArray();
  enabled.clear();
  sources.clear();
  for (const memo of all) if (!memo.isDeleted) sources.set(memo.id, memo);
  let memos = all.filter(matches);

  const compareMemos = (left: LocalMemo, right: LocalMemo) => {
    if (params.trash) return (right.deletedAt ?? "").localeCompare(left.deletedAt ?? "") || right.id.localeCompare(left.id);
    if (left.isPinned !== right.isPinned) return left.isPinned ? -1 : 1;
    if (params.sort === "created-desc") return right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id);
    if (params.sort === "created-asc") return left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id);
    if (params.sort === "updated-asc") return left.updatedAt.localeCompare(right.updatedAt) || left.id.localeCompare(right.id);
    if (params.sort === "title-asc" || params.sort === "title-desc") {
      return compareMemoTitleOrder(left, right, params.sort);
    }
    return right.updatedAt.localeCompare(left.updatedAt) || right.id.localeCompare(left.id);
  };

  if (params.q?.trim()) {
    const plan = buildClientSearchPlan(params.q);
    const pinyin = pinyinQuery
      ? await searchTitlePinyin(memos.map(memo => (memo.title ?? "").trim()), query)
      : undefined;
    memos = filterAndRankByClientSearchPlan(
      memos,
      plan,
      (memo) => `${memo.title || DEFAULT_MEMO_TITLE} ${memo.excerpt ?? ""} ${memo.contentText ?? ""} ${memo.tags.join(" ")}`.toLocaleLowerCase(),
      compareMemos,
      {
        query: params.q,
        getTitleLower: (memo) => (memo.title ?? "").trim().toLocaleLowerCase(),
        getAlternateTitleTier: pinyin ? (memo) => pinyin.get((memo.title ?? "").trim()) ?? 0 : undefined,
      },
    ).items;
  } else {
    memos.sort(compareMemos);
  }

  if (order && orderKey) {
    order.key = orderKey;
    order.ids = memos.map((memo) => memo.id);
  }
  return pageResult(memos.slice(offset, offset + limit), memos.length);
};

export const getLocalMemo = async (scope: string, memoId: string) => {
  const memo = await localDb.memos.get([scope, memoId]);
  if (!memo) return null;
  const { scope: _scope, ...detail } = memo;
  return detail;
};

export const putLocalMemo = async (scope: string, memo: MemoDetail) => {
  await localDb.memos.put({ ...memo, scope });
};

export const putSyncedMemoUpdate = (scope: string, memo: MemoDetail) =>
  localDb.transaction("rw", localDb.memos, async () => {
    // A late update response must not undo a deletion from another tab.
    const current = await localDb.memos.get([scope, memo.id]);
    if (!current || current.isDeleted) return false;
    await putLocalMemo(scope, memo);
    return true;
  });

export const isLocalMemoId = (memoId: string) =>
  memoId.startsWith("local_") || memoId.startsWith("memo_local_");

export const createLocalMemo = async (
  scope: string,
  input: {
    notebookId: string;
    title?: string;
    contentMarkdown?: string;
    contentJson?: TiptapDoc;
    tags?: string[];
    createdAt?: string;
    updatedAt?: string;
  },
) => {
  const now = new Date().toISOString();
  const contentJson = input.contentJson ?? markdownToDoc(input.contentMarkdown ?? "");
  const contentMarkdown = input.contentMarkdown ?? docToMarkdown(contentJson);
  const contentText = docToText(contentJson);
  const memo: MemoDetail = {
    id: `local_${createClientUuid()}`,
    notebookId: input.notebookId,
    title: input.title?.trim() || null,
    excerpt: createExcerpt(contentText),
    tags: input.tags ?? [],
    isPinned: false,
    isArchived: false,
    isDeleted: false,
    revision: 0,
    createdAt: input.createdAt ?? now,
    updatedAt: input.updatedAt ?? now,
    deletedAt: null,
    contentJson,
    contentMarkdown,
    contentText,
    contentHash: "0".repeat(64),
    sourceMemoIds: [],
    mergeSourceCount: 0,
    mergedIntoMemoId: null,
  };
  await putLocalMemo(scope, memo);
  return memo;
};

const draftTimestamp = (draft: LocalDraft | null | undefined) => {
  const timestamp = draft ? Date.parse(draft.updatedAt) : Number.NaN;
  return Number.isFinite(timestamp) ? timestamp : 0;
};

export const remapLocalDraftMemoId = async (temporaryId: string, remoteId: string) => {
  if (temporaryId === remoteId) return;
  await localDb.transaction("rw", localDb.drafts, async () => {
    const temporaryDraft = await localDb.drafts.get(temporaryId);
    if (!temporaryDraft) return;
    const remoteDraft = await localDb.drafts.get(remoteId);
    const newestDraft = selectNewestLocalDraft(temporaryDraft, remoteDraft);
    if (newestDraft) {
      await localDb.drafts.put({ ...newestDraft, memoId: remoteId });
    }
    await localDb.drafts.delete(temporaryId);
  });
};

export const listLocalMemoIdMappings = async (scope: string) => new Map(
  (await localDb.idMappings.where("scope").equals(scope).toArray())
    .map(({ temporaryId, remoteId }) => [temporaryId, remoteId] as const),
);

export const observeLocalMemoIdMappings = (
  scope: string,
  onChange: (mappings: ReadonlyMap<string, string>) => void,
) => {
  const subscription = liveQuery(() => listLocalMemoIdMappings(scope)).subscribe({
    next: onChange,
    error: () => onChange(new Map()),
  });

  return () => subscription.unsubscribe();
};

export const replaceLocalMemoId = async (scope: string, temporaryId: string, memo: MemoDetail) => {
  return localDb.transaction("rw", [localDb.memos, localDb.idMappings, localDb.drafts], async () => {
    const [temporaryMemo, temporaryDraft, remoteDraft] = await Promise.all([
      localDb.memos.get([scope, temporaryId]),
      localDb.drafts.get(temporaryId),
      localDb.drafts.get(memo.id),
    ]);
    const draft = selectNewestLocalDraft(temporaryDraft, remoteDraft);
    const localIsNewer = Boolean(temporaryMemo && Date.parse(temporaryMemo.updatedAt) > Date.parse(memo.updatedAt));
    const draftIsNewer = Boolean(draft && draftTimestamp(draft) >= Date.parse(memo.updatedAt));
    const contentSource = draftIsNewer && draft
      ? {
          title: draft.title.trim() || null,
          tags: parseTagsText(draft.tagsText),
          contentJson: draft.contentJson,
          contentMarkdown: docToMarkdown(draft.contentJson),
          contentText: docToText(draft.contentJson),
          updatedAt: draft.updatedAt,
        }
      : localIsNewer && temporaryMemo
        ? {
            title: temporaryMemo.title,
            tags: temporaryMemo.tags,
            contentJson: temporaryMemo.contentJson,
            contentMarkdown: temporaryMemo.contentMarkdown,
            contentText: temporaryMemo.contentText,
            updatedAt: temporaryMemo.updatedAt,
          }
        : null;
    const remappedMemo: MemoDetail = {
      ...memo,
      ...(contentSource ? { ...contentSource, excerpt: createExcerpt(contentSource.contentText) } : {}),
      ...(temporaryMemo?.isDeleted ? { isDeleted: true, deletedAt: temporaryMemo.deletedAt } : {}),
    };

    await localDb.memos.put({ ...remappedMemo, scope });
    await localDb.memos.delete([scope, temporaryId]);
    if (draft) {
      await localDb.drafts.put({ ...draft, memoId: memo.id });
    }
    await localDb.drafts.delete(temporaryId);
    await localDb.idMappings.put({
      scope,
      temporaryId,
      remoteId: memo.id,
      createdAt: new Date().toISOString(),
    });
    return remappedMemo;
  });
};

export const putLocalMemoUpdate = async (
  scope: string,
  memo: MemoDetail,
  input: { title: string; contentJson: TiptapDoc; contentMarkdown?: string; tags: string[] },
) => {
  const contentText = docToText(input.contentJson);
  const updatedMemo: MemoDetail = {
    ...memo,
    title: input.title.trim() || null,
    excerpt: createExcerpt(contentText),
    tags: input.tags,
    contentJson: input.contentJson,
    contentMarkdown: input.contentMarkdown ?? docToMarkdown(input.contentJson),
    contentText,
    sharedTableRevision: undefined,
    updatedAt: new Date().toISOString(),
  };
  await putLocalMemo(scope, updatedMemo);
  return updatedMemo;
};

export const listLocalTags = async (scope: string): Promise<{ tags: TagSummary[] }> => {
  const memos = await localDb.memos.where("scope").equals(scope).toArray();
  const tags = new Map<string, { memoCount: number; updatedAt: string | null }>();
  for (const memo of memos) {
    if (memo.isDeleted) continue;
    for (const name of new Set(memo.tags.map((tag) => tag.trim()))) {
      if (!name) continue;
      const current = tags.get(name) ?? { memoCount: 0, updatedAt: null };
      current.memoCount += 1;
      if (!current.updatedAt || memo.updatedAt > current.updatedAt) current.updatedAt = memo.updatedAt;
      tags.set(name, current);
    }
  }
  return {
    tags: [...tags.entries()]
      .sort(([left], [right]) => left.localeCompare(right, undefined, { sensitivity: "base" }))
      .map(([name, value]) => ({ name, memoCount: value.memoCount, updatedAt: value.updatedAt })),
  };
};

const updateLocalMemos = async (scope: string, memoIds: string[], update: (memo: MemoDetail) => MemoDetail | null) => {
  const wanted = new Set(memoIds);
  if (wanted.size === 0) return 0;

  let updated = 0;
  await localDb.transaction("rw", localDb.memos, async () => {
    const memos = await localDb.memos.where("scope").equals(scope).toArray();
    for (const stored of memos) {
      if (!wanted.has(stored.id)) continue;
      const { scope: _scope, ...memo } = stored;
      const next = update(memo);
      if (!next) {
        await localDb.memos.delete([scope, memo.id]);
      } else {
        await localDb.memos.put({ ...next, scope });
      }
      updated += 1;
    }
  });
  return updated;
};

export const applyLocalTagRename = async (scope: string, tag: string, name: string) => {
  const normalizedTag = tag.trim();
  const normalizedName = name.trim();
  const memoIds = (await localDb.memos.where("scope").equals(scope).toArray())
    .filter((memo) => memo.tags.includes(normalizedTag))
    .map((memo) => memo.id);
  return updateLocalMemos(scope, memoIds, (memo) => ({
    ...memo,
    tags: memo.tags.map((current) => current === normalizedTag ? normalizedName : current).filter((current, index, all) => current && all.indexOf(current) === index),
    updatedAt: new Date().toISOString(),
  }));
};

export const applyLocalTagDelete = async (scope: string, tag: string) =>
  applyLocalTagRename(scope, tag, "");

export const applyLocalMemoMove = (scope: string, memoIds: string[], notebookId: string) =>
  updateLocalMemos(scope, memoIds, (memo) => ({ ...memo, notebookId, updatedAt: new Date().toISOString() }));

export const applyLocalMemoPin = (scope: string, memoIds: string[], isPinned: boolean) =>
  updateLocalMemos(scope, memoIds, (memo) => ({ ...memo, isPinned, updatedAt: new Date().toISOString() }));

export const applyLocalMemoDeleteBatch = async (scope: string, memoIds: string[], permanent = false) => {
  if (permanent) return updateLocalMemos(scope, memoIds, () => null);
  return updateLocalMemos(scope, memoIds, (memo) => ({ ...memo, isDeleted: true, deletedAt: new Date().toISOString(), updatedAt: new Date().toISOString() }));
};

export const applyLocalEmptyTrash = async (scope: string) => {
  const deletedIds = (await localDb.memos.where("scope").equals(scope).toArray()).filter((memo) => memo.isDeleted).map((memo) => memo.id);
  return updateLocalMemos(scope, deletedIds, () => null);
};

export const mergeLocalMemos = async (scope: string, input: { memoIds: string[]; notebookId?: string; title?: string }) => {
  const sources = (await Promise.all(input.memoIds.map((memoId) => getLocalMemo(scope, memoId)))).filter((memo): memo is MemoDetail => Boolean(memo));
  if (sources.length < 2) return null;
  const sourceDocs = sources.map((memo) => {
    const doc = resolveMemoContentDoc(memo.contentJson, memo.contentMarkdown);
    if (!docToText(doc).trim() && memo.contentText.trim() && !getImageOnlyDocumentImages(doc)) {
      throw new Error("Source note content could not be recovered safely. Merge was cancelled.");
    }
    return doc;
  });
  const contentJson = mergeMemoDocs(sourceDocs);
  const contentMarkdown = docToMarkdown(contentJson);
  const memo = await createLocalMemo(scope, {
    notebookId: input.notebookId ?? sources[0]!.notebookId,
    title: resolveMergedMemoTitle(input.title, sources),
    contentMarkdown,
    contentJson,
    tags: [...new Set(sources.flatMap((source) => source.tags))],
  });
  const merged = {
    ...memo,
    sourceMemoIds: sources.map((source) => source.id),
    mergeSourceCount: sources.length,
  };
  await putLocalMemo(scope, merged);
  await updateLocalMemos(scope, sources.map((source) => source.id), (source) => ({
    ...source,
    isDeleted: true,
    deletedAt: new Date().toISOString(),
    mergedIntoMemoId: memo.id,
    updatedAt: new Date().toISOString(),
  }));
  return merged;
};

export const deleteLocalMemo = async (scope: string, memoId: string, permanent = false) => {
  if (permanent) {
    await localDb.memos.delete([scope, memoId]);
    return;
  }

  const memo = await getLocalMemo(scope, memoId);
  if (!memo) return;
  await putLocalMemo(scope, {
    ...memo,
    isDeleted: true,
    deletedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
};

export const restoreLocalMemo = async (scope: string, memoId: string) => {
  const memo = await getLocalMemo(scope, memoId);
  if (!memo) return;
  const notebook = await getLocalNotebook(scope, memo.notebookId);
  const inbox = notebook ? null : await localDb.notebooks.where("scope").equals(scope)
    .filter(isProtectedInboxNotebook).first();
  await putLocalMemo(scope, {
    ...memo,
    notebookId: inbox?.id ?? memo.notebookId,
    isDeleted: false,
    deletedAt: null,
    updatedAt: new Date().toISOString(),
  });
};

export const clearLocalScope = async (scope: string) => {
  const scopedResources = await localDb.resources.where("scope").equals(scope).toArray();
  await localDb.transaction("rw", [localDb.drafts, localDb.notebooks, localDb.memos, localDb.templates, localDb.revisions, localDb.resources, localDb.syncQueue, localDb.syncMeta, localDb.idMappings], async () => {
    const scopedMemos = await localDb.memos.where("scope").equals(scope).toArray();
    const scopedMemoIds = new Set(scopedMemos.map((memo) => memo.id));
    const queuedItems = await localDb.syncQueue.toArray();
    await localDb.drafts.bulkDelete([...scopedMemoIds]);
    await localDb.notebooks.where("scope").equals(scope).delete();
    await localDb.memos.where("scope").equals(scope).delete();
    await localDb.templates.where("scope").equals(scope).delete();
    await localDb.revisions.where("scope").equals(scope).delete();
    await localDb.resources.where("scope").equals(scope).delete();
    await localDb.syncQueue.bulkDelete(queuedItems.filter((item) => item.scope === scope || scopedMemoIds.has(item.memoId)).map((item) => item.id));
    await localDb.syncMeta.where("scope").equals(scope).delete();
    await localDb.idMappings.where("scope").equals(scope).delete();
  });
  await Promise.all(scopedResources
    .filter((resource) => resource.id.startsWith("local_resource_"))
    .map((resource) => removeCachedLocalResourceBytes(resource.url)));
  // Unapplied AI body drafts live in their own database (#652 PR B).
  await clearAiBodyDraftScope(scope);
};

export type { LocalMemo, LocalNotebook };
