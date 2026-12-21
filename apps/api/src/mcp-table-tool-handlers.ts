import {
  addTableField,
  applyTableView,
  createTableId,
  formatTableRuleSummary,
  getTableViews,
  markdownToDoc,
  parseTableDocument,
  serializeTableDocument,
  setTableHistoryTracking,
  TABLE_FIELD_LIMIT,
  TABLE_SCHEMA_VERSION,
  tableDisplayRecord,
  tableFallbackMarkdown,
  tableFieldHistory,
  type MemoDetail,
  type MemoSummary,
  type TableDocument,
  type TableHistoryEvent,
} from "@edgeever/shared";
import type { AppContext, AuthContext } from "./api-context";
import { AppError } from "./app-error";
import { parseJsonArray } from "./entity-utils";
import { getOptionalString, getOptionalStringArray, getRequiredString } from "./mcp-json-rpc";
import {
  applyMcpTableOperations,
  applyTableSchemaOperations,
  ensureUniqueTableFieldName,
  memoWithoutTablePayload,
  projectMcpTableFields,
  requiredTableRevision,
  tableFieldInput,
  tableSchemaImpact,
} from "./mcp-table-tools";
import type { McpToolDependencies } from "./mcp-tool-service";
import { assertScope, getActorLabel, getAuditActor } from "./request-auth";
import { listActiveRowPageMemoIds, openTableRowPage } from "./table-row-pages";
import { assertNotebookAccess, type NotebookAccess } from "./token-notebook-access";

export const TABLE_MCP_TOOL_NAMES = new Set([
  "get_table_records",
  "create_table_memo",
  "update_table_schema",
  "add_table_record",
  "update_table_record",
  "delete_table_record",
  "batch_table_records",
  "open_table_row_memo",
]);

type TableMcpHelpers = {
  notebookAccess: NotebookAccess;
  assertMemoAccess: (memo: { notebookId: string }, kind: "read" | "write", action: string) => void;
  includeAllMemoFormats: (format: unknown) => boolean;
  projectMcpMemo: (memo: MemoSummary | MemoDetail) => unknown;
  dependencies: Pick<
    McpToolDependencies,
    "clampNumber" | "createMemoRecord" | "getMemoDetail" | "getSharedMemoWriteState" | "getTableMemoSource" | "readPageRow" | "updateMemoRecord"
  >;
};

export const callTableMcpTool = async (
  c: AppContext,
  auth: AuthContext,
  name: string,
  args: Record<string, unknown>,
  helpers: TableMcpHelpers,
) => {
  const { notebookAccess, assertMemoAccess, includeAllMemoFormats, projectMcpMemo, dependencies } = helpers;
  const { clampNumber, createMemoRecord, getMemoDetail, getSharedMemoWriteState, getTableMemoSource, readPageRow, updateMemoRecord } = dependencies;

  switch (name) {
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
      const rowMemoIds = await listActiveRowPageMemoIds(
        c.env.storage.db,
        auth.workspaceId,
        memoId,
        pageRecords.map((item) => item.id),
        notebookAccess,
      );
      const recordsWithRowMemo = pageRecords.map((item) => {
        const rowMemoId = rowMemoIds.get(item.id);
        return rowMemoId ? { ...item, rowMemoId } : item;
      });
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
        records: recordsWithRowMemo,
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
    case "open_table_row_memo": {
      assertScope(auth, "read:memos");
      assertScope(auth, "write:memos");
      const includeAllFormats = includeAllMemoFormats(args.format);
      const memoId = getRequiredString(args.memoId, "memoId");
      const recordId = getRequiredString(args.recordId, "recordId");
      const { memo, created } = await openTableRowPage(
        c.env.storage.db,
        auth.workspaceId,
        memoId,
        recordId,
        notebookAccess,
        getAuditActor(c),
        getActorLabel(c),
        { createMemoRecord, getMemoDetail, getSharedMemoWriteState, readPageRow },
      );
      return {
        memo: includeAllFormats ? memo : projectMcpMemo(memo),
        created,
      };
    }
    default:
      throw new Error(`Unknown table tool: ${name}`);
  }
};
