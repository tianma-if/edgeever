import { DEFAULT_MEMO_TITLE, getTablePageField, MemoCreateSchema, type TableDocument, type TableRecord } from "@edgeever/shared";
import type { AuditActor } from "./api-context";
import { AppError } from "./app-error";
import { segmentSearchText } from "./memo-search-index";
import type { DatabaseAdapter, PreparedStatementAdapter } from "./storage-contract";
import { assertNotebookAccess, parseNotebookAccessJson, parseNotebookAccessLevel, resolveNotebookAccess } from "./token-notebook-access";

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
