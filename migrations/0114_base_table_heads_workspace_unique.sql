-- Sub-table ids are client supplied, so the same backup restored into two
-- workspaces carries the same `tbl_...` ids. 0113 made `table_id` globally
-- unique, which turned the second restore into a silent no-op insert and left
-- the note with a body but no table. Uniqueness now follows the workspace,
-- which is the scope every reader already filters on.
--
-- SQLite cannot drop an inline UNIQUE constraint, so the table is rebuilt.
-- The children do not reference `ee_table_heads_next`: SQLite rewrites a
-- child's `REFERENCES` only on `ALTER TABLE ... RENAME` with `PRAGMA
-- foreign_keys` on, and the desktop applier runs every file in a transaction
-- without ever enabling foreign keys (the `PRAGMA foreign_keys = ON` inside a
-- file is a no-op there), so a child built against `_next` would keep that
-- name after the rename and point at a table that no longer exists.
--
-- 0114 therefore stages the child rows in foreign-key-free `*_stage` tables,
-- drops the children, swaps the parent, and creates each child against the
-- final `ee_table_heads` name before copying its rows back. The stage also
-- keeps a half-applied 0113 or 0114 recoverable at the "child dropped" step.
--
-- This file is written for a clean application, not for replay. No shipped
-- applier stops between statements, but a manual recovery step can still leave
-- a `*_next` table behind, and the next attempt then stops at the first
-- `CREATE TABLE` with "table ... already exists" before rewriting a single row.
-- That is deliberate: a silent `DROP TABLE IF EXISTS ee_table_heads_next` would
-- throw away the owners the interrupted run had already copied, and the staged
-- child rows that were moved out of the old children. The only interruption
-- that leaves no `*_next` table is the one after the final
-- `ALTER TABLE ... RENAME`, where the schema is already swapped. A half-applied
-- 0113 or 0114 is cleaned up by hand — see「迁移失败与恢复」in
-- docs/design/2026-12-03-base-shared-storage.zh-CN.md.
DROP VIEW IF EXISTS memo_contents_for_read;
DROP TRIGGER IF EXISTS ee_table_search_insert;
DROP TRIGGER IF EXISTS ee_table_search_update;
DROP TRIGGER IF EXISTS ee_table_search_delete;
DROP TRIGGER IF EXISTS ee_table_backfill_yield;

CREATE TABLE ee_table_heads_next (
 workspace_id TEXT NOT NULL,
 table_id TEXT NOT NULL,
 memo_id TEXT REFERENCES memos(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL,
 schema_revision INTEGER NOT NULL,
 row_count INTEGER NOT NULL,
 max_position INTEGER NOT NULL,
 header_json TEXT NOT NULL CHECK(json_valid(header_json)),
 indexes_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(indexes_json)),
 migration_run_id TEXT,
 -- The composite key is the workspace-scoped uniqueness the old inline
 -- `table_id ... UNIQUE` replaced; children reference exactly this pair.
 PRIMARY KEY(workspace_id,table_id)
);

INSERT INTO ee_table_heads_next(
 workspace_id,table_id,memo_id,revision,schema_revision,row_count,max_position,
 header_json,indexes_json,migration_run_id
)
SELECT workspace_id,table_id,memo_id,revision,schema_revision,row_count,max_position,
 header_json,indexes_json,migration_run_id
FROM ee_table_heads;

-- 1/2: move each child's rows into a foreign-key-free stage and drop the
-- table. `ee_table_commits` is recreated next to the stage only so the copy
-- has a source when a previous attempt already dropped the real table.
CREATE TABLE IF NOT EXISTS ee_table_commits_stage (
 workspace_id TEXT NOT NULL, table_id TEXT NOT NULL, revision INTEGER NOT NULL,
 schema_revision INTEGER NOT NULL, row_count INTEGER NOT NULL, max_position INTEGER NOT NULL,
 header_json TEXT NOT NULL CHECK(json_valid(header_json)),
 mutation_id TEXT, mutation_hash TEXT,
 PRIMARY KEY(workspace_id,table_id,revision)
);
CREATE TABLE IF NOT EXISTS ee_table_commits (
 workspace_id TEXT NOT NULL, table_id TEXT NOT NULL, revision INTEGER NOT NULL,
 schema_revision INTEGER NOT NULL, row_count INTEGER NOT NULL, max_position INTEGER NOT NULL,
 header_json TEXT NOT NULL CHECK(json_valid(header_json)),
 mutation_id TEXT, mutation_hash TEXT,
 PRIMARY KEY(workspace_id,table_id,revision),
 FOREIGN KEY(workspace_id,table_id) REFERENCES ee_table_heads(workspace_id,table_id) ON DELETE CASCADE
);
INSERT OR IGNORE INTO ee_table_commits_stage SELECT * FROM ee_table_commits;
DROP TABLE ee_table_commits;

CREATE TABLE IF NOT EXISTS ee_table_records_stage (
 id INTEGER PRIMARY KEY,
 workspace_id TEXT NOT NULL, table_id TEXT NOT NULL,
 record_id TEXT NOT NULL, position INTEGER NOT NULL, created_revision INTEGER NOT NULL,
 cells_json TEXT NOT NULL CHECK(json_valid(cells_json)),
 normalized_json TEXT NOT NULL CHECK(json_valid(normalized_json)), search_text TEXT NOT NULL,
 UNIQUE(workspace_id,table_id,record_id), UNIQUE(workspace_id,table_id,position)
);
CREATE TABLE IF NOT EXISTS ee_table_records (
 id INTEGER PRIMARY KEY,
 workspace_id TEXT NOT NULL, table_id TEXT NOT NULL,
 record_id TEXT NOT NULL, position INTEGER NOT NULL, created_revision INTEGER NOT NULL,
 cells_json TEXT NOT NULL CHECK(json_valid(cells_json)),
 normalized_json TEXT NOT NULL CHECK(json_valid(normalized_json)), search_text TEXT NOT NULL,
 UNIQUE(workspace_id,table_id,record_id), UNIQUE(workspace_id,table_id,position),
 FOREIGN KEY(workspace_id,table_id) REFERENCES ee_table_heads(workspace_id,table_id) ON DELETE CASCADE
);
INSERT OR IGNORE INTO ee_table_records_stage SELECT * FROM ee_table_records;
DROP TABLE ee_table_records;

CREATE TABLE IF NOT EXISTS ee_table_versions_stage (
 workspace_id TEXT NOT NULL, table_id TEXT NOT NULL, record_id TEXT NOT NULL,
 revision INTEGER NOT NULL, position INTEGER NOT NULL, deleted INTEGER NOT NULL CHECK(deleted IN (0,1)),
 cells_json TEXT NOT NULL CHECK(json_valid(cells_json)),
 PRIMARY KEY(workspace_id,table_id,record_id,revision)
);
CREATE TABLE IF NOT EXISTS ee_table_versions (
 workspace_id TEXT NOT NULL, table_id TEXT NOT NULL, record_id TEXT NOT NULL,
 revision INTEGER NOT NULL, position INTEGER NOT NULL, deleted INTEGER NOT NULL CHECK(deleted IN (0,1)),
 cells_json TEXT NOT NULL CHECK(json_valid(cells_json)),
 PRIMARY KEY(workspace_id,table_id,record_id,revision),
 FOREIGN KEY(workspace_id,table_id) REFERENCES ee_table_heads(workspace_id,table_id) ON DELETE CASCADE
);
INSERT OR IGNORE INTO ee_table_versions_stage SELECT * FROM ee_table_versions;
DROP TABLE ee_table_versions;

CREATE TABLE IF NOT EXISTS ee_table_memo_receipts_stage (
 workspace_id TEXT NOT NULL,
 table_id TEXT NOT NULL,
 actor TEXT NOT NULL,
 mutation_id TEXT NOT NULL,
 request_hash TEXT NOT NULL,
 receipt_json TEXT NOT NULL CHECK(json_valid(receipt_json)),
 PRIMARY KEY (workspace_id, table_id, actor, mutation_id)
);
CREATE TABLE IF NOT EXISTS ee_table_memo_receipts (
 workspace_id TEXT NOT NULL,
 table_id TEXT NOT NULL,
 actor TEXT NOT NULL,
 mutation_id TEXT NOT NULL,
 request_hash TEXT NOT NULL,
 receipt_json TEXT NOT NULL CHECK(json_valid(receipt_json)),
 PRIMARY KEY (workspace_id, table_id, actor, mutation_id),
 FOREIGN KEY (workspace_id, table_id) REFERENCES ee_table_heads(workspace_id,table_id) ON DELETE CASCADE
);
INSERT OR IGNORE INTO ee_table_memo_receipts_stage SELECT * FROM ee_table_memo_receipts;
DROP TABLE ee_table_memo_receipts;

-- Nothing references the old heads table any more, so it can be dropped and
-- the replacement renamed into place. The children are recreated below.
DROP TABLE ee_table_heads;
ALTER TABLE ee_table_heads_next RENAME TO ee_table_heads;

CREATE INDEX IF NOT EXISTS ee_table_heads_migration ON ee_table_heads(migration_run_id,table_id);
CREATE INDEX IF NOT EXISTS ee_table_heads_memo ON ee_table_heads(workspace_id,memo_id);

-- 2/2: rebuild each child against the final parent name and refill it from the
-- stage. The stage is dropped only after its rows are back under the real name.
DROP TABLE IF EXISTS ee_table_commits;
CREATE TABLE ee_table_commits (
 workspace_id TEXT NOT NULL, table_id TEXT NOT NULL, revision INTEGER NOT NULL,
 schema_revision INTEGER NOT NULL, row_count INTEGER NOT NULL, max_position INTEGER NOT NULL,
 header_json TEXT NOT NULL CHECK(json_valid(header_json)),
 mutation_id TEXT, mutation_hash TEXT,
 PRIMARY KEY(workspace_id,table_id,revision),
 FOREIGN KEY(workspace_id,table_id) REFERENCES ee_table_heads(workspace_id,table_id) ON DELETE CASCADE
);
INSERT OR IGNORE INTO ee_table_commits SELECT * FROM ee_table_commits_stage;
DROP TABLE IF EXISTS ee_table_commits_stage;
CREATE UNIQUE INDEX IF NOT EXISTS ee_table_commits_mutation ON ee_table_commits(workspace_id,table_id,mutation_id) WHERE mutation_id IS NOT NULL;

DROP TABLE IF EXISTS ee_table_records;
CREATE TABLE ee_table_records (
 id INTEGER PRIMARY KEY,
 workspace_id TEXT NOT NULL, table_id TEXT NOT NULL,
 record_id TEXT NOT NULL, position INTEGER NOT NULL, created_revision INTEGER NOT NULL,
 cells_json TEXT NOT NULL CHECK(json_valid(cells_json)),
 normalized_json TEXT NOT NULL CHECK(json_valid(normalized_json)), search_text TEXT NOT NULL,
 UNIQUE(workspace_id,table_id,record_id), UNIQUE(workspace_id,table_id,position),
 FOREIGN KEY(workspace_id,table_id) REFERENCES ee_table_heads(workspace_id,table_id) ON DELETE CASCADE
);
INSERT OR IGNORE INTO ee_table_records SELECT * FROM ee_table_records_stage;
DROP TABLE IF EXISTS ee_table_records_stage;

DROP TABLE IF EXISTS ee_table_versions;
CREATE TABLE ee_table_versions (
 workspace_id TEXT NOT NULL, table_id TEXT NOT NULL, record_id TEXT NOT NULL,
 revision INTEGER NOT NULL, position INTEGER NOT NULL, deleted INTEGER NOT NULL CHECK(deleted IN (0,1)),
 cells_json TEXT NOT NULL CHECK(json_valid(cells_json)),
 PRIMARY KEY(workspace_id,table_id,record_id,revision),
 FOREIGN KEY(workspace_id,table_id) REFERENCES ee_table_heads(workspace_id,table_id) ON DELETE CASCADE
);
INSERT OR IGNORE INTO ee_table_versions SELECT * FROM ee_table_versions_stage;
DROP TABLE IF EXISTS ee_table_versions_stage;
CREATE INDEX IF NOT EXISTS ee_table_versions_position ON ee_table_versions(workspace_id,table_id,position,revision DESC);
CREATE INDEX IF NOT EXISTS ee_table_versions_revision ON ee_table_versions(workspace_id,table_id,revision,record_id);

DROP TABLE IF EXISTS ee_table_memo_receipts;
CREATE TABLE ee_table_memo_receipts (
 workspace_id TEXT NOT NULL,
 table_id TEXT NOT NULL,
 actor TEXT NOT NULL,
 mutation_id TEXT NOT NULL,
 request_hash TEXT NOT NULL,
 receipt_json TEXT NOT NULL CHECK(json_valid(receipt_json)),
 PRIMARY KEY (workspace_id, table_id, actor, mutation_id),
 FOREIGN KEY (workspace_id, table_id) REFERENCES ee_table_heads(workspace_id,table_id) ON DELETE CASCADE
);
INSERT OR IGNORE INTO ee_table_memo_receipts SELECT * FROM ee_table_memo_receipts_stage;
DROP TABLE IF EXISTS ee_table_memo_receipts_stage;

-- Carried over from 0113; the rebuild dropped the original trigger. The
-- backfill only ever compares rows inside one workspace now that `table_id`
-- repeats across workspaces.
CREATE TRIGGER ee_table_backfill_yield BEFORE INSERT ON ee_table_heads WHEN NEW.migration_run_id IS NOT '0108-nul-backfill' AND EXISTS (SELECT 1 FROM ee_table_heads WHERE workspace_id=NEW.workspace_id AND table_id=NEW.table_id AND migration_run_id='0108-nul-backfill') BEGIN DELETE FROM ee_table_heads WHERE workspace_id=NEW.workspace_id AND table_id=NEW.table_id AND migration_run_id='0108-nul-backfill'; END;

CREATE TRIGGER ee_table_search_insert AFTER INSERT ON ee_table_records BEGIN INSERT INTO ee_table_search(rowid,search_text) VALUES(NEW.id,NEW.search_text); END;
CREATE TRIGGER ee_table_search_update AFTER UPDATE OF search_text ON ee_table_records BEGIN INSERT INTO ee_table_search(ee_table_search,rowid,search_text) VALUES('delete',OLD.id,OLD.search_text); INSERT INTO ee_table_search(rowid,search_text) VALUES(NEW.id,NEW.search_text); END;
CREATE TRIGGER ee_table_search_delete AFTER DELETE ON ee_table_records BEGIN INSERT INTO ee_table_search(ee_table_search,rowid,search_text) VALUES('delete',OLD.id,OLD.search_text); END;

-- The rebuilt records table kept its row ids, but the external-content index is
-- rebuilt so the FTS5 shadow tables match the new table exactly.
INSERT INTO ee_table_search(ee_table_search) VALUES('rebuild');

-- Recreated from 0113. The join is now scoped by workspace: with table ids only
-- unique per workspace, an unscoped `h.table_id = c.memo_id` could pick up the
-- head of another workspace's note.
CREATE VIEW memo_contents_for_read AS
SELECT c.memo_id, c.content_json, c.content_markdown, c.content_text, c.content_hash,
       c.revision, c.created_at, c.updated_at,
       c.shared_table_revision AS stored_shared_table_revision,
       COALESCE(c.shared_table_revision, h.revision) AS shared_table_revision
FROM memo_contents c
LEFT JOIN ee_table_activation a ON a.id = 1 AND c.shared_table_revision IS NULL
LEFT JOIN memos m ON m.id = c.memo_id
LEFT JOIN ee_table_heads h ON h.workspace_id = m.workspace_id AND h.table_id = c.memo_id AND h.migration_run_id = a.run_id
  AND EXISTS (SELECT 1 FROM ee_table_marked_memos t WHERE t.memo_id=c.memo_id);
