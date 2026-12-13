import {
  collectMemoResourceIds,
  renameResourceLabelsInDocument,
  renameResourceLabelsInMarkdown,
} from "@edgeever/shared";
import { isoNow } from "./entity-utils";
import { sha256 } from "./hash-utils";
import type { DatabaseAdapter, PreparedStatementAdapter } from "./storage-contract";

export const buildMemoResourceReferenceStatements = (
  db: DatabaseAdapter,
  memoId: string,
  contentJson: unknown,
  contentMarkdown: string,
  now = isoNow(),
): PreparedStatementAdapter[] => {
  const resourceIds = [...collectMemoResourceIds(contentJson, contentMarkdown)].sort();
  return [
    db.prepare("DELETE FROM memo_resource_references WHERE memo_id = ?").bind(memoId),
    ...resourceIds.map((resourceId) => db.prepare(
      `INSERT OR IGNORE INTO memo_resource_references (memo_id, resource_id, created_at)
       SELECT ?, id, ? FROM resources WHERE id = ? AND is_deleted = 0`,
    ).bind(memoId, now, resourceId)),
  ];
};

type ReferencingMemoRow = {
  memo_id: string;
  content_json: string;
  content_markdown: string;
  content_hash: string;
};

const parseDocument = (value: string): unknown => {
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};

/**
 * Renames cached labels in notes without changing resource URLs. The content
 * hash is a compare-and-swap guard, so a concurrent editor save is never
 * overwritten by this background synchronization.
 */
export const synchronizeRenamedResourceLabels = async (
  db: DatabaseAdapter,
  resourceId: string,
  filename: string,
) => {
  const rows = await db.prepare(
    `SELECT ref.memo_id, c.content_json, c.content_markdown, c.content_hash
     FROM memo_resource_references ref
     INNER JOIN memos m ON m.id = ref.memo_id AND m.is_deleted = 0
     INNER JOIN memo_contents c ON c.memo_id = ref.memo_id
     WHERE ref.resource_id = ?`,
  ).bind(resourceId).all<ReferencingMemoRow>();
  if (rows.results.length === 0) return;

  const names = new Map([[resourceId, filename]]);
  for (const row of rows.results) {
    const currentDocument = parseDocument(row.content_json);
    const nextDocument = renameResourceLabelsInDocument(currentDocument, names);
    const nextMarkdown = renameResourceLabelsInMarkdown(row.content_markdown, names);
    if (nextMarkdown === row.content_markdown && nextDocument === currentDocument) continue;

    const nextJson = JSON.stringify(nextDocument);
    const nextHash = await sha256(nextMarkdown + nextJson);
    const now = isoNow();
    const updated = await db.prepare(
      `UPDATE memo_contents
       SET content_json = ?, content_markdown = ?, content_hash = ?, revision = revision + 1, updated_at = ?
       WHERE memo_id = ? AND content_hash = ?
         AND EXISTS (SELECT 1 FROM memos WHERE id = ? AND is_deleted = 0)`,
    ).bind(nextJson, nextMarkdown, nextHash, now, row.memo_id, row.content_hash, row.memo_id).run();
    if (Number(updated.meta.changes) === 1) {
      await db.prepare("UPDATE memos SET updated_at = ? WHERE id = ? AND is_deleted = 0")
        .bind(now, row.memo_id).run();
    }
  }
};
