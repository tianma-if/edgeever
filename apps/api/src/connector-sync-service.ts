import {
  ConnectorError,
  type ConnectorDocument,
  type ConnectorManifest,
  type ConnectorProvider,
} from "@edgeever/connectors";
import {
  normalizeTags,
  type ConnectorDesktopCredentials,
  type ConnectorIngestResponse,
  type ConnectorMemoLinkDirection,
  type ConnectorMemoLinkSummary,
  type ConnectorMemoLinkSyncState,
  type ConnectorMemoPullResponse,
  type ConnectorPushCandidate,
} from "@edgeever/shared";
import type { AuditActor } from "./api-context";
import { AppError } from "./app-error";
import {
  computeConnectorSyncHash,
  createConnectorRunRow,
  finishConnectorRunRow,
  mapConnectorMemoLinkRow,
  recordConnectorStatus,
  resolveBindingDirection,
  safeParseJsonObject,
  safeParseStringArray,
  toConnectorApiError,
  updateConnectorRunProgressRow,
  type ConnectorBindingRow,
  type ConnectorMemoLinkRow,
  type ConnectorRow,
  type ConnectorRunRow,
} from "./connector-core";
import { isoNow } from "./entity-utils";
import { createMemoRecord, getMemoDetail, updateMemoRecord } from "./memo-service";
import type { DatabaseAdapter } from "./storage-contract";

export const ingestConnectorDocuments = async (
  db: DatabaseAdapter,
  workspaceId: string,
  input: {
    connector: ConnectorRow;
    binding: ConnectorBindingRow;
    runId?: string;
    triggerType: "manual" | "scheduled";
    executorDeviceId?: string | null;
    documents: ConnectorDocument[];
    nextCursor?: string | null;
    keepOpen?: boolean;
    forceApplyRemote?: boolean;
    actor: AuditActor;
    actorLabel: string;
  },
): Promise<ConnectorIngestResponse> => {
  let runId = input.runId;
  if (!runId) {
    const run = await createConnectorRunRow(db, {
      workspaceId,
      connectorId: input.connector.id,
      bindingId: input.binding.id,
      triggerType: input.triggerType,
      executorDeviceId: input.executorDeviceId ?? null,
    });
    runId = run.id;
  }

  const bindingDirection = resolveBindingDirection(input.binding);
  const defaultTags = safeParseStringArray(input.binding.default_tags_json);
  const createdMemoIds: string[] = [];
  const updatedMemoIds: string[] = [];
  const conflictedMemoIds: string[] = [];
  let skippedCount = 0;

  try {
    for (const doc of input.documents) {
      const mergedTags = normalizeTags([...defaultTags, ...(doc.tags ?? [])]);
      const contentHash = await computeConnectorSyncHash(doc.title, doc.markdown);
      const existingLink = await db.prepare(
        `SELECT workspace_id, connector_id, external_id, memo_id, binding_id, external_url,
                remote_revision, remote_updated_at, content_hash, direction,
                sync_state, last_error, conflict_remote_revision, conflict_detected_at,
                last_synced_at, created_at, updated_at
         FROM connector_memo_links
         WHERE workspace_id = ? AND connector_id = ? AND external_id = ?`,
      ).bind(workspaceId, input.connector.id, doc.externalId).first<ConnectorMemoLinkRow>();

      const now = isoNow();
      if (existingLink) {
        const existingMemo = await getMemoDetail(db, workspaceId, existingLink.memo_id, false);
        if (existingMemo) {
          const sameHash = existingLink.content_hash === contentHash;
          const sameRevision = Boolean(doc.revision) && existingLink.remote_revision === doc.revision;
          const remoteChanged = !(sameHash || sameRevision);

          if (!remoteChanged && !input.forceApplyRemote) {
            skippedCount += 1;
            continue;
          }

          if (bindingDirection === "bidirectional" && !input.forceApplyRemote) {
            const localSyncHash = await computeConnectorSyncHash(existingMemo.title, existingMemo.contentMarkdown);
            const localChanged = Boolean(existingLink.content_hash) && localSyncHash !== existingLink.content_hash;
            if (localChanged) {
              await db.prepare(
                `UPDATE connector_memo_links
                 SET binding_id = COALESCE(binding_id, ?),
                     sync_state = 'conflict',
                     conflict_remote_revision = ?,
                     conflict_detected_at = ?,
                     last_error = ?,
                     updated_at = ?
                 WHERE workspace_id = ? AND connector_id = ? AND external_id = ?`,
              ).bind(
                input.binding.id,
                doc.revision ?? null,
                now,
                "Both the local memo and remote document changed since the last sync.",
                now,
                workspaceId,
                input.connector.id,
                doc.externalId,
              ).run();
              conflictedMemoIds.push(existingMemo.id);
              continue;
            }
          }

          const updated = await updateMemoRecord(
            db,
            workspaceId,
            existingMemo.id,
            {
              title: doc.title,
              contentMarkdown: doc.markdown,
              tags: normalizeTags([...existingMemo.tags, ...mergedTags]),
            },
            input.actor,
            input.actorLabel,
            false,
          );
          if ("error" in updated && updated.error) {
            throw new AppError(updated.error, updated.message, updated.status ?? 400);
          }
          await db.prepare(
            `UPDATE connector_memo_links
             SET binding_id = ?, external_url = COALESCE(?, external_url),
                 remote_revision = COALESCE(?, remote_revision),
                 remote_updated_at = COALESCE(?, remote_updated_at),
                 content_hash = ?, direction = 'pull',
                 sync_state = 'synced', last_error = NULL,
                 conflict_remote_revision = NULL, conflict_detected_at = NULL,
                 last_synced_at = ?, updated_at = ?
             WHERE workspace_id = ? AND connector_id = ? AND external_id = ?`,
          ).bind(
            input.binding.id,
            doc.sourceUrl ?? null,
            doc.revision ?? null,
            doc.sourceUpdatedAt ?? null,
            contentHash,
            now,
            now,
            workspaceId,
            input.connector.id,
            doc.externalId,
          ).run();
          updatedMemoIds.push(existingMemo.id);
          continue;
        }
      }

      const createdMemo = await createMemoRecord(
        db,
        workspaceId,
        {
          notebookId: input.binding.notebook_id,
          title: doc.title,
          contentMarkdown: doc.markdown,
          tags: mergedTags,
          createdAt: doc.sourceCreatedAt,
          updatedAt: doc.sourceUpdatedAt,
        },
        input.actor,
        input.actorLabel,
        (memoId) => [
          db.prepare(
            `INSERT INTO connector_memo_links (
               workspace_id, connector_id, external_id, memo_id, binding_id,
               external_url, remote_revision, remote_updated_at, content_hash,
               direction, sync_state, last_error, conflict_remote_revision, conflict_detected_at,
               last_synced_at, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pull', 'synced', NULL, NULL, NULL, ?, ?, ?)
             ON CONFLICT (workspace_id, connector_id, external_id) DO UPDATE SET
               memo_id = excluded.memo_id,
               binding_id = excluded.binding_id,
               external_url = COALESCE(excluded.external_url, connector_memo_links.external_url),
               remote_revision = COALESCE(excluded.remote_revision, connector_memo_links.remote_revision),
               remote_updated_at = COALESCE(excluded.remote_updated_at, connector_memo_links.remote_updated_at),
               content_hash = excluded.content_hash,
               direction = 'pull',
               sync_state = 'synced',
               last_error = NULL,
               conflict_remote_revision = NULL,
               conflict_detected_at = NULL,
               last_synced_at = excluded.last_synced_at,
               updated_at = excluded.updated_at`,
          ).bind(
            workspaceId,
            input.connector.id,
            doc.externalId,
            memoId,
            input.binding.id,
            doc.sourceUrl ?? null,
            doc.revision ?? null,
            doc.sourceUpdatedAt ?? null,
            contentHash,
            now,
            now,
            now,
          ),
        ],
      );
      createdMemoIds.push(createdMemo.id);
    }

    if (input.keepOpen) {
      const progressRun = await updateConnectorRunProgressRow(db, workspaceId, runId, {
        itemsFetched: input.documents.length,
        itemsCreated: createdMemoIds.length,
        itemsUpdated: updatedMemoIds.length,
        itemsSkipped: skippedCount,
        itemsConflicted: conflictedMemoIds.length,
      });
      return {
        run: progressRun,
        createdMemoIds,
        updatedMemoIds,
        pushedMemoIds: [],
        conflictedMemoIds,
        skippedCount,
        syncCursor: input.nextCursor ?? input.binding.sync_cursor,
      };
    }

    const finishedRun = await finishConnectorRunRow(db, workspaceId, runId, {
      status: "succeeded",
      itemsFetched: input.documents.length,
      itemsCreated: createdMemoIds.length,
      itemsUpdated: updatedMemoIds.length,
      itemsSkipped: skippedCount,
      itemsConflicted: conflictedMemoIds.length,
      bindingId: input.binding.id,
      nextCursor: input.nextCursor ?? null,
    });
    await recordConnectorStatus(db, workspaceId, input.connector.id, { ok: true });

    return {
      run: finishedRun,
      createdMemoIds,
      updatedMemoIds,
      pushedMemoIds: [],
      conflictedMemoIds,
      skippedCount,
      syncCursor: input.nextCursor ?? input.binding.sync_cursor,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Connector sync failed.";
    await finishConnectorRunRow(db, workspaceId, runId, {
      status: "failed",
      itemsFetched: input.documents.length,
      itemsCreated: createdMemoIds.length,
      itemsUpdated: updatedMemoIds.length,
      itemsSkipped: skippedCount,
      itemsConflicted: conflictedMemoIds.length,
      errorMessage: message,
    }).catch(() => {});
    await recordConnectorStatus(db, workspaceId, input.connector.id, {
      ok: false,
      errorMessage: message,
    }).catch(() => {});
    throw error;
  }
};

const extractPushTargetConfig = (
  manifest: ConnectorManifest,
  bindingConfig: Record<string, unknown>,
): Record<string, unknown> => {
  const targetConfig: Record<string, unknown> = {};
  for (const field of manifest.pushTargetFields ?? []) {
    const value = bindingConfig[field.key];
    if (value !== undefined && value !== null && String(value).trim() !== "") {
      targetConfig[field.key] = value;
    }
  }
  return targetConfig;
};

export const listConnectorBindingPushCandidates = async (
  db: DatabaseAdapter,
  workspaceId: string,
  connector: ConnectorRow,
  binding: ConnectorBindingRow,
  manifest: ConnectorManifest,
  limitOverride?: number,
): Promise<ConnectorPushCandidate[]> => {
  const direction = resolveBindingDirection(binding);
  if (direction !== "push" && direction !== "bidirectional") {
    return [];
  }
  const bindingConfig = safeParseJsonObject(binding.config_json);
  const maxItems = Math.max(1, Math.min(Number(limitOverride ?? bindingConfig.maxItems ?? 20), 50));
  const targetConfig = extractPushTargetConfig(manifest, bindingConfig);
  const candidates: ConnectorPushCandidate[] = [];
  const seenMemoIds = new Set<string>();

  const linkedRows = await db.prepare(
    `SELECT l.external_id, l.memo_id, l.remote_revision, l.content_hash, l.sync_state,
            m.title, m.tags_json, c.content_markdown
     FROM connector_memo_links l
     INNER JOIN memos m ON m.workspace_id = l.workspace_id AND m.id = l.memo_id
     INNER JOIN memo_contents c ON c.memo_id = m.id
     WHERE l.workspace_id = ? AND l.connector_id = ?
       AND (l.binding_id = ? OR (l.binding_id IS NULL AND m.notebook_id = ?))
       AND m.is_deleted = 0
     ORDER BY m.updated_at DESC
     LIMIT ?`,
  ).bind(workspaceId, connector.id, binding.id, binding.notebook_id, maxItems).all<{
    external_id: string;
    memo_id: string;
    remote_revision: string | null;
    content_hash: string | null;
    sync_state: ConnectorMemoLinkSyncState | null;
    title: string | null;
    tags_json: string;
    content_markdown: string;
  }>();

  for (const row of linkedRows.results) {
    if (seenMemoIds.has(row.memo_id)) continue;
    seenMemoIds.add(row.memo_id);
    if (row.sync_state === "conflict") continue;
    const localSyncHash = await computeConnectorSyncHash(row.title, row.content_markdown);
    if (row.content_hash && localSyncHash === row.content_hash) continue;
    candidates.push({
      memoId: row.memo_id,
      title: (row.title ?? "").trim() || "Untitled",
      markdown: row.content_markdown,
      tags: safeParseStringArray(row.tags_json),
      externalId: row.external_id,
      expectedRevision: row.remote_revision,
      targetConfig,
      isNew: false,
    });
    if (candidates.length >= maxItems) return candidates;
  }

  if (bindingConfig.pushNewLocalMemos === true && candidates.length < maxItems) {
    const remaining = maxItems - candidates.length;
    const unlinkedRows = await db.prepare(
      `SELECT m.id AS memo_id, m.title, m.tags_json, c.content_markdown
       FROM memos m
       INNER JOIN memo_contents c ON c.memo_id = m.id
       WHERE m.workspace_id = ? AND m.notebook_id = ? AND m.is_deleted = 0 AND m.is_archived = 0
         AND NOT EXISTS (
           SELECT 1 FROM connector_memo_links l
           WHERE l.workspace_id = m.workspace_id AND l.connector_id = ? AND l.memo_id = m.id
         )
       ORDER BY m.updated_at DESC
       LIMIT ?`,
    ).bind(workspaceId, binding.notebook_id, connector.id, remaining).all<{
      memo_id: string;
      title: string | null;
      tags_json: string;
      content_markdown: string;
    }>();

    for (const row of unlinkedRows.results) {
      if (seenMemoIds.has(row.memo_id)) continue;
      seenMemoIds.add(row.memo_id);
      candidates.push({
        memoId: row.memo_id,
        title: (row.title ?? "").trim() || "Untitled",
        markdown: row.content_markdown,
        tags: safeParseStringArray(row.tags_json),
        externalId: null,
        expectedRevision: null,
        targetConfig,
        isNew: true,
      });
      if (candidates.length >= maxItems) break;
    }
  }

  return candidates;
};

export interface ConnectorBindingPushResultItemInput {
  memoId: string;
  externalId?: string | null;
  externalUrl?: string | null;
  revision?: string | null;
  updatedAt?: string | null;
  created?: boolean;
  status: "pushed" | "conflict" | "failed";
  conflictRemoteRevision?: string | null;
  errorMessage?: string | null;
}

export const applyConnectorBindingPushResults = async (
  db: DatabaseAdapter,
  workspaceId: string,
  input: {
    connector: ConnectorRow;
    binding: ConnectorBindingRow;
    runId?: string;
    triggerType: "manual" | "scheduled";
    executorDeviceId?: string | null;
    results: ConnectorBindingPushResultItemInput[];
    nextCursor?: string | null;
    createdMemoIds?: string[];
    updatedMemoIds?: string[];
    conflictedMemoIds?: string[];
    skippedCount?: number;
  },
): Promise<ConnectorIngestResponse> => {
  let runId = input.runId;
  let existingRun: ConnectorRunRow | null = null;
  if (runId) {
    existingRun = await db.prepare(
      `SELECT id, workspace_id, connector_id, binding_id, trigger_type, scheduled_for,
              executor_device_id, status, items_fetched, items_created, items_updated,
              items_skipped, items_pushed, items_conflicted, error_message, started_at, finished_at
       FROM connector_runs WHERE workspace_id = ? AND id = ?`,
    ).bind(workspaceId, runId).first<ConnectorRunRow>();
  }
  if (!runId) {
    const run = await createConnectorRunRow(db, {
      workspaceId,
      connectorId: input.connector.id,
      bindingId: input.binding.id,
      triggerType: input.triggerType,
      executorDeviceId: input.executorDeviceId ?? null,
    });
    runId = run.id;
  }

  const pushedMemoIds: string[] = [];
  const conflictedMemoIds: string[] = [...(input.conflictedMemoIds ?? [])];
  const pushErrors: string[] = [];
  const now = isoNow();

  for (const item of input.results) {
    if (item.status === "pushed" && item.externalId) {
      const memo = await getMemoDetail(db, workspaceId, item.memoId, false);
      if (!memo) continue;
      const syncHash = await computeConnectorSyncHash(memo.title, memo.contentMarkdown);
      await upsertMemoConnectorLink(db, workspaceId, {
        connector: input.connector,
        memoId: memo.id,
        bindingId: input.binding.id,
        externalId: item.externalId,
        externalUrl: item.externalUrl ?? null,
        revision: item.revision ?? null,
        updatedAt: item.updatedAt ?? now,
        contentHash: syncHash,
        direction: "push",
        syncState: "synced",
      });
      pushedMemoIds.push(memo.id);
      continue;
    }

    if (item.status === "conflict") {
      if (item.externalId) {
        await db.prepare(
          `UPDATE connector_memo_links
           SET binding_id = COALESCE(binding_id, ?),
               sync_state = 'conflict',
               conflict_remote_revision = ?,
               conflict_detected_at = ?,
               last_error = ?,
               updated_at = ?
           WHERE workspace_id = ? AND connector_id = ? AND external_id = ?`,
        ).bind(
          input.binding.id,
          item.conflictRemoteRevision ?? null,
          now,
          item.errorMessage ?? "The remote document was modified since the last sync.",
          now,
          workspaceId,
          input.connector.id,
          item.externalId,
        ).run();
      }
      if (!conflictedMemoIds.includes(item.memoId)) {
        conflictedMemoIds.push(item.memoId);
      }
      continue;
    }

    if (item.status === "failed") {
      const errMsg = item.errorMessage ?? "Failed to push memo to connector.";
      pushErrors.push(errMsg);
      if (item.externalId) {
        await db.prepare(
          `UPDATE connector_memo_links
           SET sync_state = 'error',
               last_error = ?,
               updated_at = ?
           WHERE workspace_id = ? AND connector_id = ? AND external_id = ?`,
        ).bind(errMsg, now, workspaceId, input.connector.id, item.externalId).run();
      }
    }
  }

  const baseFetched = existingRun?.items_fetched ?? 0;
  const baseCreated = existingRun?.items_created ?? (input.createdMemoIds?.length ?? 0);
  const baseUpdated = existingRun?.items_updated ?? (input.updatedMemoIds?.length ?? 0);
  const baseSkipped = existingRun?.items_skipped ?? (input.skippedCount ?? 0);
  const baseConflicted = existingRun?.items_conflicted ?? (input.conflictedMemoIds?.length ?? 0);
  const pushConflictCount = input.results.filter((r) => r.status === "conflict").length;
  const totalConflicted = baseConflicted + pushConflictCount;

  const onlyPushFailures = pushErrors.length > 0 && pushedMemoIds.length === 0 && baseCreated === 0 && baseUpdated === 0;
  const finishedRun = await finishConnectorRunRow(db, workspaceId, runId, {
    status: onlyPushFailures ? "failed" : "succeeded",
    itemsFetched: baseFetched,
    itemsCreated: baseCreated,
    itemsUpdated: baseUpdated,
    itemsSkipped: baseSkipped,
    itemsPushed: pushedMemoIds.length,
    itemsConflicted: totalConflicted,
    errorMessage: onlyPushFailures ? pushErrors[0] : null,
    bindingId: input.binding.id,
    nextCursor: input.nextCursor ?? null,
  });
  await recordConnectorStatus(db, workspaceId, input.connector.id, {
    ok: !onlyPushFailures,
    errorMessage: onlyPushFailures ? pushErrors[0] : null,
  });

  return {
    run: finishedRun,
    createdMemoIds: input.createdMemoIds ?? [],
    updatedMemoIds: input.updatedMemoIds ?? [],
    pushedMemoIds,
    conflictedMemoIds,
    skippedCount: baseSkipped,
    syncCursor: input.nextCursor ?? input.binding.sync_cursor,
  };
};

export const executeServerConnectorBindingRun = async (
  db: DatabaseAdapter,
  workspaceId: string,
  input: {
    connector: ConnectorRow;
    credentials: ConnectorDesktopCredentials;
    binding: ConnectorBindingRow;
    provider: ConnectorProvider;
    selectedExternalIds?: string[];
    limit?: number;
    pullOnly?: boolean;
    ignoreCursor?: boolean;
    fetch?: typeof globalThis.fetch;
    actor: AuditActor;
    actorLabel: string;
  },
): Promise<ConnectorIngestResponse> => {
  const direction = resolveBindingDirection(input.binding);
  const pullOnly = Boolean(input.pullOnly);
  const effectiveCursor = (input.selectedExternalIds?.length || input.ignoreCursor)
    ? null
    : input.binding.sync_cursor;
  const bindingConfig = safeParseJsonObject(input.binding.config_json);
  const execContext = {
    config: input.credentials.config,
    secrets: input.credentials.secrets,
    fetch: input.fetch,
  };

  if (pullOnly && direction === "push") {
    throw new AppError(
      "connector_capability_unsupported",
      "Pull-only sync is not supported for push-only bindings.",
      400,
    );
  }

  if (direction === "pull" || pullOnly) {
    if (!input.provider.pull) {
      throw new AppError("connector_capability_unsupported", "This connector does not support pulling.", 400);
    }
    const pulled = await input.provider.pull(execContext, {
      bindingConfig,
      cursor: effectiveCursor,
      selectedExternalIds: input.selectedExternalIds,
      limit: input.limit,
    });
    return ingestConnectorDocuments(db, workspaceId, {
      connector: input.connector,
      binding: input.binding,
      triggerType: "manual",
      documents: pulled.documents,
      nextCursor: pulled.nextCursor,
      actor: input.actor,
      actorLabel: input.actorLabel,
    });
  }

  const run = await createConnectorRunRow(db, {
    workspaceId,
    connectorId: input.connector.id,
    bindingId: input.binding.id,
    triggerType: "manual",
  });

  let createdMemoIds: string[] = [];
  let updatedMemoIds: string[] = [];
  let conflictedMemoIds: string[] = [];
  let skippedCount = 0;
  let nextCursor: string | null = input.binding.sync_cursor;

  try {
    if (direction === "bidirectional") {
      if (!input.provider.pull) {
        throw new AppError("connector_capability_unsupported", "This connector does not support pulling.", 400);
      }
      const pulled = await input.provider.pull(execContext, {
        bindingConfig,
        cursor: effectiveCursor,
        selectedExternalIds: input.selectedExternalIds,
        limit: input.limit,
      });
      nextCursor = pulled.nextCursor ?? nextCursor;
      const pullResult = await ingestConnectorDocuments(db, workspaceId, {
        connector: input.connector,
        binding: input.binding,
        runId: run.id,
        triggerType: "manual",
        documents: pulled.documents,
        nextCursor,
        keepOpen: true,
        actor: input.actor,
        actorLabel: input.actorLabel,
      });
      createdMemoIds = pullResult.createdMemoIds;
      updatedMemoIds = pullResult.updatedMemoIds;
      conflictedMemoIds = pullResult.conflictedMemoIds;
      skippedCount = pullResult.skippedCount;
    }

    if (!input.provider.push) {
      throw new AppError("connector_capability_unsupported", "This connector does not support pushing.", 400);
    }

    const candidates = await listConnectorBindingPushCandidates(
      db,
      workspaceId,
      input.connector,
      input.binding,
      input.provider.manifest,
      input.limit,
    );

    const pushResults: ConnectorBindingPushResultItemInput[] = [];
    for (const candidate of candidates) {
      try {
        const pushed = await input.provider.push(execContext, {
          memoId: candidate.memoId,
          title: candidate.title,
          markdown: candidate.markdown,
          tags: candidate.tags,
          targetExternalId: candidate.externalId ?? undefined,
          expectedRevision: candidate.expectedRevision,
          force: false,
          targetConfig: candidate.targetConfig,
        });
        pushResults.push({
          memoId: candidate.memoId,
          externalId: pushed.externalId,
          externalUrl: pushed.externalUrl ?? null,
          revision: pushed.revision ?? null,
          updatedAt: pushed.updatedAt ?? null,
          created: pushed.created,
          status: "pushed",
        });
      } catch (error) {
        if (error instanceof ConnectorError && error.code === "connector_push_conflict") {
          const remoteRevision = typeof error.details?.remoteRevision === "string"
            ? error.details.remoteRevision
            : null;
          pushResults.push({
            memoId: candidate.memoId,
            externalId: candidate.externalId,
            status: "conflict",
            conflictRemoteRevision: remoteRevision,
            errorMessage: error.message,
          });
        } else {
          pushResults.push({
            memoId: candidate.memoId,
            externalId: candidate.externalId,
            status: "failed",
            errorMessage: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }

    return applyConnectorBindingPushResults(db, workspaceId, {
      connector: input.connector,
      binding: input.binding,
      runId: run.id,
      triggerType: "manual",
      results: pushResults,
      nextCursor,
      createdMemoIds,
      updatedMemoIds,
      conflictedMemoIds,
      skippedCount,
    });
  } catch (error) {
    const mapped = toConnectorApiError(error);
    await finishConnectorRunRow(db, workspaceId, run.id, {
      status: "failed",
      errorMessage: mapped.message,
    }).catch(() => {});
    throw mapped;
  }
};

export const applySingleMemoRemotePull = async (
  db: DatabaseAdapter,
  workspaceId: string,
  input: {
    connector: ConnectorRow;
    memoId: string;
    document: ConnectorDocument;
    executorDeviceId?: string | null;
    actor: AuditActor;
    actorLabel: string;
  },
): Promise<ConnectorMemoPullResponse> => {
  const memo = await getMemoDetail(db, workspaceId, input.memoId, false);
  if (!memo) throw new AppError("not_found", "Memo not found.", 404);
  const run = await createConnectorRunRow(db, {
    workspaceId,
    connectorId: input.connector.id,
    triggerType: "manual",
    executorDeviceId: input.executorDeviceId ?? null,
  });

  try {
    const syncHash = await computeConnectorSyncHash(input.document.title, input.document.markdown);
    const localHash = await computeConnectorSyncHash(memo.title, memo.contentMarkdown);
    const changed = localHash !== syncHash;

    if (changed) {
      const updated = await updateMemoRecord(
        db,
        workspaceId,
        memo.id,
        {
          title: input.document.title,
          contentMarkdown: input.document.markdown,
          tags: normalizeTags([...memo.tags, ...(input.document.tags ?? [])]),
        },
        input.actor,
        input.actorLabel,
        false,
      );
      if ("error" in updated && updated.error) {
        throw new AppError(updated.error, updated.message, updated.status ?? 400);
      }
    }

    const link = await upsertMemoConnectorLink(db, workspaceId, {
      connector: input.connector,
      memoId: memo.id,
      externalId: input.document.externalId,
      externalUrl: input.document.sourceUrl ?? null,
      revision: input.document.revision ?? null,
      updatedAt: input.document.sourceUpdatedAt ?? isoNow(),
      contentHash: syncHash,
      direction: "pull",
      syncState: "synced",
    });
    const finishedRun = await finishConnectorRunRow(db, workspaceId, run.id, {
      status: "succeeded",
      itemsFetched: 1,
      itemsUpdated: changed ? 1 : 0,
      itemsSkipped: changed ? 0 : 1,
    });
    await recordConnectorStatus(db, workspaceId, input.connector.id, { ok: true });
    return {
      link: { ...link, hasLocalChanges: false },
      updated: changed,
      run: finishedRun,
    };
  } catch (error) {
    const mapped = toConnectorApiError(error);
    await finishConnectorRunRow(db, workspaceId, run.id, {
      status: "failed",
      errorMessage: mapped.message,
    }).catch(() => {});
    throw mapped;
  }
};

export const listMemoConnectorLinks = async (
  db: DatabaseAdapter,
  workspaceId: string,
  memoId: string,
): Promise<ConnectorMemoLinkSummary[]> => {
  const [rows, memo] = await Promise.all([
    db.prepare(
      `SELECT l.workspace_id, l.connector_id, c.provider_id, c.name AS connector_name,
              l.external_id, l.memo_id, l.binding_id, l.external_url,
              l.remote_revision, l.remote_updated_at, l.content_hash,
              l.direction, l.sync_state, l.last_error,
              l.conflict_remote_revision, l.conflict_detected_at,
              l.last_synced_at, l.created_at, l.updated_at
       FROM connector_memo_links l
       INNER JOIN connectors c ON c.id = l.connector_id AND c.workspace_id = l.workspace_id
       WHERE l.workspace_id = ? AND l.memo_id = ?
       ORDER BY l.updated_at DESC`,
    ).bind(workspaceId, memoId).all<ConnectorMemoLinkRow>(),
    getMemoDetail(db, workspaceId, memoId, false),
  ]);

  const localSyncHash = memo
    ? await computeConnectorSyncHash(memo.title, memo.contentMarkdown)
    : null;

  return rows.results.map((row) =>
    mapConnectorMemoLinkRow(
      row,
      localSyncHash !== null && Boolean(row.content_hash)
        ? localSyncHash !== row.content_hash
        : false,
    ),
  );
};

export const upsertMemoConnectorLink = async (
  db: DatabaseAdapter,
  workspaceId: string,
  input: {
    connector: ConnectorRow;
    memoId: string;
    bindingId?: string | null;
    externalId: string;
    externalUrl?: string | null;
    revision?: string | null;
    updatedAt?: string | null;
    contentHash?: string | null;
    direction: ConnectorMemoLinkDirection;
    syncState?: ConnectorMemoLinkSyncState;
    lastError?: string | null;
  },
): Promise<ConnectorMemoLinkSummary> => {
  const now = isoNow();
  const syncState = input.syncState ?? "synced";
  await db.prepare(
    `INSERT INTO connector_memo_links (
       workspace_id, connector_id, external_id, memo_id, binding_id,
       external_url, remote_revision, remote_updated_at, content_hash,
       direction, sync_state, last_error, conflict_remote_revision, conflict_detected_at,
       last_synced_at, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)
     ON CONFLICT (workspace_id, connector_id, external_id) DO UPDATE SET
       memo_id = excluded.memo_id,
       binding_id = COALESCE(excluded.binding_id, connector_memo_links.binding_id),
       external_url = COALESCE(excluded.external_url, connector_memo_links.external_url),
       remote_revision = COALESCE(excluded.remote_revision, connector_memo_links.remote_revision),
       remote_updated_at = COALESCE(excluded.remote_updated_at, connector_memo_links.remote_updated_at),
       content_hash = COALESCE(excluded.content_hash, connector_memo_links.content_hash),
       direction = excluded.direction,
       sync_state = excluded.sync_state,
       last_error = excluded.last_error,
       conflict_remote_revision = CASE WHEN excluded.sync_state = 'synced' THEN NULL ELSE connector_memo_links.conflict_remote_revision END,
       conflict_detected_at = CASE WHEN excluded.sync_state = 'synced' THEN NULL ELSE connector_memo_links.conflict_detected_at END,
       last_synced_at = excluded.last_synced_at,
       updated_at = excluded.updated_at`,
  ).bind(
    workspaceId,
    input.connector.id,
    input.externalId,
    input.memoId,
    input.bindingId ?? null,
    input.externalUrl ?? null,
    input.revision ?? null,
    input.updatedAt ?? null,
    input.contentHash ?? null,
    input.direction,
    syncState,
    input.lastError ?? null,
    now,
    now,
    now,
  ).run();

  const row = await db.prepare(
    `SELECT l.workspace_id, l.connector_id, c.provider_id, c.name AS connector_name,
            l.external_id, l.memo_id, l.binding_id, l.external_url,
            l.remote_revision, l.remote_updated_at, l.content_hash,
            l.direction, l.sync_state, l.last_error,
            l.conflict_remote_revision, l.conflict_detected_at,
            l.last_synced_at, l.created_at, l.updated_at
     FROM connector_memo_links l
     INNER JOIN connectors c ON c.id = l.connector_id AND c.workspace_id = l.workspace_id
     WHERE l.workspace_id = ? AND l.connector_id = ? AND l.external_id = ?`,
  ).bind(workspaceId, input.connector.id, input.externalId).first<ConnectorMemoLinkRow>();
  if (!row) throw new AppError("internal_error", "Failed to load saved connector link.", 500);
  return mapConnectorMemoLinkRow(row, false);
};
