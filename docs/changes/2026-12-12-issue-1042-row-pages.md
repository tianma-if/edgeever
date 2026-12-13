# #1042 Row notes for single tables on the web

The [request](https://github.com/tianma-if/edgeever/issues/1042), [option A](https://github.com/tianma-if/edgeever/issues/1042#issuecomment-7646093213) and [scope discussion](https://github.com/tianma-if/edgeever/issues/1042#issuecomment-7647784934) inform the decisions confirmed for this work. Upstream main 3f41c22e includes #900.

## Problem and scope

Rows currently hold fields alone. Writing long-form content requires manually creating a separate note. Users can enable pages on a table's first text column. The first click creates an ordinary note in the same notebook. Subsequent clicks reopen it. Titles sync both ways. Body edits use the note editor. Properties edit the original row using the existing field types. Preserve views, filtering, sorting and ordinary grid interactions when disabled. No bulk creation, #896 dependency or native mobile UI.

## Data and risk

Key the association by workspace, table ID and record ID. For single tables the table ID is the owner note ID. Future subtables will use the owner note for authorization and the subtable ID for records. Removing a row detaches the note and keeps its body. Trashing a note preserves its row and restoring it reopens the original note. Notebook and ancestor sharing still apply. Sharing a single note grants no additional access. Risks include disclosure, duplicate creation, stale writes and lost links after older clients save. Back up before rollback and retain the additional data and ordinary notes. Older services cannot maintain links or title synchronization.

## Acceptance

- Enable through the Web UI against a real API. Repeated clicks create one note, reachable from its row and notebook. Save the body and reload.
- Rename and edit properties from both sides. Check the original row, filtering and sorting. Exercise detach, trash and restore.
- Check standalone and notebook sharing separately. Exercise upgrades, backup restoration and concurrent creation.
- Run relevant integration tests, type checks, lint and the web build.

## Implementation and compatibility

- Choose **Enable row pages** in the first text column's menu. Select a title to open its note or the pencil to edit the title. The properties above the editor reuse table cells. Select the table name to return. See the [filtered table](evidence/2026-12-12-issue-1042/table.png) and [reopened note](evidence/2026-12-12-issue-1042/note.png).
- `0116_table_row_pages.sql` adds nullable table and record IDs to ordinary notes. A unique index on the workspace and both IDs prevents duplicates. `POST /api/v1/memos/:id/table/page` uses the existing note creation transaction. The body stays in the note. Full table saves and #900 row writes update the title, revision and search index in the same batch.
- Existing tables remain unchanged until enabled. Saves by older clients that omit the flag on the same first field preserve it. Ordinary note titles allow 160 characters. Longer existing titles are preserved. Users see an explanation and can shorten the title before creating a note. Opening a trashed page asks for restoration and keeps the original link.

## Local verification on 2026-12-12

- macOS, Bun 1.3.14, Chromium, local Web and Wrangler D1. `bun run test:e2e --project=chromium tests/e2e/table-row-pages.spec.ts` passed on legacy storage and active shared storage. UI checks cover opt-in, repeated opening, notebook listing, renaming in both directions, select and date edits, sorting, filtering, body persistence after reload, trash and restore, and reading the body from the list after deleting the row. Shares were configured via the API. An anonymous browser and public API checked standalone isolation, notebook and ancestor access, exclusion, re-inclusion and revocation.
- With shared storage active, `EDGE_EVER_E2E_SHARED_TABLES=1 bun run test:e2e --project=chromium tests/e2e/shared-table-record-sync.spec.ts` passed for a lost response and offline conflict.
- Created a table with the actual API code from `3f41c22e` and SQLite migration 0114, activated shared storage, then switched to the new code and applied the row note migration (then 0115, now 0116). The note detail matched. First and subsequent opens returned 201 and 200 with the same note ID. Renaming changed the original row and preserved a 161-character title in the other row. Integrity and foreign key checks passed.
- The upgrade case (now 0116) in `bun test apps/api/src/table-storage-migration.integration.test.mjs` exercises the upgrade, concurrent opens, stale save rejection, JSON export, default chunked ZIP backup and restore, renaming after restore, 160 and 161 character titles and body retention after permanent table deletion.
- `bun run test` passed 6,555 tests and skipped one Windows file-lock case. `bun run lint`, `bun run typecheck`, `bun run typecheck:mobile` and `bun run build:web` passed.
- The 500-row virtual grid case on legacy storage initially exceeded the default 45 seconds. `bun run test:e2e --project=chromium tests/e2e/structured-table-virtual-grid.spec.ts --timeout=120000` passed in about 1.1 minutes with unchanged assertions. A local workerd pipe disconnected during an additional run and the D1 title-index case timed out. The isolated rerun of all 31 table integration cases passed.
- Remote D1, production instances, native clients and #896 subtables remain unverified.

## Row title updates on 2026-12-13

The [review](https://github.com/tianma-if/edgeever/pull/1051#pullrequestreview-6312103081) identified a comparison between a normalized title and the raw stored value in `7fd39b37`. A body or tag save can overwrite the first cell when the stored title is NULL, empty or padded with whitespace.

Limit the fix to deciding when a note save updates its row. The request must supply a title that changes after applying the ordinary trimming and default title rules. Preserve explicit renames, clearing and renaming from the grid. Storage formats, backups and sharing are unchanged. A rollback would reintroduce the risk. The fix does not reconstruct previously overwritten cells.

Reproduce on real SQLite and check both legacy tables and shared records. Saving the body, tags or an equivalent title must leave the row and table versions intact. Explicit renames and clearing must update the first cell, and grid renames must reach the note. Rerun the Web row page scenario, table integration tests and static checks.

- On `7fd39b37`, a body-only save with a NULL title or a tag-only save with an empty title cleared `Task 1` in both storage modes. The fix uses one title comparison for change detection and row updates in `updateMemoRecord`.
- Both cases in `bun test apps/api/src/table-storage-migration.integration.test.mjs -t 'row pages only'` passed with 50 assertions. They cover the two reproductions, whitespace-only titles, equivalent trimmed titles and identical titles. They check saved bodies and tags, unchanged table content and revisions, explicit renames and clearing.
- Chromium passed `table-row-pages.spec.ts` on isolated Wrangler D1 with legacy and shared storage, plus `shared-table-record-sync.spec.ts` on shared storage. An isolated merge with upstream `864ed692` also passed the row page scenario. Both orders of the two 0115 migrations passed SQLite integrity and foreign key checks. Health output shows only the number. Check the migration log to distinguish the files.
- All 53 related memo, revision, sync, table and backup checks passed. The desktop backup timing case from the previous CI failure passed locally in isolation with its original timeout. Lint, Web and mobile type checks, and the Web build passed.
- All 33 table integration tests with 452 assertions passed on the branch and the isolated merge. During one additional run on the branch the large ZIP case timed out at 300 seconds during setup. It passed in isolation and on a full suite rerun. Backup code and timeouts were unchanged.

## Row note migration order on 2026-12-13

Upstream `864ed692` uses 0115 for code block folding. The previous upgrade test stopped before 0115 and skipped that migration. Move the unreleased row note migration to 0116 without changing either SQL script or product behavior. Verify an upgrade from the upstream 0115 schema, existing data, row note reads and writes, default ZIP restore and browser interactions. A test database that already ran the earlier row note script would encounter duplicate columns on replay. Use a pre-upgrade copy for that test.

In an isolated directory, ran `bun run dev:prepare` on upstream `864ed692` followed by `bun run dev` on this branch. Local D1 applied only `0116_table_row_pages.sql`. The health endpoint reported 0116. SQLite integrity and foreign key checks passed. All 84 migration, sync, backup, revision, table and Wrangler tests passed. Chromium passed row note scenarios on legacy and shared storage, plus offline conflict and receipt replay on shared storage. No remote database was used.
