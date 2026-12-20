import { CONNECTOR_MCP_TOOL_NAMES, callConnectorMcpTool } from "./mcp-connector-tools";
import { scheduleSearchBackfillFromContext } from "./memo-search-index";
import { hasHtmlDocumentMarker, hasPosterDocumentMarker, hasWhiteboardDocumentMarker } from "@edgeever/shared";
import {
  getTableSummary,
  hasDiagramDocumentMarker,
  hasInfographicDocumentMarker,
  hasTableDocumentMarker,
  infographicSyntaxTemplate,
  parseDiagramDocument,
  parseHtmlDocument,
  parseInfographicDocument,
  parseTableDocument,
  type MemoDetail,
  type MemoSummary,
} from "@edgeever/shared";
import type { AppContext, AuditActor, AuthContext, Bindings } from "./api-context";
import { AppError } from "./app-error";
import { isDemoModeEnabled } from "./demo-mode";
import {
  decodeBase64Data,
  escapeMarkdownImageAlt,
  escapeMarkdownLinkLabel,
  getOptionalString,
  getOptionalStringArray,
  getRequiredString,
  getRequiredStringArray,
} from "./mcp-json-rpc";
import { memoWithoutTablePayload } from "./mcp-table-tools";
import { diagramSemanticGraph, memoWithoutDiagramPayload } from "./mcp-diagram-tools";
import { callTableMcpTool, TABLE_MCP_TOOL_NAMES } from "./mcp-table-tool-handlers";
import { callHtmlMcpTool, HTML_MCP_TOOL_NAMES } from "./mcp-html-tool-handlers";
import {
  callVisualMcpTool,
  memoWithoutInfographicPayload,
  VISUAL_MCP_TOOL_NAMES,
} from "./mcp-visual-tool-handlers";
import {
  callWorkspaceResourceMcpTool,
  WORKSPACE_RESOURCE_MCP_TOOL_NAMES,
} from "./mcp-workspace-tool-handlers";
import {
  getMemoRevisionRow as getMemoRevisionRowService,
  listMemoRevisions as listMemoRevisionsService,
  mapMemoRevision as mapMemoRevisionService,
  restoreMemoRevision as restoreMemoRevisionService,
  type MemoRevisionSourceRow,
} from "./memo-revision-service";
import {
  createNotebookRecord,
  deleteNotebookTree,
  findNotebooks,
  getNotebook,
  listNotebooks,
  resolveNotebookPath,
  updateNotebookRecord,
} from "./notebook-service";
import {
  createAttachmentResource,
  createImageResource,
  inferImageExtension,
  listResourcesForMcp,
  listResourcesForMemo,
  normalizeFilename,
} from "./resource-service";
import { assertScope, getActorLabel, getAuditActor } from "./request-auth";
import {
  assertMemoNotebookWriteAccess,
  assertNotebookAccess,
  resolveNotebookAccess,
  type NotebookAccess,
} from "./token-notebook-access";
import {
  createPendingResourceUpload,
  parseResourceIds,
  preparePendingResourceBinding,
} from "./pending-resource-service";
import { createResourceDownloadUrl } from "./resource-download-service";
import { readWorkspaceResource } from "./resource-read-service";
import {
  listTagSummaries,
  previewTagRename,
  updateTagAcrossMemos,
  updateTagsForMemos,
} from "./tag-service";
import type { DatabaseAdapter } from "./storage-contract";
import { getWorkspaceStats } from "./workspace-stats-service";

export type McpToolDependencies = {
  clampNumber: (value: number, min: number, max: number) => number;
  createMemoRecord: typeof import("./memo-service").createMemoRecord;
  deleteMemosRecord: (
    environment: Bindings,
    workspaceId: string,
    memoIds: string[],
    permanent: boolean,
    actor: AuditActor,
  ) => Promise<number>;
  getCurrentWorkspaceIdentity: (database: DatabaseAdapter, auth: AuthContext) => Promise<unknown>;
  getMemoDetail: (
    database: DatabaseAdapter,
    workspaceId: string,
    memoId: string,
    includeDeleted?: boolean,
  ) => Promise<MemoDetail | null>;
  getMemoDetailRow: (
    database: DatabaseAdapter,
    workspaceId: string,
    memoId: string,
  ) => Promise<MemoRevisionSourceRow | null>;
  getSharedMemoWriteState: typeof import("./memo-service").getSharedMemoWriteState;
  getTableMemoSource: typeof import("./memo-service").getTableMemoSource;
  readPageRow: typeof import("./memo-service").readPageRow;
  getMemosForBulkAction: (
    database: DatabaseAdapter,
    workspaceId: string,
    memoIds: string[],
    deletedState: 0 | 1,
  ) => Promise<unknown[]>;
  importMemosRecord: (
    database: DatabaseAdapter,
    workspaceId: string,
    input: {
      source: string;
      notebookId: string;
      items: unknown;
      dryRun: boolean;
      actor: AuditActor;
      actorLabel: string;
      notebookAccess?: NotebookAccess;
    },
  ) => Promise<unknown>;
  listMemosForMcp: typeof import("./memo-service").listMemosForMcp;
  mergeMemosRecord: (
    database: DatabaseAdapter,
    workspaceId: string,
    input: { memoIds: string[]; notebookId?: string; title?: string },
    actor: AuditActor,
    actorLabel: string,
  ) => Promise<MemoDetail>;
  moveMemosToNotebook: (
    database: DatabaseAdapter,
    workspaceId: string,
    memoIds: string[],
    notebookId: string,
    actor: AuditActor,
    actorLabel: string,
  ) => Promise<number>;
  restoreMemosRecord: (
    database: DatabaseAdapter,
    workspaceId: string,
    memoIds: string[],
    actor: AuditActor,
  ) => Promise<number>;
  searchMemoSummaries: typeof import("./memo-service").searchMemoSummaries;
  updateMemoRecord: typeof import("./memo-service").updateMemoRecord;
};

const assertMcpMutationAllowed = (environment: Bindings) => {
  if (isDemoModeEnabled(environment.EDGE_EVER_DEMO_MODE)) {
    throw new AppError("forbidden", "Templates and AI instructions cannot be changed in demo mode.", 403);
  }
};

const includeAllMemoFormats = (format: unknown) => {
  if (format !== undefined && format !== "all") {
    throw new AppError("invalid_params", 'format must be "all" when provided.', 400);
  }
  return format === "all";
};

const projectMcpMemo = (memo: MemoSummary | MemoDetail) => {
  if (!("contentMarkdown" in memo) || memo.poster || memo.whiteboard || memo.html
    || hasDiagramDocumentMarker(memo.contentMarkdown)
    || hasTableDocumentMarker(memo.contentMarkdown)
    || hasInfographicDocumentMarker(memo.contentMarkdown)
    || hasWhiteboardDocumentMarker(memo.contentMarkdown)
    || hasHtmlDocumentMarker(memo.contentMarkdown)) {
    return memo;
  }
  const { contentJson, contentText, ...markdownMemo } = memo;
  return markdownMemo;
};

/**
 * The memo batch rolls back when a pending resource was bound or cleaned up by
 * another call after it was checked. Report that instead of a storage error.
 */
const withBindingConflict = async <T>(binding: boolean, run: () => Promise<T>): Promise<T> => {
  try {
    return await run();
  } catch (error) {
    if (!binding || error instanceof AppError) throw error;
    console.error("EdgeEver pending resource binding failed", error);
    throw new AppError(
      "pending_resource_conflict",
      "No changes were made: a resource could not be bound because another call bound it or it expired. Check the resource ids and try again.",
      409,
    );
  }
};

export const callMcpTool = async (
  c: AppContext,
  auth: AuthContext,
  name: string,
  args: Record<string, unknown>,
  dependencies: McpToolDependencies,
) => {
  const {
    clampNumber,
    createMemoRecord,
    deleteMemosRecord,
    getCurrentWorkspaceIdentity,
    getMemoDetail,
    getMemoDetailRow,
    getMemosForBulkAction,
    importMemosRecord,
    listMemosForMcp,
    mergeMemosRecord,
    moveMemosToNotebook,
    restoreMemosRecord,
    searchMemoSummaries,
    updateMemoRecord,
  } = dependencies;

  // Per-notebook grants resolve once per request; unrestricted requests return
  // immediately without extra database reads.
  const notebookAccess: NotebookAccess = auth.kind === "agent"
    ? await resolveNotebookAccess(c.env.storage.db, auth.workspaceId, auth.notebookAccess, auth.notebookAccessLevel)
    : { restricted: false, readableNotebookIds: [], writableNotebookIds: [], defaultWrite: true };

  const assertMemoAccess = (memo: { notebookId: string }, kind: "read" | "write", action: string) => {
    assertNotebookAccess(notebookAccess, kind, memo.notebookId, action);
  };

  // Note templates and AI instructions are workspace-level resources with no
  // notebook owner, so a notebook-restricted token must not read or manage
  // them at all.
  const assertWorkspaceResourcesAllowed = (resource: string) => {
    if (notebookAccess.restricted) {
      throw new AppError(
        "notebook_access_denied",
        `This API token is restricted to specific notebooks and cannot access ${resource}. Update the token's notebook access in EdgeEver settings.`,
        403,
      );
    }
  };

  const assertBulkMemoAccess = (memoIds: string[], deletedState: 0 | 1, action: string) =>
    assertMemoNotebookWriteAccess(c.env.storage.db, auth.workspaceId, memoIds, notebookAccess, action, deletedState);

  if (CONNECTOR_MCP_TOOL_NAMES.has(name)) {
    return callConnectorMcpTool(c, auth, name, args, {
      assertWorkspaceResourcesAllowed,
      assertMcpMutationAllowed,
    });
  }
  if (TABLE_MCP_TOOL_NAMES.has(name)) {
    return callTableMcpTool(c, auth, name, args, {
      notebookAccess,
      assertMemoAccess,
      includeAllMemoFormats,
      projectMcpMemo,
      dependencies,
    });
  }
  if (VISUAL_MCP_TOOL_NAMES.has(name)) {
    return callVisualMcpTool(c, auth, name, args, {
      notebookAccess,
      assertMemoAccess,
      dependencies,
    });
  }
  if (WORKSPACE_RESOURCE_MCP_TOOL_NAMES.has(name)) {
    return callWorkspaceResourceMcpTool(c, auth, name, args, {
      notebookAccess,
      assertMemoAccess,
      assertWorkspaceResourcesAllowed,
      assertMcpMutationAllowed,
      dependencies,
    });
  }
  if (HTML_MCP_TOOL_NAMES.has(name)) {
    return callHtmlMcpTool(c, auth, name, args, {
      notebookAccess,
      assertMemoAccess,
      dependencies,
    });
  }

  switch (name) {
    case "get_current_user": {
      return await getCurrentWorkspaceIdentity(c.env.storage.db, auth);
    }
    case "search_memos": {
      assertScope(auth, "read:memos");
      const query = getOptionalString(args.query);
      if (query?.trim()) scheduleSearchBackfillFromContext(c);
      return {
        memos: await searchMemoSummaries(c.env.storage.db, {
          workspaceId: auth.workspaceId,
          query,
          notebookId: getOptionalString(args.notebookId),
          tags: getOptionalStringArray(args.tags),
          createdAfter: getOptionalString(args.createdAfter),
          createdBefore: getOptionalString(args.createdBefore),
          updatedAfter: getOptionalString(args.updatedAfter),
          updatedBefore: getOptionalString(args.updatedBefore),
          isPinned: typeof args.isPinned === "boolean" ? args.isPinned : null,
          poster: typeof args.poster === "boolean" ? args.poster : null,
          hasResources: typeof args.hasResources === "boolean" ? args.hasResources : null,
          limit: clampNumber(Number(args.limit ?? 20), 1, 50),
          notebookAccess,
        }),
      };
    }
    case "list_memos": {
      assertScope(auth, "read:memos");
      const includeAllFormats = includeAllMemoFormats(args.format);
      const includeContent = args.includeContent === true;
      const page = await listMemosForMcp(c.env.storage.db, {
        workspaceId: auth.workspaceId,
        notebookId: getOptionalString(args.notebookId),
        limit: clampNumber(Number(args.limit ?? 50), 1, 100),
        offset: clampNumber(Number(args.offset ?? 0), 0, 100_000),
        includeContent,
        includeDeleted: args.includeDeleted === true,
        poster: typeof args.poster === "boolean" ? args.poster : null,
        notebookAccess,
      });
      return includeContent && !includeAllFormats
        ? { ...page, memos: page.memos.map(projectMcpMemo) }
        : page;
    }
    case "get_memo": {
      assertScope(auth, "read:memos");
      const includeAllFormats = includeAllMemoFormats(args.format);
      const memoId = getRequiredString(args.memoId, "memoId");
      const memo = await getMemoDetail(c.env.storage.db, auth.workspaceId, memoId, args.includeDeleted === true);

      if (!memo) {
        throw new Error("Memo not found");
      }
      assertMemoAccess(memo, "read", "read this memo");

      const diagram = parseDiagramDocument(memo.contentMarkdown);
      if (diagram) return { memo: memoWithoutDiagramPayload(memo), diagram: diagramSemanticGraph(diagram) };
      const table = parseTableDocument(memo.contentMarkdown);
      if (table) return { memo: memoWithoutTablePayload(memo), structuredTable: getTableSummary(memo.contentMarkdown).tablePreview };
      const infographic = parseInfographicDocument(memo.contentMarkdown);
      if (infographic) {
        return {
          memo: memoWithoutInfographicPayload(memo),
          infographic: { template: infographicSyntaxTemplate(infographic.syntax) },
        };
      }
      return { memo: includeAllFormats ? memo : projectMcpMemo(memo) };
    }
    case "create_memo": {
      assertScope(auth, "write:memos");
      const includeAllFormats = includeAllMemoFormats(args.format);
      const notebookId = getRequiredString(args.notebookId, "notebookId");
      assertNotebookAccess(notebookAccess, "write", notebookId, "create a memo");
      const contentMarkdown = getOptionalString(args.contentMarkdown) ?? "";
      if (hasHtmlDocumentMarker(contentMarkdown)) {
        if (!parseHtmlDocument(contentMarkdown)) {
          throw new AppError("invalid_html", "Invalid HTML source.", 400);
        }
        throw new AppError(
          "html_update_required",
          "HTML notes cannot be created through create_memo. Use create_html_note.",
          400,
        );
      }
      const actor = getAuditActor(c);
      const actorLabel = getActorLabel(c);
      const resourceIds = parseResourceIds(args.resourceIds) ?? [];
      const bind = await preparePendingResourceBinding(c.env.storage.db, auth, resourceIds, actor);
      const memo = await withBindingConflict(Boolean(bind), () => createMemoRecord(c.env.storage.db, auth.workspaceId, {
        notebookId,
        title: getOptionalString(args.title) ?? undefined,
        contentMarkdown,
        tags: getOptionalStringArray(args.tags),
        createdAt: getOptionalString(args.createdAt) ?? undefined,
        updatedAt: getOptionalString(args.updatedAt) ?? undefined,
      }, actor, actorLabel, bind ?? undefined));

      return {
        memo: includeAllFormats ? memo : projectMcpMemo(memo),
        ...(resourceIds.length ? { resources: await listResourcesForMemo(c.env.storage.db, auth.workspaceId, memo.id) } : {}),
      };
    }
    case "create_resource_upload_url": {
      assertScope(auth, "write:resources");
      const kind = getRequiredString(args.kind, "kind");
      if (kind !== "image" && kind !== "attachment") {
        throw new AppError("invalid_params", 'kind must be "image" or "attachment".', 400);
      }
      return await createPendingResourceUpload(c, auth, {
        kind,
        mimeType: getRequiredString(args.mimeType, "mimeType"),
        filename: getOptionalString(args.filename),
        byteSize: typeof args.byteSize === "number" ? args.byteSize : Number.NaN,
        label: getOptionalString(args.label),
      });
    }
    case "import_memos": {
      assertScope(auth, "write:memos");
      assertNotebookAccess(notebookAccess, "write", getRequiredString(args.notebookId, "notebookId"), "import memos");
      return await importMemosRecord(c.env.storage.db, auth.workspaceId, {
        source: getRequiredString(args.source, "source"),
        notebookId: getRequiredString(args.notebookId, "notebookId"),
        items: args.items,
        dryRun: args.dryRun === true,
        actor: getAuditActor(c),
        actorLabel: getActorLabel(c),
        notebookAccess,
      });
    }
    case "update_memo": {
      assertScope(auth, "write:memos");
      const includeAllFormats = includeAllMemoFormats(args.format);
      const memoId = getRequiredString(args.memoId, "memoId");
      if (notebookAccess.restricted) {
        const existing = await getMemoDetail(c.env.storage.db, auth.workspaceId, memoId);
        if (existing) assertMemoAccess(existing, "write", "update this memo");
        const targetNotebookId = getOptionalString(args.notebookId);
        if (targetNotebookId) {
          assertNotebookAccess(notebookAccess, "write", targetNotebookId, "move this memo");
        }
      }
      if (args.contentMarkdown !== undefined) {
        const existing = await getMemoDetail(c.env.storage.db, auth.workspaceId, memoId);
        if (existing && parseDiagramDocument(existing.contentMarkdown)) {
          throw new AppError(
            "diagram_update_required",
            "Diagram content cannot be replaced through update_memo. Use update_diagram for semantic changes.",
            400,
          );
        }
        if (existing && hasTableDocumentMarker(existing.contentMarkdown)) {
          throw new AppError(
            "table_update_required",
            "Structured table content cannot be replaced through update_memo.",
            400,
          );
        }
        if (existing && hasPosterDocumentMarker(existing.contentMarkdown)) {
          throw new AppError("poster_update_required", "Poster content cannot be replaced through update_memo. Use get_poster then update_poster.", 400);
        }
        if (existing && hasInfographicDocumentMarker(existing.contentMarkdown)) {
          throw new AppError(
            "infographic_update_required",
            "Infographic content cannot be replaced through update_memo.",
            400,
          );
        }
        if (existing && hasWhiteboardDocumentMarker(existing.contentMarkdown)) {
          throw new AppError(
            "whiteboard_update_required",
            "Whiteboard content cannot be replaced through update_memo.",
            400,
          );
        }
        if (existing && hasHtmlDocumentMarker(existing.contentMarkdown)) {
          throw new AppError(
            "html_update_required",
            "HTML source cannot be replaced through update_memo. Use get_html_note then update_html_note.",
            400,
          );
        }
        const nextMarkdown = getOptionalString(args.contentMarkdown);
        if (nextMarkdown && hasHtmlDocumentMarker(nextMarkdown)) {
          if (!parseHtmlDocument(nextMarkdown)) {
            throw new AppError("invalid_html", "Invalid HTML source.", 400);
          }
          throw new AppError(
            "html_update_required",
            "HTML source cannot be set through update_memo. Use create_html_note or update_html_note.",
            400,
          );
        }
      }
      const actor = getAuditActor(c);
      const actorLabel = getActorLabel(c);
      const resourceIds = parseResourceIds(args.resourceIds) ?? [];
      const bind = await preparePendingResourceBinding(c.env.storage.db, auth, resourceIds, actor);
      const result = await withBindingConflict(Boolean(bind), () => updateMemoRecord(
        c.env.storage.db,
        auth.workspaceId,
        memoId,
        {
          expectedRevision:
            typeof args.expectedRevision === "number" && Number.isInteger(args.expectedRevision)
              ? args.expectedRevision
              : undefined,
          notebookId: getOptionalString(args.notebookId) ?? undefined,
          title: getOptionalString(args.title) ?? undefined,
          isPinned: typeof args.isPinned === "boolean" ? args.isPinned : undefined,
          contentMarkdown: getOptionalString(args.contentMarkdown) ?? undefined,
          tags: Array.isArray(args.tags) ? getOptionalStringArray(args.tags) : undefined,
          createdAt: getOptionalString(args.createdAt) ?? undefined,
          updatedAt: getOptionalString(args.updatedAt) ?? undefined,
        },
        actor,
        actorLabel,
        false,
        bind ? { before: [], after: bind } : undefined,
      ));

      if ("error" in result) {
        throw new Error(result.message);
      }

      return {
        memo: includeAllFormats ? result.memo : projectMcpMemo(result.memo),
        ...(resourceIds.length ? { resources: await listResourcesForMemo(c.env.storage.db, auth.workspaceId, memoId) } : {}),
      };
    }
    case "trash_memos": {
      assertScope(auth, "write:memos");
      const memoIds = getRequiredStringArray(args.memoIds, "memoIds");
      await assertBulkMemoAccess(memoIds, 0, "move these memos to trash");

      if (args.dryRun === true) {
        return { dryRun: true, memos: await getMemosForBulkAction(c.env.storage.db, auth.workspaceId, memoIds, 0) };
      }

      const deleted = await deleteMemosRecord(c.env, auth.workspaceId, memoIds, false, getAuditActor(c));
      return { ok: true, deleted };
    }
    case "restore_memos": {
      assertScope(auth, "write:memos");
      const memoIds = getRequiredStringArray(args.memoIds, "memoIds");
      await assertBulkMemoAccess(memoIds, 1, "restore these memos");

      if (args.dryRun === true) {
        return { dryRun: true, memos: await getMemosForBulkAction(c.env.storage.db, auth.workspaceId, memoIds, 1) };
      }

      const restored = await restoreMemosRecord(c.env.storage.db, auth.workspaceId, memoIds, getAuditActor(c));
      return { ok: true, restored };
    }
    case "upload_memo_image": {
      assertScope(auth, "write:resources");
      const memoId = getRequiredString(args.memoId, "memoId");
      const memo = await getMemoDetail(c.env.storage.db, auth.workspaceId, memoId);

      if (!memo) {
        throw new AppError("not_found", "Memo not found", 404);
      }
      assertMemoAccess(memo, "write", "upload an image to this memo");

      const mimeType = getRequiredString(args.mimeType, "mimeType");
      const filename = getOptionalString(args.filename) ?? `image${inferImageExtension("", mimeType)}`;
      const bytes = await decodeBase64Data(getRequiredString(args.dataBase64, "dataBase64"));
      const resource = await createImageResource(c, {
        memoId,
        filename,
        mimeType,
        bytes,
        actor: getAuditActor(c),
        source: "mcp",
      });
      const alt = getOptionalString(args.alt) ?? normalizeFilename(filename) ?? "image";

      return {
        resource,
        markdownImage: `![${escapeMarkdownImageAlt(alt)}](${resource.url})`,
      };
    }
    case "move_memos": {
      assertScope(auth, "write:memos");
      const notebookId = getRequiredString(args.notebookId, "notebookId");
      const memoIds = getRequiredStringArray(args.memoIds, "memoIds");
      assertNotebookAccess(notebookAccess, "write", notebookId, "move memos into this notebook");
      await assertBulkMemoAccess(memoIds, 0, "move these memos");
      const target = await getNotebook(c.env.storage.db, auth.workspaceId, notebookId);

      if (!target) {
        throw new AppError("not_found", "Target notebook not found", 404);
      }

      if (args.dryRun === true) {
        return { dryRun: true, targetNotebook: target, memos: await getMemosForBulkAction(c.env.storage.db, auth.workspaceId, memoIds, 0) };
      }

      const actor = getAuditActor(c);
      const actorLabel = getActorLabel(c);
      const moved = await moveMemosToNotebook(c.env.storage.db, auth.workspaceId, memoIds, notebookId, actor, actorLabel);

      return { ok: true, moved };
    }
    case "add_tags_to_memos": {
      assertScope(auth, "write:tags");
      return await updateTagsForMemos(c.env.storage.db, {
        workspaceId: auth.workspaceId,
        memoIds: getRequiredStringArray(args.memoIds, "memoIds"),
        tags: getRequiredStringArray(args.tags, "tags"),
        mode: "add",
        dryRun: args.dryRun === true,
        actor: getAuditActor(c),
        actorLabel: getActorLabel(c),
        notebookAccess,
      });
    }
    case "remove_tags_from_memos": {
      assertScope(auth, "write:tags");
      return await updateTagsForMemos(c.env.storage.db, {
        workspaceId: auth.workspaceId,
        memoIds: getRequiredStringArray(args.memoIds, "memoIds"),
        tags: getRequiredStringArray(args.tags, "tags"),
        mode: "remove",
        dryRun: args.dryRun === true,
        actor: getAuditActor(c),
        actorLabel: getActorLabel(c),
        notebookAccess,
      });
    }
    case "rename_tag": {
      assertScope(auth, "write:tags");
      const from = getRequiredString(args.from, "from");
      const to = getRequiredString(args.to, "to");

      if (args.dryRun === true) {
        return await previewTagRename(c.env.storage.db, auth.workspaceId, from, to, notebookAccess);
      }

      const updated = await updateTagAcrossMemos(c.env.storage.db, auth.workspaceId, from, to, getAuditActor(c), getActorLabel(c), notebookAccess);
      return { ok: true, updated };
    }
    case "delete_tag": {
      assertScope(auth, "write:tags");
      const tag = getRequiredString(args.tag, "tag");

      if (args.dryRun === true) {
        return await previewTagRename(c.env.storage.db, auth.workspaceId, tag, null, notebookAccess);
      }

      const updated = await updateTagAcrossMemos(c.env.storage.db, auth.workspaceId, tag, null, getAuditActor(c), getActorLabel(c), notebookAccess);
      return { ok: true, updated };
    }
    case "merge_memos": {
      assertScope(auth, "write:memos");
      const mergeMemoIds = getRequiredStringArray(args.memoIds, "memoIds");
      const mergeTarget = getOptionalString(args.notebookId);
      if (mergeTarget) {
        assertNotebookAccess(notebookAccess, "write", mergeTarget, "merge memos into this notebook");
      }
      await assertBulkMemoAccess(mergeMemoIds, 0, "merge these memos");
      const actor = getAuditActor(c);
      const actorLabel = getActorLabel(c);
      const memo = await mergeMemosRecord(
        c.env.storage.db,
        auth.workspaceId,
        {
          memoIds: mergeMemoIds,
          notebookId: mergeTarget ?? undefined,
          title: getOptionalString(args.title) ?? undefined,
        },
        actor,
        actorLabel
      );

      return { memo };
    }
    case "upload_memo_attachment": {
      assertScope(auth, "write:resources");
      const memoId = getRequiredString(args.memoId, "memoId");
      const memo = await getMemoDetail(c.env.storage.db, auth.workspaceId, memoId);

      if (!memo) {
        throw new AppError("not_found", "Memo not found", 404);
      }
      assertMemoAccess(memo, "write", "upload an attachment to this memo");

      const filename = getRequiredString(args.filename, "filename");
      const bytes = await decodeBase64Data(getRequiredString(args.dataBase64, "dataBase64"));
      const resource = await createAttachmentResource(c, {
        memoId,
        filename,
        mimeType: getRequiredString(args.mimeType, "mimeType"),
        bytes,
        actor: getAuditActor(c),
      });
      const label = getOptionalString(args.label) ?? normalizeFilename(filename) ?? "attachment";

      return {
        resource,
        markdownLink: `[${escapeMarkdownLinkLabel(label)}](${resource.url})`,
      };
    }
    case "list_memo_resources": {
      assertScope(auth, "read:resources");
      const memoId = getRequiredString(args.memoId, "memoId");
      const memo = await getMemoDetail(c.env.storage.db, auth.workspaceId, memoId, true);

      if (!memo) {
        throw new AppError("not_found", "Memo not found", 404);
      }
      assertMemoAccess(memo, "read", "list resources of this memo");

      return { resources: await listResourcesForMemo(c.env.storage.db, auth.workspaceId, memoId) };
    }
    case "list_resources": {
      assertScope(auth, "read:resources");
      return await listResourcesForMcp(c.env.storage.db, auth.workspaceId, clampNumber(Number(args.limit ?? 100), 1, 500), notebookAccess);
    }
    case "read_resource": {
      assertScope(auth, "read:resources");
      return await readWorkspaceResource(
        c,
        auth,
        {
          resourceId: getRequiredString(args.resourceId, "resourceId"),
          offset: args.offset,
          maxBytes: args.maxBytes,
        },
        notebookAccess,
      );
    }
    case "create_resource_download_url": {
      assertScope(auth, "read:resources");
      return await createResourceDownloadUrl(
        c,
        auth,
        getRequiredString(args.resourceId, "resourceId"),
        notebookAccess,
      );
    }
    case "list_memo_revisions": {
      assertScope(auth, "read:memos");
      const revisionMemoId = getRequiredString(args.memoId, "memoId");
      // Include trashed memos: the revision service reads them, so the guard
      // must authorize the same deleted state it will actually serve.
      const revisionMemo = await getMemoDetail(c.env.storage.db, auth.workspaceId, revisionMemoId, true);
      if (revisionMemo) assertMemoAccess(revisionMemo, "read", "list revisions of this memo");
      return {
        revisions: await listMemoRevisionsService(
          c.env.storage.db,
          auth.workspaceId,
          revisionMemoId,
          clampNumber(Number(args.limit ?? 50), 1, 100),
          getMemoDetail,
        ),
      };
    }
    case "restore_memo_revision": {
      assertScope(auth, "write:memos");
      const memoId = getRequiredString(args.memoId, "memoId");
      // Include trashed memos: restoring a trashed memo's revision is a write
      // to that memo, so the guard must authorize the trashed state too.
      const revisionMemo = await getMemoDetail(c.env.storage.db, auth.workspaceId, memoId, true);
      if (!revisionMemo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(revisionMemo, "write", "restore this memo's revision");
      const revisionId = getRequiredString(args.revisionId, "revisionId");
      const revision = await getMemoRevisionRowService(c.env.storage.db, auth.workspaceId, memoId, revisionId);

      if (!revision) {
        throw new AppError("not_found", "Memo revision not found", 404);
      }

      if (args.dryRun === true) {
        return { dryRun: true, revision: mapMemoRevisionService(revision) };
      }

      return {
        memo: await restoreMemoRevisionService(
          c.env.storage.db,
          auth.workspaceId,
          memoId,
          revisionId,
          getAuditActor(c),
          getActorLabel(c),
          { getMemoDetail, getMemoDetailRow, updateMemoRecord },
        ),
      };
    }
    case "move_notebook": {
      assertScope(auth, "write:notebooks");
      assertNotebookAccess(notebookAccess, "write", getRequiredString(args.notebookId, "notebookId"), "move this notebook");
      if (args.parentId) {
        assertNotebookAccess(notebookAccess, "write", getRequiredString(args.parentId, "parentId"), "move a notebook under this parent");
      }
      const actor = getAuditActor(c);
      const notebook = await updateNotebookRecord(
        c.env.storage.db,
        auth.workspaceId,
        getRequiredString(args.notebookId, "notebookId"),
        {
          parentId: args.parentId === null ? null : getOptionalString(args.parentId) ?? undefined,
          sortOrder: typeof args.sortOrder === "number" && Number.isInteger(args.sortOrder) ? args.sortOrder : undefined,
        },
        actor
      );

      return { notebook };
    }
    case "delete_notebook": {
      assertScope(auth, "write:notebooks");
      assertNotebookAccess(notebookAccess, "write", getRequiredString(args.notebookId, "notebookId"), "delete this notebook");
      if (Object.keys(args).some((key) => key !== "notebookId" && key !== "dryRun")) {
        throw new AppError("invalid_params", "Only notebookId and dryRun are supported; recursive note deletion is not available", 400);
      }
      if (args.dryRun !== undefined && typeof args.dryRun !== "boolean") {
        throw new AppError("invalid_params", "dryRun must be a boolean", 400);
      }
      return deleteNotebookTree(c.env.storage.db, auth.workspaceId,
        getRequiredString(args.notebookId, "notebookId"), getAuditActor(c),
        { dryRun: args.dryRun === true, guardConcurrentChanges: true });
    }
    case "create_notebook": {
      assertScope(auth, "write:notebooks");
      const actor = getAuditActor(c);
      const name = getRequiredString(args.name, "name");

      if (args.parentId) {
        assertNotebookAccess(notebookAccess, "write", getRequiredString(args.parentId, "parentId"), "create a notebook under this parent");
      } else if (notebookAccess.restricted) {
        // Whitelist boundary: a restricted token cannot create top-level
        // notebooks (it could not access them afterwards anyway).
        throw new AppError(
          "notebook_access_denied",
          "This API token is restricted to specific notebooks and cannot create top-level notebooks. Update the token's notebook access in EdgeEver settings.",
          403,
        );
      }

      if (name.length > 80) {
        throw new AppError("invalid_params", "name must be at most 80 characters", 400);
      }

      const notebook = await createNotebookRecord(
        c.env.storage.db,
        auth.workspaceId,
        {
          name,
          parentId: args.parentId === null ? null : getOptionalString(args.parentId) ?? undefined,
          sortOrder: typeof args.sortOrder === "number" && Number.isInteger(args.sortOrder) ? args.sortOrder : undefined,
        },
        actor
      );

      return { notebook };
    }
    case "rename_notebook": {
      assertScope(auth, "write:notebooks");
      assertNotebookAccess(notebookAccess, "write", getRequiredString(args.notebookId, "notebookId"), "rename this notebook");
      const name = getRequiredString(args.name, "name");

      if (name.length > 80) {
        throw new AppError("invalid_params", "name must be at most 80 characters", 400);
      }

      const notebook = await updateNotebookRecord(
        c.env.storage.db,
        auth.workspaceId,
        getRequiredString(args.notebookId, "notebookId"),
        { name },
        getAuditActor(c)
      );

      return { notebook };
    }
    case "get_notebook": {
      assertScope(auth, "read:notebooks");
      const notebook = await getNotebook(c.env.storage.db, auth.workspaceId, getRequiredString(args.notebookId, "notebookId"), notebookAccess);
      if (!notebook) {
        throw new AppError("not_found", "Notebook not found in the authenticated user's workspace.", 404);
      }
      return { notebook };
    }
    case "find_notebooks": {
      assertScope(auth, "read:notebooks");
      return {
        notebooks: await findNotebooks(c.env.storage.db, auth.workspaceId, {
          name: getRequiredString(args.name, "name"),
          parentId: Object.hasOwn(args, "parentId")
            ? args.parentId === null
              ? null
              : getRequiredString(args.parentId, "parentId")
            : undefined,
          exact: args.exact === true,
          limit: clampNumber(Number(args.limit ?? 20), 1, 50),
          notebookAccess,
        }),
      };
    }
    case "resolve_notebook_path": {
      assertScope(auth, "read:notebooks");
      return await resolveNotebookPath(c.env.storage.db, auth.workspaceId, getRequiredString(args.path, "path"), notebookAccess);
    }
    case "list_notebooks": {
      assertScope(auth, "read:notebooks");
      return { notebooks: await listNotebooks(c.env.storage.db, auth.workspaceId, notebookAccess) };
    }
    case "list_tags": {
      assertScope(auth, "read:tags");
      return { tags: await listTagSummaries(c.env.storage.db, auth.workspaceId, notebookAccess) };
    }
    case "get_workspace_stats": {
      assertScope(auth, "read:memos");
      return await getWorkspaceStats(c.env.storage.db, auth.workspaceId, notebookAccess);
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
};
