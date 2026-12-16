-- Allow the same property event to be deleted once per restore cycle.
CREATE TABLE ee_table_property_history_deletions_next (
  workspace_id TEXT NOT NULL,
  table_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  PRIMARY KEY(workspace_id, table_id, event_id, revision),
  FOREIGN KEY(workspace_id, table_id) REFERENCES ee_table_heads(workspace_id, table_id) ON DELETE CASCADE
);
INSERT OR IGNORE INTO ee_table_property_history_deletions_next(workspace_id, table_id, event_id, revision)
  SELECT workspace_id, table_id, event_id, revision FROM ee_table_property_history_deletions;
DROP TABLE ee_table_property_history_deletions;
ALTER TABLE ee_table_property_history_deletions_next RENAME TO ee_table_property_history_deletions;
CREATE INDEX ee_table_property_history_deletions_revision
  ON ee_table_property_history_deletions(workspace_id, table_id, revision, event_id);
