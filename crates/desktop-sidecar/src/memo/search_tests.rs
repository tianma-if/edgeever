use rusqlite::{params_from_iter, Connection};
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
fn prioritizes_title_matches_by_directness_over_body_and_pinned_notes() {
    let conn = create_search_test_db();
    insert_test_memo(
        &conn,
        "m_body_pinned",
        Some("日常杂记"),
        "里面记录了谷歌密码",
        "[]",
        "2026-06-05T00:00:00Z",
    );
    conn.execute(
        "UPDATE memos SET is_pinned = 1 WHERE id = 'm_body_pinned'",
        [],
    )
    .unwrap();
    insert_test_memo(
        &conn,
        "m_untitled",
        None,
        "谷歌密码正文",
        "[]",
        "2026-06-04T00:00:00Z",
    );
    insert_test_memo(
        &conn,
        "m_tok_title",
        Some("谷歌与密码"),
        "说明",
        "[]",
        "2026-06-01T00:00:00Z",
    );
    insert_test_memo(
        &conn,
        "m_sub_title",
        Some("我的谷歌密码"),
        "说明",
        "[]",
        "2026-06-02T00:00:00Z",
    );
    insert_test_memo(
        &conn,
        "m_pre_title",
        Some("谷歌密码本"),
        "说明",
        "[]",
        "2026-06-03T00:00:00Z",
    );
    insert_test_memo(
        &conn,
        "m_exact_title",
        Some("谷歌密码"),
        "说明",
        "[]",
        "2026-06-01T00:00:00Z",
    );

    let ranked = list_memos(
        &conn,
        &json!({
            "q": "谷歌密码",
            "searchPlan": {
                "strictTokens": ["谷歌", "密码"],
                "relaxedGroups": [["谷歌"], ["密码"]],
                "coverageTerms": ["谷歌", "密码"]
            }
        }),
    )
    .expect("ranked title tiers");
    assert_eq!(
        result_ids(&ranked),
        vec![
            "m_exact_title",
            "m_pre_title",
            "m_sub_title",
            "m_tok_title",
            "m_body_pinned",
            "m_untitled",
        ]
    );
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

#[test]
fn fts5_accelerates_strict_relaxed_untitled_special_chars_and_lifecycle() {
    let root = std::env::temp_dir().join(now_id("edgeever-fts5-search-test"));
    let migrations = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../migrations");
    let db = crate::database::open_database(&root, &migrations).unwrap();
    let inbox_id: String = db
        .query_row("SELECT id FROM notebooks LIMIT 1", [], |row| row.get(0))
        .unwrap();

    // Seed 520 background notes plus targeted fixtures.
    db.execute_batch(
        "WITH RECURSIVE seed(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seed WHERE i<520)
         INSERT INTO memos(id, notebook_id, title, excerpt, tags_json, updated_at)
         SELECT 'bg-'||i, (SELECT id FROM notebooks LIMIT 1), 'Background Note '||i, '', '[\"archive\"]',
                '2026-01-01T00:00:00Z'
           FROM seed;
         INSERT INTO memo_contents(memo_id, content_json, content_markdown, content_text, content_hash)
         SELECT id, '{}', '', 'Routine journal entry number '||id||' about weekly work', ''
           FROM memos WHERE id LIKE 'bg-%';",
    )
    .unwrap();

    let m_google = crate::memo::create_memo(
        &db,
        &json!({
            "notebookId": inbox_id,
            "title": "账号备份",
            "contentMarkdown": "我的谷歌账号密码和恢复码都在这里",
            "contentText": "我的谷歌账号密码和恢复码都在这里",
            "tags": ["安全", "OpenAI"]
        }),
    )
    .unwrap();
    let m_google_id = m_google["id"].as_str().unwrap().to_owned();

    let m_deploy = crate::memo::create_memo(
        &db,
        &json!({
            "notebookId": inbox_id,
            "title": "深度学习与部署实践",
            "contentMarkdown": "使用腾讯云服务器部署模型，完成 \"quoted\" & v1.2 验收",
            "contentText": "使用腾讯云服务器部署模型，完成 \"quoted\" & v1.2 验收",
            "tags": ["算法"]
        }),
    )
    .unwrap();
    let m_deploy_id = m_deploy["id"].as_str().unwrap().to_owned();

    let m_untitled = crate::memo::create_memo(
        &db,
        &json!({
            "notebookId": inbox_id,
            "title": "",
            "contentMarkdown": "绿茶与 deployment 笔记",
            "contentText": "绿茶与 deployment 笔记",
            "tags": []
        }),
    )
    .unwrap();
    let m_untitled_id = m_untitled["id"].as_str().unwrap().to_owned();

    // 1) 2-char CJK segmented query uses bigram FTS5
    let q_google = list_memos(
        &db,
        &json!({
            "q": "谷歌密码",
            "searchPlan": {
                "strictTokens": ["密码", "谷歌"],
                "relaxedGroups": [["密码"], ["谷歌"]],
                "coverageTerms": ["密码", "谷歌"]
            }
        }),
    )
    .unwrap();
    assert_eq!(result_ids(&q_google), vec![m_google_id.clone()]);

    // 2) >=3-char substring (both CJK and English prefix/substring) uses trigram FTS5
    let q_tencent = list_memos(&db, &json!({ "q": "腾讯云" })).unwrap();
    assert_eq!(result_ids(&q_tencent), vec![m_deploy_id.clone()]);

    let q_deploy_sub = list_memos(&db, &json!({ "q": "DEPLOY" })).unwrap();
    assert_eq!(result_ids(&q_deploy_sub), vec![m_untitled_id.clone()]);

    // 3) 2-char ASCII substring ("ai" inside tag "OpenAI") uses bigram FTS5
    let q_ai = list_memos(&db, &json!({ "q": "ai" })).unwrap();
    assert_eq!(result_ids(&q_ai), vec![m_google_id.clone()]);

    // 4) Special characters & quotes in trigram FTS5
    let q_quoted = list_memos(&db, &json!({ "q": "\"quoted\"" })).unwrap();
    assert_eq!(result_ids(&q_quoted), vec![m_deploy_id.clone()]);

    let q_ver = list_memos(&db, &json!({ "q": "v1.2" })).unwrap();
    assert_eq!(result_ids(&q_ver), vec![m_deploy_id.clone()]);

    // 5) 1-char CJK query and mixed 1-char + >=3-char query
    let q_single = list_memos(&db, &json!({ "q": "茶" })).unwrap();
    assert_eq!(result_ids(&q_single), vec![m_untitled_id.clone()]);

    let q_mixed = list_memos(
        &db,
        &json!({
            "q": "茶 deployment",
            "searchPlan": {
                "strictTokens": ["茶", "deployment"],
                "relaxedGroups": [["茶"], ["deployment"]],
                "coverageTerms": ["茶", "deployment"]
            }
        }),
    )
    .unwrap();
    assert_eq!(result_ids(&q_mixed), vec![m_untitled_id.clone()]);

    // 6) Untitled note matches "无标题笔记"
    let untitled_query = json!({
        "q": "无标题笔记",
        "searchPlan": {
            "strictTokens": ["无标题笔记"],
            "relaxedGroups": [],
            "coverageTerms": ["无标题笔记"]
        }
    });
    let q_untitled = list_memos(&db, &untitled_query).unwrap();
    assert_eq!(result_ids(&q_untitled), vec![m_untitled_id.clone()]);

    // 7) Relaxed OR fallback across bigram + trigram groups
    let q_relaxed = list_memos(
        &db,
        &json!({
            "q": "谷歌 deployment",
            "searchPlan": {
                "strictTokens": ["谷歌", "deployment"],
                "relaxedGroups": [["谷歌"], ["deployment"]],
                "coverageTerms": ["谷歌", "deployment"]
            }
        }),
    )
    .unwrap();
    assert_eq!(q_relaxed["totalCount"], 2);

    // 8) Update title/content & tag rename keep FTS5 synchronized
    crate::memo::update_memo(
        &db,
        &json!({
            "memoId": m_untitled_id,
            "title": "Renamed Note",
            "contentMarkdown": "绿茶与 updated body",
            "contentText": "绿茶与 updated body",
            "tags": []
        }),
    )
    .unwrap();
    assert_eq!(list_memos(&db, &untitled_query).unwrap()["totalCount"], 0);
    assert_eq!(
        list_memos(&db, &json!({ "q": "deployment" })).unwrap()["totalCount"],
        0
    );
    assert_eq!(
        result_ids(&list_memos(&db, &json!({ "q": "Renamed" })).unwrap()),
        vec![m_untitled_id.clone()]
    );

    crate::catalog::rewrite_tag(&db, &json!({ "tag": "安全", "name": "隐私" }), false).unwrap();
    assert_eq!(
        list_memos(&db, &json!({ "q": "安全" })).unwrap()["totalCount"],
        0
    );
    assert_eq!(
        result_ids(&list_memos(&db, &json!({ "q": "隐私" })).unwrap()),
        vec![m_google_id.clone()]
    );

    // 9) Soft delete & restore & permanent delete
    crate::memo::delete_memo(&db, &json!({ "memoId": m_google_id })).unwrap();
    assert_eq!(
        list_memos(&db, &json!({ "q": "谷歌密码" })).unwrap()["totalCount"],
        0
    );
    assert_eq!(
        result_ids(&list_memos(&db, &json!({ "q": "谷歌密码", "trash": true })).unwrap()),
        vec![m_google_id.clone()]
    );
    crate::memo::restore_memo(&db, &json!({ "memoId": m_google_id })).unwrap();
    assert_eq!(
        result_ids(&list_memos(&db, &json!({ "q": "谷歌密码" })).unwrap()),
        vec![m_google_id.clone()]
    );

    // 10) Permanent delete removes doc from FTS5 without leaving orphan rows
    crate::memo::delete_memo(&db, &json!({ "memoId": m_google_id, "permanent": true })).unwrap();
    assert_eq!(
        list_memos(&db, &json!({ "q": "谷歌密码" })).unwrap()["totalCount"],
        0
    );
    let old_doc_count: i64 = db
        .query_row(
            "SELECT COUNT(*) FROM _edgeever_sidecar_search_docs WHERE memo_id = ?1",
            [&m_google_id],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(old_doc_count, 0);

    // 12) EXPLAIN QUERY PLAN confirms FTS5 drives the outer loop instead of scanning memos
    let strict_filter = super::search::build_fts_strict_filter(&["deployment".to_owned()]).unwrap();
    let plan_sql = format!(
        "EXPLAIN QUERY PLAN SELECT COUNT(*) FROM ({}) fts CROSS JOIN memos m ON m.id = fts.memo_id JOIN memo_contents c ON c.memo_id = m.id WHERE m.is_deleted = 0",
        strict_filter.subquery
    );
    let joined = {
        let mut plan_stmt = db.prepare(&plan_sql).unwrap();
        let plan_details: Vec<String> = plan_stmt
            .query_map(params_from_iter(strict_filter.binds), |row| {
                row.get::<_, String>(3)
            })
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        plan_details.join("\n")
    };
    assert!(
        joined.contains("VIRTUAL TABLE INDEX"),
        "expected FTS5 virtual table index in query plan, got:\n{joined}"
    );
    assert!(
        joined.contains("SEARCH m USING INDEX sqlite_autoindex_memos_1"),
        "expected primary key probe on memos (not table/index scan), got:\n{joined}"
    );
    assert!(
        !joined.contains("idx_memos_trash_feed"),
        "expected FTS5 to drive outer loop instead of scanning idx_memos_trash_feed, got:\n{joined}"
    );

    // 13) Timing check on 520+ notes (should be sub-millisecond / a few ms, well under 15ms)
    let started = std::time::Instant::now();
    for _ in 0..20 {
        let res = list_memos(&db, &json!({ "q": "腾讯云" })).unwrap();
        assert_eq!(res["totalCount"], 1);
    }
    let avg_ms = started.elapsed().as_secs_f64() * 1000.0 / 20.0;
    assert!(
        avg_ms < 25.0,
        "expected FTS5 search over 520+ notes to be fast, got avg {avg_ms:.2}ms"
    );

    drop(db);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn upgrade_backfills_existing_memos_into_sidecar_fts5() {
    let root = std::env::temp_dir().join(now_id("edgeever-fts5-upgrade-test"));
    let migrations = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../migrations");
    let db = crate::database::open_database(&root, &migrations).unwrap();
    let inbox_id: String = db
        .query_row("SELECT id FROM notebooks LIMIT 1", [], |row| row.get(0))
        .unwrap();
    crate::memo::create_memo(
        &db,
        &json!({
            "notebookId": inbox_id,
            "title": "Legacy Pre-Upgrade Note",
            "contentMarkdown": "升级前已有笔记正文 谷歌密码",
            "contentText": "升级前已有笔记正文 谷歌密码",
            "tags": ["旧版"]
        }),
    )
    .unwrap();
    // Simulate a legacy database upgraded from before sidecar FTS5 existed.
    db.execute_batch(
        "DROP TRIGGER IF EXISTS trg_sidecar_memo_contents_ad;
         DROP TRIGGER IF EXISTS trg_sidecar_memo_contents_au_id;
         DROP TRIGGER IF EXISTS trg_sidecar_memo_contents_au;
         DROP TRIGGER IF EXISTS trg_sidecar_memo_contents_ai;
         DROP TRIGGER IF EXISTS trg_sidecar_memos_ad;
         DROP TRIGGER IF EXISTS trg_sidecar_memos_au_id;
         DROP TRIGGER IF EXISTS trg_sidecar_memos_au_fields;
         DROP TRIGGER IF EXISTS trg_sidecar_memos_ai;
         DROP TRIGGER IF EXISTS trg_sidecar_search_docs_au_bigrams;
         DROP TRIGGER IF EXISTS trg_sidecar_search_docs_au_haystack;
         DROP TRIGGER IF EXISTS trg_sidecar_search_docs_ad;
         DROP TRIGGER IF EXISTS trg_sidecar_search_docs_ai;
         DROP TABLE IF EXISTS _edgeever_sidecar_fts_bigrams;
         DROP TABLE IF EXISTS _edgeever_sidecar_fts_trigram;
         DROP TABLE IF EXISTS _edgeever_sidecar_search_docs;",
    )
    .unwrap();
    drop(db);

    let reopened = crate::database::open_database(&root, &migrations).unwrap();
    assert_eq!(
        list_memos(&reopened, &json!({ "q": "Legacy" })).unwrap()["totalCount"],
        1
    );
    assert_eq!(
        list_memos(
            &reopened,
            &json!({
                "q": "谷歌密码",
                "searchPlan": {
                    "strictTokens": ["密码", "谷歌"],
                    "relaxedGroups": [["密码"], ["谷歌"]],
                    "coverageTerms": ["密码", "谷歌"]
                }
            })
        )
        .unwrap()["totalCount"],
        1
    );

    drop(reopened);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn pinyin_ranks_and_pages_title_hits_with_literal_fts_matches() {
    let root = std::env::temp_dir().join(now_id("edgeever-title-pinyin"));
    let migrations = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../migrations");
    let mut db = crate::database::open_database(&root, &migrations).unwrap();
    db.execute_batch(
        "INSERT INTO notebooks(id,name) VALUES ('nb_1','Notes');
         WITH RECURSIVE seed(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM seed WHERE i<520)
         INSERT INTO memos(id, notebook_id, title)
         SELECT 'bg-'||i, 'nb_1', '项目管理'||i FROM seed;
         INSERT INTO memo_contents(memo_id, content_json, content_markdown, content_text, content_hash)
         SELECT id, '{}', '', '学习笔记', '' FROM memos WHERE id LIKE 'bg-%';",
    ).unwrap();
    for (id, title, body) in [
        ("literal", "xxbj", ""),
        ("prefix", "XXBJ archive", ""),
        ("dual", " 学习笔记 ", "xxbj"),
        ("substring", "2019 xxbj", ""),
        ("long", "学习笔记本", ""),
        ("inner", "旧学习笔记", ""),
        ("body", "Other", "xxbj"),
        ("ignored", "", "学习笔记"),
    ] {
        crate::memo::create_memo(
            &db,
            &json!({
                "notebookId":"nb_1","title":title,"contentText":body,"contentMarkdown":body,
                "tags":["学习笔记",id],
            }),
        )
        .unwrap();
    }
    db.execute("UPDATE memos SET is_pinned=1 WHERE title='Other'", [])
        .unwrap();
    let search = |offset| {
        list_memos(
            &db,
            &json!({
                "q":" XXBJ ", "notebookId":"nb_1", "offset":offset,"limit":2,
                "searchPlan":{"strictTokens":["xxbj"],"relaxedGroups":[]}
            }),
        )
        .unwrap()
    };
    let mut found = Vec::new();
    let mut changes = None;
    for offset in [0, 2, 4, 6] {
        let page = search(offset);
        assert_eq!(page["totalCount"], 7);
        assert_eq!(
            page["nextCursor"],
            json!((offset < 6).then(|| (offset + 2).to_string()))
        );
        for memo in page["memos"].as_array().unwrap() {
            found.push(memo["tags"][1].as_str().unwrap().to_owned());
        }
        // A later page must seek the existing order, not re-materialize the matches.
        assert_eq!(
            *changes.get_or_insert(db.total_changes()),
            db.total_changes()
        );
    }
    assert_eq!(
        found,
        [
            "literal",
            "prefix",
            "dual",
            "substring",
            "long",
            "inner",
            "body"
        ]
    );
    for q in ["xuexibiji", "xuexbj", "xxbiJi", "xx"] {
        assert_eq!(
            list_memos(&db, &json!({"q":q})).unwrap()["totalCount"],
            if q == "xx" { 7 } else { 3 }
        );
    }
    assert_eq!(
        list_memos(&db, &json!({"q":"xmgl","notebookId":"nb_1"})).unwrap()["totalCount"],
        520
    );
    let backup = crate::database::backup_database(&db, &root).unwrap();
    db.execute("UPDATE memos SET title='学习笔记' WHERE id='bg-1'", [])
        .unwrap();
    let count = |db: &Connection| {
        list_memos(db, &json!({"q":"xmgl","notebookId":"nb_1"})).unwrap()["totalCount"].clone()
    };
    assert_eq!(count(&db), 519);
    crate::database::restore_database(&mut db, &root, &migrations, &json!({"path":backup}))
        .unwrap();
    assert_eq!(count(&db), 520);
    drop(db);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn pinyin_tracks_title_and_id_changes_without_fts() {
    let db = create_search_test_db();
    let ids = |q| result_ids(&list_memos(&db, &json!({"q":q})).unwrap());
    assert!(ids("xxbj").is_empty());
    insert_test_memo(&db, "one", Some("学习笔记"), "学习笔记", "[]", "2026-01-01");
    insert_test_memo(&db, "two", Some("学 习笔记"), "", "[]", "2026-01-01");
    assert!(ids("x").is_empty());
    assert!(ids("xx bj").is_empty());
    assert_eq!(ids("xxbj"), ["one"]);
    db.execute("UPDATE memos SET title='绿茶', id='new' WHERE id='one'", [])
        .unwrap();
    db.execute(
        "UPDATE memo_contents SET memo_id='new' WHERE memo_id='one'",
        [],
    )
    .unwrap();
    assert!(ids("xxbj").is_empty());
    assert_eq!(ids("lvcha"), ["new"]);
    db.execute("UPDATE memos SET is_deleted=1 WHERE id='new'", [])
        .unwrap();
    assert!(ids("lc").is_empty());
    assert_eq!(
        result_ids(&list_memos(&db, &json!({"q":"lc","trash":true})).unwrap()),
        ["new"]
    );
    db.execute("DELETE FROM memos WHERE id='new'", []).unwrap();
    assert!(ids("lvcha").is_empty());
}
