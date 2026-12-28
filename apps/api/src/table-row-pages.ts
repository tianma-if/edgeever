import {
  DEFAULT_MEMO_TITLE,
  getTablePageField,
  MemoCreateSchema,
  parseTableDocument,
  type MemoDetail,
  type TableDocument,
  type TableRecord,
} from "@edgeever/shared";
import type { AuditActor } from "./api-context";
import { AppError } from "./app-error";
import { notebookExists } from "./notebook-service";
import { segmentSearchText } from "./memo-search-index";
import { tableConflict } from "./shared-table-store";
import type { DatabaseAdapter, PreparedStatementAdapter } from "./storage-contract";
import {
  assertNotebookAccess,
  hasNotebook,
  memoNotebookAccessSql,
  notebookAccessBinds,
  parseNotebookAccessJson,
  parseNotebookAccessLevel,
  resolveNotebookAccess,
  type NotebookAccess,
} from "./token-notebook-access";

export const assertRowPageWrite = async (db: DatabaseAdapter, workspace: string, actor: AuditActor, notebooks: Set<string>) => {
  if (actor.actorType !== "agent" || !notebooks.size) return;
  const token = await db.prepare("SELECT notebook_access_json, notebook_access_level FROM api_tokens WHERE workspace_id = ? AND id = ?")
    .bind(workspace, actor.actorId).first<{ notebook_access_json: string | null; notebook_access_level: string }>();
  if (!token) throw new AppError("forbidden", "Missing notebook access.", 403);
  const access = await resolveNotebookAccess(db, workspace, parseNotebookAccessJson(token.notebook_access_json), parseNotebookAccessLevel(token.notebook_access_level));
  for (const id of notebooks) assertNotebookAccess(access, "write", id, "rename a row page");
};

export const rowPageTitle = (value: unknown) => {
  const title = MemoCreateSchema.shape.title.safeParse(value ?? "");
  if (!title.success) throw new AppError("row_page_title_invalid", "The row title exceeds the note title limit.", 400);
  return title.data || DEFAULT_MEMO_TITLE;
};

type LinkedPage = { id: string; row_record_id: string; title: string; notebook_id: string };

export const rowPageWrites = async (
  db: DatabaseAdapter, workspace: string, tableId: string, header: TableDocument,
  puts: TableRecord[], deletes: string[], actor: AuditActor, actorLabel: string, now: string,
) => {
  const writes: PreparedStatementAdapter[] = [];
  if (deletes.length) {
    writes.push(db.prepare(`UPDATE memos SET row_table_id = NULL, row_record_id = NULL, updated_at = ?
      WHERE workspace_id = ? AND row_table_id = ? AND row_record_id IN (SELECT value FROM json_each(?))`)
      .bind(now, workspace, tableId, JSON.stringify(deletes)));
  }
  const field = getTablePageField(header);
  if (!field || !puts.length) return writes;
  const values = new Map(puts.map(record => [record.id, record.cells[field.id]]));
  const pages = await db.prepare(`SELECT id, row_record_id, title, notebook_id FROM memos
    WHERE workspace_id = ? AND row_table_id = ? AND row_record_id IN (SELECT value FROM json_each(?))`)
    .bind(workspace, tableId, JSON.stringify([...values.keys()])).all<LinkedPage>();
  const notebooks = new Set<string>();
  for (const page of pages.results) {
    const title = rowPageTitle(values.get(page.row_record_id));
    if (page.title === title) continue;
    notebooks.add(page.notebook_id);
    writes.push(
      db.prepare(`UPDATE memos SET title = ?, updated_by = ?, updated_at = ?
        WHERE workspace_id = ? AND id = ? AND row_table_id = ? AND row_record_id = ?`)
        .bind(title, actorLabel, now, workspace, page.id, tableId, page.row_record_id),
      db.prepare("UPDATE memo_contents SET revision = revision + 1, updated_at = ? WHERE memo_id = ?").bind(now, page.id),
      db.prepare("UPDATE memo_search_documents SET title = ?, segmented_title = ? WHERE memo_id = ?").bind(title, segmentSearchText(title), page.id),
    );
  }
  await assertRowPageWrite(db, workspace, actor, notebooks);
  return writes;
};

export const listActiveRowPageMemoIds = async (
  db: DatabaseAdapter,
  workspaceId: string,
  tableId: string,
  recordIds: string[],
  notebookAccess: NotebookAccess,
): Promise<Map<string, string>> => {
  const uniqueIds = [...new Set(recordIds)];
  if (!uniqueIds.length) return new Map();
  const rows = await db.prepare(
    `SELECT m.id, m.row_record_id
     FROM memos m
     JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
     WHERE m.workspace_id = ? AND m.row_table_id = ?
       AND m.row_record_id IN (SELECT value FROM json_each(?))
       AND m.is_deleted = 0 AND n.is_deleted = 0
       AND ${memoNotebookAccessSql("m.notebook_id", notebookAccess, "read")}`,
  ).bind(workspaceId, tableId, JSON.stringify(uniqueIds), ...notebookAccessBinds(notebookAccess, "read"))
    .all<{ id: string; row_record_id: string }>();
  return new Map(rows.results.map((row) => [row.row_record_id, row.id]));
};

export type OpenTableRowPageDependencies = {
  createMemoRecord: typeof import("./memo-service").createMemoRecord;
  getMemoDetail: (
    database: DatabaseAdapter,
    workspaceId: string,
    memoId: string,
    includeDeleted?: boolean,
  ) => Promise<MemoDetail | null>;
  getSharedMemoWriteState: typeof import("./memo-service").getSharedMemoWriteState;
  readPageRow: typeof import("./memo-service").readPageRow;
};

export const pageNotebookUnavailable = () => new AppError("row_page_notebook_unavailable", "Choose a writable notebook for new row notes.", 409);

export const openTableRowPage = async (
  db: DatabaseAdapter,
  workspaceId: string,
  tableId: string,
  recordId: string,
  access: NotebookAccess,
  actor: AuditActor,
  actorLabel: string,
  dependencies: OpenTableRowPageDependencies,
): Promise<{ memo: MemoDetail; created: boolean }> => {
  const { createMemoRecord, getMemoDetail, getSharedMemoWriteState, readPageRow } = dependencies;
  const row = await readPageRow(db, workspaceId, tableId, recordId);
  if (!row) {
    const shared = await getSharedMemoWriteState(db, workspaceId, tableId);
    if (shared) {
      assertNotebookAccess(access, "write", shared.notebook_id, "open a table row");
      const header = JSON.parse(shared.header_json) as TableDocument;
      if (!getTablePageField(header)) {
        throw new AppError(
          "row_page_not_enabled",
          "Row memos are not enabled on this table. Enable a text column with update_table_schema (set_page_field) first.",
          404,
        );
      }
      throw new AppError("not_found", "Table row not found", 404);
    }
    const tableMemo = await getMemoDetail(db, workspaceId, tableId);
    if (!tableMemo) throw new AppError("not_found", "Table memo not found", 404);
    assertNotebookAccess(access, "write", tableMemo.notebookId, "open a table row");
    const document = parseTableDocument(tableMemo.contentMarkdown);
    if (!document) throw new AppError("not_table", "Memo is not a structured table", 400);
    if (!getTablePageField(document)) {
      throw new AppError(
        "row_page_not_enabled",
        "Row memos are not enabled on this table. Enable a text column with update_table_schema (set_page_field) first.",
        404,
      );
    }
    throw new AppError("not_found", "Table row not found", 404);
  }

  assertNotebookAccess(access, "write", row.notebookId, "open a table row");

  const linked = async () => {
    const page = await db.prepare(
      `SELECT m.id, m.notebook_id, m.is_deleted, n.is_deleted AS notebook_deleted
       FROM memos m JOIN notebooks n ON n.id = m.notebook_id AND n.workspace_id = m.workspace_id
       WHERE m.workspace_id = ? AND m.row_table_id = ? AND m.row_record_id = ?`,
    ).bind(workspaceId, tableId, recordId)
      .first<{ id: string; notebook_id: string; is_deleted: number; notebook_deleted: number }>();
    if (!page) return null;
    assertNotebookAccess(access, "read", page.notebook_id, "read the linked note");
    if (page.is_deleted || page.notebook_deleted) {
      throw new AppError("row_page_trashed", "Restore the note from trash to reopen it.", 409);
    }
    const memo = await getMemoDetail(db, workspaceId, page.id);
    if (!memo) throw new AppError("not_found", "Note not found", 404);
    return memo;
  };

  const existing = await linked();
  if (existing) return { memo: existing, created: false };

  const destination = () => db.prepare("SELECT page_notebook_id FROM memos WHERE workspace_id = ? AND id = ?")
    .bind(workspaceId, tableId).first<{ page_notebook_id: string | null }>();
  const configured = (await destination())?.page_notebook_id ?? null;
  const notebookId = configured ?? row.notebookId;
  if (!hasNotebook(access, "write", notebookId)) throw pageNotebookUnavailable();
  const title = rowPageTitle(row.record.cells[row.pageField.id]);
  try {
    const memo = await createMemoRecord(
      db,
      workspaceId,
      { notebookId, title },
      actor,
      actorLabel,
      (id) => [
        db.prepare(
          `INSERT INTO ee_table_assertion SELECT 0 WHERE NOT EXISTS (
            SELECT 1 FROM memos m JOIN memo_contents mc ON mc.memo_id = m.id
            WHERE m.workspace_id = ? AND m.id = ? AND m.notebook_id = ? AND m.is_deleted = 0 AND mc.revision = ? AND m.page_notebook_id IS ?)`,
        ).bind(workspaceId, tableId, row.notebookId, row.revision, configured),
        db.prepare("UPDATE memos SET row_table_id = ?, row_record_id = ? WHERE workspace_id = ? AND id = ?")
          .bind(tableId, recordId, workspaceId, id),
      ],
    );
    return { memo, created: true };
  } catch (error) {
    const winner = await linked();
    if (winner) return { memo: winner, created: false };
    if (configured && !await notebookExists(db, workspaceId, configured)) throw pageNotebookUnavailable();
    if ((await destination())?.page_notebook_id !== configured) throw tableConflict();
    const latest = await readPageRow(db, workspaceId, tableId, recordId);
    if (!latest || latest.revision !== row.revision || latest.notebookId !== row.notebookId) throw tableConflict();
    throw error;
  }
};
