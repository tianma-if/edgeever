import {
  addTableField,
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
import { assertSameHead, isCurrentHead, readMcpTablePage, readSharedRecordsById } from "./mcp-table-records";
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
import { applySharedMemoRecords } from "./memo-write-service";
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

function recordOperations(name: string, args: Record<string, unknown>) {
  if (name !== "batch_table_records") {
    const recordId = name === "add_table_record" ? createTableId("rec") : getRequiredString(args.recordId, "recordId");
    const op = name === "add_table_record" ? "add_record" : name === "update_table_record" ? "update_record" : "remove_record";
    return [{ op, recordId, ...(op === "remove_record" ? {} : { cells: args.cells }) }];
  }
  if (!Array.isArray(args.operations) || args.operations.length < 1 || args.operations.length > 50) {
    throw new AppError("invalid_params", "operations must include 1–50 record changes", 400);
  }
  return args.operations.map((raw) => {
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
}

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
      const recordId = getOptionalString(args.recordId);
      const viewId = getOptionalString(args.viewId);
      const limit = clampNumber(Number(args.limit ?? 50), 1, 100);
      const { document, revision, pageRecords, totalRecords, offset } = await readMcpTablePage(
        c.env.storage.db, auth.workspaceId, memoId,
        { recordId, viewId, offset: clampNumber(Number(args.offset ?? 0), 0, Number.MAX_SAFE_INTEGER), limit, includeHistory: args.includeHistory === true },
        memo => assertMemoAccess(memo, "read", "read this table"), dependencies,
      );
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
        revision,
        schemaVersion: document.schemaVersion,
        fields: projectMcpTableFields(document),
        views: getTableViews(document),
        rules: (document.rules ?? []).map(formatTableRuleSummary),
        ...(document.functions?.length ? { functions: document.functions.map((fn) => ({ name: fn.name, version: fn.version, parameters: fn.parameters })) } : {}),
        records: recordsWithRowMemo,
        totalRecords,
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
    case "delete_table_record":
    case "batch_table_records": {
      assertScope(auth, "write:memos");
      const memoId = getRequiredString(args.memoId, "memoId");
      const expectedRevision = requiredTableRevision(args.expectedRevision);
      const db = c.env.storage.db;
      const workspace = auth.workspaceId;
      const current = await getSharedMemoWriteState(db, workspace, memoId);
      const check = (notebookId: string, revision: number) => {
        assertMemoAccess({ notebookId }, "write", "change this table's records");
        if (revision !== expectedRevision) {
          throw new AppError("revision_conflict", "Table changed since it was read. Read it again before writing.", 409);
        }
      };
      if (current) check(current.notebook_id, current.revision);
      const normalizedOps = recordOperations(name, args);
      const header: TableDocument | null = current && JSON.parse(current.header_json);
      let next: TableDocument;
      let revision: number;
      // Updates are row-local. Inserts/deletes need full ordering and limit checks,
      // and tracked edits need hydrated history, so keep their document path.
      if (current && isCurrentHead(current) && header && header.historyRef === undefined && !header.fields.some(field => field.trackHistory)
        && normalizedOps.every(operation => operation.op === "update_record")) {
        const ids = [...new Set(normalizedOps.map(operation => operation.recordId))];
        const records = await readSharedRecordsById(db, workspace, memoId, ids);
        assertSameHead(current, await getSharedMemoWriteState(db, workspace, memoId));
        const document: TableDocument = { ...header, cellEncoding: "nullable-v1", records };
        next = (await applyMcpTableOperations(db, memoId, document, normalizedOps)).document;
        const puts = next.records.filter((row, i) => JSON.stringify(row.cells) !== JSON.stringify(records[i]!.cells));
        revision = puts.length
          ? (await applySharedMemoRecords(db, workspace, current, header, { puts, deletes: [] }, getAuditActor(c), getActorLabel(c))).revision
          : current.revision;
      } else {
        const memo = await getTableMemoSource(db, workspace, memoId);
        if (!memo) throw new AppError("not_found", "Memo not found", 404);
        check(memo.notebookId, memo.revision);
        const document = parseTableDocument(memo.contentMarkdown);
        if (!document) throw new AppError("not_table", "Memo is not a structured table", 400);
        next = (await applyMcpTableOperations(db, memoId, document, normalizedOps)).document;
        const result = await updateMemoRecord(db, workspace, memoId, {
          expectedRevision,
          contentMarkdown: serializeTableDocument(next),
          contentJson: markdownToDoc(tableFallbackMarkdown(next)),
          tags: parseJsonArray(memo.tags_json),
        }, getAuditActor(c), getActorLabel(c));
        if (!("memo" in result)) throw new AppError(result.error, result.message, result.status ?? 409);
        revision = result.memo.revision;
      }
      const byId = new Map(next.records.map(row => [row.id, row]));
      if (name !== "batch_table_records") {
        const { recordId } = normalizedOps[0]!;
        return {
          memoId, revision, recordId,
          ...(name === "delete_table_record" ? { deleted: true } : { record: tableDisplayRecord(next, byId.get(recordId)!) }),
        };
      }
      return {
        memoId,
        revision,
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
