import { acknowledgeTableDraft, queuedTableMutation, tableSyncBase } from "@/lib/table-sync";
import {
  createEmptySyncQueueSummary,
  createEmptySyncRunResult,
  getMemoSyncBaseConflictDetails,
  getSyncRetryAt,
  isMemoSyncBaseCurrent,
  isRetryableSyncStatus,
  isSyncQueueItemAutoRetryable,
  summarizeSyncQueue,
  type MemoDetail,
  type MemoTemplate,
  type Notebook,
  type Resource,
  type SyncQueueSummary,
  type SyncRunResult,
  type TiptapDoc,
} from "@edgeever/shared";
import { liveQuery } from "dexie";
import { ApiRequestError, api } from "@/lib/api";
import {
  localDb,
  selectNewestLocalDraft,
  type MemoCreateSyncPayload,
  type MemoDeleteSyncPayload,
  type MemoRestoreSyncPayload,
  type LocalActionKind,
  type LocalActionPayload,
  type LocalDraft,
  type MemoUpdateSyncPayload,
  type SyncQueueItem,
} from "@/lib/local-db";
import { getMemoSaveConflictInfo, parseMemoSaveConflictDetails } from "@/lib/memo-save-conflict";
import { getCachedLocalResourceBytes, removeCachedLocalResourceBytes } from "@/lib/local-resource-cache";
import { isBrowserOffline } from "@/lib/network-status";
import { replaceLocalMemoId } from "@/lib/local-mirror";
import { parseTagsText } from "@/lib/utils";
import { createClientUuid } from "@/lib/client-id";
import { notebookDeleteIdsFromPayload } from "@/lib/notebook-delete";
import { notebookUpdateFromPayload } from "@/lib/notebook-update";
import { acknowledgeNotebookId, hasTemporaryNotebookDependency, notebookRemapTables, repairQueuedNotebookReferences } from "@/lib/notebook-id-remap";

export type { SyncQueueSummary, SyncRunResult } from "@edgeever/shared";
export type SyncQueueResult = MemoDetail | Notebook | MemoTemplate | Resource | null;
export type MemoUpdateAcknowledgement = "completed" | "rebased" | "stale";

export const emptySyncQueueSummary = createEmptySyncQueueSummary;
export const DELETED_MEMO_CONFLICT = "memo_deleted";

export const getMemoUpdateQueueId = (memoId: string) => `memo.update:${memoId}`;
export const getMemoCreateQueueId = (temporaryId: string) => `memo.create:${temporaryId}`;
export const getMemoDeleteQueueId = (memoId: string) => `memo.delete:${memoId}`;
export const getMemoRestoreQueueId = (memoId: string) => `memo.restore:${memoId}`;

export const getLocalActionQueueId = (scope: string, kind: LocalActionKind, entityId: string) => `action:${scope}:${kind}:${entityId}`;

export const queueLocalAction = async (scope: string, kind: LocalActionKind, entityId: string, payload: LocalActionPayload, memoId = entityId) => {
  const id = getLocalActionQueueId(scope, kind, entityId);
  const now = new Date().toISOString();
  const previous = kind === "memo.emptyTrash" || kind === "notebook.update" ? await localDb.syncQueue.get(id) : null;
  const previousMemoIds = (previous?.payload as LocalActionPayload | undefined)?.memoIds;
  const queuedPayload = kind === "memo.emptyTrash" && previous?.kind === kind
    ? {
        ...payload,
        memoIds: [...new Set([
          ...(Array.isArray(previousMemoIds) ? previousMemoIds : []),
          ...(Array.isArray(payload.memoIds) ? payload.memoIds : []),
        ])],
      }
    : previous?.kind === "notebook.update" ? { ...previous.payload, ...payload } : payload;
  await localDb.syncQueue.put({
    id,
    kind,
    scope,
    memoId,
    status: "pending",
    payload: queuedPayload,
    attemptCount: 0,
    lastError: null,
    lastErrorCode: null,
    lastErrorDetails: null,
    nextAttemptAt: null,
    claimId: null,
    createdAt: now,
    updatedAt: now,
  });
};

export const putMemoUpdateQueueItem = async (payload: MemoUpdateSyncPayload, scope?: string) => {
  const id = getMemoUpdateQueueId(payload.memoId);
  const now = new Date().toISOString();
  const existing = await localDb.syncQueue.get(id);
  const tableAttempt = existing?.tableAttempt;
  const sendingTableRows = tableAttempt && existing.status === "syncing";
  const existingPayload = existing?.kind === "memo.update"
    ? existing.payload as MemoUpdateSyncPayload
    : null;
  // A previous in-flight save may already have advanced this queue row to a
  // newer acknowledged server base. A local autosave that started just
  // before that acknowledgement must not move the successor back again.
  const nextPayload = existingPayload && (existingPayload.expectedRevision > payload.expectedRevision ||
    (payload.tableBase && existingPayload.expectedRevision === payload.expectedRevision && existingPayload.expectedContentHash === payload.expectedContentHash))
    ? {
        ...payload,
        expectedRevision: existingPayload.expectedRevision,
        expectedContentHash: existingPayload.expectedContentHash,
        tableBase: existingPayload.tableBase,
      }
    : payload;

  await localDb.syncQueue.put({
    id,
    kind: "memo.update",
    scope: scope ?? existing?.scope,
    memoId: payload.memoId,
    status: sendingTableRows ? "syncing" : "pending",
    payload: nextPayload,
    tableAttempt,
    attemptCount: existing?.attemptCount ?? 0,
    lastError: null,
    lastErrorCode: null,
    lastErrorDetails: null,
    nextAttemptAt: null,
    claimId: sendingTableRows ? existing.claimId : null,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  });
};

export const queueMemoUpdate = async (payload: MemoUpdateSyncPayload, scope?: string) =>
  localDb.transaction("rw", localDb.syncQueue, () => putMemoUpdateQueueItem(payload, scope));

export const queueMemoCreate = async (scope: string, payload: MemoCreateSyncPayload) => {
  const id = getMemoCreateQueueId(payload.temporaryId);
  const now = new Date().toISOString();
  await localDb.syncQueue.put({
    id,
    kind: "memo.create",
    scope,
    memoId: payload.temporaryId,
    status: "pending",
    payload,
    attemptCount: 0,
    lastError: null,
    nextAttemptAt: null,
    claimId: null,
    createdAt: now,
    updatedAt: now,
  });
};

export const queueMemoDelete = async (scope: string, payload: MemoDeleteSyncPayload) => {
  const id = getMemoDeleteQueueId(payload.memoId);
  const now = new Date().toISOString();
  await localDb.syncQueue.put({
    id,
    kind: "memo.delete",
    scope,
    memoId: payload.memoId,
    status: "pending",
    payload,
    attemptCount: 0,
    lastError: null,
    nextAttemptAt: null,
    claimId: null,
    createdAt: now,
    updatedAt: now,
  });
};

export const queueMemoRestore = async (scope: string, payload: MemoRestoreSyncPayload) => {
  const id = getMemoRestoreQueueId(payload.memoId);
  const now = new Date().toISOString();
  await localDb.syncQueue.put({
    id,
    kind: "memo.restore",
    scope,
    memoId: payload.memoId,
    status: "pending",
    payload,
    attemptCount: 0,
    lastError: null,
    nextAttemptAt: null,
    claimId: null,
    createdAt: now,
    updatedAt: now,
  });
};

const remapQueuedMemoId = async (scope: string, temporaryId: string, remoteId: string, remoteMemo?: MemoDetail) => {
  const items = (await localDb.syncQueue.where("memoId").equals(temporaryId).toArray()).filter(
    (item) => item.scope === scope && item.kind !== "memo.create"
      && item.status !== "syncing" && item.lastErrorCode !== DELETED_MEMO_CONFLICT,
  );
  await localDb.transaction("rw", [localDb.syncQueue, localDb.drafts], async () => {
    for (const item of items) {
      const payload = { ...item.payload } as Record<string, unknown>;
      if ("memoId" in payload) payload.memoId = remoteId;
      if (item.kind === "memo.update" && remoteMemo) {
        payload.expectedRevision = remoteMemo.revision;
        payload.expectedContentHash = remoteMemo.contentHash;
      }
      const nextId = item.kind === "memo.update"
        ? getMemoUpdateQueueId(remoteId)
        : item.kind === "memo.delete"
          ? getMemoDeleteQueueId(remoteId)
          : item.kind === "memo.restore"
            ? getMemoRestoreQueueId(remoteId)
            : item.id;
      // Keep both writes when the server ID already has a queued item.
      if (nextId !== item.id) {
        if (await localDb.syncQueue.get(nextId)) continue;
        await localDb.syncQueue.delete(item.id);
      }
      await localDb.syncQueue.put({
        ...item,
        id: nextId,
        memoId: remoteId,
        payload: payload as SyncQueueItem["payload"],
      });
    }

    const temporaryDraft = await localDb.drafts.get(temporaryId);
    if (temporaryDraft && remoteMemo) {
      const remoteDraft = await localDb.drafts.get(remoteId);
      const newestDraft = selectNewestLocalDraft(temporaryDraft, remoteDraft);
      if (newestDraft) {
        const remappedDraft = { ...newestDraft, memoId: remoteId };
        await localDb.drafts.put(remappedDraft);

        const queuedUpdate = await localDb.syncQueue.get(getMemoUpdateQueueId(remoteId));
        const draftIsCovered = queuedUpdate
          ? isDraftCoveredByMemoUpdate(queuedUpdate, remappedDraft)
          : false;
        const draftMatchesCreatedMemo =
          remappedDraft.title.trim() === (remoteMemo.title ?? "") &&
          JSON.stringify(parseTagsText(remappedDraft.tagsText)) === JSON.stringify(remoteMemo.tags) &&
          JSON.stringify(remappedDraft.contentJson) === JSON.stringify(remoteMemo.contentJson);

        // Editor autosave can persist a draft while memo.create is already in
        // flight, before the temporary memo has a server revision that can be
        // queued as memo.update. Preserve that edit as the successor request.
        if (!draftIsCovered && !draftMatchesCreatedMemo
          && (!queuedUpdate || remappedDraft.updatedAt >= queuedUpdate.updatedAt)) {
          const now = new Date().toISOString();
          await localDb.syncQueue.put({
            id: getMemoUpdateQueueId(remoteId),
            kind: "memo.update",
            scope,
            memoId: remoteId,
            status: "pending",
            payload: {
              memoId: remoteId,
              expectedRevision: remoteMemo.revision,
              expectedContentHash: remoteMemo.contentHash,
              editSessionId: `create-remap:${remoteId}`,
              title: remappedDraft.title,
              contentJson: remappedDraft.contentJson,
              tags: parseTagsText(remappedDraft.tagsText),
            },
            attemptCount: queuedUpdate?.attemptCount ?? 0,
            lastError: null,
            lastErrorCode: null,
            lastErrorDetails: null,
            nextAttemptAt: null,
            claimId: null,
            createdAt: queuedUpdate?.createdAt ?? now,
            updatedAt: now,
          });
        }
      }
      await localDb.drafts.delete(temporaryId);
    }
  });
};

export const observeSyncQueue = (onChange: (summary: SyncQueueSummary) => void) => {
  const subscription = liveQuery(async () => summarizeSyncQueue(await localDb.syncQueue.toArray())).subscribe({
    next: onChange,
    error: () => onChange(emptySyncQueueSummary()),
  });

  return () => subscription.unsubscribe();
};

export const discardWebConflicts = async (scope: string) => {
  const conflicts: SyncQueueItem[] = [];
  for (const item of await localDb.syncQueue.where("status").equals("conflict").toArray()) {
    if (item.scope === scope) {
      conflicts.push(item);
      continue;
    }
    if (!item.scope && item.kind === "memo.update" && await localDb.memos.get([scope, item.memoId])) {
      conflicts.push(item);
    }
  }
  let discarded = 0;
  const { deleteLocalMemo, putLocalMemo } = await import("@/lib/local-mirror");
  for (const item of conflicts) {
    try {
      if (item.kind === "memo.update") {
        try {
          const remote = await api.getMemo(item.memoId, { includeDeleted: true });
          await putLocalMemo(scope, remote.memo);
        } catch (error) {
          if (!(error instanceof ApiRequestError) || error.status !== 404) throw error;
          // The user explicitly chose to discard this local draft, and the
          // cloud note was permanently removed on another sync pass.
          await deleteLocalMemo(scope, item.memoId, true);
        }
        await localDb.drafts.delete(item.memoId);
      }
      await localDb.syncQueue.delete(item.id);
      discarded += 1;
    } catch {
      // Keep the conflict durable when the authoritative remote snapshot is
      // unavailable; the user can retry after the connection recovers.
    }
  }
  return discarded;
};

/**
 * Discard a single note's local conflict/draft and replace the local mirror
 * with the authoritative cloud memo so the editor can rehydrate cleanly.
 */
export const discardWebMemoConflict = async (scope: string, memoId: string) => {
  const remote = await api.getMemo(memoId, { includeDeleted: true });
  const { putLocalMemo } = await import("@/lib/local-mirror");
  await putLocalMemo(scope, remote.memo);
  await localDb.drafts.delete(memoId);

  const queueId = getMemoUpdateQueueId(memoId);
  const queued = await localDb.syncQueue.get(queueId);
  if (queued) {
    await localDb.syncQueue.delete(queueId);
  }

  // Older clients could leave unscoped conflict rows; clear any leftover
  // conflict update for this memo under the current scope as well.
  for (const item of await localDb.syncQueue.where("status").equals("conflict").toArray()) {
    if (item.memoId !== memoId) continue;
    if (item.scope && item.scope !== scope) continue;
    if (item.id === queueId) continue;
    await localDb.syncQueue.delete(item.id);
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
  }
  return remote.memo;
};

export const isMemoUpdateAlreadyApplied = (memo: MemoDetail, item: SyncQueueItem) => {
  if (item.kind !== "memo.update") {
    return false;
  }
  const payload = item.payload as MemoUpdateSyncPayload;
  // A local mirror can project a draft over the memo returned by memo.create
  // while retaining that response's server base. Matching visible content is
  // not an acknowledgement until the revision or hash has advanced.
  if (
    memo.revision === payload.expectedRevision &&
    memo.contentHash === payload.expectedContentHash
  ) {
    return false;
  }
  if (memo.id !== item.memoId || memo.title !== payload.title) {
    return false;
  }

  const remoteTags = [...memo.tags].sort((left, right) => left.localeCompare(right));
  const queuedTags = [...payload.tags].sort((left, right) => left.localeCompare(right));
  return JSON.stringify(remoteTags) === JSON.stringify(queuedTags) &&
    JSON.stringify(memo.contentJson) === JSON.stringify(payload.contentJson);
};

type SyncQueuedChangesOptions = {
  scope?: string;
  onMemoAcknowledged?: (memo: MemoDetail, item: SyncQueueItem, acknowledgement: MemoUpdateAcknowledgement) => void | Promise<void>;
  onSynced?: (memo: MemoDetail, item: SyncQueueItem) => void | Promise<void>;
  onActionSynced?: (result: SyncQueueResult, item: SyncQueueItem) => void | Promise<void>;
};

let activeSync: { scope?: string; accepting: boolean; promise: Promise<SyncRunResult> } | null = null;

export const syncQueuedChanges = (options: SyncQueuedChangesOptions = {}): Promise<SyncRunResult> => {
  if (activeSync) {
    if (activeSync.scope === options.scope && activeSync.accepting) {
      return activeSync.promise;
    }
    // A run that already snapshotted the queue will miss items queued mid-flight.
    // Chain a follow-up pass after it settles instead of returning the stale run.
    const retry = () => syncQueuedChanges(options);
    return activeSync.promise.then(retry, retry);
  }

  const promise = runQueuedChanges(options, () => {
    if (activeSync?.promise === promise) {
      activeSync.accepting = false;
    }
  }).finally(() => {
    if (activeSync?.promise === promise) {
      activeSync = null;
    }
  });
  activeSync = { scope: options.scope, accepting: true, promise };
  return promise;
};

const repairMappedMemoQueue = async (scope?: string) => {
  const items = await localDb.syncQueue.filter(item =>
    (!scope || !item.scope || item.scope === scope)
    && item.memoId.startsWith("local_") && ["memo.update", "memo.delete", "memo.restore"].includes(item.kind)
    && item.lastErrorCode !== DELETED_MEMO_CONFLICT,
  ).toArray();
  if (!items.length) return;
  await localDb.transaction("rw", [localDb.syncQueue, localDb.idMappings, localDb.drafts], async () => {
    for (const item of items) {
      const current = await localDb.syncQueue.get(item.id);
      const itemScope = current?.scope ?? scope;
      if (!current || !itemScope || (scope && itemScope !== scope)) continue;
      const mapping = await localDb.idMappings.get([itemScope, current.memoId]);
      if (!mapping) continue;
      if (!current.scope && current.kind === "memo.update") await localDb.syncQueue.update(current.id, { scope: itemScope });
      // A stored mapping identifies the note but does not acknowledge an edit base.
      await remapQueuedMemoId(itemScope, current.memoId, mapping.remoteId);
    }
  });
};

const runQueuedChanges = async (options: SyncQueuedChangesOptions, beforeSnapshot: () => void): Promise<SyncRunResult> => {
  const result = createEmptySyncRunResult();

  if (isBrowserOffline()) {
    return result;
  }

  const now = new Date();
  await repairQueuedNotebookReferences(options.scope);
  await repairMappedMemoQueue(options.scope);
  beforeSnapshot();
  const candidates = (await localDb.syncQueue.where("status").anyOf("pending", "error", "syncing").toArray())
    .filter((item) => canClaimQueueItem(item) && isSyncQueueItemAutoRetryable(item) && (!item.nextAttemptAt || new Date(item.nextAttemptAt) <= now))
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
  const items: SyncQueueItem[] = [];
  for (const candidate of candidates) {
    if (!options.scope || candidate.scope === options.scope) {
      items.push(candidate);
      continue;
    }
    if (candidate.scope || candidate.kind !== "memo.update") {
      continue;
    }
    // Older releases did not persist a scope for editor retry items. Adopt one
    // only when the current account already owns the memo in its local mirror;
    // otherwise leave the item untouched instead of risking cross-account sync.
    const localMemo = await localDb.memos.get([options.scope, candidate.memoId]);
    if (!localMemo) continue;
    const scopedCandidate = { ...candidate, scope: options.scope };
    await localDb.syncQueue.update(candidate.id, { scope: options.scope, updatedAt: new Date().toISOString() });
    items.push(scopedCandidate);
  }

  for (const candidate of items) {
    // Creates earlier in this batch may have resolved this dependency. Also
    // repair actions written by another tab since the initial queue snapshot.
    await repairQueuedNotebookReferences(candidate.scope, candidate.id);
    const claim = await claimQueueItem(candidate.id);
    if (!claim) {
      continue;
    }
    const item = claim.tableAttempt ? { ...claim, payload: claim.tableAttempt } : claim;

    result.attempted += 1;

    try {
      const memo = await syncQueueItem(item);
      const acknowledgement = await acknowledgeClaimedQueueItem(item, memo);
      if (memo && item.kind === "memo.update" && acknowledgement !== "stale") {
        await options.onMemoAcknowledged?.(memo as MemoDetail, item, acknowledgement);
      }
      if (acknowledgement === "completed") {
        if (memo && (item.kind === "memo.create" || item.kind === "memo.update" || item.kind === "memo.restore" || item.kind === "memo.delete")) {
          await options.onSynced?.(memo as MemoDetail, item);
        }
        if (item.kind === "memo.create" && memo && item.scope) {
          const deletion = await localDb.syncQueue.get(getMemoDeleteQueueId(memo.id));
          const restoration = deletion && await localDb.syncQueue.get(getMemoRestoreQueueId(memo.id));
          if (deletion?.scope === item.scope && deletion.status === "pending" && !restoration) items.push(deletion);
        }
        if (item.kind !== "memo.create" && item.kind !== "memo.update" && item.kind !== "memo.restore") {
          await options.onActionSynced?.(memo, item);
        }
      }
      if (acknowledgement !== "stale") {
        result.synced += 1;
      }
    } catch (error) {
      if (
        item.kind === "notebook.delete"
        && error instanceof ApiRequestError
        && (error.code === "notebook_not_empty" || error.code === "bad_request")
      ) {
        await localDb.syncQueue.delete(item.id);
        result.failed += 1;
        continue;
      }
      if (item.kind === "memo.update" && item.scope
        && error instanceof ApiRequestError && error.status === 404 && error.code === "not_found") {
        const remote = await api.getMemo(item.memoId, { includeDeleted: true }).catch(() => null);
        if (remote?.memo.isDeleted) {
          const settled = await settleRejectedDeletedUpdate(item, remote.memo);
          if (settled) {
            if (settled === "retained") result.conflicted += 1;
            await options.onActionSynced?.(null, item);
            continue;
          }
        }
      }
      const conflictInfo = getMemoSaveConflictInfo(error);
      const status = conflictInfo ? "conflict" : "error";
      const retryable = status === "error"
        && (!(error instanceof ApiRequestError) || isRetryableSyncStatus(error.status));
      const retryAfterSeconds = error instanceof ApiRequestError ? error.retryAfterSeconds : undefined;
      const attemptCount = item.attemptCount + 1;
      const errorDetails = parseMemoSaveConflictDetails(
        error instanceof ApiRequestError ? error.details : null,
      );

      const updated = await updateClaimedQueueItem(item, {
        status,
        attemptCount,
        lastError: getErrorMessage(error),
        lastErrorCode: error instanceof ApiRequestError ? error.code ?? null : null,
        lastErrorDetails: errorDetails ? { ...errorDetails } : null,
        retryable,
        nextAttemptAt: retryable ? getSyncRetryAt(attemptCount, Date.now(), retryAfterSeconds) : null,
        ...(status === "conflict" ? { tableAttempt: undefined } : {}),
        claimId: null,
        updatedAt: new Date().toISOString(),
      });

      if (!updated) {
        continue;
      } else if (status === "conflict") {
        result.conflicted += 1;
      } else {
        result.failed += 1;
      }
    }
  }

  return result;
};

// A page that closed after sending has no way to release its claim. The
// frozen table attempt is safe for another page to replay with the same ID.
const canClaimQueueItem = (item: SyncQueueItem) => item.status === "pending" || item.status === "error" ||
  (item.status === "syncing" && item.tableAttempt !== undefined);

const claimQueueItem = (id: string) =>
  localDb.transaction("rw", localDb.syncQueue, async () => {
    const item = await localDb.syncQueue.get(id);
    if (!item || !canClaimQueueItem(item)) {
      return null;
    }
    if (hasTemporaryNotebookDependency(item)) return null;
    if (["memo.update", "memo.delete", "memo.restore"].includes(item.kind) && item.memoId.startsWith("local_")) return null;

    const claimId = createClientUuid();
    const claimedItem: SyncQueueItem = {
      ...item,
      status: "syncing",
      claimId,
      updatedAt: new Date().toISOString(),
    };
    await localDb.syncQueue.put(claimedItem);
    return claimedItem;
  });

const isDraftCoveredByMemoUpdate = (item: SyncQueueItem, draft: LocalDraft | undefined) => {
  if (item.kind !== "memo.update" || !draft) return false;
  const payload = item.payload as MemoUpdateSyncPayload;
  return draft.title === payload.title &&
    JSON.stringify(parseTagsText(draft.tagsText)) === JSON.stringify(payload.tags) &&
    JSON.stringify(draft.contentJson) === JSON.stringify(payload.contentJson);
};

const deletedMemoIdsFromAction = (item: SyncQueueItem): string[] => {
  if (item.kind === "memo.delete") return [item.memoId];
  if (item.kind !== "memo.deleteBatch" && item.kind !== "memo.emptyTrash") return [];
  const memoIds = (item.payload as LocalActionPayload).memoIds;
  return Array.isArray(memoIds) ? memoIds.filter((id): id is string => typeof id === "string") : [];
};

// Preserve all drafts except blank paragraphs, including images and embedded content.
const isEmptyEditDoc = (doc?: TiptapDoc) => !doc || (doc.type === "doc" && (doc.content ?? []).every(node =>
  node.type === "paragraph" && Object.values(node.attrs ?? {}).every(value => value == null)
  && (node.content ?? []).every(child =>
    child.type === "text" && "text" in child && !child.marks?.length && !child.text.trim(),
  ),
));

const settleDeletedUpdate = async (item: SyncQueueItem, { discardEmptyOnly = false } = {}) => {
  const payload = item.payload as MemoUpdateSyncPayload;
  const draft = await localDb.drafts.get(item.memoId);
  if (!payload.title?.trim() && !payload.contentMarkdown?.trim() && !payload.tags?.length && isEmptyEditDoc(payload.contentJson)
    && !draft?.title.trim() && !draft?.tagsText.trim() && isEmptyEditDoc(draft?.contentJson) && !item.tableAttempt) {
    await localDb.syncQueue.delete(item.id);
    if (draft) await localDb.drafts.delete(item.memoId);
    return "discarded";
  }
  if (discardEmptyOnly) return null;
  await localDb.syncQueue.update(item.id, {
    status: "conflict", lastErrorCode: DELETED_MEMO_CONFLICT, claimId: null, nextAttemptAt: null,
  });
  return "retained";
};

const settleRejectedDeletedUpdate = (item: SyncQueueItem, remote: MemoDetail) =>
  localDb.transaction("rw", [localDb.syncQueue, localDb.drafts, localDb.memos], async () => {
    const current = await localDb.syncQueue.get(item.id);
    if (!item.scope || !current || current.status !== "syncing" || current.claimId !== item.claimId) return null;
    const restoration = await localDb.syncQueue.get(getMemoRestoreQueueId(item.memoId));
    if (restoration?.scope === item.scope) return null;
    const memo = await localDb.memos.get([item.scope, item.memoId]);
    if (memo) await localDb.memos.put({ ...memo, isDeleted: true, deletedAt: remote.deletedAt });
    return settleDeletedUpdate(current);
  });

const settleConfirmedDelete = async (deletion: SyncQueueItem, memoId: string, permanent: boolean) => {
  const { scope } = deletion;
  const aliases = scope
    ? (await localDb.idMappings.where("remoteId").equals(memoId).toArray())
      .filter(mapping => mapping.scope === scope).map(mapping => mapping.temporaryId)
    : [];
  const pending = (await localDb.syncQueue.where("memoId").anyOf([memoId, ...aliases]).toArray())
    .filter(item => item.scope === scope || (!item.scope && item.memoId === memoId));
  const olderEdits = pending.filter(item => item.kind === "memo.update" && item.createdAt <= deletion.createdAt);
  // A confirmed delete supersedes earlier conflicts for the note, including drafts with content.
  for (const conflict of olderEdits) {
    if (conflict.memoId !== memoId || conflict.status !== "conflict") continue;
    await localDb.syncQueue.delete(conflict.id);
    await localDb.drafts.delete(memoId);
  }
  if (!scope || pending.some(item => item.kind === "memo.restore")) return;
  if (permanent) {
    await localDb.memos.delete([scope, memoId]);
  } else {
    const memo = await localDb.memos.get([scope, memoId]);
    if (memo && !memo.isDeleted) {
      await localDb.memos.put({ ...memo, isDeleted: true, deletedAt: new Date().toISOString() });
    }
  }
  for (const item of pending) {
    if (item.kind !== "memo.update" || item.status === "syncing" || item.status === "conflict") continue;
    if (item.createdAt <= deletion.createdAt) {
      await settleDeletedUpdate(item);
    } else if (item.status === "error" && item.lastErrorCode === "not_found") {
      // Old clients could record an empty failed update after the delete was queued.
      await settleDeletedUpdate(item, { discardEmptyOnly: true });
    }
  }
  for (const alias of aliases) {
    const memo = await localDb.memos.get([scope, alias]);
    if (memo?.isDeleted && !memo.title && !memo.tags.length && !memo.contentMarkdown.trim()
      && isEmptyEditDoc(memo.contentJson)) await localDb.memos.delete([scope, alias]);
  }
};

const acknowledgeClaimedQueueItem = (item: SyncQueueItem, result: SyncQueueResult): Promise<MemoUpdateAcknowledgement> =>
  localDb.transaction("rw", item.kind === "notebook.create"
    ? [...notebookRemapTables, localDb.drafts]
    : [localDb.syncQueue, localDb.drafts, localDb.memos,
      ...(item.kind === "memo.create" || deletedMemoIdsFromAction(item).length ? [localDb.idMappings] : []),
      ...(item.kind === "notebook.update" ? [localDb.notebooks] : [])], async () => {
    const current = await localDb.syncQueue.get(item.id);
    const memo = result && item.kind === "memo.update" && "contentHash" in result
      ? result as MemoDetail
      : null;

    const ownsClaim = current?.claimId === item.claimId && current?.status === "syncing";
    const tableSuccessor = ownsClaim && current.tableAttempt && (() => {
      const latest = current.payload as MemoUpdateSyncPayload;
      const sent = current.tableAttempt;
      return latest.contentMarkdown !== sent.contentMarkdown || latest.title !== sent.title ||
        JSON.stringify(latest.tags) !== JSON.stringify(sent.tags);
    })();
    if (ownsClaim && !tableSuccessor) {
      if (item.kind === "notebook.create" && result && "name" in result && item.scope) {
        await acknowledgeNotebookId(item.scope, item.memoId, result as Notebook);
      }
      if (item.kind === "notebook.update" && result && "name" in result && item.scope) {
        await localDb.notebooks.update([item.scope, item.memoId], result as Notebook);
      }
      if (item.kind === "memo.create" && result && "contentHash" in result && item.scope) {
        await remapQueuedMemoId(item.scope, item.memoId, result.id, result);
        await replaceLocalMemoId(item.scope, item.memoId, result);
        const deletion = await localDb.syncQueue.get(getMemoDeleteQueueId(result.id));
        if (deletion?.scope === item.scope && (deletion.payload as MemoDeleteSyncPayload).permanent) {
          await localDb.memos.delete([item.scope, result.id]);
        }
      }
      await localDb.syncQueue.delete(item.id);
      for (const memoId of deletedMemoIdsFromAction(item)) {
        await settleConfirmedDelete(item, memoId, item.kind === "memo.emptyTrash"
          || Boolean((item.payload as LocalActionPayload).permanent));
      }
      if (item.kind !== "memo.create") {
        const draft = await localDb.drafts.get(item.memoId);
        if (!draft || item.kind !== "memo.update" || isDraftCoveredByMemoUpdate(item, draft)) {
          await localDb.drafts.delete(item.memoId);
        }
      }
      if (memo && item.scope) {
        const stored = await localDb.memos.get([item.scope, item.memoId]);
        if (stored && memo.revision > stored.revision) {
          await localDb.memos.put({ ...stored, revision: memo.revision, contentHash: memo.contentHash });
        }
      }
      return "completed";
    }

    if (
      !memo ||
      !current ||
      current.kind !== "memo.update" ||
      current.memoId !== item.memoId ||
      (!tableSuccessor && (current.claimId || (current.status !== "pending" && current.status !== "error")))
    ) {
      return "stale";
    }

    const claimedPayload = item.payload as MemoUpdateSyncPayload;
    const successorPayload = current.payload as MemoUpdateSyncPayload;
    const successorUsesClaimedBase = successorPayload.expectedRevision === claimedPayload.expectedRevision &&
      successorPayload.expectedContentHash === claimedPayload.expectedContentHash;
    const successorAlreadyRebased = successorPayload.expectedRevision === memo.revision &&
      successorPayload.expectedContentHash === memo.contentHash;

    if (!successorUsesClaimedBase && !successorAlreadyRebased) {
      return "stale";
    }

    if (successorUsesClaimedBase || tableSuccessor) {
      await localDb.syncQueue.put({
        ...current,
        status: "pending",
        claimId: null,
        tableAttempt: undefined,
        nextAttemptAt: null,
        payload: {
          ...successorPayload,
          expectedRevision: memo.revision,
          expectedContentHash: memo.contentHash,
          tableBase: successorPayload.tableBase ? tableSyncBase(memo) : undefined,
        },
        updatedAt: new Date().toISOString(),
      });
    }

    if (item.scope) {
      const stored = await localDb.memos.get([item.scope, item.memoId]);
      if (stored && memo.revision > stored.revision) {
        await localDb.memos.put({ ...stored, revision: memo.revision, contentHash: memo.contentHash });
      }
    }
    return "rebased";
  });

const updateClaimedQueueItem = (item: SyncQueueItem, patch: Partial<SyncQueueItem>) =>
  localDb.transaction("rw", localDb.syncQueue, async () => {
    const current = await localDb.syncQueue.get(item.id);
    if (!current || current.claimId !== item.claimId || current.status !== "syncing") {
      return false;
    }

    await localDb.syncQueue.update(item.id, patch);
    return true;
  });

export const shouldQueueMemoSaveError = (error: unknown) => {
  if (isBrowserOffline()) {
    return true;
  }

  if (error instanceof ApiRequestError) {
    return error.status === 408 || error.status === 429 || error.status >= 500;
  }

  return error instanceof TypeError;
};

const rewriteResourceValue = (value: unknown, placeholder: string, url: string): unknown => {
  if (typeof value === "string") return value.split(placeholder).join(url);
  if (Array.isArray(value)) return value.map((item) => rewriteResourceValue(item, placeholder, url));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, rewriteResourceValue(child, placeholder, url)]));
  }
  return value;
};

const syncLocalResource = async (item: SyncQueueItem) => {
  const payload = item.payload as LocalActionPayload;
  const memoId = String(payload.memoId ?? item.memoId);
  const placeholder = String(payload.url ?? "");
  const blob = placeholder ? await getCachedLocalResourceBytes(placeholder) : null;
  if (!blob) throw new Error("Offline resource bytes are unavailable");

  const { getLocalMemo, getLocalResource, putLocalMemo, replaceLocalResource } = await import("@/lib/local-mirror");
  const localResource = String(payload.resourceId ?? "");
  const localRecord = item.scope && localResource ? await getLocalResource(item.scope, localResource).catch(() => null) : null;
  const sourceModifiedAt = localRecord?.sourceModifiedAt ?? null;
  const file = new File(
    [blob],
    String(payload.filename ?? "attachment"),
    { type: String(payload.mimeType ?? blob.type ?? "application/octet-stream") },
  );
  const result = await api.uploadMemoResource(memoId, file, sourceModifiedAt ? { sourceModifiedAt } : undefined);
  const remoteUrl = result.resource.url;

  const localMemo = await getLocalMemo(item.scope ?? "", memoId);
  if (localMemo) {
    const contentJson = rewriteResourceValue(localMemo.contentJson, placeholder, remoteUrl);
    const contentMarkdown = rewriteResourceValue(localMemo.contentMarkdown, placeholder, remoteUrl);
    if (JSON.stringify(contentJson) !== JSON.stringify(localMemo.contentJson) || contentMarkdown !== localMemo.contentMarkdown) {
      await putLocalMemo(item.scope ?? "", {
        ...localMemo,
        contentJson: contentJson as MemoDetail["contentJson"],
        contentMarkdown: typeof contentMarkdown === "string" ? contentMarkdown : localMemo.contentMarkdown,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  const queuedItems = (await localDb.syncQueue.toArray()).filter((candidate) => candidate.scope === item.scope);
  for (const queued of queuedItems) {
    const payloadValue = rewriteResourceValue(queued.payload, placeholder, remoteUrl);
    if (JSON.stringify(payloadValue) !== JSON.stringify(queued.payload)) {
      await localDb.syncQueue.update(queued.id, { payload: payloadValue as SyncQueueItem["payload"], updatedAt: new Date().toISOString() });
    }
  }

  const remote = await api.getMemo(memoId, { includeDeleted: true });
  const contentJson = rewriteResourceValue(remote.memo.contentJson, placeholder, remoteUrl) as MemoDetail["contentJson"];
  const contentMarkdown = rewriteResourceValue(remote.memo.contentMarkdown, placeholder, remoteUrl);
  if (JSON.stringify(contentJson) !== JSON.stringify(remote.memo.contentJson) || contentMarkdown !== remote.memo.contentMarkdown) {
    const session = (await api.createMemoEditSession(memoId)).editSession;
    const patched = await api.updateMemo(memoId, {
      expectedRevision: session.baseRevision,
      expectedContentHash: session.baseContentHash,
      editSessionId: session.id,
      title: remote.memo.title ?? "",
      contentJson,
      contentMarkdown: typeof contentMarkdown === "string" ? contentMarkdown : undefined,
      tags: remote.memo.tags,
    });
    await putLocalMemo(item.scope ?? "", patched.memo);
  }
  await replaceLocalResource(item.scope ?? "", localResource, {
    ...result.resource,
    memoTitle: null,
    memoExcerpt: null,
    memoDeleted: false,
  });
  await removeCachedLocalResourceBytes(placeholder);
  return result.resource;
};

const syncQueueItem = async (item: SyncQueueItem): Promise<SyncQueueResult> => {
  if (item.kind === "memo.create") {
    const payload = item.payload as MemoCreateSyncPayload;
    const data = await api.createMemo({
      notebookId: payload.notebookId,
      title: payload.title,
      contentJson: payload.contentJson,
      contentMarkdown: payload.contentMarkdown,
      tags: payload.tags,
      createdAt: payload.createdAt,
      updatedAt: payload.updatedAt,
    });
    return data.memo;
  }

  if (item.kind === "memo.delete") {
    const payload = item.payload as MemoDeleteSyncPayload;
    await api.deleteMemo(payload.memoId, { permanent: payload.permanent });
    return null;
  }

  if (item.kind === "memo.restore") {
    const payload = item.payload as MemoRestoreSyncPayload;
    const data = await api.restoreMemo(payload.memoId);
    return data.memo;
  }

  if (item.kind === "tag.rename") {
    const payload = item.payload as LocalActionPayload;
    await api.renameTag(String(payload.tag ?? item.memoId), String(payload.name ?? ""));
    return null;
  }
  if (item.kind === "tag.delete") {
    const payload = item.payload as LocalActionPayload;
    await api.deleteTag(String(payload.tag ?? item.memoId));
    return null;
  }
  if (item.kind === "memo.moveBatch") {
    const payload = item.payload as LocalActionPayload;
    await api.moveMemos({ memoIds: Array.isArray(payload.memoIds) ? payload.memoIds.filter((value): value is string => typeof value === "string") : [], notebookId: String(payload.notebookId ?? "") });
    return null;
  }
  if (item.kind === "memo.deleteBatch") {
    const payload = item.payload as LocalActionPayload;
    await api.deleteMemos({ memoIds: Array.isArray(payload.memoIds) ? payload.memoIds.filter((value): value is string => typeof value === "string") : [], permanent: Boolean(payload.permanent) });
    return null;
  }
  if (item.kind === "memo.emptyTrash") {
    await api.emptyTrash();
    return null;
  }
  if (item.kind === "memo.pinBatch") {
    const payload = item.payload as LocalActionPayload;
    const memoIds = Array.isArray(payload.memoIds) ? payload.memoIds.filter((value): value is string => typeof value === "string") : [];
    await Promise.all(memoIds.map((memoId) => api.updateMemo(memoId, { isPinned: Boolean(payload.isPinned) })));
    return null;
  }
  if (item.kind === "memo.merge") {
    const payload = item.payload as LocalActionPayload;
    const result = await api.mergeMemos({
      memoIds: Array.isArray(payload.memoIds) ? payload.memoIds.filter((value): value is string => typeof value === "string") : [],
      notebookId: typeof payload.notebookId === "string" ? payload.notebookId : undefined,
      title: typeof payload.title === "string" ? payload.title : undefined,
    });
    return result.memo;
  }
  if (item.kind === "notebook.update") {
    const payload = item.payload as LocalActionPayload;
    const result = await api.updateNotebook(String(payload.notebookId ?? item.memoId), notebookUpdateFromPayload(payload));
    return result.notebook;
  }
  if (item.kind === "notebook.create") {
    const payload = item.payload as LocalActionPayload;
    const result = await api.createNotebook({ name: String(payload.name ?? ""), parentId: typeof payload.parentId === "string" ? payload.parentId : null });
    return result.notebook;
  }
  if (item.kind === "notebook.delete") {
    const payload = item.payload as LocalActionPayload;
    for (const notebookId of notebookDeleteIdsFromPayload(payload, String(payload.notebookId ?? item.memoId))) {
      await api.deleteNotebook(notebookId);
    }
    return null;
  }

  if (item.kind === "notebook.trash") {
    await api.trashNotebook(String((item.payload as LocalActionPayload).notebookId ?? item.memoId));
    return null;
  }
  if (item.kind === "template.create") {
    const payload = item.payload as LocalActionPayload;
    const result = await api.createTemplate({
      name: String(payload.name ?? ""),
      description: typeof payload.description === "string" ? payload.description : null,
      title: typeof payload.title === "string" ? payload.title : null,
      contentMarkdown: typeof payload.contentMarkdown === "string" ? payload.contentMarkdown : "",
      tags: Array.isArray(payload.tags) ? payload.tags.filter((value): value is string => typeof value === "string") : [],
    });
    return result.template;
  }
  if (item.kind === "template.update") {
    const payload = item.payload as LocalActionPayload;
    const result = await api.updateTemplate(String(payload.templateId ?? item.memoId), {
      name: typeof payload.name === "string" ? payload.name : undefined,
      description: typeof payload.description === "string" ? payload.description : null,
      title: typeof payload.title === "string" ? payload.title : null,
      contentMarkdown: typeof payload.contentMarkdown === "string" ? payload.contentMarkdown : undefined,
      tags: Array.isArray(payload.tags) ? payload.tags.filter((value): value is string => typeof value === "string") : [],
    });
    return result.template;
  }
  if (item.kind === "template.delete") {
    const payload = item.payload as LocalActionPayload;
    await api.deleteTemplate(String(payload.templateId ?? item.memoId));
    return null;
  }

  if (item.kind === "resource.create") {
    return syncLocalResource(item);
  }

  if (item.kind !== "memo.update") {
    throw new Error(`Unsupported sync item kind: ${item.kind}`);
  }

  const payload = item.payload as MemoUpdateSyncPayload;
  const { editSession } = await api.createMemoEditSession(item.memoId);
  if (editSession.sharedTable && item.scope) {
    const mutation = await queuedTableMutation(payload, editSession.id);
    const local = mutation ? await localDb.memos.get([item.scope, item.memoId]) : null;
    if (mutation && local) {
      // Persist the exact draft before sending. A new autosave may replace
      // the latest draft while this mutation's outcome is still unknown.
      if (!item.tableAttempt && !await updateClaimedQueueItem(item, { tableAttempt: payload })) return null;
      const { receipt } = await api.updateTableRecords(item.memoId, mutation);
      return acknowledgeTableDraft(local, payload, receipt);
    }
  }
  const currentBase = { revision: editSession.baseRevision, contentHash: editSession.baseContentHash };
  if (!isMemoSyncBaseCurrent(currentBase, payload)) {
    throw new ApiRequestError(
      "Note changed before the offline draft could sync.",
      409,
      "revision_conflict",
      getMemoSyncBaseConflictDetails(currentBase, payload),
    );
  }

  const data = await api.updateMemo(item.memoId, {
    expectedRevision: payload.expectedRevision,
    expectedContentHash: payload.expectedContentHash,
    editSessionId: editSession.id,
    title: payload.title,
    contentJson: payload.contentJson as TiptapDoc,
    contentMarkdown: payload.contentMarkdown,
    tags: payload.tags,
  });

  return data.memo;
};

const getErrorMessage = (error: unknown) => {
  if (error instanceof Error) {
    return error.message;
  }

  return "Sync failed";
};
