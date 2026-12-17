CREATE TABLE ee_table_functions (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  version INTEGER NOT NULL CHECK(version > 0),
  definition TEXT NOT NULL CHECK(json_valid(definition)),
  PRIMARY KEY(workspace_id, name, version)
);
