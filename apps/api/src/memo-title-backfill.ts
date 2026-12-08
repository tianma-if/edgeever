import type { DatabaseAdapter } from "./storage-contract";

// The batch transaction reads the next 25 primary keys, including deleted
// notes. Advancing over both kinds bounds reads even in a mostly empty trash.
export async function backfillMemoTitleFeed(db: DatabaseAdapter): Promise<boolean> {
  if (!await db.prepare("SELECT id FROM memo_title_backfill").first()) return false;
  const next = `SELECT id FROM memos
    WHERE id > (SELECT coalesce(after_id,'') FROM memo_title_backfill)
    ORDER BY id LIMIT 25`;
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO memo_title_feed
      SELECT m.id,m.workspace_id,m.notebook_id,m.is_pinned,k.sort_key,m.updated_at
      FROM (${next}) batch CROSS JOIN memos m ON m.id=batch.id
      CROSS JOIN memo_title_keys k ON k.id=m.id WHERE m.is_deleted=0`),
    db.prepare(`UPDATE memo_title_backfill SET after_id=(SELECT max(id) FROM (${next}))`),
    db.prepare(`DELETE FROM memo_title_backfill WHERE after_id IS NULL OR
      NOT EXISTS (SELECT 1 FROM memos WHERE id > after_id LIMIT 1)`),
  ]);
  return Boolean(await db.prepare("SELECT id FROM memo_title_backfill").first());
}
