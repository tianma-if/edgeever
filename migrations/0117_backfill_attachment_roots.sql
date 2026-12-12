INSERT OR IGNORE INTO resource_folders (
  id, workspace_id, parent_id, name, name_key, revision, created_at, updated_at
)
SELECT
  'rf_root_' || w.id,
  w.id,
  NULL,
  '附件',
  '附件',
  1,
  COALESCE(w.created_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  COALESCE(w.updated_at, w.created_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
FROM workspaces w
WHERE NOT EXISTS (
  SELECT 1 FROM resource_folders f
  WHERE f.workspace_id = w.id AND f.parent_id IS NULL AND f.deleted_at IS NULL
);
