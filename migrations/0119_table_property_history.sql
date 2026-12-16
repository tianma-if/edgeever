-- Property events are append-only and are not repeated in every record snapshot.
CREATE TABLE ee_table_property_history (
  workspace_id TEXT NOT NULL,
  table_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  created_revision INTEGER NOT NULL,
  record_id TEXT,
  field_id TEXT,
  event_json TEXT CHECK(event_json IS NULL OR json_valid(event_json)),
  PRIMARY KEY(workspace_id, table_id, event_id),
  FOREIGN KEY(workspace_id, table_id) REFERENCES ee_table_heads(workspace_id, table_id) ON DELETE CASCADE
);
CREATE INDEX ee_table_property_history_revision
  ON ee_table_property_history(workspace_id, table_id, created_revision, event_id);
CREATE INDEX ee_table_property_history_field
  ON ee_table_property_history(workspace_id, table_id, record_id, field_id, created_revision, event_id);
CREATE TABLE ee_table_property_history_deletions (
  workspace_id TEXT NOT NULL,
  table_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  PRIMARY KEY(workspace_id, table_id, event_id),
  FOREIGN KEY(workspace_id, table_id) REFERENCES ee_table_heads(workspace_id, table_id) ON DELETE CASCADE
);
CREATE INDEX ee_table_property_history_deletions_revision
  ON ee_table_property_history_deletions(workspace_id, table_id, revision, event_id);


ALTER TABLE ee_table_restore_snapshots ADD COLUMN property_history_count INTEGER NOT NULL DEFAULT 0;
CREATE TABLE ee_table_restore_property_history (
  job_id TEXT NOT NULL,
  ordinal INTEGER NOT NULL,
  kind INTEGER NOT NULL CHECK(kind IN (0,1)),
  event_id TEXT NOT NULL,
  event_json TEXT CHECK(event_json IS NULL OR json_valid(event_json)),
  PRIMARY KEY(job_id, ordinal, kind, event_id),
  FOREIGN KEY(job_id, ordinal) REFERENCES ee_table_restore_snapshots(job_id, ordinal) ON DELETE CASCADE
);
