-- Tolaria resume adopts an earlier import by the stable vault path ID.
-- The existing primary key is (workspace, source, external_id), which cannot
-- seek across a changed source ID.
CREATE INDEX idx_memo_import_sources_tolaria_resume
  ON memo_import_sources(workspace_id, external_id, source);
