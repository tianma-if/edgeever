import type {
  DesktopOutboxItem,
  DesktopRpcParams,
  DesktopRpcResponses,
  MemoDetail,
} from "@edgeever/shared";
import { api, ApiRequestError } from "@/lib/api";

export type DesktopSyncPhase =
  | "sync_creates"
  | "remap_created_resources"
  | "sync_staged_resources"
  | "sync_outbox"
  | "read_status"
  | "pull_remote_changes"
  | "finalize_resource_remap";

export type DesktopGlobalSyncIssue = {
  phase: DesktopSyncPhase;
  message: string;
  errorCode: string | null;
  occurredAt: string;
};

const request = async <M extends keyof DesktopRpcResponses>(method: M, params: DesktopRpcParams[M]) => {
  const bridge = window.edgeeverDesktop;
  if (!bridge?.isAvailable) throw new Error("EdgeEver desktop bridge is unavailable");
  return bridge.sidecarRequest<DesktopRpcResponses[M]>(method, params);
};

export const toDesktopGlobalSyncIssue = (phase: DesktopSyncPhase, error: unknown): DesktopGlobalSyncIssue => ({
  phase,
  message: error instanceof Error ? error.message : String(error),
  errorCode: error instanceof ApiRequestError ? error.code ?? `http_${error.status}` : error instanceof TypeError ? "network_error" : null,
  occurredAt: new Date().toISOString(),
});

export const NON_RETRYABLE_SYNC_ERROR_CODES = new Set([
  "api_daily_limit_exceeded",
  "sql_daily_write_limit_exceeded",
  "db_storage_quota_exceeded",
  "storage_quota_exceeded",
  "paid_plan_required",
  "instance_read_only",
  "tenant_suspended",
  "tenant_deleted",
  "unauthorized",
  "mfa_rebind_required",
  "http_401",
  "http_402",
  "http_403",
  "http_410",
  "http_507",
]);

export const isDesktopGlobalSyncIssueAutoRetryable = (issue: DesktopGlobalSyncIssue | null): boolean => {
  if (!issue) return true;
  if (!issue.errorCode) return true;
  return !NON_RETRYABLE_SYNC_ERROR_CODES.has(issue.errorCode);
};

export const createDesktopSyncSummary = (
  status: Pick<DesktopRpcResponses["sync.status"], "pending" | "syncing" | "conflict" | "error">,
  globalIssue: DesktopGlobalSyncIssue | null,
) => {
  const error = status.error + (globalIssue ? 1 : 0);
  return { total: status.pending + status.syncing + status.conflict + error, pending: status.pending, syncing: status.syncing, conflict: status.conflict, error };
};

export const createDesktopSyncIssueDetails = (
  items: DesktopOutboxItem[],
  globalIssue: DesktopGlobalSyncIssue | null,
) => ({
  globalIssue,
  items: items.filter((item) => item.status === "error" || item.status === "conflict"),
});

export const retryDesktopSyncIssue = async (item: DesktopOutboxItem) => {
  await request("sync.outbox.retry", { id: item.id, version: item.version });
  window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
};

export const discardDesktopSyncIssue = async (item: DesktopOutboxItem) => {
  await request("sync.outbox.discard", { id: item.id, version: item.version });
  window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
};

export const recoverDesktopMemoUpdate = async (item: DesktopOutboxItem, notebookId: string) => {
  const result = await request("sync.outbox.recoverMemoUpdate", { id: item.id, version: item.version, notebookId });
  window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
  return result.memo;
};

const sanitizeDesktopSyncDiagnosticError = (value: string | null | undefined) => value
  ? value
      .slice(0, 200)
      .replace(/https?:\/\/[^\s)\]}]+/gi, "[redacted-url]")
      .replace(/\b(?:memo|notebook|template|resource)_[A-Za-z0-9_-]+\b/g, "[redacted-id]")
      .replace(/\/Users\/[^/\s]+/g, "/Users/[redacted]")
      .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [redacted]")
  : value;

export const createDesktopSyncDiagnosticText = (items: DesktopOutboxItem[], globalIssue: DesktopGlobalSyncIssue | null = null) => JSON.stringify({
  generatedAt: new Date().toISOString(),
  globalIssue: globalIssue ? {
    ...globalIssue,
    message: sanitizeDesktopSyncDiagnosticError(globalIssue.message),
  } : null,
  totalItemCount: items.length,
  includedItemCount: Math.min(items.length, 5),
  items: items.slice(0, 5).map((item) => ({
    kind: item.kind,
    status: item.status,
    attemptCount: item.attemptCount,
    lastError: sanitizeDesktopSyncDiagnosticError(item.lastError),
    lastErrorCode: item.lastErrorCode,
    retryable: item.retryable,
    nextAttemptAt: item.nextAttemptAt,
    createdAt: item.createdAt,
    updatedAt: item.updatedAt,
  })),
}, null, 2);

const adoptDesktopConflict = async (item: DesktopOutboxItem, remoteMemo: MemoDetail) => {
  if (item.memoMissing) throw new Error("Memo update changed during acknowledgement");
  await request("sync.outbox.ack", {
    id: item.id, version: item.version, adoptCloud: true, expectedRowPage: item.rowPage ?? null, remoteMemo,
  });
};

export const discardDesktopConflicts = async () => {
  const response = await request("sync.outbox.list", { limit: 200, includeConflicts: true });
  const conflicts = response.items.filter((item) => item.status === "conflict");
  let discarded = 0;

  for (const item of conflicts) {
    if (item.kind === "memo.update") {
      let remote: Awaited<ReturnType<typeof api.getMemo>>;
      try {
        remote = await api.getMemo(item.entityId, { includeDeleted: true });
      } catch (error) {
        if (!(error instanceof ApiRequestError) || error.status !== 404) throw error;
        // Explicit discard can resolve a conflict left behind after the note
        // was permanently deleted and no cloud version exists to adopt.
        await request("sync.outbox.discard", {
          id: item.id, version: item.version, expectedMemoId: item.entityId,
          expectedMemoMissing: item.memoMissing === true, expectedRowPage: item.rowPage ?? null,
        });
        discarded += 1;
        continue;
      }
      await adoptDesktopConflict(item, remote.memo);
    } else {
      await request("sync.outbox.discard", { id: item.id });
    }
    discarded += 1;
  }

  return discarded;
};

/**
 * Discard a single note's conflicted desktop outbox item and replace the local
 * store with the authoritative cloud memo.
 */
export const discardDesktopMemoConflict = async (memoId: string) => {
  const response = await request("sync.outbox.list", { limit: 200, includeConflicts: true, entityId: memoId });
  const remote = await api.getMemo(memoId, { includeDeleted: true });
  const update = response.items.find(item => item.entityId === memoId && item.kind === "memo.update" && item.status === "conflict");
  if (!update) {
    await request("sync.apply", {
      adoptCloud: true,
      changes: [{ entityType: "memo", operation: "upsert", entityId: remote.memo.id, memo: remote.memo, notebook: null }],
    });
  }
  for (const item of response.items) {
    if (item.entityId !== memoId || item.status !== "conflict") {
      continue;
    }
    if (item.kind === "memo.update") {
      await adoptDesktopConflict(item, remote.memo);
    } else {
      await request("sync.outbox.discard", { id: item.id });
    }
  }

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("edgeever:sync-queue-changed"));
  }
  return remote.memo;
};
