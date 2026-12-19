use rusqlite::Connection;
use serde_json::{json, Value};

use crate::now_id;

use super::{list_memos, list_todo_memos};

fn create_search_test_db() -> Connection {
    let conn = Connection::open_in_memory().expect("open in-memory sqlite");
    conn.execute_batch(
        "CREATE TABLE memos (
           row_table_id TEXT, row_record_id TEXT,
           id TEXT PRIMARY KEY,
           notebook_id TEXT NOT NULL,
           title TEXT,
           excerpt TEXT NOT NULL DEFAULT '',
           tags_json TEXT NOT NULL DEFAULT '[]',
           is_pinned INTEGER NOT NULL DEFAULT 0,
           is_archived INTEGER NOT NULL DEFAULT 0,
           is_deleted INTEGER NOT NULL DEFAULT 0,
           created_at TEXT NOT NULL DEFAULT '2026-01-01T00:00:00Z',
           updated_at TEXT NOT NULL DEFAULT '2026-01-01T00:00:00Z',
           deleted_at TEXT
         );
         CREATE TABLE memo_contents (
           memo_id TEXT PRIMARY KEY,
           content_text TEXT NOT NULL DEFAULT '',
           content_markdown TEXT NOT NULL DEFAULT '',
           revision INTEGER NOT NULL DEFAULT 1
         );",
    )
    .expect("create schema");
    conn
}

fn insert_test_memo(
    conn: &Connection,
    id: &str,
    title: Option<&str>,
    body: &str,
    tags_json: &str,
    updated_at: &str,
) {
    conn.execute(
        "INSERT INTO memos (id, notebook_id, title, excerpt, tags_json, updated_at)
         VALUES (?1, 'nb_1', ?2, '', ?3, ?4)",
        rusqlite::params![id, title, tags_json, updated_at],
    )
    .expect("insert memo");
    conn.execute(
        "INSERT INTO memo_contents (memo_id, content_text, content_markdown)
         VALUES (?1, ?2, ?2)",
        rusqlite::params![id, body],
    )
    .expect("insert content");
}

fn result_ids(value: &Value) -> Vec<String> {
    value["memos"]
        .as_array()
        .expect("memos array")
        .iter()
        .map(|item| item["id"].as_str().expect("id").to_owned())
        .collect()
}

#[test]
fn all_notes_pages_are_independent_of_notebook_access_and_refresh_after_writes() {
    let root = std::env::temp_dir().join(now_id("edgeever-all-notes-test"));
    let migrations = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../migrations");
    let db = crate::database::open_database(&root, &migrations).unwrap();
    db.execute_batch(
        "INSERT INTO notebooks(id,name,parent_id) VALUES ('parent','Journal',NULL), ('child','Reading','parent');
         UPDATE memos SET notebook_id='parent';
         WITH RECURSIVE seed(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seed WHERE i<288)
         INSERT INTO memos(id,notebook_id,title,is_pinned,created_at,updated_at,tags_json)
         SELECT 'note-'||i, CASE WHEN i%2 THEN 'parent' ELSE 'child' END, 'Record '||(i%12), i%4<2,
                '2026-12-'||printf('%02d', i%10+1), '2026-12-'||printf('%02d', i%12+1), '[\"logbook\"]' FROM seed;
         INSERT INTO memo_contents(memo_id, content_json, content_markdown, content_text, content_hash)
         SELECT id,'{}','','example','' FROM memos WHERE id LIKE 'note-%';",
    ).unwrap();
    let list = |params| list_memos(&db, &params).unwrap();
    let total = list(json!({}))["totalCount"].as_i64().unwrap();
    let toggle = |hidden: bool| {
        crate::catalog::update_notebook(
            &db,
            &json!({"notebookId":"parent","hiddenFromAllNotes":hidden}),
        )
        .unwrap()
    };
    assert_eq!(toggle(true)["hiddenFromAllNotes"], true);
    assert_eq!(list(json!({}))["totalCount"], total);
    assert_eq!(
        list(json!({"scope":"all-notes","tag":"logbook"}))["totalCount"],
        288
    );
    assert_eq!(
        list(json!({"scope":"all-notes","q":"Record"}))["totalCount"],
        288
    );
    assert_eq!(
        list(json!({"scope":"all-notes","notebookId":"parent"}))["totalCount"],
        total - 144
    );
    assert_eq!(
        list(json!({"scope":"all-notes","filter":"pinned"}))["totalCount"],
        72
    );
    for sort in [
        "updated-desc",
        "updated-asc",
        "created-desc",
        "created-asc",
        "title-asc",
        "title-desc",
    ] {
        let expected = result_ids(&list(json!({"sort":sort,"notebookId":"child","limit":200})));
        let mut ids = Vec::new();
        for offset in (0..144).step_by(29) {
            let changes = db.total_changes();
            let page = list(
                json!({"scope":"all-notes","sort":sort,"offset":offset,"limit":29,"includeTotal":offset==0}),
            );
            if offset == 0 {
                assert_eq!(page["totalCount"], 144);
            } else {
                assert!(page.get("totalCount").is_none());
                assert_eq!(db.total_changes(), changes);
            }
            ids.extend(result_ids(&page));
            assert_eq!(page["nextCursor"].as_str().is_some(), ids.len() < 144);
        }
        assert_eq!(ids, expected);
    }
    db.execute(
        "UPDATE memos SET notebook_id='parent' WHERE id='note-2'",
        [],
    )
    .unwrap();
    assert_eq!(
        list(json!({"scope":"all-notes","sort":"title-desc"}))["totalCount"],
        143
    );
    assert_eq!(toggle(false)["hiddenFromAllNotes"], false);
    assert_eq!(list(json!({"scope":"all-notes"}))["totalCount"], total);
    drop(db);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn pages_natural_titles_in_both_directions() {
    let conn = create_search_test_db();
    conn.execute_batch(include_str!(
        "../../../../migrations/0113_memo_title_keys.sql"
    ))
    .unwrap();
    for (id, title) in [
        ("a", "1.2"),
        ("b", "1.10"),
        ("c", "（二）"),
        ("d", "第十章"),
    ] {
        insert_test_memo(&conn, id, Some(title), "", "[]", "2026");
    }
    for (sort, expected) in [
        ("title-asc", ["a", "b", "c", "d"]),
        ("title-desc", ["d", "c", "b", "a"]),
    ] {
        let mut ids = Vec::new();
        for offset in [0, 2] {
            ids.extend(result_ids(
                &list_memos(&conn, &json!({"sort": sort, "offset": offset, "limit": 2})).unwrap(),
            ));
        }
        assert_eq!(ids, expected);
    }
}

#[test]
fn supports_segmented_chinese_strict_relaxed_and_cross_field_queries() {
    let conn = create_search_test_db();
    insert_test_memo(
        &conn,
        "m_google_pwd",
        Some("账号备份"),
        "我的谷歌账号密码和恢复码都在这里",
        "[\"安全\"]",
        "2026-01-05T00:00:00Z",
    );
    insert_test_memo(
        &conn,
        "m_google_only",
        Some("谷歌技巧"),
        "记录一些谷歌高级搜索语法",
        "[\"技巧\"]",
        "2026-01-04T00:00:00Z",
    );
    insert_test_memo(
        &conn,
        "m_song",
        Some("周末听一首歌"),
        "今天循环播放了很久",
        "[\"生活\"]",
        "2026-01-03T00:00:00Z",
    );
    insert_test_memo(
        &conn,
        "m_deploy",
        Some("深度学习与部署实践"),
        "使用腾讯云服务器部署模型，完成第二季度验收",
        "[\"算法\"]",
        "2026-01-02T00:00:00Z",
    );
    insert_test_memo(
        &conn,
        "m_ops",
        Some("运维演练"),
        "完成了一次服务器 deployment 演练并泡了绿茶",
        "[\"运维\"]",
        "2026-01-01T00:00:00Z",
    );

    // 1) Continuous Chinese query without spaces ("谷歌密码") matches "谷歌账号密码"
    let google_pwd = list_memos(
        &conn,
        &json!({
            "q": "谷歌密码",
            "searchPlan": {
                "strictTokens": ["密码", "谷歌"],
                "relaxedGroups": [["密码"], ["谷歌"]],
                "coverageTerms": ["密码", "谷歌"]
            }
        }),
    )
    .expect("list_memos");
    assert_eq!(result_ids(&google_pwd), vec!["m_google_pwd"]);

    // 2) Cross-field (tag + body) and out-of-order multi-word query
    let cross_field = list_memos(
        &conn,
        &json!({
            "q": "算法 第二季度",
            "searchPlan": {
                "strictTokens": ["算法", "第二", "季度"],
                "relaxedGroups": [["算法"], ["第二", "季度"]],
                "coverageTerms": ["算法", "第二", "季度"]
            }
        }),
    )
    .expect("cross field");
    assert_eq!(result_ids(&cross_field), vec!["m_deploy"]);

    // 3) Relaxed fallback ordered by coverage DESC with pagination
    let relaxed_p1 = list_memos(
        &conn,
        &json!({
            "q": "深度学习 deployment",
            "limit": 1,
            "offset": 0,
            "searchPlan": {
                "strictTokens": ["深度", "学习", "deployment"],
                "relaxedGroups": [["深度", "学习"], ["deployment"]],
                "coverageTerms": ["深度", "学习", "deployment"]
            }
        }),
    )
    .expect("relaxed page 1");
    assert_eq!(relaxed_p1["totalCount"].as_i64(), Some(2));
    assert_eq!(result_ids(&relaxed_p1), vec!["m_deploy"]);
    assert_eq!(relaxed_p1["nextCursor"].as_str(), Some("1"));

    let relaxed_p2 = list_memos(
        &conn,
        &json!({
            "q": "深度学习 deployment",
            "limit": 1,
            "offset": 1,
            "searchPlan": {
                "strictTokens": ["深度", "学习", "deployment"],
                "relaxedGroups": [["深度", "学习"], ["deployment"]],
                "coverageTerms": ["深度", "学习", "deployment"]
            }
        }),
    )
    .expect("relaxed page 2");
    assert_eq!(result_ids(&relaxed_p2), vec!["m_ops"]);
    assert!(relaxed_p2["nextCursor"].is_null());

    // 4) Single CJK char ("茶") matches "绿茶"
    let single_char = list_memos(
        &conn,
        &json!({
            "q": "茶",
            "searchPlan": {
                "strictTokens": ["茶"],
                "relaxedGroups": [],
                "coverageTerms": ["茶"]
            }
        }),
    )
    .expect("single char");
    assert_eq!(result_ids(&single_char), vec!["m_ops"]);

    // 5) Direct RPC caller without searchPlan still finds "谷歌账号密码" via CJK 2-gram fallback
    let fallback = list_memos(&conn, &json!({ "q": "谷歌密码" })).expect("fallback");
    assert_eq!(result_ids(&fallback), vec!["m_google_pwd", "m_google_only"]);
}

#[test]
fn lists_only_non_deleted_memos_containing_task_items() {
    let conn = create_search_test_db();
    conn.execute_batch(
        "ALTER TABLE memos ADD COLUMN source_memo_ids TEXT NOT NULL DEFAULT '[]';
         ALTER TABLE memos ADD COLUMN merge_source_count INTEGER NOT NULL DEFAULT 0;
         ALTER TABLE memos ADD COLUMN merged_into_memo_id TEXT;
         ALTER TABLE memo_contents ADD COLUMN content_json TEXT NOT NULL DEFAULT '{\"type\":\"doc\",\"content\":[]}';
         ALTER TABLE memo_contents ADD COLUMN content_hash TEXT NOT NULL DEFAULT '';
         ALTER TABLE memo_contents ADD COLUMN shared_table_revision INTEGER;",
    )
    .expect("extend test schema");

    insert_test_memo(
        &conn,
        "m_plain",
        Some("Plain"),
        "普通笔记",
        "[]",
        "2026-01-01T00:00:00Z",
    );
    insert_test_memo(
        &conn,
        "m_unchecked",
        Some("Open"),
        "- [ ] 待办",
        "[]",
        "2026-01-02T00:00:00Z",
    );
    insert_test_memo(
        &conn,
        "m_checked_upper",
        Some("Done"),
        "- [X] 已完成",
        "[]",
        "2026-01-03T00:00:00Z",
    );
    insert_test_memo(
        &conn,
        "m_json_only",
        Some("Json"),
        "无标记文本",
        "[]",
        "2026-01-04T00:00:00Z",
    );
    conn.execute(
        "UPDATE memo_contents SET content_json = ?1 WHERE memo_id = 'm_json_only'",
        rusqlite::params![r#"{"type":"doc","content":[{"type":"taskList","content":[{"type":"taskItem","attrs":{"checked":false}}]}]}"#],
    )
    .expect("update json");
    insert_test_memo(
        &conn,
        "m_deleted",
        Some("Trash"),
        "- [ ] 已删除",
        "[]",
        "2026-01-05T00:00:00Z",
    );
    conn.execute("UPDATE memos SET is_deleted = 1 WHERE id = 'm_deleted'", [])
        .expect("delete memo");

    let listed = list_todo_memos(&conn).expect("list_todo_memos");
    assert_eq!(
        result_ids(&listed),
        vec!["m_json_only", "m_checked_upper", "m_unchecked"]
    );
}
