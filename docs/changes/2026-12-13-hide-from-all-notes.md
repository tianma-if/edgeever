# Hide a notebook from All notes (#889)

## Problem and scope

In [the original report](https://github.com/tianma-if/edgeever/issues/889), tools frequently update logs through MCP and the API, pushing personal notes down the list. [The discussion](https://github.com/tianma-if/edgeever/issues/889#issuecomment-7663688915) recommends starting with an account preference. The baseline is upstream `main` at `864ed692`.

The Web and Electron notebook menus let users hide and restore notes in All notes. Notebooks start visible. The choice affects only regular and pinned notes stored directly in the selected notebook. Each child has its own setting. Direct navigation, global search, tags, trash, quick switching, sharing, permissions, ordinary API calls and MCP keep their behavior. Native mobile clients, named view management and a general rule engine are outside this change.

## Design and risks

- Startup and descendant preferences are device-local. Migration `0117` stores exclusions per user and notebook, avoiding upstream `0115` and `0116` in [#1051](https://github.com/tianma-if/edgeever/pull/1051). Reuse notebook updates, bootstrap, incremental sync and the offline queues. Web IndexedDB and desktop SQLite are scoped by instance and account. Apply offline changes immediately, preserve unacknowledged choices and sync on reconnect.
- The workspace explicitly requests All notes. Resolve scope constraints centrally for list queries and cache updates. Apply exclusions before counts, sorting, cursors and pagination on the server, in the Web mirror and in desktop SQLite. Restart lists when the scope changes and reconcile single and bulk selection. Keep all notes in sync for offline search and navigation. Future named views can reuse this entry point.
- Storage and migration changes carry high risk. A failure could mix preferences across accounts, overwrite offline choices, skip rows, retain an excluded selection or increase D1 reads through repeated scans. The preference leaves content and grants intact. Turn it off to restore visibility. To roll back, keep the databases and pending writes, revert the application and reopen the list. Old clients retain their previous display behavior. Verify the updated clients and server together.

## List review

Synthetic data reproduced two issues during acceptance. Reading a child note's details counted an existing later-page note as a new parent entry, showing 132 instead of 131. Restoring 280 notes scrolled back to the first selected note five times, once per page append. A detail refresh must preserve the total for unloaded entries. Automatic scrolling should follow a changed selection or position. Check parent and child navigation, remote edits, counts, order and selection during a full scroll, including explicit note navigation. The cache and scrolling adjustments can be reverted independently.

In a direct notebook view, changing its All notes visibility cleared a selection of 50 notes. Reconcile selection against the visible list. Verify that direct navigation retains the selection and that excluded entries cannot be acted on in All notes.

## Acceptance

1. Upgrade isolated older D1 and desktop data. Check existing data, defaults, same-account sync, account isolation, offline changes, reconnect and restart.
2. Use more than a page of recent and pinned notes. Check hiding and restoring, independent children, both directions of each time and title sort, filters, totals and complete pagination without duplicates. Measure cumulative reads and count queries on representative data.
3. Exercise the menu, selection, search, direct access, tags, trash, quick switching, sharing, saves, moves and API updates in Web and a macOS Electron development build. Retain screenshots of synthetic data and sanitized logs.
4. Run relevant tests with real dependencies, type checks, lint and the Web build. Review correctness, simplicity and fit to scope.

## Implementation and results

- Select **Hide from All notes** in the notebook actions or context menu. The same menu restores visibility. Signed-in users send `hiddenFromAllNotes` via `PATCH /api/v1/notebooks/:id`. A preference-only update records the exclusion and emits a notebook sync event without changing the notebook timestamp. Only the workspace All notes list requests `scope=all-notes`. A notebook, search, tag or trash query takes precedence. Tokens and MCP retain their existing access.
- [Upgrade and read measurements](evidence/2026-12-13-hide-from-all-notes/verification.json) cover local D1 and desktop SQLite. Databases created with upstream `864ed692` upgraded from `0115` to `0117`. D1 retained 280 active notes. Desktop retained the original notebook, note and two pending writes. All four database copies passed integrity checks. Upstream `76d46a93` added no migration. Open PR #1051 still uses `0116`.
- [API and permission checks](evidence/2026-12-13-hide-from-all-notes/api.txt) covered two accounts, separate sessions, full and incremental sync, ordinary REST and MCP, restricted tokens, internal sharing and local public links. In the same browser, two [accounts](evidence/2026-12-13-hide-from-all-notes/web-accounts.jsonl) used notebooks with the same name. The second account showed 15, 14 and 15 notes while the first retained 156.
- [Web](evidence/2026-12-13-hide-from-all-notes/web-pages.jsonl) and the [macOS arm64 Electron 44.10.2 development build](evidence/2026-12-13-hide-from-all-notes/electron.txt) used the same isolated instance and synthetic data. With 50 rows per page, hiding 124 direct notes left 156, including seven child notes and 63 pins. Every ID matched the server order in both directions for updated time, creation time and title. Pins filled two pages. Restoring all 280 notes filled six pages without gaps or duplicates. Hiding the child separately left 149. Moving one note in and out produced 155 and 156. Opening the parent directly retained 131 notes and all 50 selected entries across toggles. Excluded selections were cleared in All notes.
- Search, quick switching, tag editing, trash restoration, sharing and revocation, hiding immediately after editing and external API updates passed. The [Web offline run](evidence/2026-12-13-hide-from-all-notes/web-offline.jsonl) also combined successive toggles with a rename. Both changes reached the server on reconnect. Desktop restored visibility offline and Web received it on reconnect. Restarting the isolated profile recovered the encrypted session, edited content and preference. Two desktop selectors timed out because the tag includes `#` and the read-only link field omits the `type` attribute. The [follow-up](evidence/2026-12-13-hide-from-all-notes/electron-followup.txt) passed using the rendered tag and accessible field name.
- Two partial time indexes add migration and write costs. Within each pin group, time queries seek by timestamp and ID. With 40 rows per page and half the notes hidden, 320 and 1,280 notes yielded four and sixteen pages. Across the six orders, cumulative local D1 `rows_read` ranged from 1,157 to 1,525 and 4,625 to 6,084 respectively. Each traversal counted once. Web builds the ordered ID list on the first page and reads subsequent pages by ID. Desktop caches the order on the SQLite connection and rebuilds it after writes.
- The checks below passed, including 37 server tests, 53 Web and shared tests, and 23 Rust tests. Review covered scope, saves and moves, queue acknowledgement races and migration costs. Validation used local development builds. Packaged installers, automatic upgrades, other operating systems and production data volumes remain untested. The toggle requires a migrated server.


```sh
bun test apps/api/src/{all-notes.integration,memo-title-order.integration,memo-list-service,notebook-service,sync-routes}.test.mjs
bun test tests/web-memo-list-cache.test.ts packages/shared/src/{notebooks,startup-notebook,memo-title}.test.mjs apps/web/src/lib/{memo-list-virtual,startup-notebook-preference}.test.mjs
cargo test --locked --manifest-path crates/desktop-sidecar/Cargo.toml
rustfmt --edition 2021 --check --config skip_children=true crates/desktop-sidecar/src/{catalog,memo,sync}.rs
bun run typecheck
bun run typecheck:mobile
bun run lint
bun run build:web
git diff --check
```

## Upstream integration

Integrate `28ebe64d` without changing scope. Check row note compatibility, rerun targeted tests, type checks and the Web build, and track existing upstream CI failures separately.

125 Bun tests and 23 Rust tests passed. The Chromium row page test passed with the target notebook hidden before navigation, covering search, editing, title sync and sharing. Lint on changed files, type checking and the Web build passed. Desktop UI evidence predates this integration.
