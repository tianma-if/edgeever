import type { ConnectorRegistry } from "@edgeever/connectors";
import {
  ConnectorBindingClaimSchema,
  ConnectorBindingCreateSchema,
  ConnectorBindingIngestSchema,
  ConnectorBindingPushApplySchema,
  ConnectorBindingRunRequestSchema,
  ConnectorBindingUpdateSchema,
  ConnectorBrowseRequestSchema,
  ConnectorCreateSchema,
  ConnectorMemoLinkRecordSchema,
  ConnectorMemoPullApplySchema,
  ConnectorMemoPullSchema,
  ConnectorMemoPushSchema,
  ConnectorRunFinishSchema,
  ConnectorStatusReportSchema,
  ConnectorUpdateSchema,
} from "@edgeever/shared";
import { zValidator } from "@hono/zod-validator";
import type { Hono } from "hono";
import type { AppContext, AppEnv, Bindings } from "./api-context";
import { auditStatement } from "./audit";
import {
  applyConnectorBindingPushResults,
  applySingleMemoRemotePull,
  computeConnectorSyncHash,
  createConnectorBindingRecord,
  createConnectorRecord,
  createConnectorRunRow,
  executeServerConnectorBindingRun,
  finishConnectorRunRow,
  getConnectorBindingRow,
  getConnectorRow,
  ingestConnectorDocuments,
  listConnectorBindingPushCandidates,
  listMemoConnectorLinks,
  listWorkspaceConnectors,
  loadConnectorExecutionCredentials,
  mapConnectorRunRow,
  recordConnectorStatus,
  resolveConnectorRegistry,
  resolvePrimaryConnectorEncryptionKey,
  resolveServerConnectorRuntime,
  toConnectorApiError,
  updateConnectorBindingRecord,
  updateConnectorRecord,
  upsertMemoConnectorLink,
  type ConnectorRunRow,
} from "./connector-service";
import { apiError, forbidden, notFound } from "./http-errors";
import { getMemoDetail } from "./memo-service";
import { getActorLabel, getAuditActor, getWorkspaceId, requireUser } from "./request-auth";

type ConnectorRouteDependencies = {
  isDemoMode: (environment: Bindings) => boolean;
  registry?: ConnectorRegistry;
  fetch?: typeof globalThis.fetch;
};

const handleRouteError = (context: AppContext, error: unknown) => {
  const mapped = toConnectorApiError(error);
  return apiError(context, mapped.code, mapped.message, mapped.status);
};

export const registerConnectorRoutes = (
  app: Hono<AppEnv>,
  dependencies: ConnectorRouteDependencies,
) => {
  const getRegistry = (context: AppContext) => resolveConnectorRegistry(context.env, dependencies.registry);

  app.get("/api/v1/connectors/providers", (context) => {
    const denied = requireUser(context);
    if (denied) return denied;
    return context.json({
      runtime: resolveServerConnectorRuntime(context.env),
      encryptionConfigured: Boolean(resolvePrimaryConnectorEncryptionKey(context.env)),
      providers: getRegistry(context).listManifests(),
    });
  });

  app.get("/api/v1/connectors", async (context) => {
    const denied = requireUser(context);
    if (denied) return denied;
    const data = await listWorkspaceConnectors(
      context.env.storage.db,
      getWorkspaceId(context),
      Boolean(resolvePrimaryConnectorEncryptionKey(context.env)),
    );
    return context.json(data);
  });

  app.post(
    "/api/v1/connectors",
    zValidator("json", ConnectorCreateSchema),
    async (context) => {
      const denied = requireUser(context);
      if (denied) return denied;
      if (dependencies.isDemoMode(context.env)) {
        return forbidden(context, "Connectors cannot be modified in demo mode.");
      }
      try {
        const connector = await createConnectorRecord(
          context.env.storage.db,
          getWorkspaceId(context),
          context.env,
          getRegistry(context),
          context.req.valid("json"),
          getAuditActor(context),
        );
        return context.json({ connector }, 201);
      } catch (error) {
        return handleRouteError(context, error);
      }
    },
  );

  app.patch(
    "/api/v1/connectors/:id",
    zValidator("json", ConnectorUpdateSchema),
    async (context) => {
      const denied = requireUser(context);
      if (denied) return denied;
      if (dependencies.isDemoMode(context.env)) {
        return forbidden(context, "Connectors cannot be modified in demo mode.");
      }
      try {
        const connector = await updateConnectorRecord(
          context.env.storage.db,
          getWorkspaceId(context),
          context.req.param("id"),
          context.env,
          getRegistry(context),
          context.req.valid("json"),
          getAuditActor(context),
        );
        return context.json({ connector });
      } catch (error) {
        return handleRouteError(context, error);
      }
    },
  );

  app.delete("/api/v1/connectors/:id", async (context) => {
    const denied = requireUser(context);
    if (denied) return denied;
    if (dependencies.isDemoMode(context.env)) {
      return forbidden(context, "Connectors cannot be modified in demo mode.");
    }
    const workspaceId = getWorkspaceId(context);
    const id = context.req.param("id");
    const existing = await getConnectorRow(context.env.storage.db, workspaceId, id);
    if (!existing) return notFound(context, "Connector not found.");
    const actor = getAuditActor(context);
    await context.env.storage.db.batch([
      context.env.storage.db.prepare(
        `DELETE FROM connectors WHERE workspace_id = ? AND id = ?`,
      ).bind(workspaceId, id),
      auditStatement(context.env.storage.db, actor.actorType, actor.actorId, "connector.delete", "connector", id, {
        providerId: existing.provider_id,
      }),
    ]);
    return context.json({ deleted: true });
  });

  app.post("/api/v1/connectors/:id/test", async (context) => {
    const denied = requireUser(context);
    if (denied) return denied;
    const workspaceId = getWorkspaceId(context);
    const id = context.req.param("id");
    try {
      const { row, credentials } = await loadConnectorExecutionCredentials(
        context.env.storage.db,
        workspaceId,
        id,
        context.env,
      );
      const runtime = resolveServerConnectorRuntime(context.env);
      const provider = getRegistry(context).requireProvider(row.provider_id, runtime);
      const result = await provider.testConnection({
        config: credentials.config,
        secrets: credentials.secrets,
        fetch: dependencies.fetch,
      });
      await recordConnectorStatus(context.env.storage.db, workspaceId, id, {
        ok: result.ok,
        accountLabel: result.accountLabel ?? null,
        errorMessage: result.ok ? null : (result.detail ?? "Connection test failed."),
      });
      return context.json(result);
    } catch (error) {
      const mapped = toConnectorApiError(error);
      if (mapped.code !== "connector_runtime_unsupported" && mapped.status !== 404) {
        await recordConnectorStatus(context.env.storage.db, workspaceId, id, {
          ok: false,
          errorMessage: mapped.message,
        }).catch(() => {});
      }
      return apiError(context, mapped.code, mapped.message, mapped.status);
    }
  });

  app.post(
    "/api/v1/connectors/:id/status",
    zValidator("json", ConnectorStatusReportSchema),
    async (context) => {
      const denied = requireUser(context);
      if (denied) return denied;
      if (dependencies.isDemoMode(context.env)) {
        return forbidden(context, "Connectors cannot be modified in demo mode.");
      }
      const workspaceId = getWorkspaceId(context);
      const id = context.req.param("id");
      const existing = await getConnectorRow(context.env.storage.db, workspaceId, id);
      if (!existing) return notFound(context, "Connector not found.");
      const input = context.req.valid("json");
      await recordConnectorStatus(context.env.storage.db, workspaceId, id, input);
      return context.json({ ok: true });
    },
  );

  app.post("/api/v1/connectors/:id/desktop-credentials", async (context) => {
    const denied = requireUser(context);
    if (denied) return denied;
    context.header("Cache-Control", "no-store");
    try {
      const { credentials } = await loadConnectorExecutionCredentials(
        context.env.storage.db,
        getWorkspaceId(context),
        context.req.param("id"),
        context.env,
      );
      return context.json(credentials);
    } catch (error) {
      return handleRouteError(context, error);
    }
  });

  app.post(
    "/api/v1/connectors/:id/browse",
    zValidator("json", ConnectorBrowseRequestSchema),
    async (context) => {
      const denied = requireUser(context);
      if (denied) return denied;
      try {
        const { row, credentials } = await loadConnectorExecutionCredentials(
          context.env.storage.db,
          getWorkspaceId(context),
          context.req.param("id"),
          context.env,
        );
        const provider = getRegistry(context).requireProvider(row.provider_id, resolveServerConnectorRuntime(context.env));
        if (!provider.browse) {
          return apiError(context, "connector_capability_unsupported", "This connector does not support browsing.", 400);
        }
        const result = await provider.browse({
          config: credentials.config,
          secrets: credentials.secrets,
          fetch: dependencies.fetch,
        }, context.req.valid("json"));
        return context.json({ items: result.items, nextCursor: result.nextCursor ?? null });
      } catch (error) {
        return handleRouteError(context, error);
      }
    },
  );

  app.post(
    "/api/v1/connectors/:id/bindings",
    zValidator("json", ConnectorBindingCreateSchema),
    async (context) => {
      const denied = requireUser(context);
      if (denied) return denied;
      if (dependencies.isDemoMode(context.env)) {
        return forbidden(context, "Connector bindings cannot be modified in demo mode.");
      }
      try {
        const binding = await createConnectorBindingRecord(
          context.env.storage.db,
          getWorkspaceId(context),
          context.req.param("id"),
          getRegistry(context),
          context.req.valid("json"),
          getAuditActor(context),
        );
        return context.json({ binding }, 201);
      } catch (error) {
        return handleRouteError(context, error);
      }
    },
  );

  app.patch(
    "/api/v1/connectors/:id/bindings/:bindingId",
    zValidator("json", ConnectorBindingUpdateSchema),
    async (context) => {
      const denied = requireUser(context);
      if (denied) return denied;
      if (dependencies.isDemoMode(context.env)) {
        return forbidden(context, "Connector bindings cannot be modified in demo mode.");
      }
      try {
        const binding = await updateConnectorBindingRecord(
          context.env.storage.db,
          getWorkspaceId(context),
          context.req.param("id"),
          context.req.param("bindingId"),
          getRegistry(context),
          context.req.valid("json"),
          getAuditActor(context),
        );
        return context.json({ binding });
      } catch (error) {
        return handleRouteError(context, error);
      }
    },
  );

  app.delete("/api/v1/connectors/:id/bindings/:bindingId", async (context) => {
    const denied = requireUser(context);
    if (denied) return denied;
    if (dependencies.isDemoMode(context.env)) {
      return forbidden(context, "Connector bindings cannot be modified in demo mode.");
    }
    const workspaceId = getWorkspaceId(context);
    const connectorId = context.req.param("id");
    const bindingId = context.req.param("bindingId");
    const existing = await getConnectorBindingRow(context.env.storage.db, workspaceId, connectorId, bindingId);
    if (!existing) return notFound(context, "Connector binding not found.");
    const actor = getAuditActor(context);
    await context.env.storage.db.batch([
      context.env.storage.db.prepare(
        `DELETE FROM connector_bindings WHERE workspace_id = ? AND connector_id = ? AND id = ?`,
      ).bind(workspaceId, connectorId, bindingId),
      auditStatement(context.env.storage.db, actor.actorType, actor.actorId, "connector.binding.delete", "connector_binding", bindingId, {
        connectorId,
      }),
    ]);
    return context.json({ deleted: true });
  });

  app.post(
    "/api/v1/connectors/:id/bindings/:bindingId/run",
    zValidator("json", ConnectorBindingRunRequestSchema),
    async (context) => {
      const denied = requireUser(context);
      if (denied) return denied;
      if (dependencies.isDemoMode(context.env)) {
        return forbidden(context, "Connector sync cannot run in demo mode.");
      }
      const workspaceId = getWorkspaceId(context);
      const connectorId = context.req.param("id");
      const bindingId = context.req.param("bindingId");
      try {
        const { row, credentials } = await loadConnectorExecutionCredentials(
          context.env.storage.db,
          workspaceId,
          connectorId,
          context.env,
        );
        const binding = await getConnectorBindingRow(context.env.storage.db, workspaceId, connectorId, bindingId);
        if (!binding) return notFound(context, "Connector binding not found.");
        const provider = getRegistry(context).requireProvider(row.provider_id, resolveServerConnectorRuntime(context.env));
        const input = context.req.valid("json");
        const result = await executeServerConnectorBindingRun(context.env.storage.db, workspaceId, {
          connector: row,
          credentials,
          binding,
          provider,
          selectedExternalIds: input.selectedExternalIds,
          limit: input.limit,
          pullOnly: input.pullOnly,
          ignoreCursor: input.ignoreCursor,
          fetch: dependencies.fetch,
          actor: getAuditActor(context),
          actorLabel: getActorLabel(context),
        });
        return context.json(result);
      } catch (error) {
        return handleRouteError(context, error);
      }
    },
  );

  app.post(
    "/api/v1/connectors/:id/bindings/:bindingId/claim",
    zValidator("json", ConnectorBindingClaimSchema),
    async (context) => {
      const denied = requireUser(context);
      if (denied) return denied;
      const workspaceId = getWorkspaceId(context);
      const connectorId = context.req.param("id");
      const bindingId = context.req.param("bindingId");
      const binding = await getConnectorBindingRow(context.env.storage.db, workspaceId, connectorId, bindingId);
      if (!binding) return notFound(context, "Connector binding not found.");
      const input = context.req.valid("json");
      if (binding.executor_device_id && binding.executor_device_id !== input.executorDeviceId) {
        return forbidden(context, "This connector schedule is bound to another desktop device.");
      }
      try {
        const run = await createConnectorRunRow(context.env.storage.db, {
          workspaceId,
          connectorId,
          bindingId,
          triggerType: "scheduled",
          scheduledFor: input.scheduledFor,
          executorDeviceId: input.executorDeviceId,
        });
        return context.json({ run }, 201);
      } catch (error) {
        return handleRouteError(context, error);
      }
    },
  );

  app.post(
    "/api/v1/connectors/:id/bindings/:bindingId/ingest",
    zValidator("json", ConnectorBindingIngestSchema),
    async (context) => {
      const denied = requireUser(context);
      if (denied) return denied;
      if (dependencies.isDemoMode(context.env)) {
        return forbidden(context, "Connector ingest is disabled in demo mode.");
      }
      const workspaceId = getWorkspaceId(context);
      const connectorId = context.req.param("id");
      const bindingId = context.req.param("bindingId");
      const connector = await getConnectorRow(context.env.storage.db, workspaceId, connectorId);
      if (!connector) return notFound(context, "Connector not found.");
      const binding = await getConnectorBindingRow(context.env.storage.db, workspaceId, connectorId, bindingId);
      if (!binding) return notFound(context, "Connector binding not found.");
      const input = context.req.valid("json");
      try {
        const ingested = await ingestConnectorDocuments(context.env.storage.db, workspaceId, {
          connector,
          binding,
          runId: input.runId,
          triggerType: input.triggerType,
          executorDeviceId: input.executorDeviceId,
          documents: input.documents,
          nextCursor: input.nextCursor,
          keepOpen: input.keepOpen,
          actor: getAuditActor(context),
          actorLabel: getActorLabel(context),
        });
        return context.json(ingested);
      } catch (error) {
        return handleRouteError(context, error);
      }
    },
  );

  app.get("/api/v1/connectors/:id/bindings/:bindingId/push-candidates", async (context) => {
    const denied = requireUser(context);
    if (denied) return denied;
    const workspaceId = getWorkspaceId(context);
    const connectorId = context.req.param("id");
    const bindingId = context.req.param("bindingId");
    const connector = await getConnectorRow(context.env.storage.db, workspaceId, connectorId);
    if (!connector) return notFound(context, "Connector not found.");
    const binding = await getConnectorBindingRow(context.env.storage.db, workspaceId, connectorId, bindingId);
    if (!binding) return notFound(context, "Connector binding not found.");
    const rawLimit = context.req.query("limit");
    const parsedLimit = rawLimit ? Number.parseInt(rawLimit, 10) : undefined;
    const limit = parsedLimit && Number.isFinite(parsedLimit) && parsedLimit > 0
      ? Math.min(parsedLimit, 50)
      : undefined;
    try {
      const manifest = getRegistry(context).requireManifest(connector.provider_id);
      const candidates = await listConnectorBindingPushCandidates(
        context.env.storage.db,
        workspaceId,
        connector,
        binding,
        manifest,
        limit,
      );
      return context.json({ candidates });
    } catch (error) {
      return handleRouteError(context, error);
    }
  });

  app.post(
    "/api/v1/connectors/:id/bindings/:bindingId/push-results",
    zValidator("json", ConnectorBindingPushApplySchema),
    async (context) => {
      const denied = requireUser(context);
      if (denied) return denied;
      if (dependencies.isDemoMode(context.env)) {
        return forbidden(context, "Connector push is disabled in demo mode.");
      }
      const workspaceId = getWorkspaceId(context);
      const connectorId = context.req.param("id");
      const bindingId = context.req.param("bindingId");
      const connector = await getConnectorRow(context.env.storage.db, workspaceId, connectorId);
      if (!connector) return notFound(context, "Connector not found.");
      const binding = await getConnectorBindingRow(context.env.storage.db, workspaceId, connectorId, bindingId);
      if (!binding) return notFound(context, "Connector binding not found.");
      const input = context.req.valid("json");
      try {
        const result = await applyConnectorBindingPushResults(context.env.storage.db, workspaceId, {
          connector,
          binding,
          runId: input.runId,
          triggerType: input.triggerType,
          executorDeviceId: input.executorDeviceId,
          results: input.results,
          nextCursor: input.nextCursor,
        });
        return context.json(result);
      } catch (error) {
        return handleRouteError(context, error);
      }
    },
  );

  app.post(
    "/api/v1/connectors/:id/bindings/:bindingId/runs/:runId/finish",
    zValidator("json", ConnectorRunFinishSchema),
    async (context) => {
      const denied = requireUser(context);
      if (denied) return denied;
      const workspaceId = getWorkspaceId(context);
      const connectorId = context.req.param("id");
      const bindingId = context.req.param("bindingId");
      const runId = context.req.param("runId");
      const input = context.req.valid("json");
      try {
        const run = await finishConnectorRunRow(context.env.storage.db, workspaceId, runId, {
          status: input.status,
          itemsFetched: input.itemsFetched,
          itemsCreated: input.itemsCreated,
          itemsUpdated: input.itemsUpdated,
          itemsSkipped: input.itemsSkipped,
          itemsPushed: input.itemsPushed,
          itemsConflicted: input.itemsConflicted,
          errorMessage: input.errorMessage,
          bindingId,
          nextCursor: input.nextCursor,
        });
        await recordConnectorStatus(context.env.storage.db, workspaceId, connectorId, {
          ok: input.status === "succeeded",
          errorMessage: input.status === "failed" ? (input.errorMessage ?? "Connector run failed.") : null,
        }).catch(() => {});
        return context.json({ run });
      } catch (error) {
        return handleRouteError(context, error);
      }
    },
  );

  app.get("/api/v1/connectors/:id/runs", async (context) => {
    const denied = requireUser(context);
    if (denied) return denied;
    const workspaceId = getWorkspaceId(context);
    const connectorId = context.req.param("id");
    const rows = await context.env.storage.db.prepare(
      `SELECT id, workspace_id, connector_id, binding_id, trigger_type, scheduled_for,
              executor_device_id, status, items_fetched, items_created, items_updated,
              items_skipped, items_pushed, items_conflicted, error_message, started_at, finished_at
       FROM connector_runs
       WHERE workspace_id = ? AND connector_id = ?
       ORDER BY started_at DESC
       LIMIT 30`,
    ).bind(workspaceId, connectorId).all<ConnectorRunRow>();
    return context.json({ runs: rows.results.map(mapConnectorRunRow) });
  });

  app.get("/api/v1/memos/:memoId/connector-links", async (context) => {
    const denied = requireUser(context);
    if (denied) return denied;
    const links = await listMemoConnectorLinks(
      context.env.storage.db,
      getWorkspaceId(context),
      context.req.param("memoId"),
    );
    return context.json({ links });
  });

  app.post(
    "/api/v1/memos/:memoId/connectors/:connectorId/push",
    zValidator("json", ConnectorMemoPushSchema),
    async (context) => {
      const denied = requireUser(context);
      if (denied) return denied;
      if (dependencies.isDemoMode(context.env)) {
        return forbidden(context, "Connector push is disabled in demo mode.");
      }
      const workspaceId = getWorkspaceId(context);
      const memoId = context.req.param("memoId");
      const connectorId = context.req.param("connectorId");
      const input = context.req.valid("json");
      let runId: string | null = null;
      try {
        const memo = await getMemoDetail(context.env.storage.db, workspaceId, memoId, false);
        if (!memo) return notFound(context, "Memo not found.");
        const { row, credentials } = await loadConnectorExecutionCredentials(
          context.env.storage.db,
          workspaceId,
          connectorId,
          context.env,
        );
        const provider = getRegistry(context).requireProvider(row.provider_id, resolveServerConnectorRuntime(context.env));
        if (!provider.push) {
          return apiError(context, "connector_capability_unsupported", "This connector does not support pushing.", 400);
        }

        const existingLinks = await listMemoConnectorLinks(context.env.storage.db, workspaceId, memoId);
        const matchedLink = input.targetExternalId
          ? existingLinks.find((item) => item.connectorId === connectorId && item.externalId === input.targetExternalId)
          : existingLinks.find((item) => item.connectorId === connectorId);

        const targetExternalId = input.targetExternalId ?? matchedLink?.externalId;
        const run = await createConnectorRunRow(context.env.storage.db, {
          workspaceId,
          connectorId,
          triggerType: "push",
        });
        runId = run.id;

        const pushed = await provider.push({
          config: credentials.config,
          secrets: credentials.secrets,
          fetch: dependencies.fetch,
        }, {
          memoId: memo.id,
          title: memo.title || "Untitled",
          markdown: memo.contentMarkdown,
          tags: memo.tags,
          targetExternalId,
          expectedRevision: matchedLink?.remoteRevision ?? null,
          force: input.force,
          targetConfig: input.targetConfig,
        });

        const syncHash = await computeConnectorSyncHash(memo.title, memo.contentMarkdown);
        const link = await upsertMemoConnectorLink(context.env.storage.db, workspaceId, {
          connector: row,
          memoId: memo.id,
          externalId: pushed.externalId,
          externalUrl: pushed.externalUrl,
          revision: pushed.revision,
          updatedAt: pushed.updatedAt,
          contentHash: syncHash,
          direction: "push",
          syncState: "synced",
        });
        const finishedRun = await finishConnectorRunRow(context.env.storage.db, workspaceId, runId, {
          status: "succeeded",
          itemsFetched: 1,
          itemsCreated: pushed.created ? 1 : 0,
          itemsUpdated: pushed.created ? 0 : 1,
          itemsPushed: 1,
        });
        await recordConnectorStatus(context.env.storage.db, workspaceId, connectorId, { ok: true });
        return context.json({ link, created: pushed.created, run: finishedRun });
      } catch (error) {
        const mapped = toConnectorApiError(error);
        if (runId) {
          await finishConnectorRunRow(context.env.storage.db, workspaceId, runId, {
            status: "failed",
            errorMessage: mapped.message,
          }).catch(() => {});
        }
        return apiError(context, mapped.code, mapped.message, mapped.status);
      }
    },
  );

  app.post(
    "/api/v1/memos/:memoId/connectors/:connectorId/link",
    zValidator("json", ConnectorMemoLinkRecordSchema),
    async (context) => {
      const denied = requireUser(context);
      if (denied) return denied;
      if (dependencies.isDemoMode(context.env)) {
        return forbidden(context, "Connector links cannot be modified in demo mode.");
      }
      const workspaceId = getWorkspaceId(context);
      const memoId = context.req.param("memoId");
      const connectorId = context.req.param("connectorId");
      const memo = await getMemoDetail(context.env.storage.db, workspaceId, memoId, false);
      if (!memo) return notFound(context, "Memo not found.");
      const connector = await getConnectorRow(context.env.storage.db, workspaceId, connectorId);
      if (!connector) return notFound(context, "Connector not found.");
      const input = context.req.valid("json");
      const run = await createConnectorRunRow(context.env.storage.db, {
        workspaceId,
        connectorId,
        triggerType: "push",
        executorDeviceId: input.executorDeviceId ?? null,
      });
      const syncHash = await computeConnectorSyncHash(memo.title, memo.contentMarkdown);
      const link = await upsertMemoConnectorLink(context.env.storage.db, workspaceId, {
        connector,
        memoId: memo.id,
        externalId: input.externalId,
        externalUrl: input.externalUrl,
        revision: input.revision,
        updatedAt: input.updatedAt,
        contentHash: syncHash,
        direction: "push",
        syncState: "synced",
      });
      const finishedRun = await finishConnectorRunRow(context.env.storage.db, workspaceId, run.id, {
        status: "succeeded",
        itemsFetched: 1,
        itemsCreated: input.created ? 1 : 0,
        itemsUpdated: input.created ? 0 : 1,
        itemsPushed: 1,
      });
      return context.json({ link, created: input.created, run: finishedRun });
    },
  );

  app.post(
    "/api/v1/memos/:memoId/connectors/:connectorId/pull",
    zValidator("json", ConnectorMemoPullSchema),
    async (context) => {
      const denied = requireUser(context);
      if (denied) return denied;
      if (dependencies.isDemoMode(context.env)) {
        return forbidden(context, "Connector pull is disabled in demo mode.");
      }
      const workspaceId = getWorkspaceId(context);
      const memoId = context.req.param("memoId");
      const connectorId = context.req.param("connectorId");
      const input = context.req.valid("json");
      try {
        const memo = await getMemoDetail(context.env.storage.db, workspaceId, memoId, false);
        if (!memo) return notFound(context, "Memo not found.");
        const { row, credentials } = await loadConnectorExecutionCredentials(
          context.env.storage.db,
          workspaceId,
          connectorId,
          context.env,
        );
        const provider = getRegistry(context).requireProvider(row.provider_id, resolveServerConnectorRuntime(context.env));
        if (!provider.pull) {
          return apiError(context, "connector_capability_unsupported", "This connector does not support pulling.", 400);
        }
        const existingLinks = await listMemoConnectorLinks(context.env.storage.db, workspaceId, memoId);
        const matchedLink = input.targetExternalId
          ? existingLinks.find((item) => item.connectorId === connectorId && item.externalId === input.targetExternalId)
          : existingLinks.find((item) => item.connectorId === connectorId);
        const targetExternalId = input.targetExternalId ?? matchedLink?.externalId;
        if (!targetExternalId) {
          return apiError(context, "not_found", "This memo is not linked to a remote document for this connector.", 404);
        }

        const pulled = await provider.pull({
          config: credentials.config,
          secrets: credentials.secrets,
          fetch: dependencies.fetch,
        }, {
          bindingConfig: {},
          cursor: null,
          selectedExternalIds: [targetExternalId],
          limit: 1,
        });
        const remoteDoc = pulled.documents[0];
        if (!remoteDoc) {
          return apiError(context, "not_found", "Remote document could not be fetched.", 404);
        }
        const result = await applySingleMemoRemotePull(context.env.storage.db, workspaceId, {
          connector: row,
          memoId: memo.id,
          document: remoteDoc,
          actor: getAuditActor(context),
          actorLabel: getActorLabel(context),
        });
        return context.json(result);
      } catch (error) {
        return handleRouteError(context, error);
      }
    },
  );

  app.post(
    "/api/v1/memos/:memoId/connectors/:connectorId/pull-apply",
    zValidator("json", ConnectorMemoPullApplySchema),
    async (context) => {
      const denied = requireUser(context);
      if (denied) return denied;
      if (dependencies.isDemoMode(context.env)) {
        return forbidden(context, "Connector pull is disabled in demo mode.");
      }
      const workspaceId = getWorkspaceId(context);
      const memoId = context.req.param("memoId");
      const connectorId = context.req.param("connectorId");
      const connector = await getConnectorRow(context.env.storage.db, workspaceId, connectorId);
      if (!connector) return notFound(context, "Connector not found.");
      const input = context.req.valid("json");
      try {
        const result = await applySingleMemoRemotePull(context.env.storage.db, workspaceId, {
          connector,
          memoId,
          document: input.document,
          executorDeviceId: input.executorDeviceId,
          actor: getAuditActor(context),
          actorLabel: getActorLabel(context),
        });
        return context.json(result);
      } catch (error) {
        return handleRouteError(context, error);
      }
    },
  );
};
