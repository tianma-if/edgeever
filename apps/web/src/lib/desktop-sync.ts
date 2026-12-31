import { acknowledgeTableDraft, materializeTableChanges, queuedTableMutation } from "@/lib/table-sync";
import {
  getMemoSyncBaseConflictDetails,
  getSyncRetryAt,
  hasSyncStateReset,
  isDesktopLocalRevisionId,
  isMemoSyncBaseCurrent,
  memoUpdatePayloadMatchesRemote,
  resolveSameDeviceMemoSyncRecovery,
  type DesktopOutboxItem,
  type DesktopRpcParams,
  type DesktopRpcResponses,
  type MemoDetail,
  type SameDeviceMemoSyncRecovery,
  type SyncBootstrapResponse,
  type SyncChangesResponse,
  type TiptapDoc,
} from "@edgeever/shared";
import { api, ApiRequestError } from "@/lib/api";
import { notebookDeleteIdsFromPayload } from "@/lib/notebook-delete";
import { notebookUpdateFromPayload } from "@/lib/notebook-update";
import { notifyMemoIdRemapped, notifyMemoSyncAcknowledged, notifyNotebookIdRemapped, notifySyncQueueChanged } from "@/lib/sync-events";
import {
  normalizeDesktopMemoPayload,
  patchCreatedMemoResources,
  remapStagedResourceMemoIds,
  removeSyncedStagedResources,
  rewriteStagedResource,
  stagedIdsReferencedByLocalMemos,
  stagedIdsReferencedByRenderer,
  syncStagedResources,
  type StagedResourceRewrite,
} from "@/lib/desktop-sync-staged";
import {
  NON_RETRYABLE_SYNC_ERROR_CODES,
  createDesktopSyncIssueDetails,
  createDesktopSyncSummary,
  isDesktopGlobalSyncIssueAutoRetryable,
  toDesktopGlobalSyncIssue,
  type DesktopGlobalSyncIssue,
  type DesktopSyncPhase,
} from "@/lib/desktop-sync-issues";

export {
  STAGED_UPLOAD_PROGRESS_EVENT,
  getLatestStagedUploadProgress,
  isStagedResourceReferenced,
  normalizeDesktopMemoPayload,
  rewriteStagedResource,
  stagedIdsReferencedByUnsavedContent,
  type StagedUploadProgress,
} from "@/lib/desktop-sync-staged";

export {
  NON_RETRYABLE_SYNC_ERROR_CODES,
  createDesktopSyncDiagnosticText,
  createDesktopSyncIssueDetails,
  createDesktopSyncSummary,
  discardDesktopConflicts,
  discardDesktopMemoConflict,
  discardDesktopSyncIssue,
  isDesktopGlobalSyncIssueAutoRetryable,
  recoverDesktopMemoUpdate,
  retryDesktopSyncIssue,
  type DesktopGlobalSyncIssue,
  type DesktopSyncPhase,
} from "@/lib/desktop-sync-issues";

let lastGlobalSyncIssue: DesktopGlobalSyncIssue | null = null;

const request = async <M extends keyof DesktopRpcResponses>(method: M, params: DesktopRpcParams[M]) => {
  const bridge = window.edgeeverDesktop;
  if (!bridge?.isAvailable) throw new Error("EdgeEver desktop bridge is unavailable");
  return bridge.sidecarRequest<DesktopRpcResponses[M]>(method, params);
};

const applyRemoteNotebook = async (notebook: DesktopRpcResponses["notebook.list"]["notebooks"][number]) => {
  await request("sync.apply", {
    changes: [{ entityType: "notebook", operation: "upsert", entityId: notebook.id, notebook, memo: null }],
  });
};

export const resolveDesktopMemoSyncBase = (
  current: { revision: number; contentHash: string },
  expected: { expectedRevision: number; expectedContentHash: string },
) => {
  // Older desktop clients advanced the cached cloud revision for every local
  // autosave. A base ahead of the actual server is therefore a local counter,
  // not evidence of a concurrent remote edit. Rebase that impossible state so
  // existing drafts recover automatically. Bases behind the server are inspected
  // by resolveDesktopStaleMemoUpdate before becoming a user-facing conflict.
  if (expected.expectedRevision > current.revision) {
    return {
      expectedRevision: current.revision,
      expectedContentHash: current.contentHash,
    };
  }
  return expected;
};

type DesktopLocalRevisionWitness = {
  id: string;
  revision: number;
  contentHash: string;
  contentMarkdown: string;
  contentJson?: unknown;
};

export const desktopLocalRevisionWitnessesRemote = (
  revisions: ReadonlyArray<DesktopLocalRevisionWitness>,
  remote: { contentHash: string; contentMarkdown: string; contentJson?: unknown },
  expectedRevision: number,
) => revisions.some((revision) => {
  if (!isDesktopLocalRevisionId(revision.id) || revision.revision < expectedRevision) {
    return false;
  }
  if (revision.contentHash === remote.contentHash) {
    return true;
  }
  if (revision.contentMarkdown !== remote.contentMarkdown) {
    return false;
  }
  return revision.contentMarkdown !== ""
    || JSON.stringify(revision.contentJson ?? null) === JSON.stringify(remote.contentJson ?? null);
});

export const resolveDesktopStaleMemoUpdate = (input: {
  current: { revision: number; contentHash: string };
  expected: { expectedRevision: number; expectedContentHash: string };
  payload: {
    title?: unknown;
    tags?: unknown;
    contentMarkdown?: unknown;
    contentJson?: unknown;
  };
  remote: Pick<MemoDetail, "title" | "tags" | "contentMarkdown" | "contentHash" | "contentJson">;
  localRevisions: ReadonlyArray<DesktopLocalRevisionWitness>;
}): SameDeviceMemoSyncRecovery => resolveSameDeviceMemoSyncRecovery({
  current: input.current,
  expected: input.expected,
  payloadMatchesRemote: memoUpdatePayloadMatchesRemote(input.payload, input.remote),
  remoteProducedLocally: desktopLocalRevisionWitnessesRemote(
    input.localRevisions,
    input.remote,
    input.expected.expectedRevision,
  ),
});

const acknowledge = async (
  item: DesktopOutboxItem,
  remoteMemo?: DesktopRpcResponses["memo.get"]["memo"],
  remoteNotebook?: DesktopRpcResponses["notebook.list"]["notebooks"][number],
  remoteTemplate?: DesktopRpcResponses["template.list"]["templates"][number],
) => {
  if (remoteNotebook) await applyRemoteNotebook(remoteNotebook);
  return request("sync.outbox.ack", { id: item.id, version: item.version, remoteMemo, remoteNotebook, remoteTemplate });
};

type DesktopTableAttempt = {
  version: number;
  draft: Parameters<typeof queuedTableMutation>[0] & { contentJson: TiptapDoc };
};

const syncMemoDeleteChunk = async (memoIds: string[], permanent: boolean) => {
  try {
    await api.deleteMemos({ memoIds, permanent });
  } catch (error) {
    if (!(error instanceof ApiRequestError) || error.status !== 400 || error.code !== "missing_memos") throw error;

    // A previous attempt or another delete may already have completed some
    // of these IDs. The server rejects the entire chunk if any are missing.
    const remaining: string[] = [];
    const lookupConcurrency = 8;
    for (let offset = 0; offset < memoIds.length; offset += lookupConcurrency) {
      const ids = memoIds.slice(offset, offset + lookupConcurrency);
      const eligibleIds = await Promise.all(ids.map(async (memoId) => {
        try {
          const { memo } = await api.getMemo(memoId, { includeDeleted: permanent });
          if (permanent && !memo.isDeleted) throw error;
          return memoId;
        } catch (lookupError) {
          if (lookupError instanceof ApiRequestError && lookupError.status === 404 && lookupError.code === "not_found") return null;
          throw lookupError;
        }
      }));
      remaining.push(...eligibleIds.filter((memoId): memoId is string => memoId !== null));
    }
    if (remaining.length > 0) await api.deleteMemos({ memoIds: remaining, permanent });
  }
};

const syncOutboxItem = async (item: DesktopOutboxItem, stagedRewrites: StagedResourceRewrite[]) => {
  const rewrittenPayload = stagedRewrites.length > 0
    ? rewriteStagedResource(item.payload, stagedRewrites.filter((rewrite) => rewrite.memoId === String(item.payload.memoId ?? item.entityId))) as Record<string, unknown>
    : item.payload;
  const payload = item.kind === "memo.create" || item.kind === "memo.update"
    ? normalizeDesktopMemoPayload(rewrittenPayload)
    : rewrittenPayload;
  if (item.kind === "memo.create") {
    const data = await api.createMemo({
      notebookId: String(payload.notebookId),
      title: String(payload.title ?? ""),
      contentJson: payload.contentJson as TiptapDoc | undefined,
      contentMarkdown: typeof payload.contentMarkdown === "string" ? payload.contentMarkdown : undefined,
      tags: Array.isArray(payload.tags) ? payload.tags.filter((tag): tag is string => typeof tag === "string") : [],
      createdAt: typeof payload.createdAt === "string" ? payload.createdAt : undefined,
      updatedAt: typeof payload.updatedAt === "string" ? payload.updatedAt : undefined,
    });
    await acknowledge(item, data.memo);
    return data.memo;
  }

  if (item.kind === "memo.update") {
    const memoId = String(payload.memoId ?? item.entityId);
    const editSessionResponse = await api.createMemoEditSession(memoId);
    const editSession = editSessionResponse.editSession;
    const queuedBase = {
      expectedRevision: Number(payload.expectedRevision),
      expectedContentHash: String(payload.expectedContentHash ?? ""),
    };
    const currentBase = { revision: editSession.baseRevision, contentHash: editSession.baseContentHash };
    const expectedBase = resolveDesktopMemoSyncBase(currentBase, queuedBase);
    if (editSession.sharedTable) {
      const attempt = payload.tableAttempt as DesktopTableAttempt | undefined;
      const draft = attempt?.draft ?? {
        ...expectedBase,
        tableBase: payload.tableBase,
        title: String(payload.title ?? ""),
        contentJson: payload.contentJson as TiptapDoc,
        contentMarkdown: typeof payload.contentMarkdown === "string" ? payload.contentMarkdown : undefined,
        tags: Array.isArray(payload.tags) ? payload.tags.filter((tag): tag is string => typeof tag === "string") : [],
      };
      const mutation = await queuedTableMutation(draft, editSession.id);
      if (mutation) {
        const { memo } = await request("memo.get", { memoId, includeDeleted: true });
        if (!attempt) {
          const result = await request("sync.outbox.rememberTable", { id: item.id, version: item.version, draft });
          if (!result.remembered) return undefined;
        }
        try {
          const { receipt } = await api.updateTableRecords(memoId, mutation);
          const acknowledged = acknowledgeTableDraft(memo, draft, receipt);
          await acknowledge(attempt ? { ...item, version: attempt.version } : item, acknowledged);
          return acknowledged;
        } catch (error) {
          if (!(error instanceof ApiRequestError) || error.code !== "revision_conflict" || isMemoSyncBaseCurrent(currentBase, expectedBase)) throw error;
        }
      }
    }
    let syncBase = expectedBase;
    if (!isMemoSyncBaseCurrent(currentBase, expectedBase)) {
      const remote = await api.getMemo(memoId, { includeDeleted: true });
      let localRevisions: DesktopLocalRevisionWitness[] = [];
      try {
        localRevisions = (await request("memo.revisions", { memoId, limit: 200 })).revisions;
      } catch {
        // A lost acknowledgement of the exact payload can still be acked
        // without local history. Missing snapshots keep a genuine remote edit
        // as a conflict.
      }
      const recovery = resolveDesktopStaleMemoUpdate({
        current: currentBase,
        expected: expectedBase,
        payload,
        remote: remote.memo,
        localRevisions,
      });
      if (recovery === "ack") {
        const result = await acknowledge(item, remote.memo);
        return result.memo ?? remote.memo;
      }
      if (recovery !== "rebase") {
        throw new ApiRequestError(
          "Note changed before the offline draft could sync.",
          409,
          "revision_conflict",
          getMemoSyncBaseConflictDetails(currentBase, expectedBase),
        );
      }
      syncBase = {
        expectedRevision: currentBase.revision,
        expectedContentHash: currentBase.contentHash,
      };
    }
    const data = await api.updateMemo(memoId, {
      expectedRevision: syncBase.expectedRevision,
      expectedContentHash: syncBase.expectedContentHash,
      editSessionId: editSession.id,
      title: String(payload.title ?? ""),
      contentJson: payload.contentJson as TiptapDoc,
      contentMarkdown: typeof payload.contentMarkdown === "string" ? payload.contentMarkdown : undefined,
      tags: Array.isArray(payload.tags) ? payload.tags.filter((tag): tag is string => typeof tag === "string") : [],
    });
    const result = await acknowledge(item, data.memo);
    return result.memo ?? data.memo;
  }

  if (item.kind === "memo.delete") {
    await api.deleteMemo(String(payload.memoId ?? item.entityId), { permanent: Boolean(payload.permanent) });
    await acknowledge(item);
    return null;
  }

  if (item.kind === "memo.deleteBatch") {
    const ids = Array.isArray(payload.memoIds) ? payload.memoIds : [];
    const memoIds = [...new Set(ids.flatMap((id) => typeof id === "string" ? [id.trim()] : []))];
    if (memoIds.length === 0 || memoIds.includes("")) {
      throw new ApiRequestError("Invalid note IDs for batch deletion.", 400, "invalid_input");
    }
    const permanent = Boolean(payload.permanent);
    // The API accepts up to 100 IDs. Permanent deletes on older D1 servers
    // also bind the workspace ID in the same SQL statement.
    const chunkSize = permanent ? 99 : 100;
    for (let offset = 0; offset < memoIds.length; offset += chunkSize) {
      await syncMemoDeleteChunk(memoIds.slice(offset, offset + chunkSize), permanent);
    }
    await acknowledge(item);
    return null;
  }

  if (item.kind === "memo.emptyTrash") {
    await api.emptyTrash();
    await acknowledge(item);
    return null;
  }

  if (item.kind === "memo.pinBatch") {
    const memoIds = Array.isArray(payload.memoIds) ? payload.memoIds.filter((memoId): memoId is string => typeof memoId === "string") : [];
    await Promise.all(memoIds.map((memoId) => api.updateMemo(memoId, { isPinned: Boolean(payload.isPinned) })));
    await acknowledge(item);
    return null;
  }

  if (item.kind === "memo.merge") {
    const data = await api.mergeMemos({
      memoIds: Array.isArray(payload.memoIds) ? payload.memoIds.filter((memoId): memoId is string => typeof memoId === "string") : [],
      notebookId: typeof payload.notebookId === "string" ? payload.notebookId : undefined,
      title: typeof payload.title === "string" ? payload.title : undefined,
    });
    await acknowledge(item, data.memo);
    return data.memo;
  }

  if (item.kind === "notebook.create") {
    const data = await api.createNotebook({ name: String(payload.name ?? ""), parentId: typeof payload.parentId === "string" ? payload.parentId : null });
    await acknowledge(item, undefined, data.notebook);
    return data.notebook;
  }

  if (item.kind === "notebook.update") {
    const data = await api.updateNotebook(String(payload.notebookId ?? item.entityId), notebookUpdateFromPayload(payload));
    await acknowledge(item, undefined, data.notebook);
    return null;
  }

  if (item.kind === "notebook.delete") {
    for (const notebookId of notebookDeleteIdsFromPayload(payload, String(payload.notebookId ?? item.entityId))) {
      await api.deleteNotebook(notebookId);
    }
    await acknowledge(item);
    return null;
  }

  if (item.kind === "notebook.trash") {
    await api.trashNotebook(String(payload.notebookId ?? item.entityId));
    await acknowledge(item);
    return null;
  }

  if (item.kind === "notebook.restore") {
    const data = await api.restoreNotebook(String(payload.notebookId ?? item.entityId));
    await acknowledge(item, undefined, data.notebook);
    return null;
  }

  if (item.kind === "template.create") {
    const data = await api.createTemplate({
      name: String(payload.name ?? ""),
      description: typeof payload.description === "string" ? payload.description : null,
      title: typeof payload.title === "string" ? payload.title : null,
      contentMarkdown: typeof payload.contentMarkdown === "string" ? payload.contentMarkdown : "",
      tags: Array.isArray(payload.tags) ? payload.tags.filter((tag): tag is string => typeof tag === "string") : [],
    });
    await acknowledge(item, undefined, undefined, data.template);
    return null;
  }

  if (item.kind === "template.update") {
    const data = await api.updateTemplate(String(payload.templateId ?? item.entityId), {
      name: typeof payload.name === "string" ? payload.name : undefined,
      description: typeof payload.description === "string" ? payload.description : null,
      title: typeof payload.title === "string" ? payload.title : null,
      contentMarkdown: typeof payload.contentMarkdown === "string" ? payload.contentMarkdown : undefined,
      tags: Array.isArray(payload.tags) ? payload.tags.filter((tag): tag is string => typeof tag === "string") : [],
    });
    await acknowledge(item, undefined, undefined, data.template);
    return null;
  }

  if (item.kind === "template.delete") {
    await api.deleteTemplate(String(payload.templateId ?? item.entityId));
    await acknowledge(item);
    return null;
  }

  if (item.kind === "tag.rename") {
    await api.renameTag(String(payload.tag ?? item.entityId), String(payload.name ?? ""));
    await acknowledge(item);
    return null;
  }

  if (item.kind === "tag.delete") {
    await api.deleteTag(String(payload.tag ?? item.entityId));
    await acknowledge(item);
    return null;
  }

  if (item.kind === "memo.move") {
    await api.moveMemos({
      memoIds: Array.isArray(payload.memoIds) ? payload.memoIds.filter((memoId): memoId is string => typeof memoId === "string") : [],
      notebookId: String(payload.notebookId ?? ""),
    });
    await acknowledge(item);
    return null;
  }

  if (item.kind === "memo.restore") {
    await api.restoreMemo(String(payload.memoId ?? item.entityId));
    await acknowledge(item);
    return null;
  }

  throw new Error(`Unsupported desktop sync operation: ${item.kind}`);
};

const syncOutbox = async (stagedRewrites: StagedResourceRewrite[], onlyKinds?: Set<string>) => {
  let synced = 0;
  let failed = 0;
  let conflicted = 0;
  const response = await request("sync.outbox.list", { limit: 100 });
  const memoIdMappings = new Map<string, string>();
  const syncedMemos = new Map<string, DesktopRpcResponses["memo.get"]["memo"]>();
  let currentItems = response.items;
  let allOutboxItems: DesktopOutboxItem[] | null = null;
  let attemptedReconcileInOutbox = false;
  for (const candidate of response.items) {
    // Earlier creates may have remapped this item and advanced its version.
    const item = currentItems.find((current) => current.id === candidate.id);
    if (!item) continue;
    if (onlyKinds && !onlyKinds.has(item.kind)) continue;
    // A local dependency has no cloud id yet. Leave the action pending until
    // its create succeeds rather than making a permanent not-found error.
    if ([item.payload.notebookId, item.payload.parentId].some((id) => typeof id === "string" && id.startsWith("nb_local_"))) continue;
    if (item.kind === "notebook.trash"
      && notebookDeleteIdsFromPayload(item.payload, item.entityId).some((id) => id.startsWith("nb_local_"))) continue;
    // These actions target the IDs in the payload. A merge's entityId in
    // particular is its new result, not a source dependency.
    const memoDependencies = item.kind === "memo.merge" || item.kind === "memo.deleteBatch"
      ? (Array.isArray(item.payload.memoIds) ? item.payload.memoIds : [])
      : item.kind === "memo.create" ? [] : [item.entityId, item.payload.memoId];
    const localMemoDependencies = memoDependencies.filter(
      (id): id is string => typeof id === "string" && id.startsWith("memo_local_"),
    );
    if (localMemoDependencies.length > 0) {
      if (!onlyKinds && item.kind === "memo.update") {
        if (!allOutboxItems) {
          allOutboxItems = (await request("sync.outbox.list", { limit: 200, includeConflicts: true })).items;
        }
        const hasPendingOrExistingCreator = (localId: string) => allOutboxItems!.some((entry) => (
          (entry.kind === "memo.create" || entry.kind === "memo.merge")
          && entry.entityId === localId
        ));
        if (localMemoDependencies.some((localId) => !hasPendingOrExistingCreator(localId))) {
          if (!attemptedReconcileInOutbox) {
            attemptedReconcileInOutbox = true;
            await request("sync.outbox.reconcileOrphans", {}).catch(() => null);
            allOutboxItems = (await request("sync.outbox.list", { limit: 200, includeConflicts: true })).items;
            currentItems = (await request("sync.outbox.list", { limit: 100 })).items;
            const refreshedItem = currentItems.find((current) => current.id === item.id);
            if (!refreshedItem || refreshedItem.status !== "pending") {
              if (refreshedItem?.status === "error") {
                failed += 1;
                notifySyncQueueChanged();
              }
              continue;
            }
          }
          if (localMemoDependencies.some((localId) => !hasPendingOrExistingCreator(localId))) {
            await request("sync.outbox.fail", {
              id: item.id,
              version: item.version,
              error: "Missing note creation task",
              errorCode: "memo_not_found",
              conflict: false,
              retryable: false,
              nextAttemptAt: null,
            });
            failed += 1;
            notifySyncQueueChanged();
          }
        }
      }
      continue;
    }
    try {
      const result = await syncOutboxItem(item, stagedRewrites);
      if (result === undefined) continue;
      if ((item.kind === "memo.create" || item.kind === "memo.merge") && result && typeof result === "object" && "id" in result && typeof result.id === "string") {
        memoIdMappings.set(item.entityId, result.id);
        // Remap the live editor and advance its cloud base as soon as the
        // create or merge is acknowledged. Waiting for the workspace-wide sync to end
        // leaves a window where the next autosave still sends revision 0.
        notifyMemoIdRemapped(new Map([[item.entityId, result.id]]));
      }
      if (item.kind === "notebook.create" && result && typeof result === "object" && "id" in result && typeof result.id === "string") {
        notifyNotebookIdRemapped(item.entityId, result.id);
      }
      if (result && typeof result === "object" && "id" in result && typeof result.id === "string" && "contentJson" in result) {
        const syncedMemo = result as DesktopRpcResponses["memo.get"]["memo"];
        syncedMemos.set(result.id, syncedMemo);
        notifyMemoSyncAcknowledged(syncedMemo);
      }
      synced += 1;
      if (["notebook.create", "memo.create", "memo.merge"].includes(item.kind)) {
        currentItems = (await request("sync.outbox.list", { limit: 100 })).items;
      }
    } catch (error) {
      const disposition = classifyDesktopSyncFailure(item, error);
      const retryAfterSeconds = error instanceof ApiRequestError ? error.retryAfterSeconds : undefined;
      await request("sync.outbox.fail", {
        id: item.id,
        version: item.version,
        error: error instanceof Error ? error.message : String(error),
        errorCode: disposition.errorCode,
        conflict: disposition.conflict,
        retryable: disposition.retryable,
        nextAttemptAt: disposition.retryable ? getSyncRetryAt(item.attemptCount + 1, Date.now(), retryAfterSeconds) : null,
      });
      if (disposition.conflict) conflicted += 1;
      else failed += 1;
    }
  }
  return { attempted: synced + failed + conflicted, synced, failed, conflicted, memoIdMappings, syncedMemos };
};

const applyBootstrap = async (page: SyncBootstrapResponse) => {
  const changes = [
    ...orderBootstrapNotebooks(page.notebooks).map((notebook) => ({ entityType: "notebook" as const, operation: "upsert" as const, entityId: notebook.id, notebook, memo: null })),
    ...page.memos.map((memo) => ({ entityType: "memo" as const, operation: "upsert" as const, entityId: memo.id, memo, notebook: null })),
  ];
  if (changes.length > 0) await request("sync.apply", { changes });
};

export const hasDesktopSyncStateReset = (
  local: { cursor: number; syncIdentity: string },
  remote: Pick<SyncChangesResponse, "serverCursor" | "syncIdentity">,
) => hasSyncStateReset(local, remote);

export const classifyDesktopSyncFailure = (item: Pick<DesktopOutboxItem, "kind">, error: unknown) => {
  const conflict = error instanceof ApiRequestError
    && (error.code === "revision_conflict" || error.code === "content_conflict" || error.code === "edit_session_conflict");
  if (conflict) {
    return { conflict: true, retryable: false, errorCode: error.code ?? "sync_conflict" };
  }
  if (error instanceof ApiRequestError) {
    const missingMemo = item.kind === "memo.update" && error.status === 404;
    const errorCode = missingMemo ? "memo_not_found" : error.code ?? `http_${error.status}`;
    const hardQuotaOrAuthStop = NON_RETRYABLE_SYNC_ERROR_CODES.has(errorCode);
    return {
      conflict: false,
      retryable: !missingMemo && !hardQuotaOrAuthStop && (error.status === 408 || error.status === 429 || error.status >= 500),
      errorCode,
    };
  }
  return {
    conflict: false,
    retryable: error instanceof TypeError,
    errorCode: error instanceof TypeError ? "network_error" : "unexpected_sync_error",
  };
};

export const shouldPullDesktopChanges = (
  status: Pick<DesktopRpcResponses["sync.status"], "pending" | "syncing">,
  online: boolean,
) => online && status.pending === 0 && status.syncing === 0;

export const shouldAttemptDesktopRecoveryPull = (
  phase: DesktopSyncPhase,
  status: Pick<DesktopRpcResponses["sync.status"], "pending" | "syncing">,
  online: boolean,
) => phase !== "pull_remote_changes"
  && phase !== "finalize_resource_remap"
  && shouldPullDesktopChanges(status, online);

export const orderBootstrapNotebooks = <T extends { id: string; parentId?: string | null }>(notebooks: T[]) => {
  const remaining = new Map(notebooks.map((notebook) => [notebook.id, notebook]));
  const ordered: T[] = [];

  while (remaining.size > 0) {
    let added = 0;
    for (const [id, notebook] of remaining) {
      if (notebook.parentId && remaining.has(notebook.parentId)) continue;
      ordered.push(notebook);
      remaining.delete(id);
      added += 1;
    }
    if (added === 0) {
      ordered.push(...remaining.values());
      break;
    }
  }

  return ordered;
};

export const orderDesktopSyncChanges = <T extends {
  entityType: string;
  entityId: string;
  operation: string;
  notebook?: { id: string; parentId?: string | null } | null;
}>(changes: T[]) => {
  const notebookUpserts: T[] = [];
  const notebookDeletes: T[] = [];
  const rest: T[] = [];
  for (const change of changes) {
    if (change.entityType !== "notebook") rest.push(change);
    else if (change.operation === "delete") notebookDeletes.push(change);
    else notebookUpserts.push(change);
  }
  const byId = new Map(notebookUpserts.map((change) => [change.entityId, change]));
  const orderedUpserts = orderBootstrapNotebooks(
    notebookUpserts.map((change) => change.notebook ?? { id: change.entityId, parentId: null }),
  ).flatMap((notebook) => {
    const change = byId.get(notebook.id);
    return change ? [change] : [];
  });
  const orderedIds = new Set(orderedUpserts.map((change) => change.entityId));
  const leftoverUpserts = notebookUpserts.filter((change) => !orderedIds.has(change.entityId));
  return [...orderedUpserts, ...leftoverUpserts, ...notebookDeletes, ...rest];
};

const bootstrapDesktopMirror = async (reset: boolean) => {
  await request("sync.bootstrap.prepare", reset ? { reset: true } : {});
  let afterId: string | null = null;
  let firstPage = true;
  let snapshotCursor = 0;
  let syncIdentity = "";
  let compactBootstrap = false;
  do {
    let page;
    try {
      page = await api.syncBootstrap(
        compactBootstrap
          ? { afterId, limit: 200, tableRecords: true }
          : { afterId, limit: 200 },
      );
    } catch (error) {
      if (!compactBootstrap && error instanceof ApiRequestError && error.code === "table_upgrade_required") {
        compactBootstrap = true;
        page = await api.syncBootstrap({ afterId, limit: 200, tableRecords: true });
      } else {
        throw error;
      }
    }
    if (firstPage) {
      snapshotCursor = page.snapshotCursor;
      syncIdentity = page.syncIdentity ?? "";
      firstPage = false;
    }
    await applyBootstrap(page);
    afterId = page.nextAfterId;
  } while (afterId);
  await request("sync.cursor.set", { cursor: snapshotCursor, syncIdentity });
};

const pullRemoteChanges = async () => {
  const status = await request("sync.status", {});
  if (!status.syncIdentity) {
    await bootstrapDesktopMirror(false);
    return;
  }

  let cursor = status.cursor;
  let response: SyncChangesResponse = await api.syncChanges({ cursor, limit: 200, tableRecords: true });
  if (hasDesktopSyncStateReset({ cursor: status.cursor, syncIdentity: status.syncIdentity }, response)) {
    await bootstrapDesktopMirror(true);
    return;
  }
  while (response.changes.length > 0) {
    const changes = await materializeTableChanges(response.changes, async (memoId) => {
      try { return (await request("memo.get", { memoId, includeDeleted: true })).memo; } catch { return null; }
    });
    await request("sync.apply", { changes: orderDesktopSyncChanges(changes) });
    cursor = response.cursor;
    if (!response.hasMore) break;
    response = await api.syncChanges({ cursor, limit: 200, tableRecords: true });
    if (hasDesktopSyncStateReset({ cursor, syncIdentity: status.syncIdentity }, response)) {
      await bootstrapDesktopMirror(true);
      return;
    }
  }
  await request("sync.cursor.set", { cursor: response.cursor ?? cursor, syncIdentity: response.syncIdentity ?? status.syncIdentity });
};

export type DesktopSyncResult = {
  attempted: number;
  synced: number;
  failed: number;
  conflicted: number;
  paused?: boolean;
  memoIdMappings: Map<string, string>;
  syncedMemos: Map<string, DesktopRpcResponses["memo.get"]["memo"]>;
};

export const mergeMemoIdMappings = (
  target: Map<string, string>,
  source: ReadonlyMap<string, string>,
) => {
  for (const [temporaryId, remoteId] of source) target.set(temporaryId, remoteId);
  return target;
};

export const mergeSyncedMemos = <T>(target: Map<string, T>, source: ReadonlyMap<string, T>) => {
  for (const [memoId, memo] of source) target.set(memoId, memo);
  return target;
};

let activeSync: Promise<DesktopSyncResult> | null = null;
let pausedImports = 0;

// Importers create a local memo before its attachment can be staged. Keep that
// short sequence together so cloud acknowledgement cannot remap the memo ID
// between create and update (or leave an empty cloud memo on failure).
export const pauseDesktopSyncForImport = async () => {
  pausedImports += 1;
  try {
    if (activeSync) await activeSync;
  } catch (error) {
    pausedImports -= 1;
    throw error;
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    pausedImports -= 1;
    if (pausedImports === 0) notifySyncQueueChanged();
  };
};

export const syncDesktopData = () => {
  if (activeSync) return activeSync;
  if (pausedImports > 0) {
    return Promise.resolve({ attempted: 0, synced: 0, failed: 0, conflicted: 0, paused: true, memoIdMappings: new Map(), syncedMemos: new Map() });
  }
  activeSync = (async () => {
    const memoIdMappings = new Map<string, string>();
    const syncedMemos = new Map<string, DesktopRpcResponses["memo.get"]["memo"]>();
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return { attempted: 0, synced: 0, failed: 0, conflicted: 0, memoIdMappings, syncedMemos };
    }
    let phase: DesktopSyncPhase = "sync_creates";
    try {
      const reconciled = await request("sync.outbox.reconcileOrphans", {}).catch(() => null);
      if (reconciled && typeof reconciled === "object" && "failed" in reconciled && Number(reconciled.failed) > 0) {
        notifySyncQueueChanged();
      }
      const creates = await syncOutbox([], new Set(["notebook.create", "memo.create"]));
      mergeMemoIdMappings(memoIdMappings, creates.memoIdMappings);
      mergeSyncedMemos(syncedMemos, creates.syncedMemos);
      phase = "remap_created_resources";
      await remapStagedResourceMemoIds(creates.memoIdMappings);
      phase = "sync_staged_resources";
      const stagedResources = await syncStagedResources(creates.memoIdMappings);
      phase = "sync_outbox";
      const outbox = await syncOutbox(stagedResources.rewrites);
      mergeMemoIdMappings(memoIdMappings, outbox.memoIdMappings);
      mergeSyncedMemos(syncedMemos, outbox.syncedMemos);
      if (stagedResources.failed === 0 && outbox.failed === 0 && outbox.conflicted === 0 && creates.conflicted === 0) {
        const stillReferenced = await stagedIdsReferencedByLocalMemos(stagedResources.cleanupRewrites);
        if (stillReferenced.size > 0) {
          try {
            await patchCreatedMemoResources(stagedResources.cleanupRewrites.filter((rewrite) => {
              const stagedId = rewrite.placeholder.slice("edgeever-staged://".length);
              return stillReferenced.has(stagedId);
            }));
          } catch {
            // Keep the staged files so a later save can finish rewriting the note.
          }
        }
        const remainingReferenced = stillReferenced.size > 0
          ? await stagedIdsReferencedByLocalMemos(stagedResources.cleanupRewrites)
          : stillReferenced;
        const rendererReferenced = await stagedIdsReferencedByRenderer(stagedResources.cleanupRewrites);
        await removeSyncedStagedResources(stagedResources.stagedIds.filter((stagedId) => (
          !remainingReferenced.has(stagedId) && !rendererReferenced.has(stagedId)
        )));
      }
      phase = "read_status";
      const remaining = await request("sync.status", {});
      // A durable failed or conflicted outbox item must not freeze unrelated
      // remote changes. The payload remains recoverable while pulls continue.
      if (shouldPullDesktopChanges(remaining, typeof navigator === "undefined" || navigator.onLine)) {
        phase = "pull_remote_changes";
        await pullRemoteChanges();
      }
      // Catch resources staged while the network sync itself was running.
      phase = "finalize_resource_remap";
      await remapStagedResourceMemoIds(memoIdMappings);
      lastGlobalSyncIssue = null;
      return {
        attempted: creates.attempted + outbox.attempted + stagedResources.attempted,
        synced: creates.synced + outbox.synced + stagedResources.synced,
        failed: creates.failed + outbox.failed + stagedResources.failed,
        conflicted: creates.conflicted + outbox.conflicted,
        memoIdMappings,
        syncedMemos,
      };
    } catch (error) {
      lastGlobalSyncIssue = toDesktopGlobalSyncIssue(phase, error);
      console.error("[desktop-sync] Sync failed", error);
      // Resource preparation and other peripheral desktop phases must not
      // freeze cloud downloads. Pull only after the sidecar proves there is no
      // local upload in progress; pending drafts continue to block the pull.
      try {
        const online = typeof navigator === "undefined" || navigator.onLine;
        const remaining = await request("sync.status", {});
        if (shouldAttemptDesktopRecoveryPull(phase, remaining, online)) {
          await pullRemoteChanges();
        }
      } catch (pullError) {
        if (phase !== "pull_remote_changes") {
          console.error("[desktop-sync] Recovery pull failed", pullError);
        }
      }
      // A create may already have been acknowledged before a later upload or
      // pull failed. Preserve its id mapping so the UI cannot keep editing an
      // obsolete temporary id merely because the overall sync was partial.
      return { attempted: 0, synced: 0, failed: 1, conflicted: 0, memoIdMappings, syncedMemos };
    }
  })().finally(() => { activeSync = null; });
  return activeSync;
};

export const getDesktopSyncSummary = async () => createDesktopSyncSummary(
  await request("sync.status", {}),
  lastGlobalSyncIssue,
);

export const isDesktopSyncAutoRetryBlocked = () =>
  Boolean(lastGlobalSyncIssue && !isDesktopGlobalSyncIssueAutoRetryable(lastGlobalSyncIssue));

export const getDesktopSyncIssues = async () => {
  const response = await request("sync.outbox.list", { limit: 200, includeConflicts: true });
  return createDesktopSyncIssueDetails(response.items, lastGlobalSyncIssue);
};
