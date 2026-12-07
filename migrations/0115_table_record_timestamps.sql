-- A base note is rebuilt from shared storage, so the record timestamps the
-- client carries (the system `createdTime` / `updatedTime` fields read
-- `record.createdAt` / `record.updatedAt`) have to survive the round trip.
-- They stay nullable: rows written before this migration, and deletes in the
-- version log, have no timestamp, and a snapshot only fills the fields a row
-- actually has. `ALTER TABLE ... ADD COLUMN` keeps the rows, indexes, FTS
-- triggers and foreign keys in place on both D1 and self-hosted SQLite.
ALTER TABLE ee_table_records ADD COLUMN created_at TEXT;
ALTER TABLE ee_table_records ADD COLUMN updated_at TEXT;
ALTER TABLE ee_table_versions ADD COLUMN created_at TEXT;
ALTER TABLE ee_table_versions ADD COLUMN updated_at TEXT;
