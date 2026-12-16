-- Record when an existing event becomes visible again in a new restore cycle
-- without moving its original created_revision.
CREATE TABLE ee_table_property_history_restorations (
  workspace_id TEXT NOT NULL,
  table_id TEXT NOT NULL,
  event_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  PRIMARY KEY(workspace_id, table_id, event_id, revision),
  FOREIGN KEY(workspace_id, table_id) REFERENCES ee_table_heads(workspace_id, table_id) ON DELETE CASCADE
);
CREATE INDEX ee_table_property_history_restorations_revision
  ON ee_table_property_history_restorations(workspace_id, table_id, revision, event_id);
