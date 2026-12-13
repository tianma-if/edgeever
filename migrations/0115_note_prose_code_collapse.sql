-- Collapsed code blocks either peek at the first lines or hide the source entirely.
-- NULL keeps the defaults (peek style, 4-line threshold) for existing accounts.
ALTER TABLE users ADD COLUMN note_prose_code_collapse_style TEXT;
ALTER TABLE users ADD COLUMN note_prose_code_collapse_min_lines INTEGER;
