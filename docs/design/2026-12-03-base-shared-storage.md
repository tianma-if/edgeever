# Bases move onto the shared record storage (implementation note)

## Goal

A note may hold several tables. Table data no longer lives in an `edgeever-base-v1` envelope inside the note body; it is written straight into the shared record storage merged with #900 (`ee_table_heads` / `ee_table_records` / `ee_table_commits` / `ee_table_versions`). The client protocol is unchanged: the API still returns the same base document.

## Storage layout

| Row | `table_id` | `memo_id` | `header_json` |
|---|---|---|---|
| Container | `base:<noteId>` | note id | table list (order, active table, schema version) |
| Sub-table | `tbl_xxx` | note id | that table's fields and views |

- `ee_table_records` stores rows per `(workspace_id, table_id)`, so each sub-table gets its own chunks and its own revision.
- The container row uses `base:<noteId>` as `table_id` so it cannot collide with the single-table head that a note may own itself.
- Ownership is resolved through `COALESCE(h.memo_id, h.table_id)`: legacy rows keep `memo_id` NULL and behave exactly as before.

## Migration

`migrations/0113_base_table_container.sql`

1. Add a nullable `memo_id` to `ee_table_heads` and drop `REFERENCES memos(id)` from `table_id`.
2. Backfill `memo_id = table_id` for existing rows (`UPDATE ee_table_heads_next SET memo_id = table_id WHERE memo_id IS NULL`): a table used to be keyed by its note id, which is exactly the old ownership, and `ON DELETE CASCADE` keeps working. Readers still fall back to `COALESCE(memo_id, table_id)`.
3. Stage the rows of `ee_table_records` / `ee_table_versions` / `ee_table_commits` / `ee_table_memo_receipts` in foreign-key-free `*_stage` tables, drop the children, drop the old heads table, rename `ee_table_heads_next` into place, then create each child against the canonical `ee_table_heads` and copy its rows back from the stage. No child ever references `_next`, so nothing depends on `RENAME` rewriting foreign keys.
4. Recreate the `ee_table_search_*` and `ee_table_backfill_yield` triggers and the `memo_contents_for_read` view.

Both `bun:sqlite` and Miniflare D1 pass (`table-storage-migration.integration.test.mjs`, 29 pass).

Step order matters. D1's `batch()` is itself a transaction — any failing statement rolls the whole batch back — but `PRAGMA legacy_alter_table` is session-scoped and does not survive between the statements of a batch, which is exactly why the migration does not rely on it. Neither is the rename's foreign-key rewriting: SQLite only rewrites a child's `REFERENCES` on `ALTER TABLE ... RENAME` while `PRAGMA foreign_keys` is on, and the desktop applier never turns it on, so a child built against `_next` would keep that name after the rename. The migration therefore stages each child's rows in a `*_stage` table, drops the children, swaps the parent, and only then creates the children against `ee_table_heads`. The FTS and backfill triggers and the `memo_contents_for_read` view are recreated at the end.

The file runs in this order:

1. `CREATE TABLE ee_table_heads_next` (new shape), copying rows from the old heads table.
2. `UPDATE ee_table_heads_next SET memo_id = table_id WHERE memo_id IS NULL` — the backfill, statement 9 of the file, before any child is staged and while the table is still named `_next`.
3. For each of the four children, `CREATE TABLE IF NOT EXISTS <child>_stage` (no foreign keys), `INSERT OR IGNORE ... SELECT * FROM` the child, then `DROP TABLE` the child.
4. `DROP TABLE ee_table_heads` (no child references it any more).
5. `ALTER TABLE ee_table_heads_next RENAME TO ee_table_heads`.
6. Recreate each child against the canonical name (`REFERENCES ee_table_heads(workspace_id, table_id) ON DELETE CASCADE`), copy its rows back from the stage, and `DROP TABLE` the stage.
7. Recreate the `ee_table_search_*` triggers, the `ee_table_backfill_yield` trigger and the `memo_contents_for_read` view.

## Migration failure and recovery

The desktop applier (`crates/desktop-sidecar/src/database.rs`) opens one transaction per file and rolls the whole file back on failure. The self-hosted applier (`scripts/self-hosted-server.mjs`) also wraps the file in a transaction, but executes it with Bun's `db.exec()`. Syntax errors and missing objects raise immediately, while **constraint failures (UNIQUE, NOT NULL, FOREIGN KEY) can be skipped**: a mid-file failure can be swallowed, the transaction commits, and the migration is recorded as applied. Back up before any recovery and do not assume the self-hosted path copied every statement: a skipped statement leaves that piece of the migration unapplied.

The repository **neither relies on nor guarantees** per-file atomicity, but none of the three shipped appliers can stop half-way: the self-hosted one runs the whole file through `db.exec()` — a syntax error aborts and rolls back, while constraint errors (UNIQUE, NOT NULL, FOREIGN KEY) are skipped and the file still finishes and commits; local D1 `d1 execute` hands the whole file to a single `batch()`, which Miniflare wraps in `transactionSync`, so a local failure rolls the file back; the desktop applier opens one transaction per file and rolls the whole file back on failure. Only the unmeasured remote `migrations apply` `/query` path could commit per statement. A leftover `*_next` or `*_stage` table therefore comes from a manual recovery, not from an automatic run, and diagnosing one depends on the applier: `foreign_key_check` on desktop, while the self-hosted failure shape is a clean `foreign_key_check` with `memo_id IS NULL`.

- **0113 can be replayed from any boundary.** Each rebuild block recreates the source table a failed attempt already dropped (`CREATE TABLE IF NOT EXISTS`), folds it into a foreign-key-free `*_stage` table with `INSERT OR IGNORE`, and only then rebuilds the child against the canonical parent. A replay from any statement boundary converges on the same schema without deleting a row. A *completed* 0113 must not be replayed: the heads copy writes `memo_id` as NULL and backfills `memo_id = table_id`, and on a replay the `tbl_...` sub-tables have no matching `memos` row, so the backfill violates the foreign key. Both outcomes below — violations left behind, or owners left NULL — only hold in the window where 0113 and 0114 are applied but 0115 is not; replaying after 0115 fails loudly and rolls the file back. The three appliers differ. The desktop applier (`crates/desktop-sidecar`) never enables `PRAGMA foreign_keys` on its migration connection, so the backfill succeeds and silently rewrites `memo_id` to its own `table_id` on the container row (`base:<note id>`) and on every `tbl_...` sub-table, leaving N+1 foreign-key violations for a container plus N sub-tables — `planMemoBase`'s sub-table ownership check then throws 409 `table_ownership_conflict` (`planBaseContainer` is the later step on the same path), so that base can never be saved again. The self-hosted applier (Bun `db.exec()`) skips that UPDATE entirely while the rest of the file runs, leaving `memo_id` NULL on the container row and on every sub-table, so readers fall back, for sub-tables, to a note id such as `tbl_...` that does not exist; the container row is still readable by `table_id`. D1 executes statement by statement, raises `FOREIGN KEY constraint failed` on the ninth statement and stops there: no data is lost and a retry stops on the same statement, but it needs a manual fix (`already exists` is 0114's behaviour, next bullet). The runner never re-applies a recorded file, so this only matters for a manual replay. The replay also brings back the inline `table_id ... UNIQUE` that 0114 removed, and the loss is immediate rather than hypothetical: when two workspaces share a sub-table id, `INSERT OR IGNORE` silently drops the second workspace's head, the self-hosted applier then has each child's single `INSERT ... SELECT` skipped by the foreign key before the source table is dropped, emptying records, versions, commits and receipts while `foreign_key_check` stays clean. The desktop applier keeps the child rows, and the children do reference the real parent, so only the rows of the workspace whose head the rebuild dropped are orphans (7 violations — three heads and four child rows — in testing, not N+1), and replaying 0114 removes none of them. Replay 0114 after replaying 0113, and treat such a replay as disaster recovery rather than a routine rollback. Replaying either file after 0115 fails loudly: 0115 added columns to `ee_table_records` and `ee_table_versions`, so 0114's stage tables still hold the old column count, so filling the stage stops on `table ee_table_records_stage has 9 columns but 11 values were supplied`, while 0115 itself stops on `duplicate column name: created_at`; both roll the whole file back and leave the data untouched.
- **0114 is deliberately not replayable.** It does not open with `DROP TABLE IF EXISTS ee_table_heads_next`: a leftover `_next` may hold the heads an interrupted run had already copied and only needed to rename, and the drop would discard them. Leftover `*_next` tables now make a retry stop at its first `CREATE TABLE` with `table ee_table_heads_next already exists`, before a single row is rewritten. The dangerous shape has no residue, though: with foreign keys on and a dangling `memo_id` among the heads, a 0114 replay has its `INSERT ... SELECT` skipped by the foreign key, so `_next` is empty and the following `DROP` silently empties heads and all four child tables, which `foreign_key_check` will not reveal. Fix the owners or turn foreign keys off before re-running 0114.

Recovery on D1:

1. Back up first: `wrangler d1 export <db> --output backup.sql`, or Export from the dashboard.
2. Half-applied 0113: just re-run 0113, no cleanup needed.
3. Half-applied 0114: **fix the heads first, then drain the stage.** Heads: when `ee_table_heads` is missing and `ee_table_heads_next` exists, `ALTER TABLE ee_table_heads_next RENAME TO ee_table_heads`; when both exist, `_next` is a leftover copy — compare the row counts, then `DROP TABLE IF EXISTS ee_table_heads_next` (the children now reference the canonical name, so nothing cascades). Then drain the stage: when the real child `X` exists, `INSERT OR IGNORE INTO X SELECT * FROM X_stage`; when it does not, create `X` from the definition in `migrations/0114_base_table_heads_workspace_unique.sql` and then refill it. Drop `X_stage` afterwards, skipping any table whose stage is absent. The order matters: the children reference `ee_table_heads`, so refilling before the parent is in place fails with `no such table: main.ee_table_heads`. Re-run 0114 afterwards.
4. 0114 never cleans up residue by itself: an `already exists` error means the previous run stopped mid-way and needs the manual step above; a retry will not heal it.

Covered by `migration 0114 > a partial re-run refuses instead of dropping child rows`, `migration 0113 > a half-applied run can be replayed`, `migration 0113 > a replay after a completed run rewrites every owner with foreign keys off (desktop applier)` and `... leaves every owner NULL with foreign keys on (self-hosted applier)`, `migration 0113 > a replay of 0113 drops the workspace-scoped uniqueness that 0114 added` and `migration 0113 > replaying 0114 with dangling owners and foreign keys on empties the tables`, `migration 0113 > a replay with two workspaces sharing a table id drops the second workspace and every child row` and `migration 0113 > a replay with two workspaces sharing a table id orphans every child row with foreign keys off (desktop applier)`, plus `desktop applier (foreign keys off) > a full run leaves every child on ee_table_heads and foreign_key_check clean` and `... a replay of 0113 keeps every child on ee_table_heads instead of orphaning it` in `apps/api/src/base-storage-integrity.test.mjs`.

## Record timestamps

`migrations/0115_table_record_timestamps.sql`

A base note's body is rebuilt from shared storage, and the `createdTime` / `updatedTime` system fields read `TableRecord.createdAt` / `updatedAt`. The storage only kept `cells_json`, so a rebuilt body read both fields empty.

- `ee_table_records` and `ee_table_versions` each gain a nullable `created_at TEXT` and `updated_at TEXT` through `ALTER TABLE ADD COLUMN`; no table is rebuilt, and D1 and self-hosted SQLite behave the same.
- `apps/api/src/shared-table-store.ts`: `normalizeSharedRecord` keeps the timestamps; `rowStatement` writes both columns and, on conflict, keeps `created_at=COALESCE(ee_table_records.created_at,excluded.created_at)` (a creation time is never rewritten) and `updated_at=COALESCE(excluded.updated_at,ee_table_records.updated_at)`; `versionStatement` writes them too, falling back to the stored values for a single-record PUT that carries none, so a historical revision does not lose the fields; `currentSnapshotPage` / `historicalSnapshotPage` select both columns and `snapshotResult` only fills the ones that are set.
- Rows written before the migration read NULL timestamps, so the system fields stay empty instead of inventing a value.

## Code changes

- `apps/api/src/shared-table-store.ts`
  - `SharedHead.memo_id`; the ownership joins in `head()` / `guard()` / `memoSnapshot()` use `COALESCE(h.memo_id, h.table_id)`
  - `memoHeads(workspace, memoId)`, `tableOwner(workspace, tableId)`, `readBaseContainer(workspace, memoId)`
  - `planMemoBase(...)` returns statements the caller batches with the body; an ownership mismatch returns 409 `table_ownership_conflict`
- `apps/api/src/table-base-service.ts`: `readBaseDocument` (returns `{ document, incomplete, missingTables }` and never skips a table it failed to read), `planBaseDocument`, `detachForeignTableIds` (re-keys sub-table ids already taken in the workspace on create), `baseStorageComplete` (container, heads and per-table `row_count`)
- `apps/api/src/memo-service.ts`: create and update put the body and every sub-table statement in the same batch; `getMemoDetail` rebuilds from storage whenever the body carries the base marker and keeps the stored body when the read is incomplete; an incomplete read plus a body missing a table returns 409 `table_storage_incomplete`
- `apps/api/src/memo-duplicate-service.ts`: duplication mints a new id per sub-table, copies heads and rows, and re-maps attachment `resourceId`s

## Implementation

1. The body keeps a serialized projection: `memo-service.ts` builds `content_markdown` / `content_json` from `serializeTableBaseDocument(nextBase)` and commits it in the **same** `db.batch` as every sub-table statement. The body feeds the backup channel and manual recovery; reads treat shared storage as authoritative.
2. The content hash uses the same normalized serialization, so view-only saves (grouping, column width, sort order) are no longer mistaken for "nothing changed".
3. Sub-table ids: on create, an id already owned by another note in the workspace is re-keyed server-side and the envelope plus `activeTableId` are rewritten; on update an ownership mismatch returns 409 instead of silently taking the table over.
4. Read path: `getMemoDetail` rebuilds from `readBaseDocument` whenever the body carries the base marker. A table that fails to read marks the result `incomplete`, the stored body is returned unchanged, and a save whose body is missing a table is refused with 409 `table_storage_incomplete` — a partial read can no longer delete a whole table.
5. Search: `sharedTableSearch` anchors on the note (`note.id = COALESCE(h.memo_id, h.table_id)`), so sub-table hits resolve to their owner.
6. Attachment release reads storage: `baseRemovedAttachmentIds` is "attachment ids referenced by every sub-table row of this note" minus "ids referenced by the submitted body", restricted to `type === "attachment"` fields. A half-written base releases safely instead of leaking, and a file another table still references is never released.
7. Dropped tables come from the container: `dropped` intersects with `currentContainer.tables`, so a legacy head with a NULL `memo_id` is not mistaken for a table the save removed.
8. Storage rejections are readable: `table_storage_incomplete` and `table_ownership_conflict` map through `getMemoSaveErrorReasonKey` to `editor.saveState.errorReason`, so desktop and mobile — including the mobile retry queue — show "reload and retry" instead of a generic save failure.
9. Upgrade path: an older note whose body still holds the envelope keeps opening and moves into shared storage on its first save; both backends cover this in `structured-base-storage-compatibility.test.mjs`.
10. Record timestamps: `created_at` / `updated_at` are persisted with each row, so the computed system fields survive a rebuild.

## Verification

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `bun run typecheck` | pass |
| Mobile typecheck | `bun run typecheck:mobile` | pass |
| Lint | `bun run lint` | 0 warnings / 1 error (`apps/web/src/lib/plugins/plugin-host.ts:565`, pre-existing on `main`) |
| Web build | `bun run build:web` | pass (`dist/sw.js`) |
| API + shared tests | `bun test apps/api/src packages/shared/src` | 1837 pass / 0 fail (174 files) |
| Migrations | all 111 files up to `0115` (`0008` is absent) applied to an empty SQLite | pass: `ee_table_heads` keyed by `(workspace_id, table_id)`, child foreign keys point at `ee_table_heads`, triggers and views present, `PRAGMA foreign_key_check` empty |
| Migration boundaries | replay 0113 from every statement boundary, re-run 0114 from every boundary | 0113 converges everywhere; 0114 converges without residue and fails loudly with zero data change when residue exists |
| Table E2E | 12 tests across 8 specs (base / base-fields / option-colors / mvp / header-controls / narrow / virtual-grid / image-preview), `--timeout 180000` | 12 passed (3.3 min) |

E2E covers one main path: a save finishes, a refresh keeps every table, and the server catches up afterwards. The refresh button is disabled while edits are still queued, so the `flushPendingMemoUpdate` false branch is defensive code that the UI cannot reach and has no E2E coverage.

Phone screenshots (390×844 at 2x) live in `docs/changes/evidence/2026-12-03-base-shared-storage/` — grid, the view/tools sheet (five layouts plus field settings, filters, grouping and sorting), the more menu (including rename/delete table) and the record panel — all through the new shared-storage read path.

## Trade-offs

- Saving still submits the whole base (the client protocol is unchanged); the server diffs it per table. Row-level incremental sync is left for a follow-up.
- Instances that roll back to an older server cannot read these tables (it only knows the `edgeever-base-v1` envelope).
- Not verified: a mixed old/new upgrade on a production D1 instance; the migration integration tests cover miniflare D1 and Docker SQLite.
- **The body keeps a serialized projection**: a base note still stores `serializeTableBaseDocument(base)` in `memo_contents.content_markdown` and readable table text in `content_text`. Backups, revision history and older clients read the body, and `readBackupTablePage` only serves one table per note (`table_id = memo.id`), so the container row (`base:<note id>`) and `tbl_xxx` sub-tables are invisible to it; leaving the body empty made an export drop every table and record (confirmed with a probe: exported body length 0). Shared storage stays authoritative for reads and writes; the body is a backup projection.
- **Follow-up**: add a multi-table channel to the backup protocol — `readBackupTablePage` takes a `tableId`, the client pages every base table, and `ChunkedTableRestore` snapshots carry a `tableId`. The body projection can then be dropped.
