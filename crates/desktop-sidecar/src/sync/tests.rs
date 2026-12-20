use rusqlite::Connection;
use serde_json::{json, Value};

use crate::meta_value;

use super::{apply_sync_changes, prepare_sync_bootstrap, sync_outbox_ack};

#[test]
fn acknowledged_deletes_clear_only_older_conflicted_memo_edits() {
    for (kind, entity_id, payload) in [
        ("memo.delete", "memo-a", json!({ "memoId": "memo-a" })),
        (
            "memo.deleteBatch",
            "batch",
            json!({ "memoIds": ["memo-a"] }),
        ),
        ("memo.emptyTrash", "trash", json!({ "memoIds": ["memo-a"] })),
    ] {
        let database = Connection::open_in_memory().unwrap();
        database
            .execute_batch(
                "CREATE TABLE _edgeever_sidecar_outbox (
                id INTEGER PRIMARY KEY, kind TEXT NOT NULL, entity_id TEXT NOT NULL,
                payload_json TEXT NOT NULL, status TEXT NOT NULL, version INTEGER NOT NULL
            );
            INSERT INTO _edgeever_sidecar_outbox VALUES
                (1, 'memo.update', 'memo-a', '{}', 'conflict', 1),
                (2, 'memo.update', 'memo-b', '{}', 'conflict', 1);",
            )
            .unwrap();
        database
            .execute(
                "INSERT INTO _edgeever_sidecar_outbox VALUES (3, ?1, ?2, ?3, 'pending', 1)",
                rusqlite::params![kind, entity_id, payload.to_string()],
            )
            .unwrap();
        database
            .execute(
                "INSERT INTO _edgeever_sidecar_outbox VALUES (4, 'memo.update', 'memo-a', '{}', 'conflict', 1)",
                [],
            )
            .unwrap();

        let stale = sync_outbox_ack(&database, &json!({ "id": 3, "version": 0 })).unwrap();
        assert_eq!(stale["superseded"], true);
        let count: i64 = database
            .query_row(
                "SELECT COUNT(*) FROM _edgeever_sidecar_outbox WHERE status = 'conflict'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 3, "stale acknowledgement must preserve drafts");

        sync_outbox_ack(&database, &json!({ "id": 3, "version": 1 })).unwrap();
        let remaining: Vec<i64> = database
            .prepare("SELECT id FROM _edgeever_sidecar_outbox ORDER BY id")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert_eq!(
            remaining,
            vec![2, 4],
            "{kind} must clear only the deleted memo's older conflict"
        );
    }
}

#[test]
fn mirror_reset_removes_stale_cache_and_preserves_outbox_drafts() {
    let database = Connection::open_in_memory().unwrap();
    database
        .execute_batch(
            "PRAGMA foreign_keys = ON;
             CREATE TABLE _edgeever_sidecar_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
             CREATE TABLE _edgeever_sidecar_outbox (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, entity_id TEXT NOT NULL, payload_json TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending');
             CREATE TABLE notebooks (id TEXT PRIMARY KEY, parent_id TEXT REFERENCES notebooks(id) ON DELETE RESTRICT, name TEXT NOT NULL);
             CREATE TABLE memos (id TEXT PRIMARY KEY, notebook_id TEXT NOT NULL REFERENCES notebooks(id) ON DELETE RESTRICT, title TEXT);
             CREATE TABLE memo_contents (memo_id TEXT PRIMARY KEY REFERENCES memos(id) ON DELETE CASCADE, content_markdown TEXT NOT NULL);
             CREATE TABLE resources (id TEXT PRIMARY KEY, memo_id TEXT NOT NULL REFERENCES memos(id) ON DELETE RESTRICT);
             INSERT INTO _edgeever_sidecar_meta VALUES ('sync.cursor', '42', 'now'), ('sync.identity', 'workspace-a', 'now');
             INSERT INTO notebooks VALUES ('stale-notebook', NULL, 'Stale'), ('draft-parent', NULL, 'Draft parent'), ('draft-notebook', 'draft-parent', 'Draft');
             INSERT INTO memos VALUES ('stale-memo', 'stale-notebook', 'Stale cache'), ('draft-memo', 'draft-notebook', 'Unsynced draft');
             INSERT INTO memo_contents VALUES ('stale-memo', 'stale'), ('draft-memo', 'local changes');
             INSERT INTO resources VALUES ('stale-resource', 'stale-memo'), ('draft-resource', 'draft-memo');
             INSERT INTO _edgeever_sidecar_outbox (id, kind, entity_id, payload_json) VALUES (1, 'memo.update', 'draft-memo', '{\"memoId\":\"draft-memo\"}');",
        )
        .unwrap();

    let result = prepare_sync_bootstrap(&database, &json!({ "reset": true })).unwrap();
    assert_eq!(
        result.get("rebuiltMirror").and_then(Value::as_bool),
        Some(true)
    );
    assert_eq!(
        database
            .query_row(
                "SELECT COUNT(*) FROM memos WHERE id = 'stale-memo'",
                [],
                |row| row.get::<_, i64>(0)
            )
            .unwrap(),
        0
    );
    assert_eq!(
        database
            .query_row(
                "SELECT content_markdown FROM memo_contents WHERE memo_id = 'draft-memo'",
                [],
                |row| row.get::<_, String>(0)
            )
            .unwrap(),
        "local changes"
    );
    assert_eq!(
        database
            .query_row(
                "SELECT COUNT(*) FROM notebooks WHERE id IN ('draft-parent', 'draft-notebook')",
                [],
                |row| row.get::<_, i64>(0)
            )
            .unwrap(),
        2
    );
    assert_eq!(
        database
            .query_row(
                "SELECT COUNT(*) FROM resources WHERE id = 'draft-resource'",
                [],
                |row| row.get::<_, i64>(0)
            )
            .unwrap(),
        1
    );
    assert!(meta_value(&database, "sync.cursor").is_none());

    apply_sync_changes(
        &database,
        &json!({ "changes": [{
            "entityType": "memo",
            "operation": "upsert",
            "entityId": "draft-memo",
            "memo": { "title": "Cloud snapshot must not overwrite this" }
        }] }),
    )
    .unwrap();
    assert_eq!(
        database
            .query_row(
                "SELECT title FROM memos WHERE id = 'draft-memo'",
                [],
                |row| row.get::<_, String>(0)
            )
            .unwrap(),
        "Unsynced draft"
    );
}

#[test]
fn remote_memo_references_tolerate_bootstrap_order_and_deleted_notebooks() {
    let database = Connection::open_in_memory().unwrap();
    database
        .execute_batch(
            "PRAGMA foreign_keys = ON;
             CREATE TABLE _edgeever_sidecar_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL);
             CREATE TABLE _edgeever_sidecar_outbox (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, entity_id TEXT NOT NULL);
             CREATE TABLE notebooks (
               id TEXT PRIMARY KEY,
               slug TEXT,
               is_deleted INTEGER NOT NULL DEFAULT 0
             );
             CREATE TABLE memos (
               id TEXT PRIMARY KEY,
               notebook_id TEXT NOT NULL REFERENCES notebooks(id),
               title TEXT,
               excerpt TEXT NOT NULL,
               tags_json TEXT NOT NULL,
               is_pinned INTEGER NOT NULL,
               is_archived INTEGER NOT NULL,
               is_deleted INTEGER NOT NULL,
               source_memo_ids TEXT NOT NULL,
               merge_source_count INTEGER NOT NULL,
               merged_into_memo_id TEXT REFERENCES memos(id),
               row_table_id TEXT, row_record_id TEXT,
               created_at TEXT NOT NULL,
               updated_at TEXT NOT NULL,
               deleted_at TEXT
             );
             CREATE TABLE memo_contents (
               memo_id TEXT PRIMARY KEY REFERENCES memos(id) ON DELETE CASCADE,
               content_json TEXT NOT NULL,
               content_markdown TEXT NOT NULL,
               content_text TEXT NOT NULL,
               content_hash TEXT NOT NULL,
               revision INTEGER NOT NULL,
               shared_table_revision INTEGER,
               updated_at TEXT NOT NULL DEFAULT 'now'
             );
             INSERT INTO notebooks (id, slug) VALUES ('notebook-1', 'notes'), ('nb_inbox', 'inbox');",
        )
        .unwrap();

    let memo = |id: &str, merged_into: Option<&str>, source_ids: Vec<&str>, notebook_id: &str| {
        json!({
            "id": id,
            "notebookId": notebook_id,
            "title": id,
            "excerpt": "",
            "tags": [],
            "isPinned": false,
            "isArchived": false,
            "isDeleted": merged_into.is_some(),
            "sourceMemoIds": source_ids,
            "mergeSourceCount": 0,
            "mergedIntoMemoId": merged_into,
            "createdAt": "2026-09-06T00:00:00.000Z",
            "updatedAt": "2026-09-06T00:00:00.000Z",
            "deletedAt": merged_into.map(|_| "2026-09-06T00:00:00.000Z"),
            "contentJson": { "type": "doc", "content": [] },
            "contentMarkdown": "",
            "contentText": "",
            "contentHash": id,
            "revision": 0
        })
    };
    let apply_memo = |value: Value| {
        let id = value.get("id").and_then(Value::as_str).unwrap().to_owned();
        apply_sync_changes(
            &database,
            &json!({ "changes": [{
                "entityType": "memo",
                "operation": "upsert",
                "entityId": id,
                "memo": value
            }] }),
        )
        .unwrap();
    };

    apply_memo(memo("source-before", Some("merged"), vec![], "notebook-1"));
    assert_eq!(
        database
            .query_row(
                "SELECT merged_into_memo_id FROM memos WHERE id = 'source-before'",
                [],
                |row| row.get::<_, Option<String>>(0),
            )
            .unwrap(),
        None
    );

    apply_memo(memo(
        "merged",
        None,
        vec!["source-before", "source-after"],
        "notebook-1",
    ));
    apply_memo(memo("source-after", Some("merged"), vec![], "notebook-1"));

    for source_id in ["source-before", "source-after"] {
        assert_eq!(
            database
                .query_row(
                    "SELECT merged_into_memo_id FROM memos WHERE id = ?1",
                    [source_id],
                    |row| row.get::<_, Option<String>>(0),
                )
                .unwrap()
                .as_deref(),
            Some("merged")
        );
    }

    apply_memo(memo("trashed", None, vec![], "deleted-notebook"));
    assert_eq!(
        database
            .query_row(
                "SELECT notebook_id FROM memos WHERE id = 'trashed'",
                [],
                |row| row.get::<_, String>(0),
            )
            .unwrap(),
        "nb_inbox"
    );
}

#[test]
fn sync_apply_recreates_inbox_and_orders_notebooks_before_memos() {
    let database = Connection::open_in_memory().unwrap();
    database
        .execute_batch(
            "PRAGMA foreign_keys = ON;
             CREATE TABLE _edgeever_sidecar_outbox (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, entity_id TEXT NOT NULL);
             CREATE TABLE notebooks (
               id TEXT PRIMARY KEY,
               parent_id TEXT REFERENCES notebooks(id),
               name TEXT NOT NULL,
               slug TEXT,
               icon TEXT,
               color TEXT,
               color_target TEXT NOT NULL DEFAULT 'icon', is_bold INTEGER NOT NULL DEFAULT 0, icon_inverted INTEGER NOT NULL DEFAULT 0, row_inverted INTEGER NOT NULL DEFAULT 0, text_color TEXT,
               sort_order INTEGER NOT NULL DEFAULT 0,
               is_deleted INTEGER NOT NULL DEFAULT 0,
               created_at TEXT NOT NULL DEFAULT 'now',
               updated_at TEXT NOT NULL DEFAULT 'now',
               deleted_at TEXT
             );
             CREATE TABLE memos (
               id TEXT PRIMARY KEY,
               notebook_id TEXT NOT NULL REFERENCES notebooks(id),
               title TEXT,
               excerpt TEXT NOT NULL,
               tags_json TEXT NOT NULL,
               is_pinned INTEGER NOT NULL,
               is_archived INTEGER NOT NULL,
               is_deleted INTEGER NOT NULL,
               source_memo_ids TEXT NOT NULL,
               merge_source_count INTEGER NOT NULL,
               merged_into_memo_id TEXT REFERENCES memos(id),
               row_table_id TEXT, row_record_id TEXT,
               created_at TEXT NOT NULL,
               updated_at TEXT NOT NULL,
               deleted_at TEXT
             );
             CREATE TABLE memo_contents (
               memo_id TEXT PRIMARY KEY REFERENCES memos(id) ON DELETE CASCADE,
               content_json TEXT NOT NULL,
               content_markdown TEXT NOT NULL,
               content_text TEXT NOT NULL,
               content_hash TEXT NOT NULL,
               revision INTEGER NOT NULL,
               shared_table_revision INTEGER,
               updated_at TEXT NOT NULL DEFAULT 'now'
             );",
        )
        .unwrap();

    let memo = |id: &str, notebook_id: &str| {
        json!({
            "id": id,
            "notebookId": notebook_id,
            "title": id,
            "excerpt": "",
            "tags": [],
            "isPinned": false,
            "isArchived": false,
            "isDeleted": true,
            "sourceMemoIds": [],
            "mergeSourceCount": 0,
            "mergedIntoMemoId": null,
            "createdAt": "2026-09-10T00:00:00.000Z",
            "updatedAt": "2026-09-10T00:00:00.000Z",
            "deletedAt": "2026-09-10T00:00:00.000Z",
            "contentJson": { "type": "doc", "content": [] },
            "contentMarkdown": "",
            "contentText": "",
            "contentHash": id,
            "revision": 0
        })
    };

    apply_sync_changes(
        &database,
        &json!({ "changes": [{
            "entityType": "memo",
            "operation": "upsert",
            "entityId": "orphan-memo",
            "memo": memo("orphan-memo", "missing-notebook")
        }] }),
    )
    .unwrap();
    assert_eq!(
        database
            .query_row(
                "SELECT notebook_id FROM memos WHERE id = 'orphan-memo'",
                [],
                |row| row.get::<_, String>(0),
            )
            .unwrap(),
        "nb_inbox"
    );

    apply_sync_changes(
        &database,
        &json!({ "changes": [
            {
                "entityType": "memo",
                "operation": "upsert",
                "entityId": "page-memo",
                "memo": memo("page-memo", "still-missing")
            },
            {
                "entityType": "notebook",
                "operation": "upsert",
                "entityId": "child",
                "notebook": {
                    "name": "Child",
                    "slug": "child",
                    "parentId": "parent",
                    "createdAt": "2026-09-10T00:00:00.000Z",
                    "updatedAt": "2026-09-10T00:00:00.000Z"
                }
            },
            {
                "entityType": "notebook",
                "operation": "upsert",
                "entityId": "ws_1_inbox",
                "notebook": {
                    "name": "收集箱",
                    "slug": "shou-ji-xiang",
                    "parentId": null,
                    "createdAt": "2026-09-10T00:00:00.000Z",
                    "updatedAt": "2026-09-10T00:00:00.000Z"
                }
            },
            {
                "entityType": "notebook",
                "operation": "upsert",
                "entityId": "parent",
                "notebook": {
                    "name": "Parent",
                    "slug": "parent",
                    "parentId": null,
                    "createdAt": "2026-09-10T00:00:00.000Z",
                    "updatedAt": "2026-09-10T00:00:00.000Z"
                }
            }
        ] }),
    )
    .unwrap();

    assert_eq!(
        database
            .query_row(
                "SELECT slug FROM notebooks WHERE id = 'ws_1_inbox'",
                [],
                |row| row.get::<_, String>(0),
            )
            .unwrap(),
        "inbox"
    );
    assert_eq!(
        database
            .query_row(
                "SELECT parent_id FROM notebooks WHERE id = 'child'",
                [],
                |row| row.get::<_, Option<String>>(0),
            )
            .unwrap()
            .as_deref(),
        Some("parent")
    );
    assert_eq!(
        database
            .query_row(
                "SELECT notebook_id FROM memos WHERE id = 'page-memo'",
                [],
                |row| row.get::<_, String>(0),
            )
            .unwrap(),
        "nb_inbox"
    );
}

#[test]
fn sync_apply_falls_back_to_renamed_workspace_inbox() {
    let database = Connection::open_in_memory().unwrap();
    database
        .execute_batch(
            "PRAGMA foreign_keys = ON;
             CREATE TABLE _edgeever_sidecar_outbox (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, entity_id TEXT NOT NULL);
             CREATE TABLE notebooks (
               id TEXT PRIMARY KEY,
               parent_id TEXT REFERENCES notebooks(id),
               name TEXT NOT NULL,
               slug TEXT,
               icon TEXT,
               color TEXT,
               color_target TEXT NOT NULL DEFAULT 'icon', is_bold INTEGER NOT NULL DEFAULT 0, icon_inverted INTEGER NOT NULL DEFAULT 0, row_inverted INTEGER NOT NULL DEFAULT 0, text_color TEXT,
               sort_order INTEGER NOT NULL DEFAULT 0,
               is_deleted INTEGER NOT NULL DEFAULT 0,
               created_at TEXT NOT NULL DEFAULT 'now',
               updated_at TEXT NOT NULL DEFAULT 'now',
               deleted_at TEXT
             );
             CREATE TABLE memos (
               id TEXT PRIMARY KEY,
               notebook_id TEXT NOT NULL REFERENCES notebooks(id),
               title TEXT,
               excerpt TEXT NOT NULL,
               tags_json TEXT NOT NULL,
               is_pinned INTEGER NOT NULL,
               is_archived INTEGER NOT NULL,
               is_deleted INTEGER NOT NULL,
               source_memo_ids TEXT NOT NULL,
               merge_source_count INTEGER NOT NULL,
               merged_into_memo_id TEXT REFERENCES memos(id),
               row_table_id TEXT, row_record_id TEXT,
               created_at TEXT NOT NULL,
               updated_at TEXT NOT NULL,
               deleted_at TEXT
             );
             CREATE TABLE memo_contents (
               memo_id TEXT PRIMARY KEY REFERENCES memos(id) ON DELETE CASCADE,
               content_json TEXT NOT NULL,
               content_markdown TEXT NOT NULL,
               content_text TEXT NOT NULL,
               content_hash TEXT NOT NULL,
               revision INTEGER NOT NULL,
               shared_table_revision INTEGER,
               updated_at TEXT NOT NULL DEFAULT 'now'
             );",
        )
        .unwrap();

    apply_sync_changes(
        &database,
        &json!({ "changes": [
            {
                "entityType": "memo",
                "operation": "upsert",
                "entityId": "trashed",
                "memo": {
                    "id": "trashed",
                    "notebookId": "deleted-notebook",
                    "title": "trashed",
                    "excerpt": "",
                    "tags": [],
                    "isPinned": false,
                    "isArchived": false,
                    "isDeleted": true,
                    "sourceMemoIds": [],
                    "mergeSourceCount": 0,
                    "mergedIntoMemoId": null,
                    "createdAt": "2026-09-10T00:00:00.000Z",
                    "updatedAt": "2026-09-10T00:00:00.000Z",
                    "deletedAt": "2026-09-10T00:00:00.000Z",
                    "contentJson": { "type": "doc", "content": [] },
                    "contentMarkdown": "",
                    "contentText": "",
                    "contentHash": "trashed",
                    "revision": 0
                }
            },
            {
                "entityType": "notebook",
                "operation": "upsert",
                "entityId": "ws_1_inbox",
                "notebook": {
                    "name": "收集箱",
                    "slug": "shou-ji-xiang",
                    "parentId": null,
                    "createdAt": "2026-09-10T00:00:00.000Z",
                    "updatedAt": "2026-09-10T00:00:00.000Z"
                }
            }
        ] }),
    )
    .unwrap();

    assert_eq!(
        database
            .query_row(
                "SELECT id, slug FROM notebooks WHERE id = 'ws_1_inbox'",
                [],
                |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
            )
            .unwrap(),
        ("ws_1_inbox".to_owned(), "inbox".to_owned())
    );
    assert_eq!(
        database
            .query_row(
                "SELECT notebook_id FROM memos WHERE id = 'trashed'",
                [],
                |row| row.get::<_, String>(0),
            )
            .unwrap(),
        "ws_1_inbox"
    );
    assert_eq!(
        database
            .query_row("SELECT COUNT(*) FROM notebooks", [], |row| row
                .get::<_, i64>(0))
            .unwrap(),
        1
    );
}

#[test]
fn sync_apply_does_not_revive_a_second_inbox() {
    let database = Connection::open_in_memory().unwrap();
    database
        .execute_batch(
            "PRAGMA foreign_keys = ON;
             CREATE TABLE notebooks (
               id TEXT PRIMARY KEY,
               parent_id TEXT REFERENCES notebooks(id),
               name TEXT NOT NULL,
               slug TEXT,
               icon TEXT,
               color TEXT,
               color_target TEXT NOT NULL DEFAULT 'icon', is_bold INTEGER NOT NULL DEFAULT 0, icon_inverted INTEGER NOT NULL DEFAULT 0, row_inverted INTEGER NOT NULL DEFAULT 0, text_color TEXT,
               sort_order INTEGER NOT NULL DEFAULT 0,
               is_deleted INTEGER NOT NULL DEFAULT 0,
               created_at TEXT NOT NULL DEFAULT 'now',
               updated_at TEXT NOT NULL DEFAULT 'now',
               deleted_at TEXT
             );
             CREATE UNIQUE INDEX idx_notebooks_one_active_inbox
               ON notebooks(slug)
               WHERE is_deleted = 0 AND slug = 'inbox';
             CREATE TABLE memos (
               id TEXT PRIMARY KEY,
               notebook_id TEXT NOT NULL REFERENCES notebooks(id),
               title TEXT,
               excerpt TEXT NOT NULL,
               tags_json TEXT NOT NULL,
               is_pinned INTEGER NOT NULL,
               is_archived INTEGER NOT NULL,
               is_deleted INTEGER NOT NULL,
               source_memo_ids TEXT NOT NULL,
               merge_source_count INTEGER NOT NULL,
               merged_into_memo_id TEXT REFERENCES memos(id),
               row_table_id TEXT, row_record_id TEXT,
               created_at TEXT NOT NULL,
               updated_at TEXT NOT NULL,
               deleted_at TEXT
             );
             CREATE TABLE memo_contents (
               memo_id TEXT PRIMARY KEY REFERENCES memos(id) ON DELETE CASCADE,
               content_json TEXT NOT NULL,
               content_markdown TEXT NOT NULL,
               content_text TEXT NOT NULL,
               content_hash TEXT NOT NULL,
               revision INTEGER NOT NULL,
               updated_at TEXT NOT NULL DEFAULT 'now'
             );
             INSERT INTO notebooks (id, name, slug, is_deleted)
             VALUES ('nb_historical_inbox', '等待分类', 'inbox', 0);
             INSERT INTO memos (
               id, notebook_id, title, excerpt, tags_json, is_pinned, is_archived, is_deleted,
               source_memo_ids, merge_source_count, created_at, updated_at
             ) VALUES (
               'kept-memo', 'nb_historical_inbox', 'kept', '', '[]', 0, 0, 0,
               '[]', 0, '2026-06-30T00:00:00.000Z', '2026-06-30T00:00:00.000Z'
             );",
        )
        .unwrap();

    apply_sync_changes(
        &database,
        &json!({ "changes": [{
            "entityType": "notebook",
            "operation": "upsert",
            "entityId": "ws_default_inbox",
            "notebook": {
                "name": "等待分类",
                "slug": "inbox",
                "parentId": null,
                "createdAt": "2026-09-10T00:00:00.000Z",
                "updatedAt": "2026-09-10T00:00:00.000Z"
            }
        }] }),
    )
    .unwrap();

    assert_eq!(
        database
            .query_row(
                "SELECT is_deleted FROM notebooks WHERE id = 'nb_historical_inbox'",
                [],
                |row| row.get::<_, i64>(0),
            )
            .unwrap(),
        0
    );
    assert_eq!(
        database
            .query_row(
                "SELECT is_deleted FROM notebooks WHERE id = 'ws_default_inbox'",
                [],
                |row| row.get::<_, i64>(0),
            )
            .unwrap(),
        1
    );
    assert_eq!(
        database
            .query_row(
                "SELECT notebook_id FROM memos WHERE id = 'kept-memo'",
                [],
                |row| row.get::<_, String>(0),
            )
            .unwrap(),
        "nb_historical_inbox"
    );
    assert_eq!(
        database
            .query_row(
                "SELECT COUNT(*) FROM notebooks WHERE is_deleted = 0 AND slug = 'inbox'",
                [],
                |row| row.get::<_, i64>(0),
            )
            .unwrap(),
        1
    );

    apply_sync_changes(
        &database,
        &json!({ "changes": [{
            "entityType": "notebook",
            "operation": "delete",
            "entityId": "ws_default_inbox"
        }] }),
    )
    .unwrap();
    assert_eq!(
        database
            .query_row(
                "SELECT is_deleted FROM notebooks WHERE id = 'ws_default_inbox'",
                [],
                |row| row.get::<_, i64>(0),
            )
            .unwrap(),
        1
    );
}
