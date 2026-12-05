import type { ConnectorRegistry } from "@edgeever/connectors";
import {
  ConnectorBindingCreateSchema,
  ConnectorBindingUpdateSchema,
  ConnectorCreateSchema,
  ConnectorUpdateSchema,
} from "@edgeever/shared";
import type { AppContext, AuthContext } from "./api-context";
import { AppError } from "./app-error";
import { auditStatement } from "./audit";
import {
  createConnectorBindingRecord,
  createConnectorRecord,
  createConnectorRunRow,
  finishConnectorRunRow,
  getConnectorBindingRow,
  getConnectorRow,
  ingestConnectorDocuments,
  listMemoConnectorLinks,
  listWorkspaceConnectors,
  loadConnectorExecutionCredentials,
  recordConnectorStatus,
  resolveConnectorRegistry,
  resolvePrimaryConnectorEncryptionKey,
  resolveServerConnectorRuntime,
  toConnectorApiError,
  updateConnectorBindingRecord,
  updateConnectorRecord,
  upsertMemoConnectorLink,
} from "./connector-service";
import { getOptionalString, getRequiredString } from "./mcp-json-rpc";
import { getMemoDetail } from "./memo-service";
import { assertScope, getActorLabel, getAuditActor } from "./request-auth";

export const CONNECTOR_MCP_TOOL_NAMES = new Set([
  "list_connector_providers",
  "list_connectors",
  "create_connector",
  "update_connector",
  "delete_connector",
  "test_connector",
  "browse_connector",
  "create_connector_binding",
  "update_connector_binding",
  "delete_connector_binding",
  "run_connector_binding",
  "list_memo_connector_links",
  "push_memo_to_connector",
]);

export const CONNECTOR_MCP_TOOL_DEFINITIONS = [
  {
    name: "list_connector_providers",
    description:
      "List available external connector providers (such as Notion, Feishu Docs, and Email IMAP), including their declarative credentialFields, bindingFields, pushTargetFields, supported runtimes, and capabilities. Always call this before create_connector or create_connector_binding to discover exact field keys.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: "list_connectors",
    description:
      "List configured external connectors, their sync bindings, health status, and recent runs in the authenticated user's workspace. Secret values are never returned (only configuredSecretKeys).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: "create_connector",
    description:
      "Create and configure an external connector (such as Notion, Feishu Docs, or Email IMAP) in the workspace. Call list_connector_providers first to inspect required config and secrets fields. Secrets are encrypted at rest and never returned.",
    inputSchema: {
      type: "object",
      required: ["providerId", "name"],
      additionalProperties: false,
      properties: {
        providerId: { type: "string", minLength: 1, maxLength: 64, description: "Provider ID from list_connector_providers (e.g. 'notion', 'feishu-docs', 'email-imap')." },
        name: { type: "string", minLength: 1, maxLength: 120, description: "Human-readable display name for this connector." },
        config: { type: "object", description: "Non-secret configuration fields defined by provider credentialFields." },
        secrets: { type: "object", description: "Write-only secret fields (e.g. integrationToken, appSecret, password). Encrypted at rest." },
        isEnabled: { type: "boolean", description: "Whether the connector is enabled. Defaults to true." },
      },
    },
  },
  {
    name: "update_connector",
    description:
      "Update an existing connector's name, non-secret config, enabled state, or rotate its secrets. Omitted secret fields preserve previously saved secrets.",
    inputSchema: {
      type: "object",
      required: ["connectorId"],
      additionalProperties: false,
      properties: {
        connectorId: { type: "string", minLength: 1 },
        name: { type: "string", minLength: 1, maxLength: 120 },
        config: { type: "object" },
        secrets: { type: "object", description: "Write-only secret fields to update. Omit keys to keep existing saved secrets." },
        isEnabled: { type: "boolean" },
      },
    },
  },
  {
    name: "delete_connector",
    description:
      "Delete a connector and its bindings/run logs. Previously imported memos remain untouched in EdgeEver.",
    inputSchema: {
      type: "object",
      required: ["connectorId"],
      additionalProperties: false,
      properties: {
        connectorId: { type: "string", minLength: 1 },
      },
    },
  },
  {
    name: "test_connector",
    description:
      "Verify connectivity and credentials for a server-executable connector (such as Notion or Feishu Docs) and persist its health status. Desktop-only connectors (such as Email IMAP) must be tested from the desktop app.",
    inputSchema: {
      type: "object",
      required: ["connectorId"],
      additionalProperties: false,
      properties: {
        connectorId: { type: "string", minLength: 1 },
      },
    },
  },
  {
    name: "browse_connector",
    description:
      "Browse remote pages, folders, or documents from a configured connector (such as Notion or Feishu Docs) without importing them yet.",
    inputSchema: {
      type: "object",
      required: ["connectorId"],
      additionalProperties: false,
      properties: {
        connectorId: { type: "string", minLength: 1 },
        query: { type: "string", maxLength: 200 },
        parentId: { type: "string", maxLength: 512 },
        cursor: { type: "string", maxLength: 512 },
        limit: { type: "integer", minimum: 1, maximum: 50 },
      },
    },
  },
  {
    name: "create_connector_binding",
    description:
      "Create a sync binding connecting an external connector to a destination EdgeEver notebook, with optional provider filters, default tags, and desktop cron schedule.",
    inputSchema: {
      type: "object",
      required: ["connectorId", "name", "notebookId"],
      additionalProperties: false,
      properties: {
        connectorId: { type: "string", minLength: 1 },
        name: { type: "string", minLength: 1, maxLength: 120 },
        notebookId: { type: "string", minLength: 1, description: "Destination EdgeEver notebook ID." },
        config: { type: "object", description: "Provider-specific bindingFields (e.g. query, parentPageId, folderToken, wikiSpaceId, documentIds, mailbox, senderFilter, maxItems)." },
        defaultTags: { type: "array", maxItems: 20, items: { type: "string" } },
        scheduleCron: { type: "string", maxLength: 160, description: "Optional 5-field cron expression executed by the EdgeEver desktop app (e.g. '0 */6 * * *')." },
        scheduleTimezone: { type: "string", maxLength: 80, description: "IANA timezone for scheduleCron (e.g. 'Asia/Shanghai'). Defaults to 'UTC'." },
        executorDeviceId: { type: "string", minLength: 16, maxLength: 160, description: "Optional desktop device ID responsible for running scheduleCron." },
        missedRunPolicy: { type: "string", enum: ["run-once", "skip"] },
        isEnabled: { type: "boolean" },
      },
    },
  },
  {
    name: "update_connector_binding",
    description:
      "Update an existing connector sync binding (destination notebook, filter config, tags, sync cursor, or desktop schedule).",
    inputSchema: {
      type: "object",
      required: ["connectorId", "bindingId"],
      additionalProperties: false,
      properties: {
        connectorId: { type: "string", minLength: 1 },
        bindingId: { type: "string", minLength: 1 },
        name: { type: "string", minLength: 1, maxLength: 120 },
        notebookId: { type: "string", minLength: 1 },
        config: { type: "object" },
        defaultTags: { type: "array", maxItems: 20, items: { type: "string" } },
        syncCursor: { type: "string", maxLength: 512 },
        scheduleCron: { type: "string", maxLength: 160 },
        scheduleTimezone: { type: "string", maxLength: 80 },
        executorDeviceId: { type: "string", minLength: 16, maxLength: 160 },
        missedRunPolicy: { type: "string", enum: ["run-once", "skip"] },
        isEnabled: { type: "boolean" },
      },
    },
  },
  {
    name: "delete_connector_binding",
    description:
      "Delete a connector sync binding. Previously imported memos are kept.",
    inputSchema: {
      type: "object",
      required: ["connectorId", "bindingId"],
      additionalProperties: false,
      properties: {
        connectorId: { type: "string", minLength: 1 },
        bindingId: { type: "string", minLength: 1 },
      },
    },
  },
  {
    name: "run_connector_binding",
    description:
      "Run a server-executable connector binding immediately to pull remote documents (e.g. Notion pages or Feishu Docs) into EdgeEver memos with automatic deduplication.",
    inputSchema: {
      type: "object",
      required: ["connectorId", "bindingId"],
      additionalProperties: false,
      properties: {
        connectorId: { type: "string", minLength: 1 },
        bindingId: { type: "string", minLength: 1 },
        selectedExternalIds: { type: "array", maxItems: 50, items: { type: "string" }, description: "Optional explicit remote IDs or URLs to pull instead of searching." },
        limit: { type: "integer", minimum: 1, maximum: 50 },
      },
    },
  },
  {
    name: "list_memo_connector_links",
    description:
      "List external documents (e.g. Notion pages, Feishu Docs) linked to an EdgeEver memo.",
    inputSchema: {
      type: "object",
      required: ["memoId"],
      additionalProperties: false,
      properties: {
        memoId: { type: "string", minLength: 1 },
      },
    },
  },
  {
    name: "push_memo_to_connector",
    description:
      "Push an EdgeEver memo to a push-capable connector (such as Notion or Feishu Docs), either updating its already linked remote document or creating a new one. Refuses to overwrite remotely modified documents unless force is true.",
    inputSchema: {
      type: "object",
      required: ["memoId", "connectorId"],
      additionalProperties: false,
      properties: {
        memoId: { type: "string", minLength: 1 },
        connectorId: { type: "string", minLength: 1 },
        targetExternalId: { type: "string", maxLength: 512, description: "Optional explicit remote document/page ID to update." },
        force: { type: "boolean", description: "Force overwrite if the remote document was edited since the last sync. Defaults to false." },
        targetConfig: { type: "object", description: "Provider pushTargetFields when creating a new remote doc (e.g. parentPageId for Notion, folderToken for Feishu)." },
      },
    },
  },
] as const;

const parsePlainRecord = (value: unknown, label: string): Record<string, unknown> => {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new AppError("invalid_params", `${label} must be an object.`, 400);
  }
  return value as Record<string, unknown>;
};

const parseStringRecord = (value: unknown, label: string): Record<string, string> => {
  const raw = parsePlainRecord(value, label);
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(raw)) {
    if (typeof item !== "string") {
      throw new AppError("invalid_params", `${label}.${key} must be a string.`, 400);
    }
    out[key] = item;
  }
  return out;
};

export const callConnectorMcpTool = async (
  c: AppContext,
  auth: AuthContext,
  name: string,
  args: Record<string, unknown>,
  options: {
    assertWorkspaceResourcesAllowed: (resource: string) => void;
    assertMcpMutationAllowed: (env: AppContext["env"]) => void;
    registry?: ConnectorRegistry;
    fetch?: typeof globalThis.fetch;
  },
): Promise<Record<string, unknown>> => {
  const registry = resolveConnectorRegistry(c.env, options.registry);
  const db = c.env.storage.db;

  try {
    switch (name) {
      case "list_connector_providers": {
        assertScope(auth, "read:memos");
        options.assertWorkspaceResourcesAllowed("connectors");
        return {
          runtime: resolveServerConnectorRuntime(c.env),
          encryptionConfigured: Boolean(resolvePrimaryConnectorEncryptionKey(c.env)),
          providers: registry.listManifests(),
        };
      }
      case "list_connectors": {
        assertScope(auth, "read:memos");
        options.assertWorkspaceResourcesAllowed("connectors");
        return await listWorkspaceConnectors(
          db,
          auth.workspaceId,
          Boolean(resolvePrimaryConnectorEncryptionKey(c.env)),
        );
      }
      case "create_connector": {
        assertScope(auth, "write:memos");
        options.assertWorkspaceResourcesAllowed("connectors");
        options.assertMcpMutationAllowed(c.env);
        const parsed = ConnectorCreateSchema.safeParse({
          providerId: args.providerId,
          name: args.name,
          config: parsePlainRecord(args.config, "config"),
          secrets: parseStringRecord(args.secrets, "secrets"),
          isEnabled: args.isEnabled ?? true,
        });
        if (!parsed.success) {
          throw new AppError("invalid_params", parsed.error.issues[0]?.message ?? "Invalid connector parameters.", 400);
        }
        const connector = await createConnectorRecord(
          db,
          auth.workspaceId,
          c.env,
          registry,
          parsed.data,
          getAuditActor(c),
        );
        return { connector };
      }
      case "update_connector": {
        assertScope(auth, "write:memos");
        options.assertWorkspaceResourcesAllowed("connectors");
        options.assertMcpMutationAllowed(c.env);
        const connectorId = getRequiredString(args.connectorId, "connectorId");
        const parsed = ConnectorUpdateSchema.safeParse({
          name: args.name,
          config: args.config !== undefined ? parsePlainRecord(args.config, "config") : undefined,
          secrets: args.secrets !== undefined ? parseStringRecord(args.secrets, "secrets") : undefined,
          isEnabled: args.isEnabled,
        });
        if (!parsed.success) {
          throw new AppError("invalid_params", parsed.error.issues[0]?.message ?? "Invalid connector update.", 400);
        }
        const connector = await updateConnectorRecord(
          db,
          auth.workspaceId,
          connectorId,
          c.env,
          registry,
          parsed.data,
          getAuditActor(c),
        );
        return { connector };
      }
      case "delete_connector": {
        assertScope(auth, "write:memos");
        options.assertWorkspaceResourcesAllowed("connectors");
        options.assertMcpMutationAllowed(c.env);
        const connectorId = getRequiredString(args.connectorId, "connectorId");
        const existing = await getConnectorRow(db, auth.workspaceId, connectorId);
        if (!existing) throw new AppError("not_found", "Connector not found.", 404);
        const actor = getAuditActor(c);
        await db.batch([
          db.prepare(`DELETE FROM connectors WHERE workspace_id = ? AND id = ?`)
            .bind(auth.workspaceId, connectorId),
          auditStatement(db, actor.actorType, actor.actorId, "connector.delete", "connector", connectorId, {
            providerId: existing.provider_id,
          }),
        ]);
        return { deleted: true, connectorId };
      }
      case "test_connector": {
        assertScope(auth, "read:memos");
        options.assertWorkspaceResourcesAllowed("connectors");
        const connectorId = getRequiredString(args.connectorId, "connectorId");
        const { row, credentials } = await loadConnectorExecutionCredentials(db, auth.workspaceId, connectorId, c.env);
        const provider = registry.requireProvider(row.provider_id, resolveServerConnectorRuntime(c.env));
        try {
          const result = await provider.testConnection({
            config: credentials.config,
            secrets: credentials.secrets,
            fetch: options.fetch,
          });
          await recordConnectorStatus(db, auth.workspaceId, connectorId, {
            ok: result.ok,
            accountLabel: result.accountLabel ?? null,
            errorMessage: result.ok ? null : (result.detail ?? "Connection test failed."),
          });
          return { ...result };
        } catch (error) {
          const mapped = toConnectorApiError(error);
          await recordConnectorStatus(db, auth.workspaceId, connectorId, {
            ok: false,
            errorMessage: mapped.message,
          }).catch(() => {});
          throw mapped;
        }
      }
      case "browse_connector": {
        assertScope(auth, "read:memos");
        options.assertWorkspaceResourcesAllowed("connectors");
        const connectorId = getRequiredString(args.connectorId, "connectorId");
        const { row, credentials } = await loadConnectorExecutionCredentials(db, auth.workspaceId, connectorId, c.env);
        const provider = registry.requireProvider(row.provider_id, resolveServerConnectorRuntime(c.env));
        if (!provider.browse) {
          throw new AppError("connector_capability_unsupported", "This connector does not support browsing.", 400);
        }
        const limit = typeof args.limit === "number" && Number.isInteger(args.limit)
          ? Math.max(1, Math.min(args.limit, 50))
          : 30;
        const result = await provider.browse({
          config: credentials.config,
          secrets: credentials.secrets,
          fetch: options.fetch,
        }, {
          query: getOptionalString(args.query) ?? undefined,
          parentId: getOptionalString(args.parentId) ?? undefined,
          cursor: getOptionalString(args.cursor) ?? undefined,
          limit,
        });
        return { items: result.items, nextCursor: result.nextCursor ?? null };
      }
      case "create_connector_binding": {
        assertScope(auth, "write:memos");
        options.assertWorkspaceResourcesAllowed("connectors");
        options.assertMcpMutationAllowed(c.env);
        const connectorId = getRequiredString(args.connectorId, "connectorId");
        const parsed = ConnectorBindingCreateSchema.safeParse({
          name: args.name,
          direction: "pull",
          notebookId: args.notebookId,
          config: parsePlainRecord(args.config, "config"),
          defaultTags: args.defaultTags ?? [],
          scheduleCron: args.scheduleCron ?? null,
          scheduleTimezone: args.scheduleTimezone ?? "UTC",
          executorDeviceId: args.executorDeviceId ?? null,
          missedRunPolicy: args.missedRunPolicy ?? "run-once",
          isEnabled: args.isEnabled ?? true,
        });
        if (!parsed.success) {
          throw new AppError("invalid_params", parsed.error.issues[0]?.message ?? "Invalid binding parameters.", 400);
        }
        const binding = await createConnectorBindingRecord(
          db,
          auth.workspaceId,
          connectorId,
          registry,
          parsed.data,
          getAuditActor(c),
        );
        return { binding };
      }
      case "update_connector_binding": {
        assertScope(auth, "write:memos");
        options.assertWorkspaceResourcesAllowed("connectors");
        options.assertMcpMutationAllowed(c.env);
        const connectorId = getRequiredString(args.connectorId, "connectorId");
        const bindingId = getRequiredString(args.bindingId, "bindingId");
        const parsed = ConnectorBindingUpdateSchema.safeParse({
          name: args.name,
          notebookId: args.notebookId,
          config: args.config !== undefined ? parsePlainRecord(args.config, "config") : undefined,
          defaultTags: args.defaultTags,
          syncCursor: args.syncCursor,
          scheduleCron: args.scheduleCron,
          scheduleTimezone: args.scheduleTimezone,
          executorDeviceId: args.executorDeviceId,
          missedRunPolicy: args.missedRunPolicy,
          isEnabled: args.isEnabled,
        });
        if (!parsed.success) {
          throw new AppError("invalid_params", parsed.error.issues[0]?.message ?? "Invalid binding update.", 400);
        }
        const binding = await updateConnectorBindingRecord(
          db,
          auth.workspaceId,
          connectorId,
          bindingId,
          registry,
          parsed.data,
          getAuditActor(c),
        );
        return { binding };
      }
      case "delete_connector_binding": {
        assertScope(auth, "write:memos");
        options.assertWorkspaceResourcesAllowed("connectors");
        options.assertMcpMutationAllowed(c.env);
        const connectorId = getRequiredString(args.connectorId, "connectorId");
        const bindingId = getRequiredString(args.bindingId, "bindingId");
        const existing = await getConnectorBindingRow(db, auth.workspaceId, connectorId, bindingId);
        if (!existing) throw new AppError("not_found", "Connector binding not found.", 404);
        const actor = getAuditActor(c);
        await db.batch([
          db.prepare(`DELETE FROM connector_bindings WHERE workspace_id = ? AND connector_id = ? AND id = ?`)
            .bind(auth.workspaceId, connectorId, bindingId),
          auditStatement(db, actor.actorType, actor.actorId, "connector.binding.delete", "connector_binding", bindingId, {
            connectorId,
          }),
        ]);
        return { deleted: true, bindingId };
      }
      case "run_connector_binding": {
        assertScope(auth, "write:memos");
        options.assertWorkspaceResourcesAllowed("connectors");
        options.assertMcpMutationAllowed(c.env);
        const connectorId = getRequiredString(args.connectorId, "connectorId");
        const bindingId = getRequiredString(args.bindingId, "bindingId");
        const { row, credentials } = await loadConnectorExecutionCredentials(db, auth.workspaceId, connectorId, c.env);
        const binding = await getConnectorBindingRow(db, auth.workspaceId, connectorId, bindingId);
        if (!binding) throw new AppError("not_found", "Connector binding not found.", 404);
        const provider = registry.requireProvider(row.provider_id, resolveServerConnectorRuntime(c.env));
        if (!provider.pull) {
          throw new AppError("connector_capability_unsupported", "This connector does not support pulling.", 400);
        }
        const selectedExternalIds = Array.isArray(args.selectedExternalIds)
          ? args.selectedExternalIds.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 50)
          : undefined;
        const limit = typeof args.limit === "number" && Number.isInteger(args.limit)
          ? Math.max(1, Math.min(args.limit, 50))
          : undefined;
        const bindingConfig = JSON.parse(binding.config_json) as Record<string, unknown>;
        const pulled = await provider.pull({
          config: credentials.config,
          secrets: credentials.secrets,
          fetch: options.fetch,
        }, {
          bindingConfig,
          cursor: selectedExternalIds?.length ? null : binding.sync_cursor,
          selectedExternalIds,
          limit,
        });
        const ingested = await ingestConnectorDocuments(db, auth.workspaceId, {
          connector: row,
          binding,
          triggerType: "manual",
          documents: pulled.documents,
          nextCursor: pulled.nextCursor,
          actor: getAuditActor(c),
          actorLabel: getActorLabel(c),
        });
        return { ...ingested };
      }
      case "list_memo_connector_links": {
        assertScope(auth, "read:memos");
        options.assertWorkspaceResourcesAllowed("connectors");
        const memoId = getRequiredString(args.memoId, "memoId");
        const memo = await getMemoDetail(db, auth.workspaceId, memoId, false);
        if (!memo) throw new AppError("not_found", "Memo not found.", 404);
        return { links: await listMemoConnectorLinks(db, auth.workspaceId, memoId) };
      }
      case "push_memo_to_connector": {
        assertScope(auth, "write:memos");
        options.assertWorkspaceResourcesAllowed("connectors");
        options.assertMcpMutationAllowed(c.env);
        const memoId = getRequiredString(args.memoId, "memoId");
        const connectorId = getRequiredString(args.connectorId, "connectorId");
        const memo = await getMemoDetail(db, auth.workspaceId, memoId, false);
        if (!memo) throw new AppError("not_found", "Memo not found.", 404);
        const { row, credentials } = await loadConnectorExecutionCredentials(db, auth.workspaceId, connectorId, c.env);
        const provider = registry.requireProvider(row.provider_id, resolveServerConnectorRuntime(c.env));
        if (!provider.push) {
          throw new AppError("connector_capability_unsupported", "This connector does not support pushing.", 400);
        }
        const targetExternalIdArg = getOptionalString(args.targetExternalId) ?? undefined;
        const existingLinks = await listMemoConnectorLinks(db, auth.workspaceId, memoId);
        const matchedLink = targetExternalIdArg
          ? existingLinks.find((item) => item.connectorId === connectorId && item.externalId === targetExternalIdArg)
          : existingLinks.find((item) => item.connectorId === connectorId);
        const targetExternalId = targetExternalIdArg ?? matchedLink?.externalId;

        const run = await createConnectorRunRow(db, {
          workspaceId: auth.workspaceId,
          connectorId,
          triggerType: "push",
        });
        try {
          const pushed = await provider.push({
            config: credentials.config,
            secrets: credentials.secrets,
            fetch: options.fetch,
          }, {
            memoId: memo.id,
            title: memo.title || "Untitled",
            markdown: memo.contentMarkdown,
            tags: memo.tags,
            targetExternalId,
            expectedRevision: matchedLink?.remoteRevision ?? null,
            force: args.force === true,
            targetConfig: args.targetConfig !== undefined ? parsePlainRecord(args.targetConfig, "targetConfig") : undefined,
          });
          const link = await upsertMemoConnectorLink(db, auth.workspaceId, {
            connector: row,
            memoId: memo.id,
            externalId: pushed.externalId,
            externalUrl: pushed.externalUrl,
            revision: pushed.revision,
            updatedAt: pushed.updatedAt,
            contentHash: memo.contentHash,
            direction: "push",
          });
          const finishedRun = await finishConnectorRunRow(db, auth.workspaceId, run.id, {
            status: "succeeded",
            itemsFetched: 1,
            itemsCreated: pushed.created ? 1 : 0,
            itemsUpdated: pushed.created ? 0 : 1,
          });
          await recordConnectorStatus(db, auth.workspaceId, connectorId, { ok: true });
          return { link, created: pushed.created, run: finishedRun };
        } catch (error) {
          const mapped = toConnectorApiError(error);
          await finishConnectorRunRow(db, auth.workspaceId, run.id, {
            status: "failed",
            errorMessage: mapped.message,
          }).catch(() => {});
          throw mapped;
        }
      }
      default:
        throw new Error(`Unknown connector MCP tool: ${name}`);
    }
  } catch (error) {
    throw toConnectorApiError(error);
  }
};
