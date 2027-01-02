import type { NotebookUpdateInput } from "@edgeever/shared";
import { isPinyinQuery } from "./title-search";
import { assertLocalMemoSnapshot } from "./local-memo-guard";
import { localizeDefaultMemoTemplate } from "@edgeever/shared/memo-template-seeds";
import { getBrowserTimeZone, markdownToDoc, renderTemplateTitle, type MemoDetail, type MemoRevision, type MemoTemplate, type Notebook, type Resource, type ResourceListItem, type ResourceStorageSummary, type TagSummary, type TiptapDoc } from "@edgeever/shared";
import { api, type ResourceUploadProgressOptions } from "@/lib/api";
import {
  combineResourceSummaries,
  emitResourcesRefreshed,
  readCachedResourceSummary,
  summarizeResources,
  writeCachedResourceSummary,
} from "@/lib/resource-summary-cache";
import {
  getLocalMemo,
  hasLocalMirrorData,
  isLocalMirrorInitialized,
  listLocalMemos,
  listLocalNotebooks,
  listLocalTemplates,
  putLocalTemplate,
  deleteLocalTemplate,
  listLocalTags,
  applyLocalTagRename,
  applyLocalTagDelete,
  applyLocalMemoMove,
  applyLocalMemoDeleteBatch,
  applyLocalEmptyTrash,
  applyLocalMemoPin,
  updateLocalNotebook,
  deleteLocalNotebookTree,
  createLocalNotebook,
  readNotebookSyncGuards,
  reconcileLocalNotebooks,
  createLocalTemplate,
  updateLocalTemplate,
  mergeLocalMemos,
  listLocalMemoRevisions,
  getLocalMemoRevision,
  putLocalMemoRevisions,
  getLocalResource,
  listLocalResources,
  replaceLocalResources,
  putLocalResource,
  renameLocalResource,
  deleteLocalResource,
  createLocalResource,
  putLocalMemo,
  putLocalNotebook,
  putLocalMemoUpdate,
  deleteLocalMemo,
  restoreLocalMemo,
  syncLocalMirror,
  type LocalMemoListParams,
  type LocalMemoListResponse,
  type LocalMemoOrder,
} from "@/lib/local-mirror";
import { discardWebMemoConflict, getMemoDeleteQueueId, getMemoRestoreQueueId, getMemoUpdateQueueId, putMemoUpdateQueueItem, queueLocalAction, queueMemoCreate, queueMemoDelete, queueMemoRestore, queueMemoUpdate } from "@/lib/sync-queue";
import { localDb, type MemoUpdateSyncPayload } from "@/lib/local-db";
import { runLocalDatabaseOperationWithRecovery } from "@/lib/local-database-recovery";
import { createDesktopRepository } from "@/lib/desktop-repository";
import { isBrowserOffline } from "@/lib/network-status";
import { NOTEBOOK_LIST_REFRESHED_EVENT, notifySyncQueueDeferred, type NotebookListRefresh } from "@/lib/sync-events";
import { isActiveLocalMemoUpdateStatus, shouldAcceptRemoteMemoDetail } from "@/lib/memo-detail-freshness";
import { cacheLocalResourceBytes, getCachedLocalResourceBytes } from "@/lib/local-resource-cache";
import { withRepositoryMutationEvents } from "@/lib/repository-events";
import {
  classifyNoteLinkLookupError,
  getCachedNoteLinkResolution,
  mapWithConcurrency,
  resolutionFromMemo,
  setCachedNoteLinkResolution,
  type NoteLinkResolution,
  type ResolveMemoLinksOptions,
} from "@/lib/note-link-validation";

export type EdgeEverRepository = {
  listNotebooks(startupTarget?: string | null): Promise<{ notebooks: Notebook[] }>;
  createNotebook(input: { name: string; parentId?: string | null }): Promise<{ notebook: Notebook }>;
  updateNotebook(notebookId: string, input: NotebookUpdateInput): Promise<{ notebook: Notebook }>;
  deleteNotebook(notebookId: string): Promise<{ ok: true }>;
  trashNotebook(notebookId: string): Promise<{ ok: true }>;
  restoreNotebook(notebookId: string): Promise<{ notebook: Notebook }>;
  listTemplates(): Promise<{ templates: MemoTemplate[] }>;
  createTemplate(input: { name: string; description?: string | null; memoId?: string; title?: string | null; contentMarkdown?: string; tags?: string[] }): Promise<{ template: MemoTemplate }>;
  updateTemplate(templateId: string, input: { name?: string; description?: string | null; title?: string | null; contentMarkdown?: string; tags?: string[] }): Promise<{ template: MemoTemplate }>;
  deleteTemplate(templateId: string): Promise<{ ok: true }>;
  /** With `locale`, an unedited default template is used in that UI language. */
  useTemplate(templateId: string, notebookId: string, locale?: string, timeZone?: string): Promise<{ memo: MemoDetail }>;
  uploadMemoResource(memoId: string, file: File, options?: ResourceUploadProgressOptions): Promise<{ resource: Resource }>;
  getResourceMetadata?(resourceId: string): Promise<{ byteSize: number; updatedAt: string | null; createdAt?: string | null; sourceModifiedAt?: string | null }>;
  readResource(resourceId: string): Promise<Blob>;
  updateResource(resourceId: string, file: File, expectedContentHash: string): Promise<{ resource: Resource }>;
  listResources(): Promise<{ resources: ResourceListItem[]; summary: ResourceStorageSummary }>;
  renameResource(resourceId: string, filename: string): Promise<{ resource: Resource }>;
  deleteResource(resourceId: string): Promise<{ ok: true }>;
  listTags(): Promise<{ tags: TagSummary[] }>;
  renameTag(tag: string, name: string): Promise<{ ok: true; updated: number }>;
  deleteTag(tag: string): Promise<{ ok: true; updated: number }>;
  moveMemo(memoId: string, input: { expectedRevision: number; notebookId: string }): Promise<{ memo: MemoDetail; queued?: boolean }>;
  moveMemos(input: { memoIds: string[]; notebookId: string }): Promise<{ ok: true; moved: number }>;
  deleteMemos(input: { memoIds: string[]; permanent?: boolean }): Promise<{ ok: true; deleted: number }>;
  emptyTrash(): Promise<{ ok: true; deleted: number }>;
  pinMemos(input: { memoIds: string[]; isPinned: boolean }): Promise<{ ok: true; updated: number }>;
  mergeMemos(input: { memoIds: string[]; notebookId?: string; title?: string }): Promise<{ memo: MemoDetail }>;
  /**
   * Copies a note, its tags and its files on the server. Requires a connection;
   * local edits of the note are synchronized first so the copy includes them.
   */
  duplicateMemo(memoId: string, input?: { notebookId?: string; title?: string }): Promise<{ memo: MemoDetail }>;
  listMemos(params: LocalMemoListParams): Promise<LocalMemoListResponse>;
  /** Optional local-store fast path returning non-deleted memos that contain task items. */
  listTodoMemos?(): Promise<{ memos: MemoDetail[] }>;
  getMemo(memoId: string, includeDeleted?: boolean): Promise<{ memo: MemoDetail }>;
  /** Local-first batch metadata and validity check for referenced memo links. */
  resolveMemoLinks?(memoIds: string[], options?: ResolveMemoLinksOptions): Promise<Record<string, NoteLinkResolution>>;
  createMemo(input: { notebookId: string; title?: string; contentJson?: TiptapDoc; contentMarkdown?: string; tags?: string[] }): Promise<{ memo: MemoDetail }>;
  updateMemo(memo: MemoDetail, input: Omit<MemoUpdateSyncPayload, "memoId">, options?: { guardLocalSnapshot?: boolean }): Promise<{ memo: MemoDetail; queued: true }>;
  /**
   * Drop the local conflicted draft for a note and replace the local copy with
   * the authoritative cloud memo so the editor can rehydrate cleanly.
   */
  adoptCloudMemo(memoId: string): Promise<{ memo: MemoDetail }>;
  deleteMemo(memoId: string, permanent?: boolean): Promise<{ ok: true }>;
  restoreMemo(memoId: string): Promise<{ memo: MemoDetail; queued: true }>;
  listMemoRevisions(memoId: string): Promise<{ revisions: MemoRevision[] }>;
  restoreMemoRevision(memoId: string, revisionId: string): Promise<{ memo: MemoDetail }>;
  sync(): Promise<{ bootstrapped: boolean; changed: number }>;
};

const LOCAL_MEMO_READ_TIMEOUT_MS = 300;

const getLocalMemoWithoutBlocking = (scope: string, memoId: string) =>
  Promise.race([
    getLocalMemo(scope, memoId),
    new Promise<null>((resolve) => {
      globalThis.setTimeout(() => resolve(null), LOCAL_MEMO_READ_TIMEOUT_MS);
    }),
  ]);

const hasActiveLocalMemoUpdate = async (memoId: string) => {
  const item = await localDb.syncQueue.get(getMemoUpdateQueueId(memoId));
  return isActiveLocalMemoUpdateStatus(item?.status);
};

const hasActiveLocalMemoDelete = async (scope: string, memoId: string, { inTransaction = false } = {}) => {
  const check = async () => {
    const [singleDelete, restoration, activeItems] = await Promise.all([
      localDb.syncQueue.get(getMemoDeleteQueueId(memoId)),
      localDb.syncQueue.get(getMemoRestoreQueueId(memoId)),
      localDb.syncQueue.where("status").anyOf("pending", "syncing", "error").toArray(),
    ]);
    const isNewerThanRestore = (createdAt: string) => !restoration || restoration.createdAt < createdAt;
    if (
      singleDelete
      && (!singleDelete.scope || singleDelete.scope === scope)
      && singleDelete.status !== "conflict"
      && isNewerThanRestore(singleDelete.createdAt)
    ) {
      return true;
    }
    return activeItems.some((item) => {
      if (item.kind !== "memo.deleteBatch" && item.kind !== "memo.emptyTrash") return false;
      if (item.scope && item.scope !== scope) return false;
      const ids = (item.payload as { memoIds?: unknown } | undefined)?.memoIds;
      return Array.isArray(ids) && ids.includes(memoId) && isNewerThanRestore(item.createdAt);
    });
  };
  // A transaction must not write on a guess, so there a slow or failed check is not "no".
  if (inTransaction) return check();
  return Promise.race([
    check().catch(() => false),
    new Promise<boolean>((resolve) => {
      globalThis.setTimeout(() => resolve(false), LOCAL_MEMO_READ_TIMEOUT_MS);
    }),
  ]);
};

const reconcileLocalTemplates = async (
  scope: string,
  remoteTemplates: MemoTemplate[],
): Promise<MemoTemplate[]> => {
  const [local, queuedItems] = await Promise.all([
    listLocalTemplates(scope),
    localDb.syncQueue.filter((item) => item.scope === scope && item.kind.startsWith("template.")).toArray(),
  ]);
  const localById = new Map(local.templates.map((template) => [template.id, template]));
  const pendingUpsertIds = new Set(
    queuedItems
      .filter((item) => item.kind === "template.create" || item.kind === "template.update")
      .map((item) => item.memoId),
  );
  const pendingDeleteIds = new Set(
    queuedItems.filter((item) => item.kind === "template.delete").map((item) => item.memoId),
  );
  const reconciled = new Map<string, MemoTemplate>();

  for (const remote of remoteTemplates) {
    if (pendingDeleteIds.has(remote.id)) continue;
    reconciled.set(remote.id, pendingUpsertIds.has(remote.id) ? localById.get(remote.id) ?? remote : remote);
  }
  for (const templateId of pendingUpsertIds) {
    const localTemplate = localById.get(templateId);
    if (localTemplate) reconciled.set(templateId, localTemplate);
  }

  const templates = [...reconciled.values()].sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  await localDb.transaction("rw", localDb.templates, async () => {
    await localDb.templates.where("scope").equals(scope).delete();
    if (templates.length > 0) {
      await localDb.templates.bulkPut(templates.map((template) => ({ ...template, scope })));
    }
  });
  return templates;
};

/**
 * Stores a fetched memo. Checks inside the write transaction, so an unsent save or
 * deletion is not overwritten, whenever it landed. `baseline` is the local copy
 * read before. Resolves to false when the remote is stale, and to null when the
 * write failed, so nobody knows which copy is newer.
 */
const cacheRemoteMemo = (scope: string, remote: MemoDetail, baseline: MemoDetail | null | undefined): Promise<boolean | null> =>
  localDb.transaction("rw", [localDb.memos, localDb.syncQueue], async () => {
    const [current, hasPendingLocalUpdate, hasPendingLocalDelete] = await Promise.all([
      getLocalMemo(scope, remote.id),
      hasActiveLocalMemoUpdate(remote.id),
      hasActiveLocalMemoDelete(scope, remote.id, { inTransaction: true }),
    ]);
    const deletedForGood = Boolean(baseline && !current);
    if (deletedForGood || (hasPendingLocalDelete && !remote.isDeleted)) return false;
    if (current && hasPendingLocalUpdate) return false;
    // Queued moves, pins and merges have no update item: only the age check protects them.
    if (!shouldAcceptRemoteMemoDetail(current, remote)) return false;
    await putLocalMemo(scope, remote);
    return true;
  }).catch(() => null);

/** Cache persistence must never prevent a remote detail from rendering, so a failed or stuck write counts as accepted. */
const withoutBlocking = (stored: Promise<boolean | null>) =>
  Promise.race([
    stored.then((result) => result !== false),
    new Promise<boolean>((resolve) => {
      globalThis.setTimeout(() => resolve(true), LOCAL_MEMO_READ_TIMEOUT_MS);
    }),
  ]);

/**
 * Persist and surface a remote detail only when it is strictly fresher than the
 * local mirror (and no memo.update is still waiting to push). Returns whether
 * the remote snapshot was accepted.
 */
const acceptRemoteMemoDetail = async (
  scope: string,
  remote: MemoDetail,
  local: MemoDetail | null | undefined,
  options: { emitRefreshEvent?: boolean } = {},
) => {
  // Re-read local + queue at decision time: a save may land during the network RTT.
  // Use the non-blocking local read so a stuck IndexedDB never freezes getMemo.
  const [latestLocal, pendingLocalUpdate, pendingLocalDelete] = await Promise.all([
    getLocalMemoWithoutBlocking(scope, remote.id),
    hasActiveLocalMemoUpdate(remote.id),
    hasActiveLocalMemoDelete(scope, remote.id),
  ]);
  if (pendingLocalDelete && !remote.isDeleted) {
    return false;
  }
  const baseline = latestLocal ?? local ?? null;
  if (!shouldAcceptRemoteMemoDetail(baseline, remote, { hasPendingLocalUpdate: pendingLocalUpdate })) {
    return false;
  }

  const stored = cacheRemoteMemo(scope, remote, baseline);
  if (options.emitRefreshEvent) {
    void stored.then((isCurrent) => {
      if (isCurrent) window.dispatchEvent(new CustomEvent("edgeever:memo-detail-refreshed", { detail: remote }));
    });
  }
  return withoutBlocking(stored);
};

const notebookListGeneration = new Map<string, number>();

const beginNotebookListRefresh = (scope: string) => {
  const generation = (notebookListGeneration.get(scope) ?? 0) + 1;
  notebookListGeneration.set(scope, generation);
  return generation;
};

const applyRemoteNotebookList = async (
  scope: string,
  notebooks: Notebook[],
  generation: number,
  readStartupCatalog = false,
) => {
  if (notebookListGeneration.get(scope) !== generation) return;
  const tables = readStartupCatalog
    ? [localDb.notebooks, localDb.syncQueue, localDb.memos]
    : [localDb.notebooks, localDb.syncQueue];
  return localDb.transaction("rw", tables, async () => {
    const guards = await readNotebookSyncGuards(scope);
    if (notebookListGeneration.get(scope) !== generation) return;
    const changed = await reconcileLocalNotebooks(scope, notebooks, guards.pendingDeleteIds, guards.pendingCreateIds, guards.pendingUpdateIds);
    // Keep startup validation on the reconciled snapshot even if a bootstrap
    // sync writes a different catalog immediately after this transaction.
    const catalog = readStartupCatalog ? await listLocalNotebooks(scope) : undefined;
    return { changed, catalog };
  });
};

export const createWebRepository = (scope: string): EdgeEverRepository => {
  const isOffline = isBrowserOffline;
  const allNotesOrder: LocalMemoOrder = { key: "", ids: [] };
  const searchOrder: LocalMemoOrder = { key: "", ids: [] };

  return ({
  async listNotebooks(startupTarget) {
    const generation = beginNotebookListRefresh(scope);
    const local = await listLocalNotebooks(scope);
    if (local.notebooks.length > 0 || isOffline()) {
      if (!isOffline()) {
        // A saved startup target may have reached the server since the last local read.
        const waitForRefresh = Boolean(startupTarget && !local.notebooks.some(({ id }) => id === startupTarget));
        const refresh = api.listNotebooks()
          .then(async (remote) => {
            const result = await applyRemoteNotebookList(scope, remote.notebooks, generation, waitForRefresh);
            if (!result?.changed) return result?.catalog;
            const refreshed = result.catalog ?? await listLocalNotebooks(scope);
            if (notebookListGeneration.get(scope) !== generation) return;
            // The local-first query already returned, so updating IndexedDB
            // alone cannot update the notebook tree that is on screen.
            window.dispatchEvent(new CustomEvent<NotebookListRefresh>(NOTEBOOK_LIST_REFRESHED_EVENT, {
              detail: { scope, notebooks: refreshed.notebooks },
            }));
            return refreshed;
          })
          .catch(() => undefined);
        if (waitForRefresh) {
          return await refresh ?? await listLocalNotebooks(scope);
        }
      }
      return local;
    }

    const remote = await api.listNotebooks();
    const result = await applyRemoteNotebookList(scope, remote.notebooks, generation, Boolean(startupTarget));
    return startupTarget ? result?.catalog ?? await listLocalNotebooks(scope) : remote;
  },

  async createNotebook(input) {
    const notebook = await localDb.transaction("rw", [localDb.notebooks, localDb.syncQueue], async () => {
      const local = await createLocalNotebook(scope, input);
      await queueLocalAction(scope, "notebook.create", local.id, { ...input, temporaryId: local.id });
      return local;
    });
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
    return { notebook };
  },

  async updateNotebook(notebookId, input) {
    const local = await localDb.transaction("rw", [localDb.notebooks, localDb.syncQueue], async () => {
      const notebook = await updateLocalNotebook(scope, notebookId, input);
      if (notebook) await queueLocalAction(scope, "notebook.update", notebookId, { notebookId, ...input });
      return notebook;
    });
    if (!local) {
      if (isOffline()) throw new Error("Notebook is not available in the local mirror");
      const result = await api.updateNotebook(notebookId, input);
      await putLocalNotebook(scope, result.notebook);
      return result;
    }
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
    return { notebook: local };
  },

  async deleteNotebook(notebookId) {
    await localDb.transaction("rw", [localDb.memos, localDb.notebooks, localDb.syncQueue], async () => {
      const notebookIds = await deleteLocalNotebookTree(scope, notebookId);
      await queueLocalAction(scope, "notebook.delete", notebookId, { notebookId, notebookIds });
    });
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
    return { ok: true as const };
  },

  async trashNotebook(notebookId) {
    await localDb.transaction("rw", [localDb.memos, localDb.notebooks, localDb.syncQueue], async () => {
      const notebookIds = await deleteLocalNotebookTree(scope, notebookId, true);
      await queueLocalAction(scope, "notebook.trash", notebookId, { notebookId, notebookIds });
    });
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
    return { ok: true as const };
  },

  restoreNotebook: async (notebookId) => {
    if (isOffline()) throw new Error("Notebook restore requires a connection");
    const result = await api.restoreNotebook(notebookId);
    await putLocalNotebook(scope, result.notebook);
    return result;
  },

  async listTemplates() {
    const local = await listLocalTemplates(scope);
    if (isOffline()) return local;
    try {
      const remote = await api.listTemplates();
      return { templates: await reconcileLocalTemplates(scope, remote.templates) };
    } catch {
      return local;
    }
  },
  createTemplate: async (input) => {
    const template = await createLocalTemplate(scope, input);
    await queueLocalAction(scope, "template.create", template.id, { ...input, temporaryId: template.id });
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
    return { template };
  },
  updateTemplate: async (templateId, input) => {
    const template = await updateLocalTemplate(scope, templateId, input);
    if (!template) {
      if (isOffline()) throw new Error("Template is not available in the local mirror");
      const result = await api.updateTemplate(templateId, input);
      await putLocalTemplate(scope, result.template);
      return result;
    }
    await queueLocalAction(scope, "template.update", templateId, { templateId, ...input });
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
    return { template };
  },
  deleteTemplate: async (templateId) => {
    await deleteLocalTemplate(scope, templateId);
    await queueLocalAction(scope, "template.delete", templateId, { templateId });
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
    return { ok: true as const };
  },
  useTemplate: async (templateId, notebookId, locale, timeZone) => {
    const resolvedTimeZone = timeZone ?? getBrowserTimeZone();
    const stored = (await listLocalTemplates(scope)).templates.find((candidate) => candidate.id === templateId);
    const template = stored && locale ? localizeDefaultMemoTemplate(stored, locale) : stored;
    if (!template) {
      if (isOffline()) throw new Error("Template is not available offline");
      const result = await api.useTemplate(templateId, notebookId, locale, resolvedTimeZone);
      await putLocalMemo(scope, result.memo);
      return result;
    }
    const renderedTitle = renderTemplateTitle(template.title, {
      locale,
      timeZone: resolvedTimeZone,
      templateName: template.name,
    });
    const { createLocalMemo } = await import("@/lib/local-mirror");
    const memo = await createLocalMemo(scope, {
      notebookId,
      title: renderedTitle,
      contentMarkdown: template.contentMarkdown,
      tags: template.tags,
    });
    await queueMemoCreate(scope, {
      temporaryId: memo.id,
      notebookId,
      title: renderedTitle,
      contentMarkdown: template.contentMarkdown,
      tags: template.tags,
      createdAt: memo.createdAt,
      updatedAt: memo.updatedAt,
    });
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
    return { memo };
  },
  uploadMemoResource: async (memoId, file, options) => {
    if (isOffline()) {
      const resource = await createLocalResource(scope, memoId, file);
      await queueLocalAction(scope, "resource.create", resource.id, {
        resourceId: resource.id,
        memoId,
        filename: resource.filename,
        mimeType: resource.mimeType,
        url: resource.url,
      }, memoId);
      window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
      return { resource };
    }
    const result = await api.uploadMemoResource(memoId, file, options);
    await putLocalResource(scope, { ...result.resource, memoTitle: null, memoExcerpt: null, memoDeleted: false });
    return result;
  },
  getResourceMetadata: async (resourceId) => {
    const local = await getLocalResource(scope, resourceId);
    if (isOffline() || resourceId.startsWith("local_resource_")) {
      if (!local) throw new Error("The resource is not available offline.");
      return {
        byteSize: local.byteSize,
        updatedAt: local.updatedAt,
        createdAt: local.createdAt,
        sourceModifiedAt: local.sourceModifiedAt ?? null,
      };
    }
    try {
      return await api.getResourceMetadata(resourceId);
    } catch (error) {
      if (local) {
        return {
          byteSize: local.byteSize,
          updatedAt: local.updatedAt,
          createdAt: local.createdAt,
          sourceModifiedAt: local.sourceModifiedAt ?? null,
        };
      }
      throw error;
    }
  },
  async readResource(resourceId) {
    const local = await getLocalResource(scope, resourceId);
    if (isOffline()) {
      if (!local?.url) throw new Error("The resource is not available offline.");
      const cached = await getCachedLocalResourceBytes(local.url);
      if (cached) return cached;
      throw new Error("The resource is not available offline.");
    }
    const url = local?.url ?? `/api/v1/resources/${encodeURIComponent(resourceId)}/blob`;
    const blob = await (await api.getResourceResponse(url, { cache: "no-store" })).blob();
    await cacheLocalResourceBytes(url, blob).catch(() => undefined);
    return blob;
  },
  async updateResource(resourceId, file, expectedContentHash) {
    if (isOffline() || resourceId.startsWith("local_resource_")) {
      throw new Error("Attachments can only be updated after they are synced.");
    }
    const existing = await getLocalResource(scope, resourceId);
    const result = await api.updateResourceContent(resourceId, file, expectedContentHash);
    await putLocalResource(scope, {
      ...result.resource,
      memoTitle: existing?.memoTitle ?? null,
      memoExcerpt: existing?.memoExcerpt ?? null,
      memoDeleted: existing?.memoDeleted ?? false,
    });
    await cacheLocalResourceBytes(result.resource.url, file);
    return result;
  },
  async listResources() {
    const local = await listLocalResources(scope);
    const cachedRemoteSummary = readCachedResourceSummary(scope);
    const pendingLocal = local.resources.filter((resource) => resource.id.startsWith("local_resource_"));
    const localWithSummary = cachedRemoteSummary
      ? {
        ...local,
        summary: combineResourceSummaries(cachedRemoteSummary, summarizeResources(pendingLocal)),
      }
      : local;
    if (local.resources.length > 0 || isOffline()) {
      if (!isOffline()) {
        void api.listResources().then(async (remote) => {
          writeCachedResourceSummary(scope, remote.summary);
          await replaceLocalResources(scope, remote.resources);
          const refreshedLocal = await listLocalResources(scope);
          const refreshedPending = refreshedLocal.resources.filter((resource) => resource.id.startsWith("local_resource_"));
          emitResourcesRefreshed({
            resources: [...refreshedPending, ...remote.resources],
            summary: combineResourceSummaries(remote.summary, summarizeResources(refreshedPending)),
          });
        }).catch(() => {});
      }
      return localWithSummary;
    }
    const remote = await api.listResources();
    writeCachedResourceSummary(scope, remote.summary);
    await replaceLocalResources(scope, remote.resources);
    return remote;
  },
  async renameResource(resourceId, filename) {
    if (isOffline() || resourceId.startsWith("local_resource_")) {
      throw new Error("Attachments can only be renamed after they are synced.");
    }
    const result = await api.renameResource(resourceId, filename);
    await renameLocalResource(scope, resourceId, result.resource.filename || filename);
    return result;
  },
  async deleteResource(resourceId) {
    if (isOffline() || resourceId.startsWith("local_resource_")) {
      throw new Error("Attachments can only be deleted after they are synced.");
    }
    const result = await api.deleteResource(resourceId);
    await deleteLocalResource(scope, resourceId);
    return result;
  },
  async listTags() {
    const local = await listLocalTags(scope);
    if (local.tags.length > 0 || isOffline() || await isLocalMirrorInitialized(scope)) return local;
    return api.listTags();
  },
  renameTag: async (tag, name) => {
    const updated = await applyLocalTagRename(scope, tag, name);
    await queueLocalAction(scope, "tag.rename", tag, { tag, name });
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
    return { ok: true as const, updated };
  },
  deleteTag: async (tag) => {
    const updated = await applyLocalTagDelete(scope, tag);
    await queueLocalAction(scope, "tag.delete", tag, { tag });
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
    return { ok: true as const, updated };
  },
  moveMemo: (memoId, input) => api.updateMemo(memoId, input),
  moveMemos: async (input) => {
    const moved = await applyLocalMemoMove(scope, input.memoIds, input.notebookId);
    await queueLocalAction(scope, "memo.moveBatch", input.memoIds.join(","), input);
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
    return { ok: true as const, moved };
  },
  deleteMemos: async (input) => {
    const deleted = await applyLocalMemoDeleteBatch(scope, input.memoIds, input.permanent);
    await queueLocalAction(scope, "memo.deleteBatch", input.memoIds.join(","), input);
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
    return { ok: true as const, deleted };
  },
  emptyTrash: async () => {
    const memoIds = (await localDb.memos.where("scope").equals(scope).toArray())
      .filter((memo) => memo.isDeleted)
      .map((memo) => memo.id);
    const deleted = await applyLocalEmptyTrash(scope);
    await queueLocalAction(scope, "memo.emptyTrash", "trash", { memoIds });
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
    return { ok: true as const, deleted };
  },
  pinMemos: async ({ memoIds, isPinned }) => {
    const updated = await applyLocalMemoPin(scope, memoIds, isPinned);
    await queueLocalAction(scope, "memo.pinBatch", memoIds.join(","), { memoIds, isPinned });
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
    return { ok: true as const, updated };
  },
  mergeMemos: async (input) => {
    const memo = await mergeLocalMemos(scope, input);
    if (!memo) {
      if (isOffline()) throw new Error("Memos are not available in the local mirror");
      return api.mergeMemos(input);
    }
    await queueLocalAction(scope, "memo.merge", memo.id, { ...input, temporaryId: memo.id });
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
    return { memo };
  },

  duplicateMemo: async (memoId, input = {}) => {
    if (isOffline()) throw new Error("memo_duplicate_offline");
    // The server copies what it stores, so every queued change of the note,
    // including an unresolved conflict, must reach it first.
    const hasQueuedChange = async () => (await localDb.syncQueue.where("memoId").equals(memoId).toArray())
      .some((item) => !item.scope || item.scope === scope);
    if (await hasQueuedChange()) {
      // A failed synchronization leaves the change queued, which is reported below.
      await syncLocalMirror(scope).catch(() => undefined);
      if (await hasQueuedChange()) throw new Error("memo_duplicate_pending_changes");
    }
    const result = await api.duplicateMemo(memoId, input);
    await putLocalMemo(scope, result.memo);
    return result;
  },

  async listMemos(params) {
    const pinyin = isPinyinQuery(params.q?.trim().toLowerCase() ?? "");
    const remoteCursor = pinyin && params.cursor && !/^\d+$/u.test(params.cursor);
    if (!remoteCursor) {
      let initialized = await isLocalMirrorInitialized(scope);
      let failed = false;
      // A cached notebook catalog is not a complete memo snapshot. Join the
      // normal first sync so ranking includes matches beyond the first page.
      if (pinyin && !initialized && !isOffline() && !params.cursor && !params.offset) {
        const sync = await syncLocalMirror(scope, { initialSearch: true }).catch(() => null);
        failed = !sync;
        initialized = Boolean(sync?.bootstrapped) || await isLocalMirrorInitialized(scope);
      }
      if (initialized || (pinyin && isOffline()) || (!failed && await hasLocalMirrorData(scope))) {
        return listLocalMemos(scope, params, pinyin ? searchOrder : allNotesOrder);
      }
    }

    const remote = await api.listMemos({
      scope: params.scope,
      hideRowPages: params.hideRowPages,
      notebookId: params.notebookId,
      includeTotal: params.includeTotal,
      // The scope reaches sub-notebooks only when it lists more than the notebook itself.
      includeDescendants: Boolean(params.notebookIds?.some((notebookId) => notebookId !== params.notebookId)),
      q: params.q,
      tag: params.tag,
      trash: params.trash,
      filter: params.filter,
      sort: params.sort,
      cursor: params.cursor ?? (params.offset ? String(params.offset) : null),
      limit: params.limit,
    });
    return remote;
  },

  async getMemo(memoId, includeDeleted = false) {
    if (memoId.startsWith("local_")) {
      const mapping = await localDb.idMappings.get([scope, memoId]);
      memoId = mapping?.remoteId ?? memoId;
    }
    const localPromise = getLocalMemoWithoutBlocking(scope, memoId);
    // The local copy can change while the remote one is on its way, so read it again.
    const getNewerLocal = async (id: string) => {
      const current = await getLocalMemoWithoutBlocking(scope, id);
      return current && (includeDeleted || !current.isDeleted) ? current : null;
    };

    const remotePromise = api.getMemo(memoId, { includeDeleted });
    const firstResult = await Promise.race([
      localPromise.then((local) => ({ source: "local" as const, local })),
      remotePromise.then(
        (remote) => ({ source: "remote" as const, remote }),
        (error: unknown) => ({ source: "remote-error" as const, error }),
      ),
    ]);

    if (firstResult.source === "remote") {
      const local = await localPromise;
      const usableLocal = local && (includeDeleted || !local.isDeleted) ? local : null;
      const accepted = await acceptRemoteMemoDetail(scope, firstResult.remote.memo, usableLocal);
      if (accepted) {
        return firstResult.remote;
      }
      const newerLocal = await getNewerLocal(firstResult.remote.memo.id) ?? usableLocal;
      if (newerLocal) {
        return { memo: newerLocal };
      }
      void cacheRemoteMemo(scope, firstResult.remote.memo, local);
      return firstResult.remote;
    }

    const local = firstResult.source === "local" ? firstResult.local : await localPromise;
    const usableLocal = local && (includeDeleted || !local.isDeleted) ? local : null;

    if (usableLocal) {
      if (firstResult.source === "local") {
        void remotePromise
          .then(async (remote) => {
            await acceptRemoteMemoDetail(scope, remote.memo, usableLocal, { emitRefreshEvent: true });
          })
          .catch(() => {
            // The local detail remains usable when the background refresh fails.
          });
      }
      return { memo: usableLocal };
    }

    if (firstResult.source === "remote-error") {
      throw firstResult.error;
    }

    const remote = await remotePromise;
    if (await withoutBlocking(cacheRemoteMemo(scope, remote.memo, local))) {
      return remote;
    }
    const newerLocal = await getNewerLocal(remote.memo.id);
    return newerLocal ? { memo: newerLocal } : remote;
  },

  async resolveMemoLinks(memoIds, options) {
    const uniqueIds = [...new Set(memoIds.filter((id) => typeof id === "string" && id.length > 0))];
    if (uniqueIds.length === 0) return {};

    const resolvedIds = await Promise.all(uniqueIds.map(async (memoId) => {
      if (!memoId.startsWith("local_")) return memoId;
      try {
        const mapping = await localDb.idMappings.get([scope, memoId]);
        return mapping?.remoteId ?? memoId;
      } catch {
        return memoId;
      }
    }));

    let localMemos: Array<MemoDetail | undefined> = [];
    try {
      const bulkRead = localDb.memos.bulkGet(resolvedIds.map((id) => [scope, id] as [string, string]));
      const timed = await Promise.race([
        bulkRead,
        new Promise<null>((resolve) => {
          globalThis.setTimeout(() => resolve(null), LOCAL_MEMO_READ_TIMEOUT_MS);
        }),
      ]);
      if (timed) {
        localMemos = timed.map((entry) => {
          if (!entry) return undefined;
          const { scope: _scope, ...detail } = entry;
          return detail;
        });
      }
    } catch {
      localMemos = [];
    }

    const results: Record<string, NoteLinkResolution> = {};
    const remoteQueue: Array<{ originalId: string; resolvedId: string; localMemo: MemoDetail | undefined }> = [];
    const offline = isOffline();

    for (let index = 0; index < uniqueIds.length; index += 1) {
      const originalId = uniqueIds[index]!;
      const resolvedId = resolvedIds[index]!;
      const localMemo = localMemos[index];

      if (!options?.fresh && localMemo) {
        results[originalId] = resolutionFromMemo(localMemo);
        continue;
      }

      if (offline) {
        results[originalId] = localMemo ? resolutionFromMemo(localMemo) : { status: "offline" };
        continue;
      }

      if (!options?.fresh) {
        const cached = getCachedNoteLinkResolution(scope, resolvedId);
        if (cached) {
          results[originalId] = cached;
          continue;
        }
      }

      remoteQueue.push({ originalId, resolvedId, localMemo });
    }

    if (remoteQueue.length > 0) {
      await mapWithConcurrency(remoteQueue, 3, async ({ originalId, resolvedId, localMemo }) => {
        try {
          const remote = await api.getMemo(resolvedId, { includeDeleted: true });
          void cacheRemoteMemo(scope, remote.memo, localMemo);
          const resolution = resolutionFromMemo(remote.memo);
          setCachedNoteLinkResolution(scope, resolvedId, resolution);
          results[originalId] = resolution;
        } catch (error) {
          const classified = classifyNoteLinkLookupError(error);
          if (classified.status === "invalid") {
            setCachedNoteLinkResolution(scope, resolvedId, classified);
            results[originalId] = classified;
          } else {
            results[originalId] = localMemo ? resolutionFromMemo(localMemo) : { status: "offline" };
          }
        }
      });
    }

    return results;
  },

  async createMemo(input) {
    const { createLocalMemo } = await import("@/lib/local-mirror");
    const memo = await createLocalMemo(scope, input);
    await queueMemoCreate(scope, {
      temporaryId: memo.id,
      notebookId: input.notebookId,
      title: input.title ?? "",
      contentJson: input.contentJson,
      contentMarkdown: input.contentMarkdown,
      tags: input.tags ?? [],
      createdAt: memo.createdAt,
      updatedAt: memo.updatedAt,
    });
    // Let the mutation success handler commit the new memo's selection before
    // the queue worker starts remapping its temporary ID. Otherwise the sync
    // callback can win the race and the list effect falls back to the first
    // memo (the demo welcome note).
    window.setTimeout(() => window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed")), 0);
    return { memo };
  },

  async updateMemo(memo, input, options) {
    const updated = await runLocalDatabaseOperationWithRecovery(() =>
      localDb.transaction("rw", [localDb.memos, localDb.idMappings, localDb.syncQueue], async () => {
        const mapping = memo.id.startsWith("local_") ? await localDb.idMappings.get([scope, memo.id]) : undefined;
        const memoId = mapping?.remoteId ?? memo.id;
        const current = await getLocalMemo(scope, memoId);
        const payload: MemoUpdateSyncPayload = { ...input, memoId };
        if (mapping && current?.revision === 0 && input.expectedRevision === 0) {
          payload.expectedRevision = current.revision;
          payload.expectedContentHash = current.contentHash;
        }
        if (options?.guardLocalSnapshot) {
          const queued = await localDb.syncQueue.get(getMemoUpdateQueueId(memoId));
          const expected = mapping && input.expectedRevision === 0
            ? { ...memo, revision: payload.expectedRevision, contentHash: payload.expectedContentHash }
            : memo;
          assertLocalMemoSnapshot(current, expected, queued?.status === "conflict");
        }
        const nextMemo = mapping && !current
          ? { ...memo, id: memoId, isDeleted: true }
          : await putLocalMemoUpdate(scope, current?.isDeleted || mapping ? current ?? memo : memo, payload);
        await putMemoUpdateQueueItem(payload, scope);
        return nextMemo;
      })
    );
    notifySyncQueueDeferred();
    return { memo: updated, queued: true };
  },

  async adoptCloudMemo(memoId) {
    const memo = await discardWebMemoConflict(scope, memoId);
    return { memo };
  },

  async deleteMemo(memoId, permanent = false) {
    await localDb.transaction("rw", [localDb.memos, localDb.idMappings, localDb.syncQueue], async () => {
      const mapping = memoId.startsWith("local_") ? await localDb.idMappings.get([scope, memoId]) : undefined;
      const id = mapping?.remoteId ?? memoId;
      await deleteLocalMemo(scope, id, permanent);
      await queueMemoDelete(scope, { memoId: id, permanent });
    });
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
    return { ok: true as const };
  },

  async restoreMemo(memoId) {
    const memo = await localDb.transaction("rw", [localDb.memos, localDb.notebooks, localDb.idMappings, localDb.syncQueue], async () => {
      const mapping = memoId.startsWith("local_") ? await localDb.idMappings.get([scope, memoId]) : undefined;
      const id = mapping?.remoteId ?? memoId;
      await restoreLocalMemo(scope, id);
      await queueMemoRestore(scope, { memoId: id });
      return getLocalMemo(scope, id);
    });
    if (!memo) throw new Error("Memo is not available in the local mirror");
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
    return { memo, queued: true };
  },

  async listMemoRevisions(memoId) {
    const local = await listLocalMemoRevisions(scope, memoId);
    if (local.revisions.length > 0 || isOffline()) {
      if (!isOffline()) void api.listMemoRevisions(memoId).then((remote) => putLocalMemoRevisions(scope, remote.revisions)).catch(() => {});
      return local;
    }
    const remote = await api.listMemoRevisions(memoId);
    await putLocalMemoRevisions(scope, remote.revisions);
    return remote;
  },
  async restoreMemoRevision(memoId, revisionId) {
    const [memo, revision] = await Promise.all([getLocalMemo(scope, memoId), getLocalMemoRevision(scope, memoId, revisionId)]);
    if (!memo || !revision) {
      if (isOffline()) throw new Error("Revision is not available offline");
      return api.restoreMemoRevision(memoId, revisionId);
    }
    const contentJson = markdownToDoc(revision.contentMarkdown);
    const updated = await putLocalMemoUpdate(scope, memo, {
      title: revision.title ?? "",
      contentJson,
      contentMarkdown: revision.contentMarkdown,
      tags: revision.tags,
    });
    await queueMemoUpdate({
      memoId,
      expectedRevision: memo.revision,
      expectedContentHash: memo.contentHash,
      editSessionId: `offline-revision:${revisionId}`,
      title: revision.title ?? "",
      contentJson,
      contentMarkdown: revision.contentMarkdown,
      tags: revision.tags,
    }, scope);
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
    return { memo: updated };
  },

  sync: () => syncLocalMirror(scope),
  });
};

export const createRepository = (scope: string): EdgeEverRepository => {
  if (typeof window !== "undefined" && window.edgeeverDesktop?.isAvailable) {
    return withRepositoryMutationEvents(createDesktopRepository(), scope);
  }
  return withRepositoryMutationEvents(createWebRepository(scope), scope);
};
