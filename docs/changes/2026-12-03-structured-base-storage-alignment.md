> Superseded by [`2026-12-03-base-shared-storage.md`](../design/2026-12-03-base-shared-storage.md): bases no longer use the `edgeever-base-v1` envelope and are written straight into the shared record storage. This file is kept as the analysis from the second review round.

# Aligning the base envelope with #879 shared record storage

## Problem and goal

The second review asked to hold the new editable envelope until the maintainer decides how it
fits #879 (move tables to shared record storage), and to provide mixed-version upgrade and
rollback evidence on D1 and Docker SQLite.

This note answers two things:

1. The base envelope is not a second record format — it only wraps the existing single-table
   payload, so turning it into #879's "one business record per row" is a per-table mechanical
   mapping with no second migration.
2. What actually happens on a version skew: new server with an old client, a corrupt nested
   table, and a rollback to the old server, each with a reproducible assertion.

## Allowed changes and acceptance

No runtime behaviour is added here; only tests and this note:

- `apps/api/src/structured-base-storage-compatibility.test.mjs` (new): the same compatibility
  cases run against the **D1 adapter contract** (`D1DatabaseShim`, same shape as Cloudflare's
  `prepare/bind/all/first/run/batch`) and against **self-hosted SQLite**
  (`createSelfHostedStorageAdapter`, the Docker image path); one extra case drives the real Hono
  app through `fetchEdgeEverApp`.
- `packages/shared/src/table-base.test.mjs`: two new cases under "base storage stays compatible
  with shared record storage (#879)" assert that every table inside the envelope stores a payload
  byte-identical to a standalone table note, and that splitting into
  `(workspace_id, table_id, position)` rows and rebuilding is lossless.
- Acceptance commands are listed under Verification.

### What the envelope actually stores

`TableBaseDocument` holds three things: `schemaVersion`, `tables[]` (`id` / `name` / `content`),
and `activeTableId`. `content` is exactly the `<!-- edgeever-table-v1:<base64url> -->` block a
single-table note already carries — not re-encoded, and with the field and record shapes
untouched.

```
single-table note = <!-- edgeever-table-v1:… -->
base envelope     = <!-- edgeever-base-v1:<base64url({ tables: [{ content: "<!-- edgeever-table-v1:… -->" }] })> -->
```

### Mapping to #879

| Envelope field | #879 target | Note |
| --- | --- | --- |
| `tables[].id` | `table_id` | Stable ID, reused as-is by the migration |
| `tables[].name` | table metadata | Presentation only |
| `tables[].content` | field metadata + one row per record | Parse, then write `(workspace_id, table_id, record_id)` rows with `cells` as JSON |
| `records[].id` | record primary key | Already in the payload, never regenerated |
| `view` / named views | view metadata | Matches the named views merged in #805 |
| `activeTableId` | UI state | Not storage semantics; can stay unmigrated |

The split is per table: `parseTableBaseDocument` → `parseTableDocument(content)` for each table →
each table produces its own rows. Nothing crosses tables or depends on the envelope, so the #879
migrator can treat a base as "N tables" exactly like N single-table notes.

### Behaviour on a version skew

| Scenario | Result |
| --- | --- |
| New server + old client (writes the Markdown fallback back) | `table_base_update_required` (409); body and attachments untouched |
| New server + envelope with a corrupt nested table | `invalid_table_base` (400); body and attachments untouched |
| Corrupt nested table already in storage (written before the guard) | Still repairable by a valid save — no 500, no attachment release |
| Rollback to the old server + old client save | The envelope marker is lost (the old server has no guard; code cannot prevent this). **Attachments are not deleted**: the old server only understands single-table markers, sees no table, and releases nothing. When a snapshot exists, `restore_memo_revision` restores the note byte for byte |

The last row is the residual risk this PR cannot remove; it needs an operational rule (export
base notes before a rollback) plus snapshot recovery as the safety net. Snapshots are taken when
content changed and at least 5 minutes passed since the previous one, so they cannot be assumed
to exist at any given moment.

## Unchanged

- Single-table notes (`edgeever-table-v1`) keep their read/write path, body format and
  `TableEditorPane` behaviour.
- `schemaVersion` stays 4, and the envelope shape is frozen until #879 is decided.
- Attachment reference and release semantics match single tables: only resources confirmed
  removed by a successful save are released.

## Verification

```
bun test apps/api/src/structured-base-storage-compatibility.test.mjs   # 9 pass / 53 expect
bun test packages/shared/src/table-base.test.mjs                      # 10 pass / 90 expect
bun test apps/api/src/database-write-optimizations.test.mjs           # 21 pass / 144 expect
bun run typecheck && bun run typecheck:mobile && bun run lint && bun run build:web
```

Reverse check: turning `if (unreadableTable)` in `memo-service.ts` into
`if (false && unreadableTable)` fails one case on each backend (4 pass / 2 fail); restoring it
returns to green.

Not covered: an upgrade/rollback rehearsal against a real Cloudflare D1 instance and a real
older Docker image. This machine can only reach the adapter contract and the SQLite engine;
#879's acceptance list requires "real old image + same test volume, upgrade, interrupted resume,
rollback" to run in the release process.


## Follow-up fix: a reload inside the autosave window dropped a table

Adding a second table and reloading the page right away lost it; the queue then pushed both
tables to the server, leaving the UI with one table and the server with two.

The cause was the `EDITOR_LOCAL_SAVE_DELAY_MS` debounce in `BaseEditorPane`: a table added,
removed or renamed lived only in React state while the IndexedDB mirror still held the old
envelope, so a reload restored the old table set.

Fix (`apps/web/src/components/base/BaseEditorPane.tsx`):

- `saveStructureNow()` persists table add, delete and both rename paths (the inline name field and
the phone rename dialog) immediately, skipping the delay.
- `save()` is now serialized: a structural edit that lands mid-save sets `pendingSaveRef` and
  runs once more in `finally`, so two saves never race the same `expectedRevision`.
- Other edits (cells, fields, views) keep the debounce: reloading or closing the tab is covered by a
  `beforeunload` confirmation, but switching to another note inside the app never fires that prompt,
  so an edit made in the last 1.2 seconds can still be lost (same as the markdown editor today; this
  PR does not change that).

Regression: `tests/e2e/structured-table-base.spec.ts` adds `keeps a table added right before a
reload` — it polls the IndexedDB mirror after the click and reloads without waiting for the
saved indicator, then asserts two tables locally and on the server.

Residual risk: field and cell edits still wait for the 1200ms debounce; closing the tab inside
that window relies on the browser confirmation prompt.
