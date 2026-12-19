use super::*;
use crate::memo::{resolve_custom_merge_title, resolve_sidecar_merge_markdown};

#[test]
fn string_param_rejects_missing_or_non_string_values() {
    assert_eq!(
        string_param(&json!({ "name": "EdgeEver" }), "name").unwrap(),
        "EdgeEver"
    );
    assert!(string_param(&json!({}), "name").is_err());
    assert!(string_param(&json!({ "name": 42 }), "name").is_err());
}

#[test]
fn markdown_doc_produces_a_tiptap_document() {
    let document = markdown_doc("# Heading\n\nBody");
    assert_eq!(document.get("type").and_then(Value::as_str), Some("doc"));
    assert!(document
        .get("content")
        .and_then(Value::as_array)
        .map(|nodes| !nodes.is_empty())
        .unwrap_or(false));
}

#[test]
fn content_hash_is_stable_and_content_sensitive() {
    let json = markdown_doc("same").to_string();
    let first = content_hash("same", &json);
    assert_eq!(first, content_hash("same", &json));
    assert_ne!(first, content_hash("different", &json));
}

#[test]
fn merge_title_skips_untitled_sources() {
    assert_eq!(
        resolve_custom_merge_title(["无标题笔记", "  手动标题  ", "另一个标题"]),
        Some("手动标题".to_owned())
    );
    assert_eq!(resolve_custom_merge_title(["无标题笔记", "  "]), None);
}

#[test]
fn merge_content_falls_back_to_stored_text_when_markdown_is_empty() {
    assert_eq!(
        resolve_sidecar_merge_markdown("", "正文仍然存在", r#"{"type":"doc","content":[]}"#)
            .unwrap(),
        "正文仍然存在"
    );
    assert_eq!(
        resolve_sidecar_merge_markdown(
            "**保留格式**",
            "保留格式",
            r#"{"type":"doc","content":[]}"#
        )
        .unwrap(),
        "**保留格式**"
    );
    assert!(resolve_sidecar_merge_markdown(
        "",
        "",
        r#"{"type":"doc","content":[{"type":"image","attrs":{"src":"image.png"}}]}"#
    )
    .is_err());
}

#[test]
fn move_receipt_only_contains_rows_that_moved() {
    let database = Connection::open_in_memory().unwrap();
    database
        .execute_batch(
            "CREATE TABLE notebooks (id TEXT, is_deleted INTEGER);
             CREATE TABLE memos (id TEXT, notebook_id TEXT, is_deleted INTEGER, updated_at TEXT, updated_by TEXT);
             CREATE TABLE _edgeever_sidecar_outbox (kind TEXT, entity_id TEXT, payload_json TEXT);
             INSERT INTO notebooks VALUES ('target', 0);
             INSERT INTO memos VALUES ('active', 'old', 0, '', ''), ('trash', 'old', 1, '', '');",
        )
        .unwrap();
    let result = memo::move_memos(
        &database,
        &json!({ "memoIds": ["active", "trash", "missing"], "notebookId": "target" }),
    )
    .unwrap();
    assert_eq!(result["movedMemoIds"], json!(["active"]));
    assert_eq!(result["moved"], 1);
}

#[test]
fn offline_notebook_trash_saves_subtree_to_trash_and_persists_outbox_across_reopen() {
    let unique = format!(
        "edgeever-sidecar-trash-test-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    );
    let root = std::env::temp_dir().join(unique);
    let migrations = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .parent()
        .unwrap()
        .join("migrations");

    {
        let database = database::open_database(&root, &migrations).unwrap();
        database
            .execute_batch(
                "INSERT INTO notebooks (id, parent_id, name, sort_order, created_at, updated_at)
                 VALUES
                   ('nb_parent', NULL, 'Parent', 1, '2026-11-30T00:00:00Z', '2026-11-30T00:00:00Z'),
                   ('nb_child', 'nb_parent', 'Child', 1, '2026-11-30T00:00:00Z', '2026-11-30T00:00:00Z');
                 INSERT INTO memos (id, notebook_id, title, excerpt, tags_json, is_pinned, is_archived, is_deleted, source_memo_ids, merge_source_count, created_at, updated_at)
                 VALUES ('memo_1', 'nb_child', 'Draft note', '', '[]', 0, 0, 0, '[]', 0, '2026-11-30T00:00:00Z', '2026-11-30T00:00:00Z');
                 INSERT INTO memo_contents (memo_id, content_json, content_markdown, content_text, content_hash, revision, updated_at)
                 VALUES ('memo_1', '{\"type\":\"doc\",\"content\":[]}', 'initial', 'initial', 'hash-1', 1, '2026-11-30T00:00:00Z');",
            )
            .unwrap();

        memo::update_memo(
            &database,
            &json!({
                "memoId": "memo_1",
                "expectedRevision": 1,
                "expectedContentHash": "hash-1",
                "title": "Draft note",
                "contentMarkdown": "offline unsaved draft",
                "tags": []
            }),
        )
        .unwrap();

        catalog::delete_notebook(&database, &json!({ "notebookId": "nb_parent" }), true).unwrap();

        let active_notebooks = catalog::list_notebooks(&database).unwrap();
        let active_ids: Vec<&str> = active_notebooks["notebooks"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|item| item["id"].as_str())
            .collect();
        assert!(!active_ids.contains(&"nb_parent"));
        assert!(!active_ids.contains(&"nb_child"));

        let trashed_memos = memo::list_memos(&database, &json!({ "trash": true })).unwrap();
        let trashed_memo = trashed_memos["memos"]
            .as_array()
            .unwrap()
            .iter()
            .find(|item| item["id"] == "memo_1")
            .expect("trashed memo should appear in trash");
        assert_eq!(trashed_memo["title"], "Draft note");
    }

    // Reopen the SQLite file to verify outbox durability across client restarts.
    let reopened = database::open_database(&root, &migrations).unwrap();
    let outbox = sync::sync_outbox_list(&reopened, &json!({ "limit": 20 })).unwrap();
    let items = outbox["items"].as_array().unwrap();
    let kinds: Vec<(&str, &str)> = items
        .iter()
        .map(|item| {
            (
                item["kind"].as_str().unwrap(),
                item["entityId"].as_str().unwrap(),
            )
        })
        .collect();
    assert_eq!(
        kinds,
        vec![("memo.update", "memo_1"), ("notebook.trash", "nb_parent")]
    );
    let trash_ids: Vec<&str> = items[1]["payload"]["notebookIds"]
        .as_array()
        .unwrap()
        .iter()
        .filter_map(Value::as_str)
        .collect();
    assert_eq!(trash_ids, vec!["nb_child", "nb_parent"]);
    reopened
        .execute_batch(
            "CREATE TEMP TRIGGER fail_queue BEFORE INSERT ON _edgeever_sidecar_outbox
             BEGIN SELECT RAISE(ABORT, 'queue unavailable'); END;",
        )
        .unwrap();
    assert!(memo::empty_trash(&reopened)
        .unwrap_err()
        .contains("queue unavailable"));
    reopened.execute_batch("DROP TRIGGER fail_queue").unwrap();
    let removed = memo::empty_trash(&reopened).unwrap();
    assert_eq!(removed["deletedMemoIds"], json!(["memo_1"]));
    let repeated = memo::empty_trash(&reopened).unwrap();
    assert_eq!(repeated["deletedMemoIds"], json!([]));

    drop(reopened);
    let _ = std::fs::remove_dir_all(&root);
}
