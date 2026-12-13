ALTER TABLE memos ADD COLUMN row_table_id TEXT;
ALTER TABLE memos ADD COLUMN row_record_id TEXT;

CREATE UNIQUE INDEX memo_table_row_page
  ON memos(workspace_id, row_table_id, row_record_id)
  WHERE row_table_id IS NOT NULL;

CREATE TRIGGER detach_table_pages BEFORE DELETE ON memos BEGIN UPDATE memos SET row_table_id = NULL, row_record_id = NULL WHERE workspace_id = OLD.workspace_id AND row_table_id = OLD.id; END;
