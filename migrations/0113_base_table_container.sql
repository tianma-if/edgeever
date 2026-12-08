-- Multi-table containers: a note may own several shared tables.
--
-- The original heads table pinned one table to one note through
-- `table_id ... REFERENCES memos(id) ON DELETE CASCADE`, so a note could hold
-- exactly one table. Base notes need several sub-tables per note, so the
-- owner moves to a separate nullable `memo_id` column and `table_id` becomes a
-- free identifier (`tbl_...` for sub-tables).
--
-- Existing rows keep their `table_id` and get `memo_id = table_id` backfilled,
-- which is exactly today's meaning; readers still fall back to
-- `COALESCE(memo_id, table_id)`.
--
-- SQLite cannot drop a column constraint in place, so the table is rebuilt.
-- `PRAGMA legacy_alter_table` is a session setting and is not relied on here,
-- and neither is `PRAGMA foreign_keys`: enabling it from inside a transaction
-- does nothing, so the rebuild below has to be correct with foreign keys in
-- either state.
--
-- The children therefore never reference `ee_table_heads_next`: SQLite only
-- rewrites a child's `REFERENCES` clause on `ALTER TABLE ... RENAME` while
-- `PRAGMA foreign_keys` is on. The desktop applier
-- (`crates/desktop-sidecar/src/database.rs`) opens a transaction per file
-- without ever turning foreign keys on, and the `PRAGMA foreign_keys = ON`
-- lines inside the other migration files are no-ops inside a transaction, so
-- a child built against `ee_table_heads_next` would silently keep that name
-- after the rename below - the parent no longer exists under it, and every
-- child row is reported by `PRAGMA foreign_key_check` (and `no such table:
-- main.ee_table_heads_next` once writes are checked).
--
-- So the order is: stage the child rows in foreign-key-free `*_stage` tables,
-- drop the children, swap the parent (drop the old heads table, rename
-- `ee_table_heads_next` into place), and only then create each child against
-- the final `ee_table_heads` name and copy its rows back from the stage.
-- Creating against the final name is the same on both appliers; nothing here
-- depends on rename rewriting.
--
-- Replay: every block recreates a table a previous attempt already dropped
-- (`CREATE TABLE IF NOT EXISTS`) and folds source rows into the copy with
-- `INSERT OR IGNORE`, so a replay from any statement boundary - including
-- "child dropped, only the stage holds its rows" and "stage dropped, child
-- rebuilt" - converges on the same schema without deleting a row. Only a
-- half-applied run may be replayed: a `tbl_...` sub-table written after a
-- complete 0113 has no matching `memos` row for the `memo_id = table_id`
-- backfill, and this file re-adds the inline `table_id ... UNIQUE` that 0114
-- removed.
--
-- 0113 is followed immediately by 0114, which rebuilds the same five tables
-- for workspace-scoped uniqueness with the same staging order.
DROP VIEW IF EXISTS memo_contents_for_read;
DROP TRIGGER IF EXISTS ee_table_search_insert;
DROP TRIGGER IF EXISTS ee_table_search_update;
DROP TRIGGER IF EXISTS ee_table_search_delete;
DROP TRIGGER IF EXISTS ee_table_backfill_yield;

-- Recreated empty when a previous attempt already dropped it, so the copy
-- below always has a source to read; its rows (if any) are already in
-- `ee_table_heads_next`, which is renamed into place at the end.
CREATE TABLE IF NOT EXISTS ee_table_heads (
 workspace_id TEXT NOT NULL,
 table_id TEXT NOT NULL UNIQUE REFERENCES memos(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL,
 schema_revision INTEGER NOT NULL,
 row_count INTEGER NOT NULL,
 max_position INTEGER NOT NULL,
 header_json TEXT NOT NULL CHECK(json_valid(header_json)),
 indexes_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(indexes_json)),
 migration_run_id TEXT,
 PRIMARY KEY(workspace_id,table_id)
);
CREATE TABLE IF NOT EXISTS ee_table_heads_next (
 workspace_id TEXT NOT NULL,
 table_id TEXT NOT NULL UNIQUE,
 memo_id TEXT REFERENCES memos(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL,
 schema_revision INTEGER NOT NULL,
 row_count INTEGER NOT NULL,
 max_position INTEGER NOT NULL,
 header_json TEXT NOT NULL CHECK(json_valid(header_json)),
 indexes_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(indexes_json)),
 migration_run_id TEXT,
 PRIMARY KEY(workspace_id,table_id)
);

INSERT OR IGNORE INTO ee_table_heads_next(
 workspace_id,table_id,memo_id,revision,schema_revision,row_count,max_position,
 header_json,indexes_json,migration_run_id
)
SELECT workspace_id,table_id,NULL,revision,schema_revision,row_count,max_position,
 header_json,indexes_json,migration_run_id
FROM ee_table_heads;

-- Legacy rows keyed a table by its note id, so `memo_id = table_id` is exactly
-- the old ownership. Backfilling keeps `ON DELETE CASCADE` working for them:
-- without it a deleted note would leave its table rows orphaned.
UPDATE ee_table_heads_next SET memo_id = table_id WHERE memo_id IS NULL;

-- 1/2: move each child's rows into a foreign-key-free stage and drop the
-- table. `ee_table_commits` is recreated next to the stage only so the copy
-- has a source when a failed attempt already dropped the real table.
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
DROP TABLE IF EXISTS ee_table_heads;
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

-- Carried over from 0108; the rebuild dropped the original trigger.
CREATE TRIGGER ee_table_backfill_yield BEFORE INSERT ON ee_table_heads WHEN NEW.migration_run_id IS NOT '0108-nul-backfill' AND EXISTS (SELECT 1 FROM ee_table_heads WHERE table_id=NEW.table_id AND migration_run_id='0108-nul-backfill') BEGIN DELETE FROM ee_table_heads WHERE table_id=NEW.table_id AND migration_run_id='0108-nul-backfill'; END;

CREATE TRIGGER ee_table_search_insert AFTER INSERT ON ee_table_records BEGIN INSERT INTO ee_table_search(rowid,search_text) VALUES(NEW.id,NEW.search_text); END;
CREATE TRIGGER ee_table_search_update AFTER UPDATE OF search_text ON ee_table_records BEGIN INSERT INTO ee_table_search(ee_table_search,rowid,search_text) VALUES('delete',OLD.id,OLD.search_text); INSERT INTO ee_table_search(rowid,search_text) VALUES(NEW.id,NEW.search_text); END;
CREATE TRIGGER ee_table_search_delete AFTER DELETE ON ee_table_records BEGIN INSERT INTO ee_table_search(ee_table_search,rowid,search_text) VALUES('delete',OLD.id,OLD.search_text); END;

-- The rebuilt records table kept its row ids, but the external-content index is
-- rebuilt so the FTS5 shadow tables match the new table exactly.
INSERT INTO ee_table_search(ee_table_search) VALUES('rebuild');

-- Recreated from 0107 after the heads rebuild.
CREATE VIEW memo_contents_for_read AS
SELECT c.memo_id, c.content_json, c.content_markdown, c.content_text, c.content_hash,
       c.revision, c.created_at, c.updated_at,
       c.shared_table_revision AS stored_shared_table_revision,
       COALESCE(c.shared_table_revision, h.revision) AS shared_table_revision
FROM memo_contents c
LEFT JOIN ee_table_activation a ON a.id = 1 AND c.shared_table_revision IS NULL
LEFT JOIN ee_table_heads h ON h.table_id = c.memo_id AND h.migration_run_id = a.run_id
  AND EXISTS (SELECT 1 FROM ee_table_marked_memos t WHERE t.memo_id=c.memo_id);
