import { requestPosterRender, readPosterRenderJob, posterRenderJob } from "./poster-render-service";
import { applyPosterEdits, compilePosterMemo, posterCapabilities } from "./mcp-poster-tools";
import { CONNECTOR_MCP_TOOL_NAMES, callConnectorMcpTool } from "./mcp-connector-tools";
import { scheduleSearchBackfillFromContext } from "./memo-search-index";
import { resolveObjectStorage } from "./object-storage";
import { createHtmlDocument, hasHtmlDocumentMarker, hasPosterDocumentMarker, hasWhiteboardDocumentMarker, htmlFallbackMarkdown, parseHtmlDocument, parsePosterDocument, renderTemplateTitle, serializeHtmlDocument, serializePosterDocument, HTML_DOCUMENT_MAX_HEIGHT, HTML_DOCUMENT_MAX_SOURCE_LENGTH, HTML_DOCUMENT_MIN_HEIGHT } from "@edgeever/shared";
import {
  applyTableView,
  formatTableRuleSummary,
  getTableViews,
  setTableHistoryTracking,
  tableFieldHistory,
  AiPromptTemplateCreateSchema,
  AiPromptTemplateUpdateSchema,
  TemplateCreateSchema,
  TemplateUpdateSchema,
  compileInfographicNote,
  DIAGRAM_DEFAULT_THEME,
  docToText,
  hasInfographicDocumentMarker,
  INFOGRAPHIC_SCHEMA_VERSION,
  infographicFallbackMarkdown,
  infographicSyntaxTemplate,
  markdownToDoc,
  createTableId,
  getTableSummary,
  hasDiagramDocumentMarker,
  TABLE_FIELD_LIMIT,
  TABLE_SCHEMA_VERSION,
  hasTableDocumentMarker,
  parseDiagramDocument,
  parseInfographicDocument,
  parseTableDocument,
  serializeDiagramDocument,
  serializeInfographicDocument,
  serializeTableDocument,
  stripInfographicDocumentMarker,
  tableFallbackMarkdown,
  addTableField,
  tableDisplayRecord,
  type MemoDetail,
  type MemoSummary,
  type TableDocument,
  type TableHistoryEvent,
} from "@edgeever/shared";
import { audit, auditStatement } from "./audit";
import type { AppContext, AuditActor, AuthContext, Bindings } from "./api-context";
import { AppError } from "./app-error";
import { isDemoModeEnabled } from "./demo-mode";
import { createId, isoNow, parseJsonArray } from "./entity-utils";
import {
  decodeBase64Data,
  encodeBase64Data,
  escapeMarkdownImageAlt,
  escapeMarkdownLinkLabel,
  getOptionalString,
  getOptionalStringArray,
  getRequiredString,
  getRequiredStringArray,
} from "./mcp-json-rpc";
import {
  applyTableSchemaOperations,
  applyMcpTableOperations,
  ensureUniqueTableFieldName,
  memoWithoutTablePayload,
  projectMcpTableFields,
  requiredTableRevision,
  tableFieldInput,
  tableSchemaImpact,
} from "./mcp-table-tools";
import {
  applyDiagramOperations,
  diagramSemanticGraph,
  memoWithoutDiagramPayload,
  parseDiagramMemoIr,
} from "./mcp-diagram-tools";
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
    getResourceRow,
    mapResource,
    inferImageExtension,
    listResourcesForMcp,
    listResourcesForMemo,
    normalizeFilename,
  } from "./resource-service";
import { assertScope, getActorLabel, getAuditActor } from "./request-auth";
import {
  assertNotebookAccess,
  assertMemoNotebookWriteAccess,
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
import { restoreMissingDefaultAiPrompts } from "./ai-prompt-seed";
import {
  getAiPromptTemplateRow,
  listAiPromptTemplates,
  mapAiPromptTemplateRow,
} from "./ai-prompt-service";
import { getMemoTemplate, listMemoTemplates } from "./template-routes";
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
  getTableMemoSource: typeof import("./memo-service").getTableMemoSource;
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

type McpInputSchema<T> = {
  safeParse: (input: unknown) =>
    | { success: true; data: T }
    | { success: false; error: { issues: Array<{ path: PropertyKey[]; message: string }> } };
};

const parseMcpInput = <T>(schema: McpInputSchema<T>, input: unknown): T => {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const message = result.error.issues
    .map((issue) => `${issue.path.join(".") || "arguments"}: ${issue.message}`)
    .join("; ");
  throw new AppError("invalid_params", message, 400);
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

const memoWithoutInfographicPayload = (memo: MemoDetail) => {
  const contentMarkdown = stripInfographicDocumentMarker(memo.contentMarkdown);
  const contentJson = markdownToDoc(contentMarkdown);
  return { ...memo, contentMarkdown, contentJson, contentText: docToText(contentJson) };
};

const htmlNoteMeta = (memo: Pick<MemoDetail, "id" | "title" | "notebookId" | "revision" | "updatedAt">) => ({
  id: memo.id,
  title: memo.title,
  notebookId: memo.notebookId,
  revision: memo.revision,
  updatedAt: memo.updatedAt,
});

const requiredHtmlSource = (value: unknown) => {
  if (typeof value !== "string" || !value.trim()) {
    throw new AppError("invalid_params", "html is required", 400);
  }
  if (value.length > HTML_DOCUMENT_MAX_SOURCE_LENGTH) {
    throw new AppError("invalid_params", `html must have at most ${HTML_DOCUMENT_MAX_SOURCE_LENGTH} characters`, 400);
  }
  return value;
};

const optionalHtmlHeight = (value: unknown) => {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < HTML_DOCUMENT_MIN_HEIGHT || value > HTML_DOCUMENT_MAX_HEIGHT) {
    throw new AppError("invalid_params", `height must be an integer from ${HTML_DOCUMENT_MIN_HEIGHT} to ${HTML_DOCUMENT_MAX_HEIGHT}`, 400);
  }
  return value;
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
    getTableMemoSource,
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
  const assertTemplatesAllowed = () => assertWorkspaceResourcesAllowed("note templates");

  const assertBulkMemoAccess = (memoIds: string[], deletedState: 0 | 1, action: string) =>
    assertMemoNotebookWriteAccess(c.env.storage.db, auth.workspaceId, memoIds, notebookAccess, action, deletedState);

  if (CONNECTOR_MCP_TOOL_NAMES.has(name)) {
    return callConnectorMcpTool(c, auth, name, args, {
      assertWorkspaceResourcesAllowed,
      assertMcpMutationAllowed,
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
    case "get_html_note": {
      assertScope(auth, "read:memos");
      const memo = await getMemoDetail(c.env.storage.db, auth.workspaceId, getRequiredString(args.memoId, "memoId"));
      if (!memo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(memo, "read", "read this HTML note");
      const document = parseHtmlDocument(memo.contentMarkdown);
      if (!document) throw new AppError("not_html", "Memo is not an HTML note", 400);
      return { memo: htmlNoteMeta(memo), html: document.html, height: document.height };
    }
    case "get_table_records": {
      assertScope(auth, "read:memos");
      const memoId = getRequiredString(args.memoId, "memoId");
      const memo = await getTableMemoSource(c.env.storage.db, auth.workspaceId, memoId);
      if (!memo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(memo, "read", "read this table");
      const document = parseTableDocument(memo.contentMarkdown);
      if (!document) throw new AppError("not_table", "Memo is not a structured table", 400);
      const recordId = getOptionalString(args.recordId);
      const viewId = getOptionalString(args.viewId);
      const views = getTableViews(document);
      const activeView = viewId ? views.find((item) => item.id === viewId) : undefined;
      if (viewId && !activeView) throw new AppError("not_found", `Table view not found: ${viewId}`, 404);
      const record = recordId ? document.records.find((item) => item.id === recordId) : undefined;
      if (recordId && !record) throw new AppError("not_found", "Table record not found", 404);
      const allDisplayed = record
        ? [tableDisplayRecord(document, record)]
        : (() => {
            const displayed = document.records.map((row) => tableDisplayRecord(document, row));
            return activeView ? applyTableView(document, displayed, activeView) : displayed;
          })();
      const offset = clampNumber(Number(args.offset ?? 0), 0, allDisplayed.length);
      const limit = clampNumber(Number(args.limit ?? 50), 1, 100);
      const pageRecords = record ? allDisplayed : allDisplayed.slice(offset, offset + limit);
      let historyResult: { events: TableHistoryEvent[]; totalEvents: number; truncated: boolean } | undefined;
      if (args.includeHistory === true) {
        const history = document.history ?? { events: [], deleted: [] };
        const historyFieldId = getOptionalString(args.historyFieldId);
        const historyLimit = clampNumber(Number(args.historyLimit ?? 50), 1, 200);
        const scopedRecordIds = recordId
          ? [recordId]
          : [...new Set(history.events.map((event) => event.recordId))];
        const ordered: TableHistoryEvent[] = [];
        for (const rId of scopedRecordIds) {
          const fieldIds = historyFieldId
            ? [historyFieldId]
            : [...new Set(history.events.filter((event) => event.recordId === rId).map((event) => event.fieldId))];
          for (const fId of fieldIds) {
            ordered.push(...tableFieldHistory(history, rId, fId));
          }
        }
        ordered.sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt) || b.id.localeCompare(a.id));
        historyResult = {
          events: ordered.slice(0, historyLimit),
          totalEvents: ordered.length,
          truncated: ordered.length > historyLimit,
        };
      }
      return {
        memoId,
        revision: memo.revision,
        schemaVersion: document.schemaVersion,
        fields: projectMcpTableFields(document),
        views,
        rules: (document.rules ?? []).map(formatTableRuleSummary),
        ...(document.functions?.length ? { functions: document.functions.map((fn) => ({ name: fn.name, version: fn.version, parameters: fn.parameters })) } : {}),
        records: pageRecords,
        totalRecords: allDisplayed.length,
        ...(viewId ? { viewId } : {}),
        ...(recordId ? {} : { offset, limit }),
        ...(historyResult ? { history: historyResult } : {}),
      };
    }
    case "create_table_memo": {
      assertScope(auth, "write:memos");
      const notebookId = getRequiredString(args.notebookId, "notebookId");
      assertNotebookAccess(notebookAccess, "write", notebookId, "create a table memo");
      const title = getRequiredString(args.title, "title");
      if (title.length > 160) throw new AppError("invalid_params", "title must have at most 160 characters", 400);
      if (!Array.isArray(args.fields) || args.fields.length < 1 || args.fields.length > TABLE_FIELD_LIMIT) {
        throw new AppError("invalid_params", `fields must include 1–${TABLE_FIELD_LIMIT} fields`, 400);
      }
      let document: TableDocument = { schemaVersion: TABLE_SCHEMA_VERSION, fields: [], records: [], view: { filters: [], sort: null } };
      for (const value of args.fields) {
        const field = tableFieldInput(value);
        ensureUniqueTableFieldName(document, field.name);
        const { trackHistory, ...baseField } = field;
        document = addTableField(document, baseField);
        if (trackHistory !== undefined) document = setTableHistoryTracking(document, baseField.id, trackHistory);
      }
      const memo = await createMemoRecord(c.env.storage.db, auth.workspaceId, {
        notebookId,
        title,
        contentMarkdown: serializeTableDocument(document),
        contentJson: markdownToDoc(tableFallbackMarkdown(document)),
        tags: getOptionalStringArray(args.tags),
      }, getAuditActor(c), getActorLabel(c));
      return {
        memo: memoWithoutTablePayload(memo),
        schemaVersion: document.schemaVersion,
        fields: projectMcpTableFields(document),
        views: getTableViews(document),
        revision: memo.revision,
      };
    }
    case "update_table_schema": {
      assertScope(auth, "write:memos");
      const memoId = getRequiredString(args.memoId, "memoId");
      const expectedRevision = requiredTableRevision(args.expectedRevision);
      const memo = await getTableMemoSource(c.env.storage.db, auth.workspaceId, memoId);
      if (!memo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(memo, "write", "update this table's schema");
      const document = parseTableDocument(memo.contentMarkdown);
      if (!document) throw new AppError("not_table", "Memo is not a structured table", 400);
      if (memo.revision !== expectedRevision) {
        throw new AppError("revision_conflict", "Table changed since it was read. Read it again before writing.", 409);
      }
      const next = applyTableSchemaOperations(document, args.operations);
      const impact = tableSchemaImpact(document, next);
      if (args.dryRun === true) {
        const oldIds = new Set(document.fields.map((field) => field.id));
        return {
          dryRun: true,
          memoId,
          revision: memo.revision,
          schemaVersion: next.schemaVersion,
          fields: projectMcpTableFields(next).map((field) => ({ ...field, id: oldIds.has(field.id) ? field.id : null })),
          views: getTableViews(next),
          rules: (next.rules ?? []).map(formatTableRuleSummary),
          ...impact,
        };
      }
      const destructiveCount = impact.changedCellCount + (impact.clearedHistoryCount ?? 0);
      if (destructiveCount > 0 && args.allowDataChanges !== true) {
        const detail = impact.changedCellCount > 0
          ? `${impact.changedCellCount} existing cell values would change.`
          : `${impact.clearedHistoryCount} property history events would be cleared.`;
        throw new AppError("table_data_changes_required", `${detail} Preview with dryRun, then pass allowDataChanges=true.`, 409);
      }
      const result = await updateMemoRecord(c.env.storage.db, auth.workspaceId, memoId, {
        expectedRevision,
        contentMarkdown: serializeTableDocument(next),
        contentJson: markdownToDoc(tableFallbackMarkdown(next)),
        tags: parseJsonArray(memo.tags_json),
      }, getAuditActor(c), getActorLabel(c));
      if (!("memo" in result)) throw new AppError(result.error, result.message, result.status ?? 409);
      return {
        memoId,
        revision: result.memo.revision,
        schemaVersion: next.schemaVersion,
        fields: projectMcpTableFields(next),
        views: getTableViews(next),
        rules: (next.rules ?? []).map(formatTableRuleSummary),
        ...impact,
      };
    }
    case "add_table_record":
    case "update_table_record":
    case "delete_table_record": {
      assertScope(auth, "write:memos");
      const memoId = getRequiredString(args.memoId, "memoId");
      const expectedRevision = requiredTableRevision(args.expectedRevision);
      const memo = await getTableMemoSource(c.env.storage.db, auth.workspaceId, memoId);
      if (!memo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(memo, "write", "change this table's records");
      const document = parseTableDocument(memo.contentMarkdown);
      if (!document) throw new AppError("not_table", "Memo is not a structured table", 400);
      if (memo.revision !== expectedRevision) {
        throw new AppError("revision_conflict", "Table changed since it was read. Read it again before writing.", 409);
      }
      const recordId = name === "add_table_record" ? createTableId("rec") : getRequiredString(args.recordId, "recordId");
      const operation = name === "add_table_record" ? "add_record" : name === "update_table_record" ? "update_record" : "remove_record";
      const { document: next } = await applyMcpTableOperations(c.env.storage.db, memoId, document, [{
        op: operation, recordId, ...(operation === "remove_record" ? {} : { cells: args.cells }),
      }]);
      const result = await updateMemoRecord(c.env.storage.db, auth.workspaceId, memoId, {
        expectedRevision,
        contentMarkdown: serializeTableDocument(next),
        contentJson: markdownToDoc(tableFallbackMarkdown(next)),
        tags: parseJsonArray(memo.tags_json),
      }, getAuditActor(c), getActorLabel(c));
      if (!("memo" in result)) throw new AppError(result.error, result.message, result.status ?? 409);
      return {
        memoId,
        revision: result.memo.revision,
        recordId,
        ...(name === "delete_table_record" ? { deleted: true } : { record: tableDisplayRecord(next, next.records.find((item) => item.id === recordId)!) }),
      };
    }
    case "batch_table_records": {
      assertScope(auth, "write:memos");
      const memoId = getRequiredString(args.memoId, "memoId");
      const expectedRevision = requiredTableRevision(args.expectedRevision);
      const memo = await getTableMemoSource(c.env.storage.db, auth.workspaceId, memoId);
      if (!memo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(memo, "write", "change this table's records");
      const document = parseTableDocument(memo.contentMarkdown);
      if (!document) throw new AppError("not_table", "Memo is not a structured table", 400);
      if (memo.revision !== expectedRevision) {
        throw new AppError("revision_conflict", "Table changed since it was read. Read it again before writing.", 409);
      }
      if (!Array.isArray(args.operations) || args.operations.length < 1 || args.operations.length > 50) {
        throw new AppError("invalid_params", "operations must include 1–50 record changes", 400);
      }
      const normalizedOps = args.operations.map((raw) => {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
          throw new AppError("invalid_params", "Each operation must be an object", 400);
        }
        const opObj = raw as Record<string, unknown>;
        if (!["add_record", "update_record", "remove_record"].includes(String(opObj.op))) {
          throw new AppError("invalid_params", "batch_table_records only accepts add_record, update_record, or remove_record", 400);
        }
        if (opObj.op === "add_record") {
          return {
            op: "add_record" as const,
            recordId: typeof opObj.recordId === "string" && opObj.recordId.trim() ? opObj.recordId : createTableId("rec"),
            cells: opObj.cells ?? {},
          };
        }
        const recordId = getRequiredString(opObj.recordId, "recordId");
        return opObj.op === "remove_record"
          ? { op: "remove_record" as const, recordId }
          : { op: "update_record" as const, recordId, cells: opObj.cells };
      });
      const { document: next } = await applyMcpTableOperations(c.env.storage.db, memoId, document, normalizedOps);
      const result = await updateMemoRecord(c.env.storage.db, auth.workspaceId, memoId, {
        expectedRevision,
        contentMarkdown: serializeTableDocument(next),
        contentJson: markdownToDoc(tableFallbackMarkdown(next)),
        tags: parseJsonArray(memo.tags_json),
      }, getAuditActor(c), getActorLabel(c));
      if (!("memo" in result)) throw new AppError(result.error, result.message, result.status ?? 409);
      const byId = new Map(next.records.map((row) => [row.id, row]));
      return {
        memoId,
        revision: result.memo.revision,
        results: normalizedOps.map((op) => {
          if (op.op === "remove_record") return { op: op.op, recordId: op.recordId, deleted: true };
          const row = byId.get(op.recordId);
          return row
            ? { op: op.op, recordId: op.recordId, record: tableDisplayRecord(next, row) }
            : { op: op.op, recordId: op.recordId, deleted: true };
        }),
      };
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
    case "create_infographic_memo": {
      assertScope(auth, "write:memos");
      const notebookId = getRequiredString(args.notebookId, "notebookId");
      assertNotebookAccess(notebookAccess, "write", notebookId, "create an infographic memo");
      const template = getRequiredString(args.template, "template");
      const compiled = compileInfographicNote(template, args.data);
      if (!compiled.ok) throw new AppError("invalid_params", compiled.message, 400);
      const document = { schemaVersion: INFOGRAPHIC_SCHEMA_VERSION, syntax: compiled.syntax };
      const memo = await createMemoRecord(c.env.storage.db, auth.workspaceId, {
        notebookId,
        title: getOptionalString(args.title) ?? compiled.title,
        contentMarkdown: serializeInfographicDocument(document),
        contentJson: markdownToDoc(infographicFallbackMarkdown(document)),
        tags: getOptionalStringArray(args.tags),
      }, getAuditActor(c), getActorLabel(c));
      return {
        memo: memoWithoutInfographicPayload(memo),
        infographic: true,
        template,
        revision: memo.revision,
      };
    }
    case "create_diagram_memo": {
      assertScope(auth, "write:memos");
      const notebookId = getRequiredString(args.notebookId, "notebookId");
      assertNotebookAccess(notebookAccess, "write", notebookId, "create a diagram memo");
      const ir = parseDiagramMemoIr(args);
      const { compileDiagramIr } = await import("@edgeever/shared/diagram-layout");
      // Generated mind maps and flowcharts start with the editor's default
      // theme even when an agent supplies an arbitrary color scheme.
      const document = compileDiagramIr(ir.kind === "mind-map" || ir.kind === "flowchart"
        ? { ...ir, theme: DIAGRAM_DEFAULT_THEME }
        : ir);
      const contentMarkdown = serializeDiagramDocument(document);
      if (!parseDiagramDocument(contentMarkdown)) {
        throw new AppError("invalid_params", "The diagram graph could not be compiled", 400);
      }
      const memo = await createMemoRecord(c.env.storage.db, auth.workspaceId, {
        notebookId,
        title: getOptionalString(args.title) ?? undefined,
        contentMarkdown,
        tags: getOptionalStringArray(args.tags),
      }, getAuditActor(c), getActorLabel(c));

      return {
        memo: memoWithoutDiagramPayload(memo),
        diagramKind: document.kind,
        diagram: diagramSemanticGraph(document),
      };
    }
    case "create_poster_memo": {
      assertScope(auth, "write:memos");
      assertNotebookAccess(notebookAccess, "write", getRequiredString(args.notebookId, "notebookId"), "create a poster memo");
      const { args: input, document } = compilePosterMemo(args);
      const memo = await createMemoRecord(c.env.storage.db, auth.workspaceId, {
        notebookId: input.notebookId, title: input.title,
        contentMarkdown: serializePosterDocument(document), tags: input.tags,
      }, getAuditActor(c), getActorLabel(c));
      return { memo: { id: memo.id, title: memo.title, notebookId: memo.notebookId, revision: memo.revision }, poster: true, template: input.template, format: input.format };
    }
    case "create_html_note": {
      assertScope(auth, "write:memos");
      const notebookId = getRequiredString(args.notebookId, "notebookId");
      assertNotebookAccess(notebookAccess, "write", notebookId, "create an HTML note");
      const title = getRequiredString(args.title, "title");
      if (title.length > 160) throw new AppError("invalid_params", "title must have at most 160 characters", 400);
      const html = requiredHtmlSource(args.html);
      const height = optionalHtmlHeight(args.height);
      let document;
      try {
        document = createHtmlDocument(html, height);
      } catch {
        throw new AppError("invalid_params", "HTML source or height is invalid", 400);
      }
      const contentMarkdown = serializeHtmlDocument(document);
      const memo = await createMemoRecord(c.env.storage.db, auth.workspaceId, {
        notebookId,
        title,
        contentMarkdown,
        contentJson: markdownToDoc(htmlFallbackMarkdown(document)),
        tags: getOptionalStringArray(args.tags),
      }, getAuditActor(c), getActorLabel(c));
      return { memo: htmlNoteMeta(memo), html: document.html, height: document.height };
    }
    case "update_html_note": {
      assertScope(auth, "write:memos");
      const memoId = getRequiredString(args.memoId, "memoId");
      const memo = await getMemoDetail(c.env.storage.db, auth.workspaceId, memoId);
      if (!memo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(memo, "write", "edit this HTML note");
      const current = parseHtmlDocument(memo.contentMarkdown);
      if (!current) throw new AppError("not_html", "Memo is not an HTML note", 400);
      const expectedRevision = args.expectedRevision === undefined ? undefined : args.expectedRevision;
      if (expectedRevision !== undefined && (typeof expectedRevision !== "number" || !Number.isInteger(expectedRevision) || expectedRevision < 0)) {
        throw new AppError("invalid_params", "expectedRevision must be a non-negative integer", 400);
      }
      if (expectedRevision !== undefined && expectedRevision !== memo.revision) {
        throw new AppError("revision_conflict", "HTML note changed. Read it again before editing.", 409);
      }
      if (args.html === undefined && args.title === undefined && args.height === undefined) {
        throw new AppError("invalid_params", "Provide html, title, or height to update", 400);
      }
      const html = args.html === undefined ? current.html : requiredHtmlSource(args.html);
      const height = optionalHtmlHeight(args.height) ?? current.height;
      const title = args.title === undefined ? memo.title ?? "" : getRequiredString(args.title, "title");
      if (title.length > 160) throw new AppError("invalid_params", "title must have at most 160 characters", 400);
      let document;
      try {
        document = createHtmlDocument(html, height);
      } catch {
        throw new AppError("invalid_params", "HTML source or height is invalid", 400);
      }
      const contentMarkdown = serializeHtmlDocument(document);
      const result = await updateMemoRecord(c.env.storage.db, auth.workspaceId, memoId, {
        // Even a title-only request carries the source from the read above.
        expectedRevision: expectedRevision ?? memo.revision,
        title,
        contentMarkdown,
        contentJson: markdownToDoc(htmlFallbackMarkdown(document)),
        allowDestructiveOverwrite: true,
      }, getAuditActor(c), getActorLabel(c));
      if (!("memo" in result)) throw new AppError(result.error, result.message, result.status ?? 409);
      return { memo: htmlNoteMeta(result.memo), html: document.html, height: document.height };
    }
    case "request_poster_render": {
      assertScope(auth, "write:memos");
      assertScope(auth, "write:resources");
      const renderMemo = await getMemoDetail(c.env.storage.db, auth.workspaceId, getRequiredString(args.memoId, "memoId"));
      if (!renderMemo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(renderMemo, "write", "request a poster render");
      const input = {
        workspace: auth.workspaceId,
        memoId: renderMemo.id,
        revision: args.expectedRevision as number,
        templateId: getOptionalString(args.templateId) ?? undefined,
      };
      return c.env.enqueuePosterRender
        ? c.env.enqueuePosterRender(input)
        : requestPosterRender(c.env.storage.db, input);
    }
    case "get_poster_render_job": {
      assertScope(auth, "read:memos");
      const row = await readPosterRenderJob(c.env.storage.db, auth.workspaceId, getRequiredString(args.jobId, "jobId"));
      if (!row) throw new AppError("not_found", "Render task not found", 404);
      if (notebookAccess.restricted) {
        const jobMemo = await getMemoDetail(c.env.storage.db, auth.workspaceId, row.memo_id);
        if (!jobMemo) throw new AppError("not_found", "Render task not found", 404);
        assertMemoAccess(jobMemo, "read", "read this render task");
      }
      return posterRenderJob(row);
    }
    case "get_poster_capabilities": {
      assertScope(auth, "read:memos");
      return posterCapabilities();
    }
    case "get_poster_preview":
    case "export_poster": {
      assertScope(auth, "read:memos");
      const memo = await getMemoDetail(c.env.storage.db, auth.workspaceId, getRequiredString(args.memoId, "memoId"));
      if (!memo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(memo, "read", "read this poster");
      const poster = parsePosterDocument(memo.contentMarkdown);
      if (!poster) throw new AppError("not_poster", "Memo is not an editable poster", 400);
      if (name === "export_poster" && args.format === "source") {
        return { memoId: memo.id, revision: memo.revision, filename: `${(memo.title || "poster").replace(/[\\/:*?"<>|]/g, "_")}.json`, mimeType: "application/json", content: JSON.stringify(poster, null, 2) };
      }
      if (name === "export_poster" && args.format !== "saved_preview") throw new AppError("invalid_params", "Choose source or saved_preview", 400);
      assertScope(auth, "read:resources");
      const row = poster.previewResourceId ? await getResourceRow(c.env.storage.db, auth.workspaceId, poster.previewResourceId) : null;
      if (!row || row.memo_id !== memo.id || row.kind !== "image") {
        const unavailable = { available: false, memoId: memo.id, revision: memo.revision, reason: "browser_render_required", message: "No current rendered preview. Call request_poster_render with this revision and wait for an online desktop/Web workspace, or open and save the poster editor. Never present source or an old image as a current preview." };
        if (name === "export_poster") throw new AppError("preview_unavailable", unavailable.message, 409);
        return unavailable;
      }
      if (!["image/png", "image/jpeg", "image/webp"].includes(row.mime_type ?? "")) throw new AppError("preview_unavailable", "Preview is not a supported rendered image", 409);
      const maxPreviewBytes = 4 * 1024 * 1024;
      if (row.byte_size > maxPreviewBytes) throw new AppError("preview_too_large", "Preview exceeds 4 MiB. Export through the browser editor.", 413);
      const storage = await resolveObjectStorage(c.env, row.storage_config_id);
      const object = await storage.store.get(row.object_key);
      if (!object) throw new AppError("preview_unavailable", "The preview image file is missing", 409);
      if (object.size > maxPreviewBytes) {
        await object.body.cancel();
        throw new AppError("preview_too_large", "Preview exceeds 4 MiB. Export through the browser editor.", 413);
      }
      const bytes = new Uint8Array(await new Response(object.body).arrayBuffer());
      if (!bytes.length || bytes.length > maxPreviewBytes) throw new AppError("preview_unavailable", "Invalid preview image size", 409);
      return { available: true, memoId: memo.id, revision: memo.revision, resource: mapResource(row), renderer: "browser", image: { data: encodeBase64Data(bytes), mimeType: row.mime_type! } };
    }
    case "get_poster": {
      assertScope(auth, "read:memos");
      const memo = await getMemoDetail(c.env.storage.db, auth.workspaceId, getRequiredString(args.memoId, "memoId"));
      if (!memo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(memo, "read", "read this poster");
      const poster = parsePosterDocument(memo.contentMarkdown);
      if (!poster) throw new AppError("not_poster", "Memo is not an editable poster", 400);
      return { memo: { id: memo.id, title: memo.title, notebookId: memo.notebookId, revision: memo.revision }, poster };
    }
    case "update_poster": {
      assertScope(auth, "write:memos");
      const memoId = getRequiredString(args.memoId, "memoId");
      const memo = await getMemoDetail(c.env.storage.db, auth.workspaceId, memoId);
      if (!memo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(memo, "write", "edit this poster");
      if (memo.revision !== args.expectedRevision) throw new AppError("revision_conflict", "Poster changed. Read it again before editing.", 409);
      const current = parsePosterDocument(memo.contentMarkdown);
      if (!current) throw new AppError("not_poster", "Memo is not an editable poster", 400);
      const mutation = applyPosterEdits(args, current);
      const images = mutation.document.elements.filter(element => element.type === "image");
      if (images.length) {
        const owned = new Set((await listResourcesForMemo(c.env.storage.db, auth.workspaceId, memo.id))
          .filter(resource => resource.kind === "image").map(resource => resource.id));
        if (images.some(image => !owned.has(image.resourceId))) {
          throw new AppError("invalid_params", "Poster images must be active image resources belonging to this memo", 400);
        }
      }
      if (args.dryRun === true || !mutation.changed) return { dryRun: args.dryRun === true, memo, poster: mutation.document, changed: mutation.changed };
      const result = await updateMemoRecord(c.env.storage.db, auth.workspaceId, memoId, {
        expectedRevision: args.expectedRevision, contentMarkdown: serializePosterDocument(mutation.document),
      }, getAuditActor(c), getActorLabel(c));
      if (result.error !== undefined) throw new AppError(result.error, result.message, result.status ?? 400);
      return { memo: result.memo, poster: mutation.document, changed: true };
    }
    case "get_diagram": {
      assertScope(auth, "read:memos");
      const memoId = getRequiredString(args.memoId, "memoId");
      const memo = await getMemoDetail(c.env.storage.db, auth.workspaceId, memoId);
      if (!memo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(memo, "read", "read this diagram");
      const document = parseDiagramDocument(memo.contentMarkdown);
      if (!document) throw new AppError("not_diagram", "Memo is not an editable diagram", 400);
      return {
        memo: { id: memo.id, title: memo.title, revision: memo.revision, updatedAt: memo.updatedAt },
        diagram: diagramSemanticGraph(document, args.includeLayout === true),
      };
    }
    case "update_diagram": {
      assertScope(auth, "write:memos");
      const memoId = getRequiredString(args.memoId, "memoId");
      if (typeof args.expectedRevision !== "number" || !Number.isInteger(args.expectedRevision) || args.expectedRevision < 0) {
        throw new AppError("invalid_params", "expectedRevision must be a non-negative integer", 400);
      }
      const memo = await getMemoDetail(c.env.storage.db, auth.workspaceId, memoId);
      if (!memo) throw new AppError("not_found", "Memo not found", 404);
      assertMemoAccess(memo, "write", "edit this diagram");
      if (memo.revision !== args.expectedRevision) {
        throw new AppError("revision_conflict", "Diagram was updated elsewhere. Read it again before applying operations.", 409);
      }
      const current = parseDiagramDocument(memo.contentMarkdown);
      if (!current) throw new AppError("not_diagram", "Memo is not an editable diagram", 400);
      const mutation = await applyDiagramOperations(args, current);
      if (args.dryRun === true) {
        return {
          dryRun: true,
          memo: { id: memo.id, title: memo.title, revision: memo.revision, updatedAt: memo.updatedAt },
          changes: mutation.changes,
          diagram: diagramSemanticGraph(mutation.document),
        };
      }
      const result = await updateMemoRecord(c.env.storage.db, auth.workspaceId, memoId, {
        expectedRevision: args.expectedRevision,
        contentMarkdown: mutation.contentMarkdown,
      }, getAuditActor(c), getActorLabel(c));
      if (result.error !== undefined) {
        throw new AppError(result.error, result.message, result.status ?? 400);
      }
      return {
        memo: { id: result.memo.id, title: result.memo.title, revision: result.memo.revision, updatedAt: result.memo.updatedAt },
        changes: mutation.changes,
        diagram: diagramSemanticGraph(mutation.document),
      };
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
    case "list_note_templates": {
      assertScope(auth, "read:memos");
      assertTemplatesAllowed();
      return { templates: await listMemoTemplates(c.env.storage.db, auth.workspaceId) };
    }
    case "get_note_template": {
      assertScope(auth, "read:memos");
      assertTemplatesAllowed();
      const template = await getMemoTemplate(
        c.env.storage.db,
        auth.workspaceId,
        getRequiredString(args.templateId, "templateId"),
      );
      if (!template) throw new AppError("not_found", "Template not found", 404);
      return { template };
    }
    case "create_note_template": {
      assertScope(auth, "write:memos");
      assertTemplatesAllowed();
      assertMcpMutationAllowed(c.env);
      const input = parseMcpInput(TemplateCreateSchema, args);
      const memo = input.memoId
        ? await getMemoDetail(c.env.storage.db, auth.workspaceId, input.memoId)
        : null;
      if (input.memoId && !memo) throw new AppError("not_found", "Memo not found", 404);
      if (memo) assertMemoAccess(memo, "read", "create a template from this memo");

      const id = createId("template");
      const now = isoNow();
      const title = memo?.title ?? (input.title?.trim() || null);
      const contentMarkdown = memo?.contentMarkdown ?? input.contentMarkdown ?? "";
      const tags = memo?.tags ?? input.tags ?? [];
      const contentJson = memo?.contentJson ?? markdownToDoc(contentMarkdown);
      await c.env.storage.db.prepare(
        `INSERT INTO memo_templates (
           id, workspace_id, name, description, title, content_json, content_markdown, tags_json, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        id,
        auth.workspaceId,
        input.name.trim(),
        input.description?.trim() || null,
        title,
        JSON.stringify(contentJson),
        contentMarkdown,
        JSON.stringify(tags),
        now,
        now,
      ).run();
      const actor = getAuditActor(c);
      await audit(c.env.storage.db, actor.actorType, actor.actorId, "template.create", "template", id, {
        memoId: input.memoId ?? null,
      });
      return { template: await getMemoTemplate(c.env.storage.db, auth.workspaceId, id) };
    }
    case "update_note_template": {
      assertScope(auth, "write:memos");
      assertTemplatesAllowed();
      assertMcpMutationAllowed(c.env);
      const templateId = getRequiredString(args.templateId, "templateId");
      const input = parseMcpInput(TemplateUpdateSchema, args);
      if (Object.keys(input).length === 0) {
        throw new AppError("invalid_params", "At least one template field is required.", 400);
      }
      const current = await getMemoTemplate(c.env.storage.db, auth.workspaceId, templateId);
      if (!current) throw new AppError("not_found", "Template not found", 404);

      const contentMarkdown = input.contentMarkdown ?? current.contentMarkdown;
      const contentJson = input.contentMarkdown !== undefined
        ? markdownToDoc(contentMarkdown)
        : current.contentJson;
      const now = isoNow();
      await c.env.storage.db.prepare(
        `UPDATE memo_templates
         SET name = ?, description = ?, title = ?, content_json = ?, content_markdown = ?, tags_json = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ?`,
      ).bind(
        input.name ?? current.name,
        input.description !== undefined ? input.description?.trim() || null : current.description,
        input.title !== undefined ? input.title?.trim() || null : current.title,
        JSON.stringify(contentJson),
        contentMarkdown,
        JSON.stringify(input.tags ?? current.tags),
        now,
        templateId,
        auth.workspaceId,
      ).run();
      const actor = getAuditActor(c);
      await audit(c.env.storage.db, actor.actorType, actor.actorId, "template.update", "template", templateId, {});
      return { template: await getMemoTemplate(c.env.storage.db, auth.workspaceId, templateId) };
    }
    case "delete_note_template": {
      assertScope(auth, "write:memos");
      assertTemplatesAllowed();
      assertMcpMutationAllowed(c.env);
      const templateId = getRequiredString(args.templateId, "templateId");
      const current = await getMemoTemplate(c.env.storage.db, auth.workspaceId, templateId);
      if (!current) throw new AppError("not_found", "Template not found", 404);
      await c.env.storage.db.prepare(
        `DELETE FROM memo_templates WHERE id = ? AND workspace_id = ?`,
      ).bind(templateId, auth.workspaceId).run();
      const actor = getAuditActor(c);
      await audit(c.env.storage.db, actor.actorType, actor.actorId, "template.delete", "template", templateId, {});
      return { ok: true };
    }
    case "use_note_template": {
      assertScope(auth, "write:memos");
      assertTemplatesAllowed();
      assertMcpMutationAllowed(c.env);
      assertNotebookAccess(notebookAccess, "write", getRequiredString(args.notebookId, "notebookId"), "create a memo from this template");
      const templateId = getRequiredString(args.templateId, "templateId");
      const template = await getMemoTemplate(c.env.storage.db, auth.workspaceId, templateId);
      if (!template) throw new AppError("not_found", "Template not found", 404);
      const memo = await createMemoRecord(c.env.storage.db, auth.workspaceId, {
        notebookId: getRequiredString(args.notebookId, "notebookId"),
        title: template.title ? renderTemplateTitle(template.title, { templateName: template.name }) : undefined,
        contentMarkdown: template.contentMarkdown,
        tags: template.tags,
      }, getAuditActor(c), getActorLabel(c));
      const actor = getAuditActor(c);
      await audit(c.env.storage.db, actor.actorType, actor.actorId, "template.use", "template", templateId, { memoId: memo.id });
      return { memo };
    }
    case "list_ai_instructions": {
      assertScope(auth, "read:memos");
      assertWorkspaceResourcesAllowed("AI instructions");
      return {
        instructions: await listAiPromptTemplates(
          c.env.storage.db,
          auth.workspaceId,
          getOptionalString(args.locale),
        ),
      };
    }
    case "get_ai_instruction": {
      assertScope(auth, "read:memos");
      assertWorkspaceResourcesAllowed("AI instructions");
      const row = await getAiPromptTemplateRow(
        c.env.storage.db,
        auth.workspaceId,
        getRequiredString(args.instructionId, "instructionId"),
      );
      if (!row) throw new AppError("not_found", "AI instruction not found", 404);
      return { instruction: mapAiPromptTemplateRow(row, getOptionalString(args.locale)) };
    }
    case "create_ai_instruction": {
      assertScope(auth, "write:memos");
      assertWorkspaceResourcesAllowed("AI instructions");
      assertMcpMutationAllowed(c.env);
      const input = parseMcpInput(AiPromptTemplateCreateSchema, args);
      const id = createId("aiprompt");
      const now = isoNow();
      const actor = getAuditActor(c);
      await c.env.storage.db.batch([
        c.env.storage.db.prepare(
          `INSERT INTO ai_prompt_templates (
             id, workspace_id, seed_key, action, parameter_kind, result_mode,
             name, description, instruction,
             name_customized, description_customized, instruction_customized,
             created_at, updated_at
           ) VALUES (?, ?, NULL, 'custom', ?, ?, ?, ?, ?, 1, 1, 1, ?, ?)`,
        ).bind(
          id,
          auth.workspaceId,
          input.parameterKind,
          input.resultMode,
          input.name.trim(),
          input.description?.trim() || null,
          input.instruction.trim(),
          now,
          now,
        ),
        auditStatement(c.env.storage.db, actor.actorType, actor.actorId, "ai_prompt.create", "ai_prompt", id, {}),
      ]);
      const row = await getAiPromptTemplateRow(c.env.storage.db, auth.workspaceId, id);
      return { instruction: mapAiPromptTemplateRow(row!, getOptionalString(args.locale)) };
    }
    case "update_ai_instruction": {
      assertScope(auth, "write:memos");
      assertWorkspaceResourcesAllowed("AI instructions");
      assertMcpMutationAllowed(c.env);
      const instructionId = getRequiredString(args.instructionId, "instructionId");
      const input = parseMcpInput(AiPromptTemplateUpdateSchema, args);
      const current = await getAiPromptTemplateRow(c.env.storage.db, auth.workspaceId, instructionId);
      if (!current) throw new AppError("not_found", "AI instruction not found", 404);

      const now = isoNow();
      const actor = getAuditActor(c);
      await c.env.storage.db.batch([
        c.env.storage.db.prepare(
          `UPDATE ai_prompt_templates
           SET name = ?, description = ?, instruction = ?,
               parameter_kind = ?, result_mode = ?,
               name_customized = ?, description_customized = ?, instruction_customized = ?,
               updated_at = ?
           WHERE id = ? AND workspace_id = ?`,
        ).bind(
          input.name?.trim() ?? current.name,
          input.description !== undefined ? input.description?.trim() || null : current.description,
          input.instruction?.trim() ?? current.instruction,
          input.parameterKind ?? current.parameter_kind,
          input.resultMode ?? current.result_mode,
          input.name !== undefined ? 1 : current.name_customized,
          input.description !== undefined ? 1 : current.description_customized,
          input.instruction !== undefined ? 1 : current.instruction_customized,
          now,
          instructionId,
          auth.workspaceId,
        ),
        auditStatement(c.env.storage.db, actor.actorType, actor.actorId, "ai_prompt.update", "ai_prompt", instructionId, {}),
      ]);
      const row = await getAiPromptTemplateRow(c.env.storage.db, auth.workspaceId, instructionId);
      return { instruction: mapAiPromptTemplateRow(row!, getOptionalString(args.locale)) };
    }
    case "delete_ai_instruction": {
      assertScope(auth, "write:memos");
      assertWorkspaceResourcesAllowed("AI instructions");
      assertMcpMutationAllowed(c.env);
      const instructionId = getRequiredString(args.instructionId, "instructionId");
      const current = await getAiPromptTemplateRow(c.env.storage.db, auth.workspaceId, instructionId);
      if (!current) throw new AppError("not_found", "AI instruction not found", 404);
      const actor = getAuditActor(c);
      await c.env.storage.db.batch([
        c.env.storage.db.prepare(
          `DELETE FROM ai_prompt_templates WHERE id = ? AND workspace_id = ?`,
        ).bind(instructionId, auth.workspaceId),
        auditStatement(c.env.storage.db, actor.actorType, actor.actorId, "ai_prompt.delete", "ai_prompt", instructionId, {}),
      ]);
      return { ok: true };
    }
    case "restore_default_ai_instructions": {
      assertScope(auth, "write:memos");
      assertWorkspaceResourcesAllowed("AI instructions");
      assertMcpMutationAllowed(c.env);
      const result = await restoreMissingDefaultAiPrompts(c.env.storage.db, auth.workspaceId);
      if (result.restoredCount > 0) {
        const actor = getAuditActor(c);
        await audit(c.env.storage.db, actor.actorType, actor.actorId, "ai_prompt.restore_defaults", "workspace", auth.workspaceId, result);
      }
      return {
        ...result,
        instructions: await listAiPromptTemplates(
          c.env.storage.db,
          auth.workspaceId,
          getOptionalString(args.locale),
        ),
      };
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
};
