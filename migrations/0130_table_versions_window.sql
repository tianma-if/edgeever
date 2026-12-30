-- Bounded incremental table version window (#1337)
ALTER TABLE ee_table_heads ADD COLUMN delta_floor_revision INTEGER NOT NULL DEFAULT 0;
ALTER TABLE ee_table_versions ADD COLUMN created_at TEXT;
