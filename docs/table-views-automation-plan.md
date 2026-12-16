# EdgeEver Tables: Views, Formulas, and Automation Plan

Status: the first version is implemented and under acceptance testing. The feature baseline is `4723797e`. This source review uses merged commit `7a017e46a`, which includes official `main` commit `1ef2bbaff`. This iteration covers Web and Electron on PC. Android, iOS and mobile device acceptance are deferred.

> Open the field panel from Add field or a column header. Choose Formula under Field type and edit the expression inline. Formula headers display ∑. See the [interaction design](table-formula-automation-architecture.md).

This document supplements the first-version implementation and acceptance specification. Implemented behavior, known limitations, and future goals are recorded separately. A capability without real end-to-end evidence is not marked complete.

## Current implementation scope

This plan covers first-version prerequisites and P1–P7 in the [engine design](table-formula-automation-architecture.md).

- P1 now wires API MCP to atomic record operations, validates configuration writes, and uses the same rule execution for row-note title writes. Conditions and actions read the ordered current result. Trigger matching uses only the original edit. Nulls follow existing `nullable-v1` encoding or legacy field coercion. The function catalog and text syntax are being integrated.
- P2 rejects server formula filters and sorts with `table_formula_query_not_supported` and excludes formulas from shared-table full-text search. Changes to the formula-field set refresh existing search projections using paginated traversal.
- P3 Web records actual changes to writable properties when editing on v4-capable servers. Activity on rows, boards and calendar cards filters changes by property. Older tables retain their format offline when support is unknown. No events are backfilled. Older backups and snapshots can retain cleared data.
- P4 exposes `HISTORY_LOG`, `STATUS_PATH`, `CHANGE_COUNT`, `ENTER_COUNT`, `LAST_ENTERED` and `MINUTES_IN`. Durations count closed intervals only.
- P5 Web embeds the formula input below the field type. Completion and validation remain available. Apply saves the name and expression together. Closing discards the draft. Advanced automation rules retain visual editing.
- P6 pins pure functions by name and version inside tables. The simplified editor hides publishing and import and preserves existing calls. Cascades default to off and use cycle detection and a step limit.
- P7 covers Web, API MCP, the public form service, SQLite, Miniflare D1 and Rust summaries. The Windows desktop development build passed offline reconnect.

## Current worktree validation

- All 78 shared model, formula, history, sync and MCP tests passed. The full table storage integration suite passed 43 tests (579 assertions) under the original limits, including 0116 / 0118 upgrades, ZIP restore, v4 form submission, function permissions and cumulative D1 reads.
- All eight Chromium tests passed in a single-worker run (4.2 minutes), covering offline conflicts, formula previews and mode switching, upgrade retry, layouts, undo, row notes, tracking and cleanup, and anonymous forms. Local API startup timed out once. The rerun used the same limits.
- `bun run typecheck`, `bun run typecheck:mobile`, and `bun run build:web` passed. Type checking and Web build also pass with the history core present. The Rust table-summary test and Lint on modified source files passed.
- The Windows `test:bulk` run reported 147 failures, including Fork workflow contracts, platform scripts, file locks, welcome-note migration paths, and Xcode Cloud control. The run was interrupted after output stopped. It did not establish a passing full suite. Failures still require platform and baseline diagnosis.

## Initial review records after merging upstream on 2026-12-15

- The review covers the Web editor, shared model and rule execution, API MCP, shared-storage queries, public forms, and desktop summary parsing. The future engine design remains applicable.
- `bun test packages/shared/src/table-formula.test.mjs packages/shared/src/table.test.mjs apps/web/src/lib/table-sync.test.mjs apps/web/src/lib/table-cell-popover.test.mjs` passed 43 tests. The added v3 and row-note combination test covers datetime values, board configuration, page-field serialization, and field type changes. It does not exercise real row-note creation or bidirectional renaming.
- `bun test apps/api/src/table-form-routes.test.mjs apps/api/src/database-write-optimizations.test.mjs` passed 18 tests. `bun run typecheck` and `bun run build:web` passed. `bun run typecheck:mobile` failed with syntax errors in the React Native dependency's `index.js`.
- This review also ran `bun test apps/api/src/table-storage-migration.integration.test.mjs -t 'an active table form|bound row writes|row pages only'`. All four selected tests failed during database setup with `no such table: memos`. On Windows, `globSync` returns backslash paths. Comparing these with `migrations/0100` skips the initial migrations. This run did not reach product behavior and needs a rerun with corrected test paths or in a suitable environment.
- Browser end-to-end tests, real desktop and mobile devices, and cross-version database upgrades were not rerun. The next section retains records from before the merge and does not establish end-to-end success for the merged code.

## Acceptance records before the merge

- The new code reads v1 and v2 samples generated by the baseline modules. When new features are unused, reserialization matches the original output. Fields and records survive a board upgrade. The legacy parser rejects v3, so all legacy write paths still require separate validation.
- [Browser acceptance](../tests/e2e/table-layout.spec.ts) covers formula and rule configuration, board drag and undo, calendar scheduling, two-browser offline conflicts, and choosing the cloud version. Online and retry paths verify server write responses and read-back results.
- The workspace keeps its existing delayed synchronization model. A local “saved” state does not prove that the server has received the write.
- Desktop bridge acceptance uses a mock interface. It does not replace validation with the real Rust Sidecar. Mobile read and write behavior and offline rework across two physical devices remain unverified.
- Offline rework passed shared-logic and incremental-replay tests. Migration, history restore, backup restore, and excluding formula fields from public forms passed tests. A large-data measurement timed out in a combined run and passed when rerun separately, so the performance risk remains open.

## Data versions and client capabilities

| Version | Meaning | Main capabilities | Compatibility boundary |
| --- | --- | --- | --- |
| v1 | Legacy single-view table | Default view, basic fields, and records | Legacy clients can read and write it. It cannot express named views, layouts, `datetime`, formulas, or rules. |
| v2 | Named-view table | Multiple grid views, filters, and sorts | It can express named views. It cannot express layout views, `datetime`, formulas, or rules. |
| v3 | Layout and calculation table | Board, calendar, `datetime`, formulas, and record rules | Shared Web code and the server support parsing and version protection. Write-back behavior still requires per-client validation. |
| v4 | History and versioned calculations | Property tracking, history functions, custom functions and explicit cascades | Upgrade on use. Requires server migration 0120. |

| Entry point | v1 | v2 | v3 | v4 | Conclusion |
| --- | --- | --- | --- | --- | --- |
| Web editor | Read/write | Read/write | Read/write | Read/write | Primary acceptance entry point. |
| API and shared table storage | Read/write | Read/write | Read/write | Read/write | Protected by version and content hash. Server formula filters/sorts are rejected. Shared-table full-text search excludes formulas. |
| Desktop Rust Sidecar | Summary parsing | Summary tests | Summary tests | Process read/write and restore passed | Windows temporary database. Electron online sync passed. |
| API MCP | Read/write | Read/write | Atomic record writes and formula read projections | Record operations and event sources verified | Real tool-call tests pass. Complete client configuration management remains open. |
| Public form | Ordinary fields | Ordinary fields | Formula fields are excluded from input, and creation receives all ordinary input values | Creation rules and history | Source and integration tests cover creation rules and formula exclusion. |

## Scope

Users can create a board grouped by status, a calendar grouped by a due date, and formulas that decide which fields receive values when a status changes. Project management is a table use case and does not introduce a separate project or task store.

Tables, boards, and calendars share records. Each view stores its own filters, sorts, and display configuration. Formulas and automation belong to the table. The first version only calculates and modifies the current record. Cross-table relations, scheduled jobs, complete event history, real-time collaboration, and a new native mobile UI remain out of scope.

## Behavior combined with upstream features

- Upstream row notes use a text field's `page` flag. This flag is supported by existing document versions and does not itself upgrade a table to v3. The shared parser preserves the flag and allows one page field. Web can enable it on a text column. Desktop currently hides this entry point. See the [row-note documentation](changes/2026-12-12-issue-1042-row-pages.md).
- A shared-model regression covers v3 datetime values, boards, and page fields together. Board and calendar cards currently have no row-note open action, so opening requires switching to the grid. Opening, renaming, undo, and sync still need combined acceptance tests.
- [Row-note title writes](../apps/api/src/memo-service.ts) call `updateTableCell` in legacy storage, entering rule execution. Shared storage now also calls `updateTableCell` before committing its result with the note title. Integration tests for both modes cover automated renaming, body-only saves without rule execution, and invalid actions rolling back the note and original row together. Combined browser acceptance is in progress.
- Page fields and formula fields are now mutually exclusive. Web excludes formulas from page-field choices. Server creation and configuration changes reject overlap. Existing readable configurations retain their restore boundary.

## First-version semantics

### Formula fields

- Formulas reference fields by stable ID, so renaming a field does not break the reference.
- Formula fields are calculated for reading and display. They are not written into ordinary record cells.
- Web computes formula fields locally before applying a view. Server `table/query` and shared indexes read raw stored cells, so filtering, sorting, and full-text search on formula fields do not currently have consistent semantics.
- Server formula filters and sorts are explicitly rejected. Saved-view SQL indexes skip formula fields, and shared-table full-text search indexes ordinary fields only. Local Web views still filter and sort computed values.
- Numeric operations currently require numeric operands. Null values do not become zero automatically. Whether to add functions such as `coalesce` belongs to the later engine design.

### Automation rules

- Rules run when a business operation occurs, and their results are saved with that operation. Sync replay, conflict handling, import, and restore do not run rules again.
- Trigger matching currently uses the original user edit. Action writes do not implicitly trigger other rules.
- Matching rules run in configuration order. Conditions and actions both read the current result from preceding actions. Variables are local to each rule, and action writes do not cascade implicitly. Shared tests cover ordering and null serialization.
- Shared `addTableRecord` and `updateTableCells` evaluate rules before returning a new document. Unit tests cover failures leaving the input unchanged. Each record creation or update shares one time value. Separate operations in a batch obtain separate times. Each business entry still needs checking for use of this atomic path.
- `datetime` values must be timezone-aware timestamps. Operation time currently comes from the execution entry point and is preserved in offline results. Clock skew across devices has no defined correction policy yet.
- Automation can clear select fields. `nullable-v1` preserves null. Legacy encoding converts boolean null to `false`, keeps numeric null, and converts text and date null to an empty string, preserving reopen behavior. Attachments remain unsupported action targets.

## Entry-point implementation and validation gaps

### MCP write path

API MCP table creation now uses shared `addTableField` version selection. A `datetime` field creates a readable v3 document. A real `callMcpTool` regression creates and reads the table.

The shared layer already provides `updateTableCells` and `applyTableOperations`. The latter validates record operations before returning the complete batch result and rejects formula assignments. The [shared formula tests](../packages/shared/src/table-formula.test.mjs) exercise this function without calling API MCP. Record tools in `mcp-tool-service.ts` now use the shared batch path through `applyMcpTableOperations`. Creation rules run after complete inputs are applied. Each record update shares one time. Real tool-call tests cover creation conditions, multiple inputs, rejected formula assignments, and failure without persistence.

`get_table_records` and create/update results now use `tableDisplayRecord` for calculated formulas while retaining raw persisted values. Formula assignments, dates, and options produce client-visible validation errors. Rule-action failures return `invalid_params`.

### Server queries and indexes

`ee_table_records.cells_json` retains raw values. The first version now rejects server formula filters and sorts and excludes formulas from shared-table full-text search. API integration tests cover this boundary. Server computation and materialization remain future alternatives.

Materializing formula values would require evaluating backfill, index rebuild, D1 read/write budget, and recovery behavior when a formula definition changes. This document does not select materialization.

### Configuration validation

The shared parser checks expression structure, field and variable references, and cycles. It rejects rule actions targeting formula fields. `TableCalculations` calls `checkCalculationTypes` when saving, checking branches and assignment types. The parser continues to read older configurations. Memo and shared-table write entries use `validateTableCalculationWrite` when creating tables or changing fields, formulas, or rules, checking types and page-field exclusion. Record writes with unchanged configuration and explicit history restoration do not force revalidation of older configurations.

### Desktop compatibility

Built and ran the Rust Sidecar on Windows. The temporary database in `scripts/test-desktop-sidecar.mjs` covered v4 search summaries, opening, saving, reopening and local backup restore. History pulls start at the acknowledged table revision and fall back to a fresh snapshot on revision conflict or deletion during pagination. The Windows Electron 44.10.2 development build used an isolated profile and local API. A v4 board change left the server unchanged offline. Reconnection saved the status and timestamp with one user and one rule event sharing an operation ID. After building the Sidecar and desktop backup worker, run `EDGE_EVER_TABLE_DESKTOP_TEST=1 bun run test:e2e tests/e2e/table-desktop.spec.ts`.

## Implementation and acceptance stages

| Stage | Work | Acceptance |
| --- | --- | --- |
| 0. Compatibility | Compare legacy single-view, named-view, and new-format samples across parsing, headers, row updates, and full saves. | Legacy tables do not upgrade automatically. Legacy clients cannot overwrite new configuration. |
| 1. Views | Add named views, board grouping, calendar layout, and an unscheduled entry point. | Dragging changes only the intended property. Records remain consistent across views. Deleting a view does not delete records. |
| 2. Date, time, and formulas | Separate calendar dates from timezone-aware timestamps. Use field IDs for formulas and support conditions, empty checks, arithmetic, date differences, and previews. | Renaming preserves references. Cycles and type errors are locatable. Calendar dates do not shift with timezone. Server query boundaries are explicit. |
| 3. Automation | Support create and field-change triggers, conditions, variables, and multiple assignments. | One operation uses one trigger time. User edits and automation writes save and undo together. MCP uses an atomic batch path. |
| 4. Sync and restore | Test offline queues, duplicate submission, two-device conflicts, backup import, and history restore. | Sync and restore do not rerun rules. Conflict scope is explicit. Restore matches the snapshot. |
| 5. Web and PC acceptance | Verify the browser, Electron, Rust Sidecar and supporting APIs. | Record read, write, restore and reconnect results. |

## Offline rework acceptance

The user configures the rules. The product does not fix status names or time fields. Formula fields calculate dynamically. Automation actions use before and after values and the trigger time to write ordinary fields.

| Operation | Expected result |
| --- | --- |
| 09:00 offline, move from not started to in progress | First-start and latest-start values are both 09:00. |
| 10:00 move to testing | Accumulated work is 60 minutes. An empty accumulator requires explicit null handling. |
| 10:30 move back to in progress | First start remains 09:00, latest start becomes 10:30, and rework count increases by one. |
| 11:00 move to completed | Completion time is 11:00, accumulated work is 90 minutes, and the formula projection from first start to completion is 120 minutes. |
| 12:00 reconnect and open on another device | Existing values remain unchanged and replay does not double-count. Clock skew behavior is recorded during cross-device acceptance. |

## Sync, conflicts, and performance boundaries

- Record writes currently use table-level revision and content-hash protection. Different records can still produce a table conflict. The first version must state the overwrite scope and must not imply row-level automatic merging.
- Web undo is primarily a single snapshot. Acceptance should promise only tested single-step operations.
- Existing record limits remain in force. Board and calendar rendering, full-table formula recalculation, and configuration saves require representative measurement. No new fixed performance threshold or silent truncation should be introduced without evidence.
- Sync, pagination, and backup must measure cumulative reads for the whole operation. Growth in `header_json`, version snapshots, and full-text projections requires representative testing.

## Basis and rollback

- [Document parsing](../packages/shared/src/table.ts) rebuilds known fields and views. The server keeps legacy write protection and version checks.
- The [offline queue](../apps/web/src/lib/sync-queue.ts) can merge drafts, so rules must run when the business operation occurs.
- [Incremental sync](../apps/web/src/lib/table-sync.ts) has header and row-order requirements. The first version does not assume automatic merging for different records.
- Main risks are legacy clients clearing configuration, MCP creating unreadable documents, inconsistent formula queries, duplicate work accumulation, and inconsistent rule execution when renaming row notes.
- If release is blocked, stop new-format writes first. Keep compatibility reads and original backups. Do not force downgrade upgraded documents. Rollback and restore must not rerun automation.

## Release prerequisites

- Recheck the complete non-E2E suite and real rule counts per client, recording environment timing and failures.
- Measure D1 reads, version payload growth, and representative large-table formula recalculation.
