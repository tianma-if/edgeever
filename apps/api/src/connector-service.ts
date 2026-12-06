import {
  ConnectorError,
  createUniversalConnectorRegistry,
  splitAndValidateCredentialInput,
  validateBindingConfig,
  type ConnectorCategory,
  type ConnectorDocument,
  type ConnectorManifest,
  type ConnectorProvider,
  type ConnectorRegistry,
  type ConnectorRuntime,
} from "@edgeever/connectors";
import {
  normalizeTags,
  type ConnectorBindingDirection,
  type ConnectorBindingSummary,
  type ConnectorDesktopCredentials,
  type ConnectorIngestResponse,
  type ConnectorMemoLinkDirection,
  type ConnectorMemoLinkSummary,
  type ConnectorMemoLinkSyncState,
  type ConnectorMemoPullResponse,
  type ConnectorMissedRunPolicy,
  type ConnectorPushCandidate,
  type ConnectorRecordSummary,
  type ConnectorRunStatus,
  type ConnectorRunSummary,
  type ConnectorRunTriggerType,
  type ConnectorStatus,
} from "@edgeever/shared";
import { Cron } from "croner";
import type { AuditActor, Bindings } from "./api-context";
import { AppError } from "./app-error";
import { auditStatement } from "./audit";
import { createId, isoNow } from "./entity-utils";
import { sha256 } from "./hash-utils";
import { createMemoRecord, getMemoDetail, updateMemoRecord } from "./memo-service";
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

const safeParseJsonObject = (json: string | null | undefined): Record<string, unknown> => {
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

const safeParseStringArray = (json: string | null | undefined): string[] => {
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

export const listWorkspaceConnectors = async (
  db: DatabaseAdapter,
  workspaceId: string,
  encryptionConfigured: boolean,
): Promise<{ connectors: ConnectorRecordSummary[]; recentRuns: ConnectorRunSummary[] }> => {
  const [connectorRows, bindingRows, runRows] = await Promise.all([
    db.prepare(
      `SELECT id, workspace_id, provider_id, category, name, config_json, secrets_encrypted,
              configured_secret_keys_json, is_enabled, status, account_label,
              last_checked_at, last_error, created_at, updated_at
       FROM connectors
       WHERE workspace_id = ?
       ORDER BY updated_at DESC`,
    ).bind(workspaceId).all<ConnectorRow>(),
    db.prepare(
      `SELECT id, workspace_id, connector_id, name, direction, sync_mode, notebook_id, config_json,
              default_tags_json, sync_cursor, schedule_cron, schedule_timezone,
              executor_device_id, missed_run_policy, is_enabled, last_synced_at,
              created_at, updated_at
       FROM connector_bindings
       WHERE workspace_id = ?
       ORDER BY updated_at DESC`,
    ).bind(workspaceId).all<ConnectorBindingRow>(),
    db.prepare(
      `SELECT id, workspace_id, connector_id, binding_id, trigger_type, scheduled_for,
              executor_device_id, status, items_fetched, items_created, items_updated,
              items_skipped, items_pushed, items_conflicted, error_message, started_at, finished_at
       FROM connector_runs
       WHERE workspace_id = ?
       ORDER BY started_at DESC
       LIMIT 40`,
    ).bind(workspaceId).all<ConnectorRunRow>(),
  ]);

  const recentRuns = runRows.results.map(mapConnectorRunRow);
  const lastRunByBinding = new Map<string, ConnectorRunSummary>();
  for (const run of recentRuns) {
    if (run.bindingId && !lastRunByBinding.has(run.bindingId)) {
      lastRunByBinding.set(run.bindingId, run);
    }
  }

  const bindingsByConnector = new Map<string, ConnectorBindingSummary[]>();
  for (const row of bindingRows.results) {
    const list = bindingsByConnector.get(row.connector_id) ?? [];
    list.push(mapConnectorBindingRow(row, lastRunByBinding.get(row.id) ?? null));
    bindingsByConnector.set(row.connector_id, list);
  }

  const connectors = connectorRows.results.map((row) =>
    mapConnectorRow(row, bindingsByConnector.get(row.id) ?? [], encryptionConfigured),
  );
  return { connectors, recentRuns };
};

export const createConnectorRecord = async (
  db: DatabaseAdapter,
  workspaceId: string,
  env: ConnectorCredentialEnvironment,
  registry: ConnectorRegistry,
  input: {
    providerId: string;
    name: string;
    config?: Record<string, unknown>;
    secrets?: Record<string, string>;
    isEnabled?: boolean;
  },
  actor: AuditActor,
): Promise<ConnectorRecordSummary> => {
  const manifest = registry.requireManifest(input.providerId);
  const validated = splitAndValidateCredentialInput(manifest, {
    config: input.config,
    secrets: input.secrets,
    requireAll: true,
  });
  const encrypted = await encryptConnectorSecrets(validated.secretsToUpdate, env);
  const id = createId("conn");
  const now = isoNow();
  await db.batch([
    db.prepare(
      `INSERT INTO connectors (
         id, workspace_id, provider_id, category, name, config_json, secrets_encrypted,
         configured_secret_keys_json, is_enabled, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'idle', ?, ?)`,
    ).bind(
      id,
      workspaceId,
      manifest.id,
      manifest.category,
      input.name.trim(),
      JSON.stringify(validated.config),
      encrypted,
      JSON.stringify(validated.configuredSecretKeys),
      input.isEnabled === false ? 0 : 1,
      now,
      now,
    ),
    auditStatement(db, actor.actorType, actor.actorId, "connector.create", "connector", id, {
      providerId: manifest.id,
      category: manifest.category,
    }),
  ]);
  const created = await getConnectorRow(db, workspaceId, id);
  if (!created) throw new AppError("internal_error", "Failed to load created connector.", 500);
  return mapConnectorRow(created, [], Boolean(resolvePrimaryConnectorEncryptionKey(env)));
};

export const updateConnectorRecord = async (
  db: DatabaseAdapter,
  workspaceId: string,
  id: string,
  env: ConnectorCredentialEnvironment,
  registry: ConnectorRegistry,
  input: {
    name?: string;
    config?: Record<string, unknown>;
    secrets?: Record<string, string>;
    isEnabled?: boolean;
  },
  actor: AuditActor,
): Promise<ConnectorRecordSummary> => {
  const existing = await getConnectorRow(db, workspaceId, id);
  if (!existing) throw new AppError("not_found", "Connector not found.", 404);
  const manifest = registry.requireManifest(existing.provider_id);
  const existingConfig = safeParseJsonObject(existing.config_json);
  const existingSecretKeys = new Set(safeParseStringArray(existing.configured_secret_keys_json));

  const validated = splitAndValidateCredentialInput(manifest, {
    config: input.config,
    secrets: input.secrets,
    existingConfig,
    existingSecretKeys,
    requireAll: false,
  });

  let nextEncrypted = existing.secrets_encrypted;
  if (Object.keys(validated.secretsToUpdate).length > 0) {
    let mergedSecrets: Record<string, string> = {};
    if (existing.secrets_encrypted) {
      try {
        mergedSecrets = await decryptConnectorSecrets(existing.secrets_encrypted, env);
      } catch {
        mergedSecrets = {};
      }
    }
    mergedSecrets = { ...mergedSecrets, ...validated.secretsToUpdate };
    nextEncrypted = await encryptConnectorSecrets(mergedSecrets, env);
  }

  const now = isoNow();
  const nextName = input.name?.trim() || existing.name;
  const nextEnabled = input.isEnabled === undefined ? existing.is_enabled : (input.isEnabled ? 1 : 0);

  await db.batch([
    db.prepare(
      `UPDATE connectors
       SET name = ?, config_json = ?, secrets_encrypted = ?, configured_secret_keys_json = ?,
           is_enabled = ?, updated_at = ?
       WHERE workspace_id = ? AND id = ?`,
    ).bind(
      nextName,
      JSON.stringify(validated.config),
      nextEncrypted,
      JSON.stringify(validated.configuredSecretKeys),
      nextEnabled,
      now,
      workspaceId,
      id,
    ),
    auditStatement(db, actor.actorType, actor.actorId, "connector.update", "connector", id, {
      providerId: existing.provider_id,
    }),
  ]);

  const { connectors } = await listWorkspaceConnectors(
    db,
    workspaceId,
    Boolean(resolvePrimaryConnectorEncryptionKey(env)),
  );
  const updated = connectors.find((item) => item.id === id);
  if (!updated) throw new AppError("not_found", "Connector not found.", 404);
  return updated;
};

export const loadConnectorExecutionCredentials = async (
  db: DatabaseAdapter,
  workspaceId: string,
  connectorId: string,
  env: ConnectorCredentialEnvironment,
): Promise<{ row: ConnectorRow; credentials: ConnectorDesktopCredentials }> => {
  const row = await getConnectorRow(db, workspaceId, connectorId);
  if (!row) throw new AppError("not_found", "Connector not found.", 404);
  const secrets = await decryptConnectorSecrets(row.secrets_encrypted, env);
  return {
    row,
    credentials: {
      connectorId: row.id,
      providerId: row.provider_id,
      config: safeParseJsonObject(row.config_json),
      secrets,
    },
  };
};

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

const assertBindingDirectionSupported = (
  manifest: ConnectorManifest,
  direction: ConnectorBindingDirection,
) => {
  if ((direction === "pull" || direction === "bidirectional") && !manifest.capabilities.includes("pull")) {
    throw new AppError("connector_capability_unsupported", "This connector does not support pulling.", 400);
  }
  if ((direction === "push" || direction === "bidirectional") && !manifest.capabilities.includes("push")) {
    throw new AppError("connector_capability_unsupported", "This connector does not support pushing or bidirectional sync.", 400);
  }
};

export const createConnectorBindingRecord = async (
  db: DatabaseAdapter,
  workspaceId: string,
  connectorId: string,
  registry: ConnectorRegistry,
  input: {
    name: string;
    direction: ConnectorBindingDirection;
    notebookId: string;
    config?: Record<string, unknown>;
    defaultTags?: string[];
    scheduleCron?: string | null;
    scheduleTimezone?: string;
    executorDeviceId?: string | null;
    missedRunPolicy?: ConnectorMissedRunPolicy;
    isEnabled?: boolean;
  },
  actor: AuditActor,
): Promise<ConnectorBindingSummary> => {
  const connector = await getConnectorRow(db, workspaceId, connectorId);
  if (!connector) throw new AppError("not_found", "Connector not found.", 404);
  const notebook = await db.prepare(
    `SELECT id FROM notebooks WHERE workspace_id = ? AND id = ?`,
  ).bind(workspaceId, input.notebookId).first<{ id: string }>();
  if (!notebook) throw new AppError("not_found", "Target notebook not found.", 404);

  const manifest = registry.requireManifest(connector.provider_id);
  const direction = input.direction ?? "pull";
  assertBindingDirectionSupported(manifest, direction);
  const validatedConfig = validateBindingConfig(manifest, input.config, { direction });
  const legacyDirection: ConnectorMemoLinkDirection = direction === "push" ? "push" : "pull";
  const scheduleCron = input.scheduleCron?.trim() || null;
  const scheduleTimezone = input.scheduleTimezone?.trim() || "UTC";
  if (scheduleCron && !validateConnectorCronSchedule(scheduleCron, scheduleTimezone)) {
    throw new AppError("invalid_schedule", "Invalid cron expression or timezone.", 400);
  }
  const executorDeviceId = scheduleCron ? (input.executorDeviceId?.trim() || null) : null;
  const defaultTags = normalizeTags(input.defaultTags ?? []);
  const id = createId("cbind");
  const now = isoNow();

  await db.batch([
    db.prepare(
      `INSERT INTO connector_bindings (
         id, workspace_id, connector_id, name, direction, sync_mode, notebook_id, config_json,
         default_tags_json, sync_cursor, schedule_cron, schedule_timezone,
         executor_device_id, missed_run_policy, is_enabled, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      id,
      workspaceId,
      connectorId,
      input.name.trim(),
      legacyDirection,
      direction,
      input.notebookId,
      JSON.stringify(validatedConfig),
      JSON.stringify(defaultTags),
      scheduleCron,
      scheduleTimezone,
      executorDeviceId,
      input.missedRunPolicy ?? "run-once",
      input.isEnabled === false ? 0 : 1,
      now,
      now,
    ),
    auditStatement(db, actor.actorType, actor.actorId, "connector.binding.create", "connector_binding", id, {
      connectorId,
      notebookId: input.notebookId,
      direction,
    }),
  ]);

  const row = await getConnectorBindingRow(db, workspaceId, connectorId, id);
  if (!row) throw new AppError("internal_error", "Failed to load connector binding.", 500);
  return mapConnectorBindingRow(row, null);
};

export const updateConnectorBindingRecord = async (
  db: DatabaseAdapter,
  workspaceId: string,
  connectorId: string,
  bindingId: string,
  registry: ConnectorRegistry,
  input: {
    name?: string;
    direction?: ConnectorBindingDirection;
    notebookId?: string;
    config?: Record<string, unknown>;
    defaultTags?: string[];
    syncCursor?: string | null;
    scheduleCron?: string | null;
    scheduleTimezone?: string;
    executorDeviceId?: string | null;
    missedRunPolicy?: ConnectorMissedRunPolicy;
    isEnabled?: boolean;
  },
  actor: AuditActor,
): Promise<ConnectorBindingSummary> => {
  const connector = await getConnectorRow(db, workspaceId, connectorId);
  if (!connector) throw new AppError("not_found", "Connector not found.", 404);
  const existing = await getConnectorBindingRow(db, workspaceId, connectorId, bindingId);
  if (!existing) throw new AppError("not_found", "Connector binding not found.", 404);

  const nextNotebookId = input.notebookId ?? existing.notebook_id;
  if (input.notebookId && input.notebookId !== existing.notebook_id) {
    const notebook = await db.prepare(
      `SELECT id FROM notebooks WHERE workspace_id = ? AND id = ?`,
    ).bind(workspaceId, input.notebookId).first<{ id: string }>();
    if (!notebook) throw new AppError("not_found", "Target notebook not found.", 404);
  }

  const manifest = registry.requireManifest(connector.provider_id);
  const nextDirection = input.direction ?? resolveBindingDirection(existing);
  assertBindingDirectionSupported(manifest, nextDirection);
  const legacyDirection: ConnectorMemoLinkDirection = nextDirection === "push" ? "push" : "pull";
  const rawConfig = input.config !== undefined ? input.config : safeParseJsonObject(existing.config_json);
  const nextConfig = (input.config !== undefined || input.direction !== undefined)
    ? validateBindingConfig(manifest, rawConfig, { direction: nextDirection })
    : safeParseJsonObject(existing.config_json);
  const nextCron = input.scheduleCron !== undefined
    ? (input.scheduleCron?.trim() || null)
    : existing.schedule_cron;
  const nextTimezone = input.scheduleTimezone?.trim() || existing.schedule_timezone;
  if (nextCron && !validateConnectorCronSchedule(nextCron, nextTimezone)) {
    throw new AppError("invalid_schedule", "Invalid cron expression or timezone.", 400);
  }
  const nextDeviceId = nextCron
    ? (input.executorDeviceId !== undefined ? (input.executorDeviceId?.trim() || null) : existing.executor_device_id)
    : null;
  const nextTags = input.defaultTags !== undefined
    ? normalizeTags(input.defaultTags)
    : safeParseStringArray(existing.default_tags_json);
  const nextCursor = input.syncCursor !== undefined ? input.syncCursor : existing.sync_cursor;
  const now = isoNow();

  await db.batch([
    db.prepare(
      `UPDATE connector_bindings
       SET name = ?, direction = ?, sync_mode = ?, notebook_id = ?, config_json = ?, default_tags_json = ?, sync_cursor = ?,
           schedule_cron = ?, schedule_timezone = ?, executor_device_id = ?,
           missed_run_policy = ?, is_enabled = ?, updated_at = ?
       WHERE workspace_id = ? AND connector_id = ? AND id = ?`,
    ).bind(
      input.name?.trim() || existing.name,
      legacyDirection,
      nextDirection,
      nextNotebookId,
      JSON.stringify(nextConfig),
      JSON.stringify(nextTags),
      nextCursor,
      nextCron,
      nextTimezone,
      nextDeviceId,
      input.missedRunPolicy ?? existing.missed_run_policy,
      input.isEnabled === undefined ? existing.is_enabled : (input.isEnabled ? 1 : 0),
      now,
      workspaceId,
      connectorId,
      bindingId,
    ),
    auditStatement(db, actor.actorType, actor.actorId, "connector.binding.update", "connector_binding", bindingId, {
      connectorId,
      direction: nextDirection,
    }),
  ]);

  const updated = await getConnectorBindingRow(db, workspaceId, connectorId, bindingId);
  if (!updated) throw new AppError("not_found", "Connector binding not found.", 404);
  return mapConnectorBindingRow(updated, null);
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
