mod batch;
mod search;
mod title_pinyin;
#[cfg(test)]
mod search_tests;

use rusqlite::Connection;
use serde_json::{json, Value};

use crate::note_summary::note_list_metadata;
use crate::sync::resolve_active_notebook_id;
use crate::{
    bool_param, content_hash, enqueue_change, markdown_doc, memo_remap_base_key, now_id,
    resolve_remapped_memo_base, string_param, tags_from_json,
};

pub(crate) use batch::{delete_memos, empty_trash, merge_memos, move_memos, pin_memos};
#[cfg(test)]
pub(crate) use batch::{resolve_custom_merge_title, resolve_sidecar_merge_markdown};
pub(crate) use search::{list_memos, sync_dirty_bigrams};

pub(super) fn summary_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Value> {
    let tags: String = row.get("tags_json")?;
    let markdown: String = row.get("content_markdown")?;
    let mut summary = json!({
        "id": row.get::<_, String>("id")?,
        "notebookId": row.get::<_, String>("notebook_id")?,
        "title": row.get::<_, Option<String>>("title")?,
        "excerpt": row.get::<_, String>("excerpt")?,
        "tags": tags_from_json(&tags),
        "isPinned": row.get::<_, i64>("is_pinned")? != 0,
        "isArchived": row.get::<_, i64>("is_archived")? != 0,
        "isDeleted": row.get::<_, i64>("is_deleted")? != 0,
        "revision": row.get::<_, i64>("revision")?,
        "createdAt": row.get::<_, String>("created_at")?,
        "updatedAt": row.get::<_, String>("updated_at")?,
        "deletedAt": row.get::<_, Option<String>>("deleted_at")?,
    });
    if let Some(id) = row.get::<_, Option<String>>("source_id")? {
        summary["rowSource"] =
            json!({"id": id, "title": row.get::<_, Option<String>>("source_title")?});
    }
    let metadata = note_list_metadata(&markdown);
    if let (Some(summary), Some(metadata)) = (summary.as_object_mut(), metadata.as_object()) {
        summary.extend(metadata.clone());
    }
    Ok(summary)
}

fn memo_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Value> {
    let tags: String = row.get("tags_json")?;
    let source_ids: String = row.get("source_memo_ids")?;
    let content_json: String = row.get("content_json")?;
    let mut detail = json!({
        "id": row.get::<_, String>("id")?, "notebookId": row.get::<_, String>("notebook_id")?,
        "title": row.get::<_, Option<String>>("title")?, "excerpt": row.get::<_, String>("excerpt")?,
        "tags": tags_from_json(&tags), "isPinned": row.get::<_, i64>("is_pinned")? != 0,
        "isArchived": row.get::<_, i64>("is_archived")? != 0, "isDeleted": row.get::<_, i64>("is_deleted")? != 0,
        "revision": row.get::<_, i64>("revision")?, "sharedTableRevision": row.get::<_, Option<i64>>("shared_table_revision")?, "createdAt": row.get::<_, String>("created_at")?,
        "updatedAt": row.get::<_, String>("updated_at")?, "deletedAt": row.get::<_, Option<String>>("deleted_at")?,
        "contentJson": serde_json::from_str::<Value>(&content_json).unwrap_or_else(|_| json!({"type":"doc","content":[]})),
        "contentMarkdown": row.get::<_, String>("content_markdown")?, "contentText": row.get::<_, String>("content_text")?,
        "contentHash": row.get::<_, String>("content_hash")?, "sourceMemoIds": tags_from_json(&source_ids),
        "mergeSourceCount": row.get::<_, i64>("merge_source_count")?, "mergedIntoMemoId": row.get::<_, Option<String>>("merged_into_memo_id")?,
    });
    if let (Some(table), Some(record)) = (
        row.get::<_, Option<String>>("row_table_id")?,
        row.get::<_, Option<String>>("row_record_id")?,
    ) {
        detail["rowPage"] = json!({"tableId": table, "recordId": record});
    }
    Ok(detail)
}

pub(crate) fn memo_value(
    database: &Connection,
    memo_id: &str,
    include_deleted: bool,
) -> Result<Value, String> {
    let mut statement = database.prepare(
        "SELECT m.id, m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned, m.is_archived, m.is_deleted,
                m.source_memo_ids, m.merge_source_count, m.merged_into_memo_id, m.created_at, m.updated_at, m.deleted_at,
                c.content_json, c.content_markdown, c.content_text, c.content_hash, c.revision, c.shared_table_revision, m.row_table_id, m.row_record_id
           FROM memos m JOIN memo_contents c ON c.memo_id = m.id
          WHERE m.id = ?1 AND (?2 OR m.is_deleted = 0)",
    ).map_err(|e| e.to_string())?;
    statement
        .query_row(
            rusqlite::params![memo_id, include_deleted as i64],
            memo_from_row,
        )
        .map_err(|e| e.to_string())
}

pub(crate) fn acknowledge_move(database: &Connection, params: &Value) -> Result<Value, String> {
    let memo_id = string_param(params, "memoId")?;
    let notebook_id = string_param(params, "notebookId")?;
    let updated_at = string_param(params, "updatedAt")?;
    let revision = params["revision"].as_i64().ok_or("Missing revision")?;
    let tx = database
        .unchecked_transaction()
        .map_err(|e| e.to_string())?;
    // A move can arrive after another sync. Never replay its body over a draft or newer revision.
    let advanced = tx
        .execute(
            "UPDATE memo_contents SET revision = ?2 WHERE memo_id = ?1 AND revision < ?2",
            rusqlite::params![memo_id, revision],
        )
        .map_err(|e| e.to_string())?;
    if advanced != 0 {
        tx.execute(
            "UPDATE memos SET notebook_id = ?2, updated_at = MAX(updated_at, ?3) WHERE id = ?1 AND is_deleted = 0",
            rusqlite::params![memo_id, notebook_id, updated_at],
        ).map_err(|e| e.to_string())?;
    }
    let queued: bool = tx.query_row(
        "SELECT EXISTS(SELECT 1 FROM _edgeever_sidecar_outbox WHERE entity_id = ?1 AND kind = 'memo.update')",
        [&memo_id],
        |row| row.get(0),
    ).map_err(|e| e.to_string())?;
    let memo = memo_value(&tx, &memo_id, false)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(json!({ "memo": memo, "queued": queued }))
}

pub(crate) fn list_todo_memos(database: &Connection) -> Result<Value, String> {
    let mut statement = database
        .prepare(
            r#"SELECT m.id, m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned, m.is_archived, m.is_deleted,
                      m.source_memo_ids, m.merge_source_count, m.merged_into_memo_id, m.created_at, m.updated_at, m.deleted_at,
                      c.content_json, c.content_markdown, c.content_text, c.content_hash, c.revision, c.shared_table_revision, m.row_table_id, m.row_record_id
                 FROM memos m JOIN memo_contents c ON c.memo_id = m.id
                WHERE m.is_deleted = 0
                  AND (
                      instr(c.content_json, '"taskItem"') > 0
                      OR instr(c.content_markdown, '[ ]') > 0
                      OR instr(lower(c.content_markdown), '[x]') > 0
                  )
                ORDER BY m.updated_at DESC, m.id DESC"#,
        )
        .map_err(|e| e.to_string())?;
    let rows = statement
        .query_map([], memo_from_row)
        .map_err(|e| e.to_string())?;
    let memos: Result<Vec<_>, _> = rows.collect();
    Ok(json!({ "memos": memos.map_err(|e| e.to_string())? }))
}

fn insert_revision(
    transaction: &rusqlite::Transaction<'_>,
    memo: &Value,
    created_by: &str,
) -> Result<(), String> {
    let memo_id = string_param(memo, "id")?;
    let content_json = memo
        .get("contentJson")
        .cloned()
        .unwrap_or_else(|| json!({"type":"doc","content":[]}));
    let tags = memo.get("tags").cloned().unwrap_or_else(|| json!([]));
    transaction.execute(
        "INSERT INTO memo_revisions (id, memo_id, revision, title, content_json, content_markdown, content_hash, created_by, created_at, tags_json, content_text) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, strftime('%Y-%m-%dT%H:%M:%fZ','now'), ?9, ?10)",
        rusqlite::params![
            now_id("revision_local"), memo_id,
            memo.get("revision").and_then(Value::as_i64).unwrap_or(0),
            memo.get("title").and_then(Value::as_str), content_json.to_string(),
            memo.get("contentMarkdown").and_then(Value::as_str).unwrap_or(""),
            memo.get("contentHash").and_then(Value::as_str).unwrap_or(""), created_by,
            tags.to_string(), memo.get("contentText").and_then(Value::as_str).unwrap_or(""),
        ],
    ).map(|_| ()).map_err(|e| e.to_string())
}

fn revision_value(
    database: &Connection,
    memo_id: &str,
    revision_id: &str,
) -> Result<Value, String> {
    database.query_row(
        "SELECT id, memo_id, revision, title, tags_json, content_json, content_markdown, content_text, content_hash, created_by, created_at FROM memo_revisions WHERE id = ?1 AND memo_id = ?2",
        rusqlite::params![revision_id, memo_id],
        |row| {
            let tags: String = row.get(4)?;
            let content_json: String = row.get(5)?;
            Ok(json!({
                "id": row.get::<_, String>(0)?, "memoId": row.get::<_, String>(1)?, "revision": row.get::<_, i64>(2)?,
                "title": row.get::<_, Option<String>>(3)?, "tags": tags_from_json(&tags),
                "contentJson": serde_json::from_str::<Value>(&content_json).unwrap_or_else(|_| json!({"type":"doc","content":[]})),
                "contentMarkdown": row.get::<_, String>(6)?, "contentText": row.get::<_, String>(7)?,
                "contentHash": row.get::<_, String>(8)?, "createdBy": row.get::<_, String>(9)?, "createdAt": row.get::<_, String>(10)?,
            }))
        },
    ).map_err(|e| e.to_string())
}

pub(crate) fn list_memo_revisions(database: &Connection, params: &Value) -> Result<Value, String> {
    let memo_id = string_param(params, "memoId")?;
    let limit = params
        .get("limit")
        .and_then(Value::as_i64)
        .unwrap_or(100)
        .clamp(1, 200);
    let mut statement = database.prepare("SELECT id, memo_id, revision, title, tags_json, content_json, content_markdown, content_text, content_hash, created_by, created_at FROM memo_revisions WHERE memo_id = ?1 ORDER BY revision DESC, created_at DESC LIMIT ?2").map_err(|e| e.to_string())?;
    let rows = statement.query_map(rusqlite::params![memo_id, limit], |row| {
        let tags: String = row.get(4)?;
        let content_json: String = row.get(5)?;
        Ok(json!({
            "id": row.get::<_, String>(0)?, "memoId": row.get::<_, String>(1)?, "revision": row.get::<_, i64>(2)?,
            "title": row.get::<_, Option<String>>(3)?, "tags": tags_from_json(&tags),
            "contentJson": serde_json::from_str::<Value>(&content_json).unwrap_or_else(|_| json!({"type":"doc","content":[]})),
            "contentMarkdown": row.get::<_, String>(6)?, "contentText": row.get::<_, String>(7)?,
            "contentHash": row.get::<_, String>(8)?, "createdBy": row.get::<_, String>(9)?, "createdAt": row.get::<_, String>(10)?,
        }))
    }).map_err(|e| e.to_string())?;
    let revisions: Result<Vec<_>, _> = rows.collect();
    Ok(json!({ "revisions": revisions.map_err(|e| e.to_string())? }))
}

pub(crate) fn cache_memo_revision(database: &Connection, params: &Value) -> Result<Value, String> {
    let revision = params
        .get("revision")
        .ok_or_else(|| "Missing revision".to_owned())?;
    let memo_id = string_param(revision, "memoId")?;
    let revision_id = string_param(revision, "id")?;
    let content_json = revision
        .get("contentJson")
        .cloned()
        .unwrap_or_else(|| json!({"type":"doc","content":[]}));
    let tags = revision.get("tags").cloned().unwrap_or_else(|| json!([]));
    database.execute(
        "INSERT INTO memo_revisions (id, memo_id, revision, title, content_json, content_markdown, content_hash, created_by, created_at, tags_json, content_text) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11) ON CONFLICT(id) DO UPDATE SET memo_id=excluded.memo_id, revision=excluded.revision, title=excluded.title, content_json=excluded.content_json, content_markdown=excluded.content_markdown, content_hash=excluded.content_hash, created_by=excluded.created_by, created_at=excluded.created_at, tags_json=excluded.tags_json, content_text=excluded.content_text",
        rusqlite::params![
            revision_id, memo_id, revision.get("revision").and_then(Value::as_i64).unwrap_or(0),
            revision.get("title").and_then(Value::as_str), content_json.to_string(),
            revision.get("contentMarkdown").and_then(Value::as_str).unwrap_or(""),
            revision.get("contentHash").and_then(Value::as_str).unwrap_or(""),
            revision.get("createdBy").and_then(Value::as_str).unwrap_or("remote"),
            revision.get("createdAt").and_then(Value::as_str).unwrap_or(""), tags.to_string(),
            revision.get("contentText").and_then(Value::as_str).unwrap_or(""),
        ],
    ).map_err(|e| e.to_string())?;
    Ok(json!({ "ok": true }))
}

pub(crate) fn create_memo(database: &Connection, params: &Value) -> Result<Value, String> {
    let notebook_id = string_param(params, "notebookId")?;
    let title = params
        .get("title")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_owned();
    let markdown = params
        .get("contentMarkdown")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();
    let tags = params.get("tags").cloned().unwrap_or_else(|| json!([]));
    let content_json = params
        .get("contentJson")
        .cloned()
        .unwrap_or_else(|| markdown_doc(&markdown));
    let content_json_text = content_json.to_string();
    let text = params
        .get("contentText")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .unwrap_or_else(|| markdown.lines().collect::<Vec<_>>().join(" "));
    let id = now_id("memo_local");
    let hash = content_hash(&markdown, &content_json_text);
    let tx = database
        .unchecked_transaction()
        .map_err(|e| e.to_string())?;
    tx.execute("INSERT INTO memos (id, notebook_id, title, excerpt, tags_json, created_by, updated_by) VALUES (?1, ?2, ?3, ?4, ?5, 'desktop', 'desktop')", rusqlite::params![id, notebook_id, if title.is_empty() { None } else { Some(title.clone()) }, text.chars().take(180).collect::<String>(), tags.to_string()]).map_err(|e| e.to_string())?;
    tx.execute("INSERT INTO memo_contents (memo_id, content_json, content_markdown, content_text, content_hash) VALUES (?1, ?2, ?3, ?4, ?5)", rusqlite::params![id, content_json_text, markdown, text, hash]).map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    let memo = memo_value(database, &id, true)?;
    enqueue_change(
        database,
        "memo.create",
        &id,
        &json!({
            "temporaryId": id, "notebookId": notebook_id, "title": title, "contentJson": content_json,
            "contentMarkdown": markdown,
            "tags": tags, "createdAt": memo.get("createdAt").and_then(Value::as_str).unwrap_or(""),
            "updatedAt": memo.get("updatedAt").and_then(Value::as_str).unwrap_or("")
        }),
    )?;
    Ok(memo)
}

pub(crate) fn update_memo(database: &Connection, params: &Value) -> Result<Value, String> {
    let memo_id = string_param(params, "memoId")?;
    let mut previous = memo_value(database, &memo_id, true)?;
    let requested_revision = params
        .get("expectedRevision")
        .and_then(Value::as_i64)
        .unwrap_or(0);
    let requested_content_hash = params
        .get("expectedContentHash")
        .and_then(Value::as_str)
        .unwrap_or("");
    // A freshly-created desktop note changes from its local id/revision 0 to
    // the server id/revision while the editor is still live. If an autosave
    // was already scheduled, translate that one known local base to the exact
    // create acknowledgement instead of misclassifying our own create as a
    // remote edit. The marker retains both sides of the mapping, so a genuine
    // later remote revision still conflicts normally.
    let (expected_revision, expected_content_hash, consumed_remap_base) =
        resolve_remapped_memo_base(
            database,
            &memo_id,
            requested_revision,
            requested_content_hash,
        );
    let title = params
        .get("title")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_owned();
    let content_json = params.get("contentJson").cloned().unwrap_or_else(|| {
        markdown_doc(
            params
                .get("contentMarkdown")
                .and_then(Value::as_str)
                .unwrap_or(""),
        )
    });
    let content_json_text = content_json.to_string();
    let markdown = params
        .get("contentMarkdown")
        .and_then(Value::as_str)
        .or_else(|| previous.get("contentMarkdown").and_then(Value::as_str))
        .unwrap_or("")
        .to_owned();
    let text = params
        .get("contentText")
        .and_then(Value::as_str)
        .unwrap_or(&markdown)
        .to_owned();
    let tags = params.get("tags").cloned().unwrap_or_else(|| json!([]));
    let hash = content_hash(&markdown, &content_json_text);
    let tx = database
        .unchecked_transaction()
        .map_err(|e| e.to_string())?;
    let guarded = params.get("expectedLocalSnapshot");
    if let Some(expected) = guarded {
        previous = memo_value(&tx, &memo_id, true)?;
        let fields = [
            "revision",
            "contentHash",
            "title",
            "tags",
            "contentMarkdown",
            "contentJson",
        ];
        if previous
            .get("isDeleted")
            .and_then(Value::as_bool)
            .unwrap_or(false)
            || fields
                .iter()
                .any(|key| expected.get(*key).is_none() || previous.get(*key) != expected.get(*key))
        {
            return Err(
                "NOTE_CONFLICT: The note changed locally. Read it again before editing.".to_owned(),
            );
        }
        let conflicts: i64 = tx.query_row(
            "SELECT COUNT(*) FROM _edgeever_sidecar_outbox WHERE entity_id = ?1 AND status = 'conflict'",
            [&memo_id], |row| row.get(0),
        ).map_err(|e| e.to_string())?;
        if conflicts > 0 {
            return Err(
                "NOTE_CONFLICT: Resolve the note's sync conflict before editing from a plugin."
                    .to_owned(),
            );
        }
    }
    insert_revision(&tx, &previous, "desktop")?;
    let changed = tx.execute("UPDATE memos SET title = ?2, excerpt = ?3, tags_json = ?4, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_by = 'desktop' WHERE id = ?1 AND is_deleted = 0", rusqlite::params![memo_id, if title.is_empty() { None } else { Some(title) }, text.chars().take(180).collect::<String>(), tags.to_string()]).map_err(|e| e.to_string())?;
    if changed == 0 {
        return Err(format!("Memo not found or deleted: {memo_id}"));
    }
    // `revision` is the last acknowledged cloud revision, not a counter for
    // local autosaves. Advancing it here makes several saves on one device
    // look newer than the cloud and produces a false revision conflict once
    // the coalesced outbox item is synced.
    tx.execute("UPDATE memo_contents SET content_json = ?2, content_markdown = ?3, content_text = ?4, content_hash = ?5, shared_table_revision = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE memo_id = ?1", rusqlite::params![memo_id, content_json_text, markdown, text, hash]).map_err(|e| e.to_string())?;
    let payload = json!({
        "memoId": memo_id, "expectedRevision": expected_revision,
        "expectedContentHash": expected_content_hash,
        "title": params.get("title").and_then(Value::as_str).unwrap_or(""),
        "contentJson": content_json, "contentMarkdown": markdown, "tags": tags,
        "tableBase": params.get("tableBase")
    });
    // Plugin edits commit the memo, history and outbox together. Ordinary editor
    // writes retain their established behavior.
    if guarded.is_some() {
        enqueue_change(&tx, "memo.update", &memo_id, &payload)?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    if guarded.is_none() {
        enqueue_change(database, "memo.update", &memo_id, &payload)?;
    }
    if consumed_remap_base {
        database
            .execute(
                "DELETE FROM _edgeever_sidecar_meta WHERE key = ?1",
                [memo_remap_base_key(&memo_id)],
            )
            .map_err(|e| e.to_string())?;
    }
    memo_value(database, &memo_id, true)
}

pub(crate) fn delete_memo(database: &Connection, params: &Value) -> Result<Value, String> {
    let memo_id = string_param(params, "memoId")?;
    if bool_param(params, "cancelPendingCreate", false) {
        if !bool_param(params, "permanent", false) || !memo_id.starts_with("memo_local_") {
            return Err("Only an unsynced local memo can be cancelled".to_owned());
        }
        let tx = database
            .unchecked_transaction()
            .map_err(|e| e.to_string())?;
        let pending_create: i64 = tx.query_row(
            "SELECT COUNT(*) FROM _edgeever_sidecar_outbox WHERE kind = 'memo.create' AND entity_id = ?1 AND status = 'pending'",
            [&memo_id],
            |row| row.get(0),
        ).map_err(|e| e.to_string())?;
        let other_changes: i64 = tx.query_row(
            "SELECT COUNT(*) FROM _edgeever_sidecar_outbox WHERE entity_id = ?1 AND kind <> 'memo.create'",
            [&memo_id],
            |row| row.get(0),
        ).map_err(|e| e.to_string())?;
        if pending_create != 1 || other_changes != 0 {
            return Err("Local memo cannot be cancelled after synchronization started".to_owned());
        }
        let deleted = tx
            .execute("DELETE FROM memos WHERE id = ?1", [&memo_id])
            .map_err(|e| e.to_string())?;
        if deleted != 1 {
            return Err("Local memo no longer exists".to_owned());
        }
        tx.execute(
            "DELETE FROM _edgeever_sidecar_outbox WHERE kind = 'memo.create' AND entity_id = ?1 AND status = 'pending'",
            [&memo_id],
        ).map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        return Ok(json!({ "ok": true }));
    }
    if bool_param(params, "permanent", false) {
        database
            .execute("DELETE FROM memos WHERE id = ?1", [&memo_id])
            .map_err(|e| e.to_string())?;
    } else {
        database.execute("UPDATE memos SET is_deleted = 1, deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?1", [&memo_id]).map_err(|e| e.to_string())?;
    }
    enqueue_change(
        database,
        "memo.delete",
        &memo_id,
        &json!({ "memoId": memo_id, "permanent": bool_param(params, "permanent", false) }),
    )?;
    Ok(json!({ "ok": true }))
}

pub(crate) fn restore_memo(database: &Connection, params: &Value) -> Result<Value, String> {
    let memo_id = string_param(params, "memoId")?;
    let tx = database
        .unchecked_transaction()
        .map_err(|e| e.to_string())?;
    let original_notebook_id: String = tx
        .query_row(
            "SELECT notebook_id FROM memos WHERE id = ?1",
            [&memo_id],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    let notebook_id = resolve_active_notebook_id(&tx, &original_notebook_id)?;
    tx.execute(
        "UPDATE memos SET notebook_id = ?1, is_deleted = 0, deleted_at = NULL,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?2",
        rusqlite::params![notebook_id, memo_id],
    )
    .map_err(|e| e.to_string())?;
    enqueue_change(&tx, "memo.restore", &memo_id, &json!({ "memoId": memo_id }))?;
    tx.commit().map_err(|e| e.to_string())?;
    memo_value(database, &memo_id, true)
}

pub(crate) fn restore_memo_revision(
    database: &Connection,
    params: &Value,
) -> Result<Value, String> {
    let memo_id = string_param(params, "memoId")?;
    let revision_id = string_param(params, "revisionId")?;
    let current = memo_value(database, &memo_id, true)?;
    let revision = revision_value(database, &memo_id, &revision_id)?;
    let title = revision
        .get("title")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_owned();
    let content_json = revision
        .get("contentJson")
        .cloned()
        .unwrap_or_else(|| json!({"type":"doc","content":[]}));
    let content_json_text = content_json.to_string();
    let markdown = revision
        .get("contentMarkdown")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_owned();
    let text = revision
        .get("contentText")
        .and_then(Value::as_str)
        .unwrap_or(&markdown)
        .to_owned();
    let tags = revision.get("tags").cloned().unwrap_or_else(|| json!([]));
    let hash = content_hash(&markdown, &content_json_text);
    let next_revision = current.get("revision").and_then(Value::as_i64).unwrap_or(0) + 1;
    let tx = database
        .unchecked_transaction()
        .map_err(|e| e.to_string())?;
    insert_revision(&tx, &current, "desktop")?;
    tx.execute("UPDATE memos SET title = ?2, excerpt = ?3, tags_json = ?4, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_by = 'desktop' WHERE id = ?1", rusqlite::params![memo_id, if title.is_empty() { None } else { Some(title.clone()) }, text.chars().take(180).collect::<String>(), tags.to_string()]).map_err(|e| e.to_string())?;
    tx.execute("UPDATE memo_contents SET content_json = ?2, content_markdown = ?3, content_text = ?4, content_hash = ?5, revision = ?6, shared_table_revision = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE memo_id = ?1", rusqlite::params![memo_id, content_json_text, markdown, text, hash, next_revision]).map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    enqueue_change(
        database,
        "memo.update",
        &memo_id,
        &json!({
            "memoId": memo_id, "expectedRevision": current.get("revision").and_then(Value::as_i64).unwrap_or(0),
            "expectedContentHash": current.get("contentHash").and_then(Value::as_str).unwrap_or(""),
            "title": title, "contentJson": content_json, "contentMarkdown": markdown, "tags": tags,
        }),
    )?;
    memo_value(database, &memo_id, true).map(|memo| json!({ "memo": memo }))
}
