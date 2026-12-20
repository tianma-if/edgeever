import {
  splitAndValidateCredentialInput,
  validateBindingConfig,
  type ConnectorManifest,
  type ConnectorRegistry,
} from "@edgeever/connectors";
import {
  normalizeTags,
  type ConnectorBindingDirection,
  type ConnectorBindingSummary,
  type ConnectorDesktopCredentials,
  type ConnectorMemoLinkDirection,
  type ConnectorMissedRunPolicy,
  type ConnectorRecordSummary,
  type ConnectorRunSummary,
} from "@edgeever/shared";
import type { AuditActor } from "./api-context";
import { AppError } from "./app-error";
import { auditStatement } from "./audit";
import {
  decryptConnectorSecrets,
  encryptConnectorSecrets,
  getConnectorBindingRow,
  getConnectorRow,
  mapConnectorBindingRow,
  mapConnectorRow,
  mapConnectorRunRow,
  resolveBindingDirection,
  resolvePrimaryConnectorEncryptionKey,
  safeParseJsonObject,
  safeParseStringArray,
  validateConnectorCronSchedule,
  type ConnectorBindingRow,
  type ConnectorCredentialEnvironment,
  type ConnectorRow,
  type ConnectorRunRow,
} from "./connector-core";
import { createId, isoNow } from "./entity-utils";
import type { DatabaseAdapter } from "./storage-contract";

export {
  CONNECTOR_RUN_RETENTION_LIMIT,
  computeConnectorSyncHash,
  createConnectorRunRow,
  decryptConnectorSecrets,
  defaultConnectorRegistry,
  encryptConnectorSecrets,
  finishConnectorRunRow,
  getConnectorBindingRow,
  getConnectorRow,
  mapConnectorBindingRow,
  mapConnectorMemoLinkRow,
  mapConnectorRow,
  mapConnectorRunRow,
  pruneConnectorRuns,
  recordConnectorStatus,
  resolveBindingDirection,
  resolveConnectorEncryptionKeys,
  resolveConnectorRegistry,
  resolvePrimaryConnectorEncryptionKey,
  resolveServerConnectorRuntime,
  toConnectorApiError,
  updateConnectorRunProgressRow,
  validateConnectorCronSchedule,
  type ConnectorBindingRow,
  type ConnectorCredentialEnvironment,
  type ConnectorMemoLinkRow,
  type ConnectorRow,
  type ConnectorRunRow,
} from "./connector-core";
export {
  applyConnectorBindingPushResults,
  applySingleMemoRemotePull,
  executeServerConnectorBindingRun,
  ingestConnectorDocuments,
  listConnectorBindingPushCandidates,
  listMemoConnectorLinks,
  upsertMemoConnectorLink,
  type ConnectorBindingPushResultItemInput,
} from "./connector-sync-service";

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
