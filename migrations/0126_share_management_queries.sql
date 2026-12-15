PRAGMA foreign_keys = ON;

CREATE INDEX idx_memo_shares_workspace_created
  ON memo_shares(workspace_id, created_at DESC, memo_id);

CREATE INDEX idx_memo_shares_workspace_creator_created
  ON memo_shares(workspace_id, created_by, created_at DESC, memo_id);

CREATE INDEX idx_notebook_shares_workspace_created
  ON notebook_shares(workspace_id, created_at DESC, notebook_id);

CREATE INDEX idx_notebook_shares_workspace_creator_created
  ON notebook_shares(workspace_id, created_by, created_at DESC, notebook_id);

CREATE INDEX idx_asset_shares_workspace_created
  ON asset_shares(workspace_id, created_at DESC, id);

CREATE INDEX idx_asset_shares_workspace_creator_created
  ON asset_shares(workspace_id, created_by, created_at DESC, id);

CREATE INDEX idx_internal_memo_shares_workspace_creator_created
  ON internal_memo_shares(workspace_id, created_by, created_at DESC, memo_id);

CREATE INDEX idx_internal_notebook_shares_workspace_creator_created
  ON internal_notebook_shares(workspace_id, created_by, created_at DESC, notebook_id);

CREATE INDEX idx_internal_asset_shares_workspace_creator_created
  ON internal_asset_shares(workspace_id, created_by, created_at DESC, id);

CREATE INDEX idx_internal_memo_shares_target_created
  ON internal_memo_shares(target_user_id, created_at DESC, id);

CREATE INDEX idx_internal_notebook_shares_target_created
  ON internal_notebook_shares(target_user_id, created_at DESC, id);

CREATE INDEX idx_internal_asset_shares_target_created
  ON internal_asset_shares(target_user_id, created_at DESC, id);
