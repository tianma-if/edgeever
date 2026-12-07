import {
  createTableBaseTableId,
  parseTableDocument,
  serializeTableDocument,
  type TableBaseDocument,
  type TableBaseTable,
} from "@edgeever/shared";
import { SharedTableStore } from "./shared-table-store";

/** Container payload persisted in `ee_table_heads.header_json.base`. */
export type BaseContainer = {
  tables: { id: string; name: string }[];
  activeTableId: string;
};

const asContainer = (value: unknown): BaseContainer | null => {
  if (!value || typeof value !== "object") return null;
  const candidate = value as { tables?: unknown; activeTableId?: unknown };
  if (!Array.isArray(candidate.tables) || candidate.tables.length === 0) return null;
  const tables = candidate.tables.flatMap((entry) => {
    const table = entry as { id?: unknown; name?: unknown };
    return typeof table.id === "string" && table.id
      ? [{ id: table.id, name: typeof table.name === "string" ? table.name : "" }]
      : [];
  });
  if (tables.length === 0) return null;
  const activeTableId =
    typeof candidate.activeTableId === "string" && tables.some((table) => table.id === candidate.activeTableId)
      ? candidate.activeTableId
      : tables[0].id;
  return { tables, activeTableId };
};

/** The container row of a note, or null when the note holds no base. */
export const readBaseContainerDocument = async (
  store: SharedTableStore,
  workspace: string,
  memoId: string,
): Promise<BaseContainer | null> => asContainer(await store.readBaseContainer(workspace, memoId));

/**
 * Rebuild the base document a client expects from shared storage. The wire
 * shape stays the same as the pre-storage version, so no client changes.
 */
export type BaseDocumentRead = {
  /** The document, or null when the note holds no container or no readable table. */
  document: TableBaseDocument | null;
  /** Tables the container lists that shared storage could not rebuild. */
  missingTables: string[];
  /** True when at least one table of the container is unreadable. */
  incomplete: boolean;
};

export const readBaseDocument = async (
  store: SharedTableStore,
  workspace: string,
  memoId: string,
): Promise<BaseDocumentRead> => {
  const container = await readBaseContainerDocument(store, workspace, memoId);
  if (!container) return { document: null, missingTables: [], incomplete: false };
  const tables: TableBaseTable[] = [];
  const missingTables: string[] = [];
  for (const table of container.tables) {
    try {
      const document = await store.snapshot(workspace, table.id);
      tables.push({ id: table.id, name: table.name, content: serializeTableDocument(document) });
    } catch {
      // Never dropped silently: a partial document looks complete to a client,
      // and the save built from it would delete the missing table's rows.
      missingTables.push(table.id);
    }
  }
  if (tables.length === 0) {
    return { document: null, missingTables, incomplete: missingTables.length > 0 };
  }
  const activeTableId = tables.some((table) => table.id === container.activeTableId)
    ? container.activeTableId
    : tables[0].id;
  return {
    document: { schemaVersion: 4, tables, activeTableId },
    missingTables,
    incomplete: missingTables.length > 0,
  };
};

const baseTables = (base: TableBaseDocument) =>
  base.tables.flatMap((table) => {
    const document = parseTableDocument(table.content);
    return document ? [{ id: table.id, document }] : [];
  });

const baseContainer = (base: TableBaseDocument) => ({
  tables: base.tables.map((table) => ({ id: table.id, name: table.name })),
  activeTableId: base.activeTableId,
});

/**
 * Re-keys the tables whose head another note already owns. A create treats the
 * client supplied ids as a template: two notes that use the same fixed ids must
 * both exist, but the new note must never take over the other note's tables.
 * The returned base is what the caller serializes, so the body, the container
 * and the rows all carry the new ids. A base without a foreign id is returned
 * unchanged, and the update path never calls this (a save that claims another
 * note's table is still a conflict).
 */
export const detachForeignTableIds = async (
  store: SharedTableStore,
  workspace: string,
  memoId: string,
  base: TableBaseDocument,
): Promise<TableBaseDocument> => {
  const replacements = new Map<string, string>();
  const used = new Set(base.tables.map((table) => table.id));
  const tables: TableBaseTable[] = [];
  for (const table of base.tables) {
    const owner = await store.tableOwner(workspace, table.id);
    if (owner === null || owner === memoId) {
      tables.push(table);
      continue;
    }
    let id = createTableBaseTableId();
    while (used.has(id)) id = createTableBaseTableId();
    used.add(id);
    replacements.set(table.id, id);
    tables.push({ ...table, id });
  }
  if (replacements.size === 0) return base;
  return {
    ...base,
    tables,
    activeTableId: replacements.get(base.activeTableId) ?? base.activeTableId,
  };
};

/**
 * Statements that persist a base, so a caller can commit them in the same batch
 * as the note body instead of writing the body first and the tables after.
 */
export const planBaseDocument = async (
  store: SharedTableStore,
  workspace: string,
  memoId: string,
  base: TableBaseDocument,
) => store.planMemoBase(workspace, memoId, baseTables(base), baseContainer(base));

/**
 * Whether shared storage holds every table the base lists, with the row count
 * each head claims. A base whose body is intact but whose heads or rows are
 * missing (a failed or interrupted save, or a restore that only carried the
 * body) must be rewritten instead of short-circuited.
 */
export const baseStorageComplete = async (
  store: SharedTableStore,
  workspace: string,
  memoId: string,
  base: { tables: { id: string }[] },
) => {
  if (!(await store.readBaseContainer(workspace, memoId))) return false;
  // One aggregate query for every table: a head whose row_count disagrees with
  // the rows actually stored is a half-written table, and a per-table count
  // would read each table's rows on every save.
  const rows = (await store.db
    .prepare(
      `SELECT h.table_id AS table_id, h.row_count AS row_count, COUNT(r.id) AS stored
       FROM ee_table_heads h
       LEFT JOIN ee_table_records r
         ON r.workspace_id = h.workspace_id AND r.table_id = h.table_id
       WHERE h.workspace_id = ? AND COALESCE(h.memo_id, h.table_id) = ? AND h.table_id <> ?
       GROUP BY h.table_id, h.row_count`,
    )
    .bind(workspace, memoId, SharedTableStore.baseContainerId(memoId))
    .all<{ table_id: string; row_count: number; stored: number }>()).results ?? [];
  const counts = new Map(rows.map((row) => [row.table_id, row]));
  return base.tables.every((table) => {
    const row = counts.get(table.id);
    return row !== undefined && row.row_count === row.stored;
  });
};
