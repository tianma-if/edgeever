-- Access tracking is opt-in and internal-share source locations remain visible by default.
ALTER TABLE memo_shares ADD COLUMN track_views INTEGER NOT NULL DEFAULT 0 CHECK (track_views IN (0, 1));
ALTER TABLE notebook_shares ADD COLUMN track_views INTEGER NOT NULL DEFAULT 0 CHECK (track_views IN (0, 1));
ALTER TABLE asset_shares ADD COLUMN track_views INTEGER NOT NULL DEFAULT 0 CHECK (track_views IN (0, 1));

ALTER TABLE internal_memo_shares ADD COLUMN track_views INTEGER NOT NULL DEFAULT 0 CHECK (track_views IN (0, 1));
ALTER TABLE internal_memo_shares ADD COLUMN show_location INTEGER NOT NULL DEFAULT 1 CHECK (show_location IN (0, 1));

ALTER TABLE internal_notebook_shares ADD COLUMN track_views INTEGER NOT NULL DEFAULT 0 CHECK (track_views IN (0, 1));
ALTER TABLE internal_notebook_shares ADD COLUMN show_location INTEGER NOT NULL DEFAULT 1 CHECK (show_location IN (0, 1));

ALTER TABLE internal_asset_shares ADD COLUMN track_views INTEGER NOT NULL DEFAULT 0 CHECK (track_views IN (0, 1));
ALTER TABLE internal_asset_shares ADD COLUMN show_location INTEGER NOT NULL DEFAULT 1 CHECK (show_location IN (0, 1));
