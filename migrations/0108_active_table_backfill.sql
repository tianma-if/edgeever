-- Only databases already active at upgrade need to revisit the 0106 scan.
CREATE TABLE ee_table_backfill (
  id INTEGER PRIMARY KEY CHECK(id=1),
  after_memo_id TEXT NOT NULL DEFAULT '',
  pending_ids TEXT NOT NULL DEFAULT '[]',
  scan_done INTEGER NOT NULL DEFAULT 0,
  after_position INTEGER NOT NULL DEFAULT 0,
  source_hash TEXT,
  step INTEGER NOT NULL DEFAULT 0,
  budget_day TEXT NOT NULL DEFAULT '',
  planned_reads INTEGER NOT NULL DEFAULT 0,
  planned_writes INTEGER NOT NULL DEFAULT 0
);
INSERT INTO ee_table_backfill(id) SELECT id FROM ee_table_activation;

-- An ordinary save or restore can initialize this memo while its rows are
-- being copied. Yield only the unpublished rows, in the writer transaction.
CREATE TRIGGER ee_table_backfill_yield BEFORE INSERT ON ee_table_heads
WHEN NEW.migration_run_id IS NOT '0108-nul-backfill'
 AND EXISTS (SELECT 1 FROM ee_table_heads WHERE table_id=NEW.table_id AND migration_run_id='0108-nul-backfill')
BEGIN
  DELETE FROM ee_table_heads WHERE table_id=NEW.table_id AND migration_run_id='0108-nul-backfill';
END;
