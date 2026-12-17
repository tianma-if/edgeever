# EdgeEver Table Formula and Automation Engine

Status: future architecture design, not fully implemented. Reviewed on 2026-12-15 against merged commit `7a017e46a`. This document describes target architecture and open decisions. See the [first-version plan](table-views-automation-plan.md) for current implementation and validation status.

## 1. Goals and constraints

EdgeEver has extended its existing table model with multiple views, basic formulas, and record-level rules. The next stage should provide composable formulas and automation for status logs, time in state, rework counts, and completion times.

- Reuse table documents, records, field IDs, shared code, and synchronization. Do not create a separate project-task model.
- Apply the same field and rule semantics to tables, boards, calendars, public forms, and MCP.
- Use formula fields for dynamic calculation, automation for triggers and writes, and attribute history for real changes.
- Share one expression model between visual and formula editors.
- Prevent offline replay, undo, restore, and multi-device conflicts from rerunning automation or silently overwriting history.

## 2. Boundary between the first version and future design

The first version includes multiple views, basic formulas, conditions and record rules. The worktree adds dual-mode editing and v4 support for property history, history calculations, explicit cascades and custom functions. The server advertises v4 after migration 0122.

The design remains applicable after merging upstream. API MCP now uses shared atomic record operations. Memo and shared-table write boundaries validate new or changed calculation configuration. Existing expressions have a function catalog, an Acorn whitelist parser, and visual/text switching. The first-version plan records worktree status and validation gaps.

Linked row-note renaming now uses the same rules in both storage modes, with tests for rollback together with the title. Page fields and formulas are mutually exclusive. Remaining P1 invocation paths and cross-client combinations still need validation.

Before expanding the feature set, the following contracts must be fixed.

- Whether formula fields can participate in server-side filtering, sorting, and full-text search.
- Which snapshot conditions and actions read when multiple rules match.
- The semantics of nulls, field clearing, and timezone-aware timestamps.
- How sync, restore, conflict resolution, and undo avoid rerunning rules.
- The read and storage budget after SharedTableStore version snapshots grow.

## 3. Design choices

| Decision | Current recommendation | Constraint |
| --- | --- | --- |
| Formula configuration | Visual and text editing share one model | Preserve complex expressions as formula blocks. |
| Attribute history | Define event semantics before choosing storage | Do not lock storage before payload and sync budgets are measured. |
| History retention | Retain by default and require explicit cleanup | Cleanup is a synchronized change with visible impact. |
| Custom function scope | Create in a table and publish to a workspace explicitly | Publishing needs stable versions, references, and upgrade impact. |
| Formula syntax | Multiple editing forms share evaluation rules | Editors must not interpret the same expression differently. |
| Automation cascade | Disabled by default and explicitly enabled | Record the source and detect cycles. |
| User-defined logic | Pure functions plus separate actions | Keep side effects in actions for preview and rollback. |

## 4. Target architecture

```text
Visual editor ───┐
Formula editor ──┴── Shared expression model
                           │
                  Parse, type-check, evaluate
                  ├── Formula fields
                  ├── Automation rules and actions
                  ├── Custom pure functions
                  └── Attribute history reads
                           │
                  Current values and event results
                           │
                    EdgeEver persistence and sync
```

| Layer | Responsibility |
| --- | --- |
| Expression model | Reference fields by stable ID and support serialization, validation, and round trips between editors. |
| Function catalog and type system | Provide signatures, parameter and return types, descriptions, and completion metadata. |
| Evaluator | Compute from current values, history, and trigger context with locatable errors. Never silently replace errors with null. |
| Automation executor | Process triggers, conditions, ordered actions, and variables with one shared operation time and atomic commit. |
| Attribute history | Create events only for real changes and persist them under an explicit synchronization protocol. |
| Editor | Provide type hints, function documentation, error locations, and record previews. |
| Sync and restore | Apply data results without rerunning rules. Merge history and current-value conflicts separately. |

## 5. Calculation and automation semantics

### 5.1 Formulas

Formulas reference fields by ID. Renaming a field does not change the reference. A formula field is a read-time projection. Materialization requires a separate decision.

Numeric operations require numeric operands in the current implementation. Null does not silently become zero. An explicit null function can be added later, but its semantics must be defined first.

Calendar dates and timezone-aware timestamps are different types. Calendar-date calculations must not shift with the client timezone. Timestamp calculations use timezone-aware values. The clock-skew policy for offline devices must be defined before cross-device duration claims are made.

### 5.2 Rule execution

Rules have triggers, conditions, and ordered actions. A rule runs once at the business-operation entry point. Sync replay, conflict handling, import, backup restore, and undo restore apply results without rerunning rules.

The target contract is as follows.

- Trigger matching uses the original user change. Action writes do not implicitly trigger another rule.
- Matching rules run in configuration order.
- A later rule reads one current result snapshot for both its condition and actions. This prevents conditions from seeing the original value while actions see a modified value.
- The target shares one trigger time and execution context per business operation. Current shared functions obtain time per record creation or update. Separate operations in a batch use separate times, while API MCP now runs per record operation. Define the batch time boundary when unifying entries.
- Calculation, type-checking, or action-validation failure rolls back the complete operation.
- Explicit cascades record source rules and execution associations. Cycles are observable and report a failure reason.

By default triggers inspect the original edit while conditions and actions read the current result. Explicit cascades run in a queue. Re-entering a rule on one path or exceeding 1,024 steps aborts the operation.

### 5.3 Field writes

Formula fields are read-only. Ordinary writes validate field types, date formats, select options, and attachment structure. Nulls now follow document `nullable-v1` or legacy field encoding. Select fields can be cleared. Attachments remain unsupported action targets.

## 6. Data and history model

### 6.1 Configuration location

Tables retain function versions and parameters. Calls carry pinned definitions. Migration 0120 creates the workspace catalog. Publishing leaves existing calls intact. Switch explicitly with the visual selector or a text call such as `FN_Double_V2(FIELD("quantity"))`.

### 6.2 Formula columns, automation and activity (Web implementation)

The Web implementation draws on Notion [database automations](https://www.notion.com/help/database-automations) and [version history](https://www.notion.com/help/duplicate-delete-and-restore-content). Exact event statistics remain an EdgeEver extension. Snapshots support inspection and restore.

| Goal | Entry point | Behavior |
| --- | --- | --- |
| Calculate live values | Add field → Formula or column menu → Edit formula | Pick fields by name, retain stable IDs and display read-only results. Any unbound column (including attachments, excluding row-note title columns which stay visible but disabled) can convert to a formula with automatic result-type inference after confirming cleared values; converting a formula back to a regular column resets cells to empty while earlier values stay in version history. |
| Stamp completion | Toolbar → Automations → New | When Status changes to Done, set Completed at to Trigger time. Select an existing option and allow inline datetime field creation. |
| Inspect changes | Open record → Activity | Show the current record, newest first, with source, time, property and old/new values. Filter by property without creating a row note. |
| Restore content | Note menu → Version history | Keep snapshot restore. Restore and sync do not trigger rules. |

**Completion example**　Finishing at 09:00 writes 09:00. Reopening at 10:00 preserves 09:00. Finishing again at 11:00 writes 11:00. Renaming or selecting Done again leaves the value intact. Add a Completed at is empty condition for first completion only. Use edit time offline.

**Interface**　Remove Property history from the TableEditorPane toolbar. Move formulas from TableCalculations into column menus. Show two lines by default, “When Status changes to Done” and “Set Completed at to Trigger time”. Keep advanced editing for complex conditions. Reuse TableHistoryDialog as record activity without switches or record selection. Move cleanup to More and list affected history formulas before confirmation.

**Compatibility**　Automatically capture actual changes to writable properties, grouping user edits and automation by operation ID. Formulas read data without activating tracking. Preserve v4 events, gaps and cleanup markers without inventing past changes. Verify write volume, attachment privacy, offline replay and ZIP restore before rollout. Negotiate version support and leave old tables unchanged on open. Roll back by stopping new-policy writes while preserving data and reads.

### 6.3 Event contract

An event contains at least a unique event ID, field ID, old value, new value, event time, change source, and an operation association when available. Event IDs support multi-device deduplication. Event time is the time of the change rather than sync arrival time. Sources distinguish user edits, automation, import, and external API operations.

Enum events should retain enough option information to remain understandable after an option is renamed or removed. Record actor information only when the identity context is reliable. Offline or anonymous changes do not always have an actor.

### 6.4 Append-only shared storage

Shared snapshots keep a history reference. Embedding all accumulated events in every record snapshot would cause quadratic payload growth.

This risk must be measured with Markdown payloads, Base64 expansion, `memo_revisions`, D1 row limits, backups, and offline-sync reads. Candidate designs include embedded events and append-only events in SharedTableStore. The final choice requires synchronization cursors, deletion markers, and restore semantics.

### 6.5 Local candidate measurements and next steps

Run `bun scripts/benchmark-table-engine.mjs docs/changes/evidence/2026-12-15-table-engine/measurements.json` to reproduce the [measurements](changes/evidence/2026-12-15-table-engine/measurements.json). At 10, 100, and 1000 events, repeated embedded snapshots use approximately 9 KB, 829 KB, and 82.9 MB. Independent append-only events use approximately 1.6 KB, 16.3 KB, and 164.8 KB. This SQLite candidate measures payload size, not product D1 reads or writes.

Migration 0119 commits events and cleanup markers with record changes. TablePropertyHistoryStore walks two indexes by revision and event ID in pages of 50. Miniflare D1 read 124 / 1,246 rows for 100 / 1,000 events in one revision followed by 20% cleanup in the next. An upgraded 0118 SQLite fixture covered atomic edits, cleanup and cross-database ZIP restore. An actual older client upgrade remains unverified.

The script also measures simple formula projections and document size at 250, 1000, and 2000 records. Timings apply only to this machine and formula. They do not establish complex-formula, browser-rendering, or cross-device performance.

## 7. Server queries and formula projections

When formula fields have no materialized storage value, local Web views and server SQL queries can produce different results. One of the following designs must be selected with evidence.

- The first version rejects formula fields in server-side filters, sorts, and indexes with a clear error.
- The server implements the same queryable computed projection as Web and documents the cost and budget.
- Writes materialize formula results and formula-definition changes trigger backfill and index rebuilds.

Until a design is selected, the server must not use an empty raw cell as a substitute for a computed result. Full-text projections must also define whether formula values are included and how definition changes refresh the projection.

## 8. Sync, conflicts, undo, and restore

- Merge history events by event ID. Keep current-value conflict handling separate. History merge does not resolve the current value conflict.
- Current table writes use table-level revision and content-hash protection. Concurrent changes to different records can still conflict at table scope. Safe disjoint-row merging requires a separate design.
- Cleanup is a synchronized change. The system must retain enough information to stop an old offline copy from re-uploading deleted events. Reclamation depends on devices, sync cursors, and backups. It must not use an unsupported fixed retention period.
- Both storage modes check history on ordinary whole-table saves. Even at the latest memo revision, missing events or deletion markers, rewritten events and reintroduced cleared events return HTTP 409. Cleanup must carry the corresponding event IDs.
- Undo and restore apply data results without rerunning rules. Current Web behavior is mainly single-snapshot undo, so the first version must not promise a complete undo stack or Redo.
- Offline events keep local event time and use one display-time policy. The product must decide whether clock skew is accepted, surfaced, or corrected.

## 9. Compatibility and migration

- Tables without new features keep their existing read and write behavior.
- New configuration uses explicit versions or compatible parsing. Legacy clients cannot overwrite configuration they cannot represent.
- Do not fabricate history for old records. Record real changes only after the new policy takes effect.
- Define history references for field deletion, option renaming, copying, import and export, and backup restore.
- Rollback stops new-format writes while preserving reads and backups. It does not force a downgrade or silently delete data.
- Record Web and PC Electron read/write coverage by version. Verify the Sidecar, MCP and public forms separately. Android and iOS are deferred.

## 10. Phased implementation and acceptance

| Phase | Content | Acceptance focus |
| --- | --- | --- |
| P1 Shared engine | Unify expressions, types, invocation paths, function metadata, and editor contracts. Wire in shared batch functions and include row-note title writes. | Consistent behavior and visible type errors, atomic API MCP record operations, matching rename-rule behavior across storage modes, and explicit page-field and formula compatibility. |
| P2 Query boundary | Define formula semantics for server filtering, sorting, indexes, and full-text search. | No frontend/server result divergence, with observable cost and failure behavior. |
| P3 Attribute history | Field tracking, event contract, transactions, undo, and multi-device merge. | Storage design passes payload and read-budget measurements. Offline events are deduplicated. |
| P4 History calculations | List, date, adjacent-event, and aggregate functions. | User formulas can implement logs, durations, rework counts, and status paths. |
| P5 Dual-mode editor | Visual configuration, formula editing, completion, and previews. | Lossless round trips and locatable errors for complex formula blocks. |
| P6 Custom functions and cascades | Workspace publishing, version references, cascades, and observable cycles. | Upgrade impact is explicit and existing formulas do not change meaning silently. |
| P7 Cross-client acceptance | Web, Electron, desktop Sidecar, MCP, public forms and offline reconnect. | The version matrix covers read, write, restore, conflict, and rule execution count. |

## 11. Risks and open questions

| Risk | Direction |
| --- | --- |
| Record and sync payload growth | Measure embedded and append-only event designs before choosing storage. |
| Old offline copies reviving cleaned history | Design deletion markers and reclamation around cursors, devices, and backups. |
| Dates, timezones, and daylight saving time | Separate calendar dates from time points and define clock-skew behavior. |
| Function updates affecting tables | Use stable version references, list callers, and require user-confirmed upgrades. |
| Expensive formula evaluation | Use representative measurements to choose visible limits. Do not silently truncate. |
| Source and actor privacy | Define public-form and API sources and record only reliable identity data. |
| Workspace functions | Migration 0120 adds append-only `ee_table_functions` keyed by workspace, name and version. Interactive sessions publish and load via `/api/v1/table-functions`. ZIP restores embedded versions and references. The standalone catalog is outside note restore. |

## 12. Status-log example

Under the new policy, enter `STATUS_PATH("status")` or `ENTER_COUNT("status", "Rework")` in text mode. Use stable field IDs.

A formula field can read the history, sort it by time, and format the time, old status, and new status as lines of text. The same history can calculate rework count, accumulated work, testing time, or the latest completion time.

When a dynamic result must be persisted, automation can write it into an ordinary field. History facts, formula projections, and persisted fields should remain distinct.
