# #1294 Desktop notebook counts after moving a rich text note

## Problem and goal

Upstream 24c9f1e41 adjusts and refetches notebook counts after an editor save. Web works. On macOS Electron the rich text editor sends a PATCH with expectedRevision to the server, while the list and counts read from the Rust sidecar. With 2/1 on the server the sidebar reverted from 2/1 to 3/0 and the list was empty. Users should see the moved note and accurate counts immediately.

## Scope and risks

Keep one revision-checked PATCH through the repository for rich text moves. In review, applying a full snapshot through the duplicate path skipped the move when edits were queued, incorrectly indicated sync completion and overwrote newer local content on late delivery. When sync completed first, upstream and the initial patch both briefly adjusted 1/1 to 0/2.

A dedicated desktop acknowledgement updates only an older cloud revision, notebook and timestamp in a transaction and returns local detail and pending edit status. Preserve content and the outbox. Read desktop rich text counts from the mirror to avoid applying a second delta. Keep Web, structured editors, duplication, migrations, sync policy and offline behavior unchanged. A local write failure can leave the UI stale after remote success. Keep the editor error indication and recover through normal sync without repeating the move. Revert renderer and sidecar together without database migration.

Verify pending and concurrent edits, late delivery after sync, version conflicts, local write failure after remote success, duplication and reopening an old test database. Check move request count, content, revision, notebook, counts, errors and queue status.

## Acceptance

Use separate SQLite databases and Electron profiles. In a browser and macOS Electron open a rich text note and then a mind map in 待整理. Use the notebook picker in each editor header to move the note to 已归档. Without reloading, verify 3/0 to 2/1 to 1/2 for source and destination. Check selection, list, editor, server, desktop mirror and counts after sync. Add a real Electron regression case, typecheck, build and run related tests. Packaged clients and concurrent devices remain unverified.

When run alone, J1 sometimes failed to pull fixtures on a sync command during startup. Seed the data before launch alongside the other fixtures. Keep strict counts before and after the move without adding syncs that could mask failures.

## Initial local results

Tested on macOS 27.0.1 arm64 with isolated real API instances, Bun SQLite, ego-lite Chromium 160 and Electron 44.10.2 running from source with the Rust sidecar. On 953b96656 both Web paths and desktop rich text showed stale counts. Desktop mind map counts recovered during sync. On 24c9f1e41 both Web paths and desktop mind maps passed, while desktop rich text still failed. With this patch all four passed without reloading, reverting or double counting. The selected notebook, list and content agreed. Each 1340×810 screenshot was inspected. Notebook names and counts were legible. Focus tooltips occasionally covered part of the toolbar, leaving counts visible.

Added J1 to tests/desktop-note-window.integration.mjs. Running that step alone on source Electron returned local counts of 1/0 before and 0/1 after the fix. For a packaged client run node tests/desktop-note-window.integration.mjs <executable> J1. bun run typecheck, bun run build:web, bun run lint and git diff --check passed. All 198 tests passed across six files for editor header, cache, notebook view, Web repository, desktop repository and desktop sync. Packaged builds, cross-version upgrades, concurrent edits, offline use and write failures were not tested.

## Review results

Real Electron, Rust sidecar and an isolated test API kept the body intact when moving before autosave, moving queued drafts, typing during and after a move, syncing before the response and reopening an old test profile. The queued body synced automatically about 29 seconds after the move. Counts changed from 2/0 to 1/1. Revision 2 survived a late response. Each move used one PATCH. Body edits used a separate PATCH. Duplication created a distinct copy at 3/0. A 409 kept the source notebook and subsequent sync fetched the other client's text. Injecting a local SQLite write failure after server success rolled back revision and notebook together and preserved the draft. Sync recovered once writes resumed. Both errors show a generic save failure. An early sync may select another source note until the response reselects the moved note.

Moving rich text and a mind map in sequence through the Web and Electron editors gave 3/0 → 2/1 → 1/2 without reloading. Screenshots were inspected for list, counts and content. J1 showed 1/0 on upstream and 0/1 twice on the final source client. All 204 related Bun tests, 27 Rust tests, real sidecar integration, typecheck, build, lint and diff checks passed. Packaged upgrades, new renderer with old sidecar, extended offline use, persistent write failures and other platforms were not verified.
