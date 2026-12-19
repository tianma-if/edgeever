import {
  ConnectorError,
  createUniversalConnectorRegistry,
  type ConnectorCategory,
  type ConnectorRegistry,
  type ConnectorRuntime,
} from "@edgeever/connectors";
import type {
  ConnectorBindingDirection,
  ConnectorBindingSummary,
  ConnectorMemoLinkDirection,
  ConnectorMemoLinkSummary,
  ConnectorMemoLinkSyncState,
  ConnectorMissedRunPolicy,
  ConnectorRecordSummary,
  ConnectorRunStatus,
  ConnectorRunSummary,
  ConnectorRunTriggerType,
  ConnectorStatus,
} from "@edgeever/shared";
import { Cron } from "croner";
import type { Bindings } from "./api-context";
import { AppError } from "./app-error";
import { createId, isoNow } from "./entity-utils";
import { sha256 } from "./hash-utils";
import { decryptSecret, encryptSecret } from "./secret-encryption";
import type { DatabaseAdapter } from "./storage-contract";

export const CONNECTOR_RUN_RETENTION_LIMIT = 100;

export type ConnectorRow = {
  id: string;
  workspace_id: string;
  provider_id: string;
  category: ConnectorCategory;
  name: string;
  config_json: string;
  secrets_encrypted: string | null;
  configured_secret_keys_json: string;
  is_enabled: number;
  status: ConnectorStatus;
  account_label: string | null;
  last_checked_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};

export type ConnectorBindingRow = {
  id: string;
  workspace_id: string;
  connector_id: string;
  name: string;
  direction: ConnectorMemoLinkDirection;
  sync_mode?: ConnectorBindingDirection | null;
  notebook_id: string;
  config_json: string;
  default_tags_json: string;
  sync_cursor: string | null;
  schedule_cron: string | null;
  schedule_timezone: string;
  executor_device_id: string | null;
  missed_run_policy: ConnectorMissedRunPolicy;
  is_enabled: number;
  last_synced_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ConnectorRunRow = {
  id: string;
  workspace_id: string;
  connector_id: string;
  binding_id: string | null;
  trigger_type: ConnectorRunTriggerType;
  scheduled_for: string | null;
  executor_device_id: string | null;
  status: ConnectorRunStatus;
  items_fetched: number;
  items_created: number;
  items_updated: number;
  items_skipped: number;
  items_pushed?: number;
  items_conflicted?: number;
  error_message: string | null;
  started_at: string;
  finished_at: string | null;
};

export type ConnectorMemoLinkRow = {
  workspace_id: string;
  connector_id: string;
  provider_id?: string;
  connector_name?: string;
  external_id: string;
  memo_id: string;
  binding_id: string | null;
  external_url: string | null;
  remote_revision: string | null;
  remote_updated_at: string | null;
  content_hash: string | null;
  direction: ConnectorMemoLinkDirection;
  sync_state?: ConnectorMemoLinkSyncState | null;
  last_error?: string | null;
  conflict_remote_revision?: string | null;
  conflict_detected_at?: string | null;
  last_synced_at: string;
  created_at: string;
  updated_at: string;
};

export type ConnectorCredentialEnvironment = Pick<
  Bindings,
  | "EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY"
  | "EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY_PREVIOUS"
  | "EDGE_EVER_AUTH_PASSWORD"
  | "EDGE_EVER_AUTH_PASSWORD_HASH"
  | "EDGE_EVER_AUTH_PASSWORD_FALLBACK"
  | "EDGE_EVER_STORAGE_ENCRYPTION_KEY"
  | "EDGE_EVER_RUNTIME"
>;

const trimKey = (value: string | undefined) => {
  const trimmed = value?.trim();
  return trimmed || undefined;
};

const deriveConnectorKey = (value: string | undefined) =>
  value ? `edgeever:connectors:v1:${value}` : undefined;

export const resolvePrimaryConnectorEncryptionKey = (env: ConnectorCredentialEnvironment) => [
  deriveConnectorKey(trimKey(env.EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY)),
  deriveConnectorKey(trimKey(env.EDGE_EVER_AUTH_PASSWORD)),
  deriveConnectorKey(trimKey(env.EDGE_EVER_AUTH_PASSWORD_HASH)),
].find(Boolean);

export const resolveConnectorEncryptionKeys = (env: ConnectorCredentialEnvironment) => [
  deriveConnectorKey(trimKey(env.EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY)),
  deriveConnectorKey(trimKey(env.EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY_PREVIOUS)),
  deriveConnectorKey(trimKey(env.EDGE_EVER_AUTH_PASSWORD)),
  deriveConnectorKey(trimKey(env.EDGE_EVER_AUTH_PASSWORD_HASH)),
  deriveConnectorKey(trimKey(env.EDGE_EVER_AUTH_PASSWORD_FALLBACK)),
  deriveConnectorKey(trimKey(env.EDGE_EVER_STORAGE_ENCRYPTION_KEY)),
].filter(Boolean) as string[];

export const resolveServerConnectorRuntime = (env: Pick<Bindings, "EDGE_EVER_RUNTIME">): ConnectorRuntime => {
  const runtime = env.EDGE_EVER_RUNTIME?.trim().toLowerCase() ?? "";
  return runtime === "docker" || runtime.startsWith("self-hosted") ? "docker" : "cloudflare";
};

export const defaultConnectorRegistry: ConnectorRegistry = createUniversalConnectorRegistry();

export const resolveConnectorRegistry = (
  env: Pick<Bindings, "connectorRegistry">,
  explicitRegistry?: ConnectorRegistry,
): ConnectorRegistry => explicitRegistry ?? env.connectorRegistry ?? defaultConnectorRegistry;

export const safeParseJsonObject = (json: string | null | undefined): Record<string, unknown> => {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
};

export const safeParseStringArray = (json: string | null | undefined): string[] => {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
};

export const validateConnectorCronSchedule = (cronExpression: string, timezone: string): boolean => {
  let validator: Cron | null = null;
  try {
    validator = new Cron(cronExpression, { timezone, paused: true });
    return validator.nextRun() !== null;
  } catch {
    return false;
  } finally {
    validator?.stop();
  }
};

export const encryptConnectorSecrets = async (
  secrets: Record<string, string>,
  env: ConnectorCredentialEnvironment,
): Promise<string | null> => {
  const entries = Object.entries(secrets).filter(([, value]) => value.length > 0);
  if (entries.length === 0) return null;
  const key = resolvePrimaryConnectorEncryptionKey(env);
  if (!key) {
    throw new AppError(
      "connector_encryption_key_missing",
      "Connector credential encryption is unavailable because instance authentication is not configured.",
      503,
    );
  }
  return encryptSecret(JSON.stringify(Object.fromEntries(entries)), key);
};

export const decryptConnectorSecrets = async (
  encryptedValue: string | null,
  env: ConnectorCredentialEnvironment,
): Promise<Record<string, string>> => {
  if (!encryptedValue) return {};
  const keys = resolveConnectorEncryptionKeys(env);
  for (const key of keys) {
    try {
      const plaintext = await decryptSecret(encryptedValue, key);
      const parsed = JSON.parse(plaintext) as Record<string, unknown>;
      const result: Record<string, string> = {};
      for (const [field, value] of Object.entries(parsed)) {
        if (typeof value === "string") result[field] = value;
      }
      return result;
    } catch {
      // Try next key candidate
    }
  }
  throw new AppError(
    "connector_credentials_unavailable",
    "Saved connector credentials cannot be decrypted. Restore the deployment secret or re-save credentials.",
    503,
  );
};

export const computeConnectorSyncHash = (
  title: string | null | undefined,
  markdown: string | null | undefined,
): Promise<string> =>
  sha256(`${(title ?? "").trim() || "Untitled"}\0${(markdown ?? "").trim()}`);

export const resolveBindingDirection = (row: Pick<ConnectorBindingRow, "direction" | "sync_mode">): ConnectorBindingDirection =>
  row.sync_mode ?? row.direction;

export const mapConnectorRunRow = (row: ConnectorRunRow): ConnectorRunSummary => ({
  id: row.id,
  connectorId: row.connector_id,
  bindingId: row.binding_id,
  triggerType: row.trigger_type,
  scheduledFor: row.scheduled_for,
  executorDeviceId: row.executor_device_id,
  status: row.status,
  itemsFetched: row.items_fetched,
  itemsCreated: row.items_created,
  itemsUpdated: row.items_updated,
  itemsSkipped: row.items_skipped,
  itemsPushed: row.items_pushed ?? 0,
  itemsConflicted: row.items_conflicted ?? 0,
  errorMessage: row.error_message,
  startedAt: row.started_at,
  finishedAt: row.finished_at,
});

export const mapConnectorBindingRow = (
  row: ConnectorBindingRow,
  lastRun: ConnectorRunSummary | null = null,
): ConnectorBindingSummary => ({
  id: row.id,
  connectorId: row.connector_id,
  name: row.name,
  direction: resolveBindingDirection(row),
  notebookId: row.notebook_id,
  config: safeParseJsonObject(row.config_json),
  defaultTags: safeParseStringArray(row.default_tags_json),
  syncCursor: row.sync_cursor,
  scheduleCron: row.schedule_cron,
  scheduleTimezone: row.schedule_timezone,
  executorDeviceId: row.executor_device_id,
  missedRunPolicy: row.missed_run_policy,
  isEnabled: row.is_enabled === 1,
  lastSyncedAt: row.last_synced_at,
  lastRun,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export const mapConnectorRow = (
  row: ConnectorRow,
  bindings: ConnectorBindingSummary[],
  encryptionConfigured: boolean,
): ConnectorRecordSummary => {
  const configuredSecretKeys = safeParseStringArray(row.configured_secret_keys_json);
  return {
    id: row.id,
    providerId: row.provider_id,
    category: row.category,
    name: row.name,
    config: safeParseJsonObject(row.config_json),
    configuredSecretKeys,
    credentialsUnavailable: Boolean(row.secrets_encrypted) && !encryptionConfigured,
    isEnabled: row.is_enabled === 1,
    status: row.status,
    accountLabel: row.account_label,
    lastCheckedAt: row.last_checked_at,
    lastError: row.last_error,
    bindings,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
};

export const mapConnectorMemoLinkRow = (
  row: ConnectorMemoLinkRow,
  hasLocalChanges?: boolean,
): ConnectorMemoLinkSummary => ({
  connectorId: row.connector_id,
  providerId: row.provider_id ?? "",
  connectorName: row.connector_name ?? "",
  externalId: row.external_id,
  memoId: row.memo_id,
  bindingId: row.binding_id,
  externalUrl: row.external_url,
  remoteRevision: row.remote_revision,
  remoteUpdatedAt: row.remote_updated_at,
  direction: row.direction,
  syncState: row.sync_state ?? "synced",
  lastError: row.last_error ?? null,
  conflictRemoteRevision: row.conflict_remote_revision ?? null,
  conflictDetectedAt: row.conflict_detected_at ?? null,
  ...(hasLocalChanges !== undefined ? { hasLocalChanges } : {}),
  lastSyncedAt: row.last_synced_at,
});

export const pruneConnectorRuns = async (db: DatabaseAdapter, workspaceId: string): Promise<void> => {
  await db.prepare(
    `DELETE FROM connector_runs
     WHERE workspace_id = ?
       AND id NOT IN (
         SELECT id FROM connector_runs
         WHERE workspace_id = ?
         ORDER BY started_at DESC
         LIMIT ?
       )`,
  ).bind(workspaceId, workspaceId, CONNECTOR_RUN_RETENTION_LIMIT).run();
};

export const getConnectorRow = (db: DatabaseAdapter, workspaceId: string, id: string) =>
  db.prepare(
    `SELECT id, workspace_id, provider_id, category, name, config_json, secrets_encrypted,
            configured_secret_keys_json, is_enabled, status, account_label,
            last_checked_at, last_error, created_at, updated_at
     FROM connectors
     WHERE workspace_id = ? AND id = ?`,
  ).bind(workspaceId, id).first<ConnectorRow>();

export const getConnectorBindingRow = (
  db: DatabaseAdapter,
  workspaceId: string,
  connectorId: string,
  bindingId: string,
) =>
  db.prepare(
    `SELECT id, workspace_id, connector_id, name, direction, sync_mode, notebook_id, config_json,
            default_tags_json, sync_cursor, schedule_cron, schedule_timezone,
            executor_device_id, missed_run_policy, is_enabled, last_synced_at,
            created_at, updated_at
     FROM connector_bindings
     WHERE workspace_id = ? AND connector_id = ? AND id = ?`,
  ).bind(workspaceId, connectorId, bindingId).first<ConnectorBindingRow>();

export const recordConnectorStatus = async (
  db: DatabaseAdapter,
  workspaceId: string,
  connectorId: string,
  input: { ok: boolean; accountLabel?: string | null; errorMessage?: string | null },
): Promise<void> => {
  const now = isoNow();
  await db.prepare(
    `UPDATE connectors
     SET status = ?, account_label = COALESCE(?, account_label), last_checked_at = ?, last_error = ?, updated_at = ?
     WHERE workspace_id = ? AND id = ?`,
  ).bind(
    input.ok ? "connected" : "error",
    input.ok ? (input.accountLabel ?? null) : null,
    now,
    input.ok ? null : (input.errorMessage ?? "Connection test failed."),
    now,
    workspaceId,
    connectorId,
  ).run();
};

export const createConnectorRunRow = async (
  db: DatabaseAdapter,
  input: {
    workspaceId: string;
    connectorId: string;
    bindingId?: string | null;
    triggerType: ConnectorRunTriggerType;
    scheduledFor?: string | null;
    executorDeviceId?: string | null;
  },
): Promise<ConnectorRunSummary> => {
  const id = createId("crun");
  const now = isoNow();
  try {
    await db.prepare(
      `INSERT INTO connector_runs (
         id, workspace_id, connector_id, binding_id, trigger_type, scheduled_for,
         executor_device_id, status, started_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'running', ?)`,
    ).bind(
      id,
      input.workspaceId,
      input.connectorId,
      input.bindingId ?? null,
      input.triggerType,
      input.scheduledFor ?? null,
      input.executorDeviceId ?? null,
      now,
    ).run();
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.includes("UNIQUE") || message.includes("constraint")) {
      throw new AppError("connector_run_already_claimed", "This scheduled connector occurrence was already claimed.", 409);
    }
    throw error;
  }

  const row = await db.prepare(
    `SELECT id, workspace_id, connector_id, binding_id, trigger_type, scheduled_for,
            executor_device_id, status, items_fetched, items_created, items_updated,
            items_skipped, items_pushed, items_conflicted, error_message, started_at, finished_at
     FROM connector_runs WHERE id = ?`,
  ).bind(id).first<ConnectorRunRow>();
  if (!row) throw new AppError("internal_error", "Failed to load connector run.", 500);
  return mapConnectorRunRow(row);
};

export const updateConnectorRunProgressRow = async (
  db: DatabaseAdapter,
  workspaceId: string,
  runId: string,
  input: {
    itemsFetched?: number;
    itemsCreated?: number;
    itemsUpdated?: number;
    itemsSkipped?: number;
    itemsPushed?: number;
    itemsConflicted?: number;
  },
): Promise<ConnectorRunSummary> => {
  await db.prepare(
    `UPDATE connector_runs
     SET items_fetched = COALESCE(?, items_fetched),
         items_created = COALESCE(?, items_created),
         items_updated = COALESCE(?, items_updated),
         items_skipped = COALESCE(?, items_skipped),
         items_pushed = COALESCE(?, items_pushed),
         items_conflicted = COALESCE(?, items_conflicted)
     WHERE workspace_id = ? AND id = ?`,
  ).bind(
    input.itemsFetched ?? null,
    input.itemsCreated ?? null,
    input.itemsUpdated ?? null,
    input.itemsSkipped ?? null,
    input.itemsPushed ?? null,
    input.itemsConflicted ?? null,
    workspaceId,
    runId,
  ).run();
  const row = await db.prepare(
    `SELECT id, workspace_id, connector_id, binding_id, trigger_type, scheduled_for,
            executor_device_id, status, items_fetched, items_created, items_updated,
            items_skipped, items_pushed, items_conflicted, error_message, started_at, finished_at
     FROM connector_runs WHERE workspace_id = ? AND id = ?`,
  ).bind(workspaceId, runId).first<ConnectorRunRow>();
  if (!row) throw new AppError("not_found", "Connector run not found.", 404);
  return mapConnectorRunRow(row);
};

export const finishConnectorRunRow = async (
  db: DatabaseAdapter,
  workspaceId: string,
  runId: string,
  input: {
    status: "succeeded" | "failed";
    itemsFetched?: number;
    itemsCreated?: number;
    itemsUpdated?: number;
    itemsSkipped?: number;
    itemsPushed?: number;
    itemsConflicted?: number;
    errorMessage?: string | null;
    bindingId?: string | null;
    nextCursor?: string | null;
  },
): Promise<ConnectorRunSummary> => {
  const now = isoNow();
  const statements = [
    db.prepare(
      `UPDATE connector_runs
       SET status = ?,
           items_fetched = COALESCE(?, items_fetched),
           items_created = COALESCE(?, items_created),
           items_updated = COALESCE(?, items_updated),
           items_skipped = COALESCE(?, items_skipped),
           items_pushed = COALESCE(?, items_pushed),
           items_conflicted = COALESCE(?, items_conflicted),
           error_message = ?,
           finished_at = ?
       WHERE workspace_id = ? AND id = ?`,
    ).bind(
      input.status,
      input.itemsFetched ?? null,
      input.itemsCreated ?? null,
      input.itemsUpdated ?? null,
      input.itemsSkipped ?? null,
      input.itemsPushed ?? null,
      input.itemsConflicted ?? null,
      input.status === "failed" ? (input.errorMessage ?? "Connector run failed.") : null,
      now,
      workspaceId,
      runId,
    ),
  ];

  if (input.status === "succeeded" && input.bindingId) {
    statements.push(
      db.prepare(
        `UPDATE connector_bindings
         SET sync_cursor = COALESCE(?, sync_cursor),
             last_synced_at = ?,
             updated_at = ?
         WHERE workspace_id = ? AND id = ?`,
      ).bind(input.nextCursor ?? null, now, now, workspaceId, input.bindingId),
    );
  }

  await db.batch(statements);
  await pruneConnectorRuns(db, workspaceId);

  const row = await db.prepare(
    `SELECT id, workspace_id, connector_id, binding_id, trigger_type, scheduled_for,
            executor_device_id, status, items_fetched, items_created, items_updated,
            items_skipped, items_pushed, items_conflicted, error_message, started_at, finished_at
     FROM connector_runs WHERE workspace_id = ? AND id = ?`,
  ).bind(workspaceId, runId).first<ConnectorRunRow>();
  if (!row) throw new AppError("not_found", "Connector run not found.", 404);
  return mapConnectorRunRow(row);
};

export const toConnectorApiError = (error: unknown): AppError => {
  if (error instanceof AppError) return error;
  if (error instanceof ConnectorError) {
    return new AppError(error.code, error.message, error.status);
  }
  return new AppError(
    "connector_execution_failed",
    error instanceof Error ? error.message : "Connector operation failed.",
    500,
  );
};
