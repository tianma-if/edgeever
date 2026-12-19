use rusqlite::{params_from_iter, types::Value as SqlValue, Connection};
use serde_json::{json, Value};
use std::collections::HashSet;

use crate::note_summary::note_list_metadata;
use crate::sync::resolve_active_notebook_id;
use crate::{
    bool_param, content_hash, enqueue_change, markdown_doc, memo_remap_base_key, now_id,
    resolve_remapped_memo_base, string_param, tags_from_json,
};

fn summary_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<Value> {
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

pub(crate) fn move_memos(database: &Connection, params: &Value) -> Result<Value, String> {
    let notebook_id = string_param(params, "notebookId")?;
    let memo_ids = params
        .get("memoIds")
        .and_then(Value::as_array)
        .ok_or_else(|| "Missing memoIds array".to_owned())?;
    if memo_ids.is_empty() {
        return Ok(json!({ "ok": true, "moved": 0, "movedMemoIds": [] }));
    }
    let exists: bool = database
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM notebooks WHERE id = ?1 AND is_deleted = 0)",
            [&notebook_id],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    if !exists {
        return Err(format!("Notebook not found: {notebook_id}"));
    }
    let tx = database
        .unchecked_transaction()
        .map_err(|e| e.to_string())?;
    let mut moved_ids = Vec::new();
    for memo_id in memo_ids {
        if let Some(id) = memo_id.as_str() {
            let count = tx.execute("UPDATE memos SET notebook_id = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_by = 'desktop' WHERE id = ?2 AND is_deleted = 0", rusqlite::params![notebook_id, id]).map_err(|e| e.to_string())?;
            if count > 0 {
                moved_ids.push(id);
            }
        }
    }
    enqueue_change(&tx, "memo.move", &notebook_id, params)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(json!({ "ok": true, "moved": moved_ids.len(), "movedMemoIds": moved_ids }))
}

pub(crate) fn delete_memos(database: &Connection, params: &Value) -> Result<Value, String> {
    let memo_ids = params
        .get("memoIds")
        .and_then(Value::as_array)
        .ok_or_else(|| "Missing memoIds array".to_owned())?;
    let permanent = bool_param(params, "permanent", false);
    if memo_ids.is_empty() {
        return Ok(json!({ "ok": true, "deleted": 0 }));
    }
    let tx = database
        .unchecked_transaction()
        .map_err(|e| e.to_string())?;
    let mut deleted = 0;
    for memo_id in memo_ids {
        let Some(id) = memo_id.as_str() else { continue };
        if permanent {
            tx.execute("DELETE FROM resources WHERE memo_id = ?1", [id])
                .map_err(|e| e.to_string())?;
            deleted += tx
                .execute("DELETE FROM memos WHERE id = ?1 AND is_deleted = 1", [id])
                .map_err(|e| e.to_string())?;
        } else {
            deleted += tx.execute("UPDATE memos SET is_deleted = 1, deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?1 AND is_deleted = 0", [id]).map_err(|e| e.to_string())?;
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    enqueue_change(database, "memo.deleteBatch", "batch", params)?;
    Ok(json!({ "ok": true, "deleted": deleted }))
}

pub(crate) fn empty_trash(database: &Connection) -> Result<Value, String> {
    let tx = database
        .unchecked_transaction()
        .map_err(|e| e.to_string())?;
    let memo_ids: Vec<String> = tx
        .prepare("SELECT id FROM memos WHERE is_deleted = 1")
        .map_err(|e| e.to_string())?
        .query_map([], |row| row.get(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<_, _>>()
        .map_err(|e| e.to_string())?;
    tx.execute(
        "DELETE FROM resources WHERE memo_id IN (SELECT id FROM memos WHERE is_deleted = 1)",
        [],
    )
    .map_err(|e| e.to_string())?;
    let deleted = tx
        .execute("DELETE FROM memos WHERE is_deleted = 1", [])
        .map_err(|e| e.to_string())?;
    enqueue_change(
        &tx,
        "memo.emptyTrash",
        "trash",
        &json!({ "memoIds": memo_ids }),
    )?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(json!({ "ok": true, "deleted": deleted, "deletedMemoIds": memo_ids }))
}

pub(crate) fn pin_memos(database: &Connection, params: &Value) -> Result<Value, String> {
    let memo_ids = params
        .get("memoIds")
        .and_then(Value::as_array)
        .ok_or_else(|| "Missing memoIds array".to_owned())?;
    let is_pinned = bool_param(params, "isPinned", false);
    let tx = database
        .unchecked_transaction()
        .map_err(|e| e.to_string())?;
    let mut updated = 0;
    for memo_id in memo_ids {
        if let Some(id) = memo_id.as_str() {
            updated += tx.execute("UPDATE memos SET is_pinned = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_by = 'desktop' WHERE id = ?2 AND is_deleted = 0", rusqlite::params![is_pinned as i64, id]).map_err(|e| e.to_string())?;
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    enqueue_change(database, "memo.pinBatch", "batch", params)?;
    Ok(json!({ "ok": true, "updated": updated }))
}

pub(crate) fn merge_memos(database: &Connection, params: &Value) -> Result<Value, String> {
    let memo_ids = params
        .get("memoIds")
        .and_then(Value::as_array)
        .ok_or_else(|| "Missing memoIds array".to_owned())?;
    let ids: Vec<String> = memo_ids
        .iter()
        .filter_map(Value::as_str)
        .map(str::to_owned)
        .collect();
    if ids.len() < 2 {
        return Err("At least two memos are required to merge".to_owned());
    }
    let prepared = params.get("preparedContent");
    let snapshots = match prepared {
        Some(content) => Some(
            content
                .get("sources")
                .and_then(Value::as_array)
                .filter(|sources| sources.len() == ids.len())
                .ok_or_else(|| "Missing source snapshots for merge".to_owned())?,
        ),
        None => None,
    };
    let target_notebook = params
        .get("notebookId")
        .and_then(Value::as_str)
        .map(str::to_owned);
    let mut first_notebook_id: Option<String> = None;
    let mut titles = Vec::new();
    let mut markdowns = Vec::new();
    let mut tags = Vec::<String>::new();
    let tx = database
        .unchecked_transaction()
        .map_err(|e| e.to_string())?;
    for (index, id) in ids.iter().enumerate() {
        let (title, notebook_id, markdown, tags_json, content_text, content_json, revision, hash) =
            tx.query_row(
                "SELECT m.title, m.notebook_id, c.content_markdown, m.tags_json,
                        c.content_text, c.content_json, c.revision, c.content_hash
                   FROM memos m JOIN memo_contents c ON c.memo_id = m.id
                  WHERE m.id = ?1 AND m.is_deleted = 0",
                [id],
                |row| {
                    Ok((
                        row.get::<_, Option<String>>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                        row.get::<_, String>(3)?,
                        row.get::<_, String>(4)?,
                        row.get::<_, String>(5)?,
                        row.get::<_, i64>(6)?,
                        row.get::<_, String>(7)?,
                    ))
                },
            )
            .map_err(|e| e.to_string())?;
        if let Some(snapshots) = snapshots {
            let snapshot = &snapshots[index];
            if snapshot.get("id").and_then(Value::as_str) != Some(id.as_str())
                || snapshot.get("revision").and_then(Value::as_i64) != Some(revision)
                || snapshot.get("contentHash").and_then(Value::as_str) != Some(hash.as_str())
            {
                return Err("A source note changed while merging. Please try again.".to_owned());
            }
        } else {
            markdowns.push(resolve_sidecar_merge_markdown(
                &markdown,
                &content_text,
                &content_json,
            )?);
        }
        if first_notebook_id.is_none() {
            first_notebook_id = Some(notebook_id);
        }
        if let Some(title) = title {
            if !title.trim().is_empty() {
                titles.push(title);
            }
        }
        let memo_tags: Vec<String> = serde_json::from_str(&tags_json).unwrap_or_default();
        tags.extend(memo_tags);
    }
    let notebook_id = target_notebook.or(first_notebook_id).unwrap_or_default();
    if notebook_id.is_empty() {
        return Err("Target notebook not found".to_owned());
    }
    let title = params
        .get("title")
        .and_then(Value::as_str)
        .filter(|value| !value.trim().is_empty())
        .map(|value| value.trim().to_owned())
        .or_else(|| resolve_custom_merge_title(titles.iter().map(String::as_str)))
        .unwrap_or_default();
    tags.sort();
    tags.dedup();
    let (content_json_text, markdown, content_text) = if let Some(prepared) = prepared {
        let doc = prepared
            .get("contentJson")
            .filter(|doc| {
                doc.get("type").and_then(Value::as_str) == Some("doc")
                    && doc
                        .get("content")
                        .and_then(Value::as_array)
                        .is_some_and(|nodes| !nodes.is_empty())
            })
            .ok_or_else(|| "Invalid prepared merge document".to_owned())?;
        (
            doc.to_string(),
            string_param(prepared, "contentMarkdown")?,
            string_param(prepared, "contentText")?,
        )
    } else {
        let markdown = markdowns.join("\n\n<!-- edgeever:merge-divider -->\n\n---\n\n");
        let mut content = Vec::new();
        for (index, section) in markdowns.iter().enumerate() {
            if index > 0 {
                content.push(json!({ "type": "edgeeverMergeDivider" }));
            }
            if let Some(nodes) = markdown_doc(section)
                .get("content")
                .and_then(Value::as_array)
            {
                content.extend(nodes.iter().cloned());
            }
        }
        let content_text = markdowns
            .iter()
            .flat_map(|section| section.lines())
            .collect::<Vec<_>>()
            .join(" ");
        (
            json!({ "type": "doc", "content": content }).to_string(),
            markdown,
            content_text,
        )
    };
    let id = now_id("memo_local");
    let source_ids = serde_json::to_string(&ids).unwrap_or_else(|_| "[]".to_owned());
    tx.execute("INSERT INTO memos (id, notebook_id, title, excerpt, tags_json, source_memo_ids, merge_source_count, created_by, updated_by) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'desktop', 'desktop')", rusqlite::params![id, notebook_id, if title.is_empty() { None } else { Some(title.clone()) }, content_text.chars().take(180).collect::<String>(), serde_json::to_string(&tags).unwrap_or_else(|_| "[]".to_owned()), source_ids, ids.len() as i64]).map_err(|e| e.to_string())?;
    tx.execute("INSERT INTO memo_contents (memo_id, content_json, content_markdown, content_text, content_hash) VALUES (?1, ?2, ?3, ?4, ?5)", rusqlite::params![id, content_json_text, markdown, content_text, content_hash(&markdown, &content_json_text)]).map_err(|e| e.to_string())?;
    for source_id in &ids {
        tx.execute("UPDATE memos SET is_deleted = 1, deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), merged_into_memo_id = ?1, merged_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?2", rusqlite::params![id, source_id]).map_err(|e| e.to_string())?;
        tx.execute("UPDATE resources SET original_memo_id = COALESCE(original_memo_id, memo_id), memo_id = ?1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE memo_id = ?2", rusqlite::params![id, source_id]).map_err(|e| e.to_string())?;
    }
    enqueue_change(
        &tx,
        "memo.merge",
        &id,
        &json!({ "memoIds": ids, "notebookId": notebook_id, "title": title, "temporaryId": id }),
    )?;
    tx.commit().map_err(|e| e.to_string())?;
    memo_value(database, &id, true).map(|memo| json!({ "memo": memo }))
}

pub(crate) fn resolve_custom_merge_title<'a>(
    titles: impl IntoIterator<Item = &'a str>,
) -> Option<String> {
    titles
        .into_iter()
        .map(str::trim)
        .find(|title| !title.is_empty() && *title != "无标题笔记")
        .map(str::to_owned)
}

pub(crate) fn resolve_sidecar_merge_markdown(
    markdown: &str,
    content_text: &str,
    content_json: &str,
) -> Result<String, String> {
    if !markdown.trim().is_empty() {
        return Ok(markdown.to_owned());
    }

    if !content_text.trim().is_empty() {
        return Ok(content_text.to_owned());
    }

    let content: Value = serde_json::from_str(content_json).unwrap_or(Value::Null);
    if sidecar_doc_has_non_text_content(&content) {
        return Err(
            "Source note content could not be recovered safely. Merge was cancelled.".to_owned(),
        );
    }

    Ok(String::new())
}

fn sidecar_doc_has_non_text_content(value: &Value) -> bool {
    let node_type = value.get("type").and_then(Value::as_str).unwrap_or("");
    if matches!(
        node_type,
        "image"
            | "table"
            | "codeBlock"
            | "bulletList"
            | "orderedList"
            | "blockquote"
            | "horizontalRule"
            | "edgeeverThemeBlock"
    ) {
        return true;
    }

    value
        .get("content")
        .and_then(Value::as_array)
        .is_some_and(|children| children.iter().any(sidecar_doc_has_non_text_content))
}

const HAYSTACK_SQL: &str = "lower(COALESCE(NULLIF(m.title, ''), '无标题笔记') || ' ' || m.excerpt || ' ' || c.content_text || ' ' || m.tags_json)";

struct MemoSearchPlan {
    strict_tokens: Vec<String>,
    relaxed_groups: Vec<Vec<String>>,
    coverage_terms: Vec<String>,
}

fn is_cjk_char(ch: char) -> bool {
    matches!(
        ch as u32,
        0x3040..=0x309F
            | 0x30A0..=0x30FF
            | 0x3400..=0x4DBF
            | 0x4E00..=0x9FFF
            | 0xAC00..=0xD7AF
            | 0xF900..=0xFAFF
            | 0x20000..=0x2A6DF
            | 0x2A700..=0x2B73F
            | 0x2B740..=0x2B81F
            | 0x2B820..=0x2CEAF
            | 0x2CEB0..=0x2EBEF
            | 0x30000..=0x3134F
    )
}

fn is_word_char(ch: char) -> bool {
    ch.is_alphanumeric() || ch == '_'
}

fn dedup_tokens(tokens: impl IntoIterator<Item = String>, limit: usize) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw in tokens {
        let normalized = raw.trim().to_lowercase();
        if normalized.is_empty() || !seen.insert(normalized.clone()) {
            continue;
        }
        out.push(normalized);
        if out.len() >= limit {
            break;
        }
    }
    out
}

fn dedup_groups(groups: Vec<Vec<String>>) -> Vec<Vec<String>> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for group in groups {
        let clean = dedup_tokens(group, 8);
        if clean.is_empty() {
            continue;
        }
        let key = clean.join("\0");
        if !seen.insert(key) {
            continue;
        }
        out.push(clean);
        if out.len() >= 12 {
            break;
        }
    }
    out
}

fn fallback_search_plan(raw_query: &str) -> Option<MemoSearchPlan> {
    let trimmed = raw_query.trim();
    if trimmed.is_empty() {
        return None;
    }

    // Split into contiguous word chunks, separating CJK runs from non-CJK alphanumeric runs.
    let mut parts: Vec<(String, bool)> = Vec::new();
    let mut current = String::new();
    let mut current_cjk: Option<bool> = None;

    for ch in trimmed.chars() {
        if !is_word_char(ch) {
            if !current.is_empty() {
                parts.push((std::mem::take(&mut current), current_cjk.unwrap_or(false)));
                current_cjk = None;
            }
            continue;
        }
        let cjk = is_cjk_char(ch);
        if let Some(prev_cjk) = current_cjk {
            if prev_cjk != cjk {
                parts.push((std::mem::take(&mut current), prev_cjk));
            }
        }
        current.push(ch);
        current_cjk = Some(cjk);
    }
    if !current.is_empty() {
        parts.push((current, current_cjk.unwrap_or(false)));
    }

    let strict_tokens = dedup_tokens(parts.iter().map(|(part, _)| part.clone()), 16);
    if strict_tokens.is_empty() {
        let literal = trimmed.to_lowercase();
        return Some(MemoSearchPlan {
            strict_tokens: vec![literal.clone()],
            relaxed_groups: Vec::new(),
            coverage_terms: vec![literal],
        });
    }

    let mut relaxed_groups = Vec::new();
    let mut coverage_terms = strict_tokens.clone();

    if strict_tokens.len() > 1 {
        relaxed_groups = strict_tokens
            .iter()
            .map(|token| vec![token.clone()])
            .collect();
    } else if parts.len() == 1 && parts[0].1 {
        let chars: Vec<char> = strict_tokens[0].chars().collect();
        if chars.len() >= 3 {
            let mut bigrams = Vec::new();
            for pair in chars.windows(2) {
                bigrams.push(pair.iter().collect::<String>());
            }
            let uniq_bigrams = dedup_tokens(bigrams, 12);
            if uniq_bigrams.len() > 1 {
                relaxed_groups = uniq_bigrams.iter().map(|b| vec![b.clone()]).collect();
                coverage_terms = uniq_bigrams;
            }
        }
    }

    let relaxed_groups = dedup_groups(relaxed_groups);
    let is_redundant = relaxed_groups.is_empty()
        || (relaxed_groups.len() == 1
            && relaxed_groups[0].len() == strict_tokens.len()
            && relaxed_groups[0].iter().all(|t| strict_tokens.contains(t)));

    Some(MemoSearchPlan {
        strict_tokens,
        relaxed_groups: if is_redundant {
            Vec::new()
        } else {
            relaxed_groups
        },
        coverage_terms: dedup_tokens(coverage_terms, 12),
    })
}

fn parse_search_plan(params: &Value, q: &str) -> Option<MemoSearchPlan> {
    if q.trim().is_empty() {
        return None;
    }

    if let Some(plan) = params.get("searchPlan").and_then(Value::as_object) {
        let strict_tokens = plan
            .get("strictTokens")
            .and_then(Value::as_array)
            .map(|items| {
                dedup_tokens(
                    items.iter().filter_map(Value::as_str).map(str::to_owned),
                    16,
                )
            })
            .unwrap_or_default();

        if !strict_tokens.is_empty() {
            let raw_relaxed = plan
                .get("relaxedGroups")
                .and_then(Value::as_array)
                .map(|groups| {
                    groups
                        .iter()
                        .filter_map(Value::as_array)
                        .map(|group| {
                            group
                                .iter()
                                .filter_map(Value::as_str)
                                .map(str::to_owned)
                                .collect::<Vec<_>>()
                        })
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            let relaxed_groups = dedup_groups(raw_relaxed);
            let is_redundant = relaxed_groups.is_empty()
                || (relaxed_groups.len() == 1
                    && relaxed_groups[0].len() == strict_tokens.len()
                    && relaxed_groups[0].iter().all(|t| strict_tokens.contains(t)));

            let parsed_coverage = plan
                .get("coverageTerms")
                .and_then(Value::as_array)
                .map(|items| {
                    dedup_tokens(
                        items.iter().filter_map(Value::as_str).map(str::to_owned),
                        12,
                    )
                })
                .unwrap_or_default();
            let coverage_terms = if parsed_coverage.is_empty() {
                strict_tokens.iter().take(12).cloned().collect()
            } else {
                parsed_coverage
            };

            return Some(MemoSearchPlan {
                strict_tokens,
                relaxed_groups: if is_redundant {
                    Vec::new()
                } else {
                    relaxed_groups
                },
                coverage_terms,
            });
        }
    }

    fallback_search_plan(q)
}

#[allow(clippy::too_many_arguments)]
fn ordered_memo_page(
    database: &Connection,
    notebooks: Option<String>,
    hidden: bool,
    filter: &str,
    order: &str,
    offset: i64,
    limit: i64,
    include_total: bool,
) -> rusqlite::Result<Value> {
    // One ordered ID list per connection. Writes, including sync and preference
    // changes, invalidate the list before the next offset can use it.
    database.execute_batch(
        "CREATE TEMP TABLE IF NOT EXISTS all_notes_order (id TEXT NOT NULL);
         CREATE TEMP TABLE IF NOT EXISTS all_notes_state (query TEXT, revision INTEGER, total INTEGER);",
    )?;
    let scope = if notebooks.is_some() {
        "m.notebook_id IN (SELECT value FROM json_each(?1))"
    } else {
        "m.notebook_id NOT IN (SELECT notebook_id FROM all_notes_hidden_notebooks WHERE user_id = 'local')"
    };
    let visibility = if hidden {
        "AND (m.row_record_id IS NULL OR m.row_table_id IS NULL OR m.row_table_id NOT IN (SELECT value FROM json_each(?)))"
    } else {
        ""
    };
    let query = format!(
        "INSERT INTO all_notes_order(id)
         SELECT m.id FROM memos m JOIN memo_contents c ON c.memo_id = m.id
         WHERE m.is_deleted = 0 {filter}
           AND {scope} {visibility}
         ORDER BY m.is_pinned DESC, {order}"
    );
    let cache_key = format!("{query} {:?}", notebooks);
    let cached: Option<i64> = database.query_row(
        "SELECT MAX(total) FROM all_notes_state WHERE query = ?1 AND revision = total_changes()",
        [&cache_key],
        |row| row.get(0),
    )?;
    let total = if let Some(total) = cached {
        total
    } else {
        let tx = database.unchecked_transaction()?;
        tx.execute_batch("DELETE FROM all_notes_order; DELETE FROM all_notes_state;")?;
        let mut args: Vec<String> = notebooks.into_iter().collect();
        if hidden {
            let mut statement = tx.prepare(
                "SELECT p.id, c.content_markdown FROM memos p JOIN memo_contents c ON c.memo_id = p.id
                 WHERE p.is_deleted = 0 AND p.id IN
                   (SELECT row_table_id FROM memos WHERE row_table_id IS NOT NULL)",
            )?;
            let mut ids = Vec::new();
            let mut rows = statement.query([])?;
            while let Some(row) = rows.next()? {
                if crate::note_summary::has_row_entry(&row.get::<_, String>(1)?) {
                    ids.push(row.get::<_, String>(0)?);
                }
            }
            args.push(json!(ids).to_string());
        }
        let total = tx.execute(&query, params_from_iter(args))? as i64;
        // The state row itself is the final change in this transaction.
        tx.execute(
            "INSERT INTO all_notes_state VALUES (?1, total_changes() + 1, ?2)",
            rusqlite::params![cache_key, total],
        )?;
        tx.commit()?;
        total
    };
    let mut stmt = database.prepare(
        "SELECT m.id, m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned, m.is_archived, m.is_deleted,
                c.revision, m.created_at, m.updated_at, m.deleted_at, c.content_markdown, p.id AS source_id, p.title AS source_title
           FROM all_notes_order o CROSS JOIN memos m ON m.id = o.id JOIN memo_contents c ON c.memo_id = m.id
          LEFT JOIN memos p ON p.id=m.row_table_id AND p.is_deleted=0 AND m.row_record_id IS NOT NULL
          WHERE o.rowid > ?1 ORDER BY o.rowid LIMIT ?2",
    )?;
    let rows = stmt.query_map([offset, limit], summary_from_row)?;
    let memos = rows.collect::<rusqlite::Result<Vec<_>>>()?;
    let next = offset + memos.len() as i64;
    let mut result =
        json!({ "memos": memos, "nextCursor": (next < total).then(|| next.to_string()) });
    if include_total {
        result["totalCount"] = json!(total);
    }
    Ok(result)
}

pub(crate) fn list_memos(database: &Connection, params: &Value) -> Result<Value, String> {
    let trash = bool_param(params, "trash", false);
    let q = params
        .get("q")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_owned();
    let search_plan = parse_search_plan(params, &q);
    let notebook_ids = params
        .get("notebookIds")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    // A notebookIds collection represents the complete notebook subtree and
    // therefore supersedes the singular notebookId. Applying both filters
    // would reduce the subtree back to the parent notebook alone.
    let notebook_id = if notebook_ids.is_empty() {
        params.get("notebookId").and_then(Value::as_str)
    } else {
        None
    };
    let tag = params
        .get("tag")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_owned();
    let all_notes = params.get("scope").and_then(Value::as_str) == Some("all-notes")
        && notebook_ids.is_empty()
        && notebook_id.is_none()
        && q.is_empty()
        && tag.is_empty()
        && !trash;
    let notebook_ids_json = Value::Array(notebook_ids).to_string();
    let filter = match params.get("filter").and_then(Value::as_str) {
        Some("pinned") => " AND m.is_pinned = 1",
        Some("tagged") => " AND json_array_length(m.tags_json) > 0",
        Some("untagged") => " AND json_array_length(m.tags_json) = 0",
        _ => "",
    };
    let hidden = bool_param(params, "hideRowPages", false)
        && (all_notes || notebook_id.is_some() || notebook_ids_json != "[]")
        && !trash
        && q.is_empty()
        && tag.is_empty();
    let pinned_order = if trash { "" } else { "m.is_pinned DESC, " };
    let order = match params.get("sort").and_then(Value::as_str) {
        Some("updated-asc") => "m.updated_at ASC, m.id ASC",
        Some("created-desc") => "m.created_at DESC, m.id DESC",
        Some("created-asc") => "m.created_at ASC, m.id ASC",
        Some("title-asc") => {
            "(SELECT sort_key FROM memo_title_keys WHERE id=m.id) ASC, m.updated_at DESC, m.id DESC"
        }
        Some("title-desc") => {
            "(SELECT sort_key FROM memo_title_keys WHERE id=m.id) DESC, m.updated_at DESC, m.id DESC"
        }
        _ if trash => "m.deleted_at DESC, m.id DESC",
        _ => "m.updated_at DESC, m.id DESC",
    };
    let limit = params
        .get("limit")
        .and_then(Value::as_i64)
        .unwrap_or(50)
        .clamp(1, 200);
    let offset = params
        .get("offset")
        .and_then(Value::as_i64)
        .unwrap_or(0)
        .max(0);

    if all_notes || hidden {
        let scope = if all_notes {
            None
        } else {
            Some(notebook_id.map_or(notebook_ids_json, |id| json!([id]).to_string()))
        };
        return ordered_memo_page(
            database,
            scope,
            hidden,
            filter,
            order,
            offset,
            limit,
            bool_param(params, "includeTotal", true),
        )
        .map_err(|e| e.to_string());
    }

    let base_where = format!(
        "m.is_deleted = ?
            AND (? IS NULL OR m.notebook_id = ?)
            AND (? = '[]' OR m.notebook_id IN (SELECT value FROM json_each(?)))
            AND (? = '' OR EXISTS (
                SELECT 1 FROM json_each(m.tags_json) AS memo_tag
                WHERE LOWER(TRIM(CAST(memo_tag.value AS TEXT))) = LOWER(?)
            )){filter}"
    );
    let base_binds = || -> Vec<SqlValue> {
        let nb = notebook_id
            .map(|id| SqlValue::Text(id.to_owned()))
            .unwrap_or(SqlValue::Null);
        vec![
            SqlValue::Integer(trash as i64),
            nb.clone(),
            nb,
            SqlValue::Text(notebook_ids_json.clone()),
            SqlValue::Text(notebook_ids_json.clone()),
            SqlValue::Text(tag.clone()),
            SqlValue::Text(tag.clone()),
        ]
    };

    let execute_query = |search_where: Option<&str>,
                         search_binds: &[String],
                         coverage_terms: Option<&[String]>|
     -> Result<(i64, Vec<Value>), String> {
        let full_where = match search_where {
            Some(clause) => format!("{base_where} AND ({clause})"),
            None => base_where.clone(),
        };

        let mut count_params = base_binds();
        for token in search_binds {
            count_params.push(SqlValue::Text(token.clone()));
        }
        let count_query = format!(
            "SELECT COUNT(*) FROM memos m JOIN memo_contents c ON c.memo_id = m.id WHERE {full_where}"
        );
        let total: i64 = database
            .query_row(&count_query, params_from_iter(count_params), |row| {
                row.get(0)
            })
            .map_err(|e| e.to_string())?;
        if total == 0 {
            return Ok((0, Vec::new()));
        }

        let mut list_params = base_binds();
        for token in search_binds {
            list_params.push(SqlValue::Text(token.clone()));
        }
        let coverage_order = match coverage_terms {
            Some(terms) if !terms.is_empty() => {
                let expr = terms
                    .iter()
                    .map(|_| format!("CASE WHEN instr({HAYSTACK_SQL}, ?) > 0 THEN 1 ELSE 0 END"))
                    .collect::<Vec<_>>()
                    .join(" + ");
                for term in terms {
                    list_params.push(SqlValue::Text(term.clone()));
                }
                format!("({expr}) DESC, ")
            }
            _ => String::new(),
        };
        list_params.push(SqlValue::Integer(limit));
        list_params.push(SqlValue::Integer(offset));

        let query = format!(
            "SELECT m.id, m.notebook_id, m.title, m.excerpt, m.tags_json, m.is_pinned, m.is_archived, m.is_deleted,
                    c.revision, m.created_at, m.updated_at, m.deleted_at, c.content_markdown, p.id AS source_id, p.title AS source_title
               FROM memos m JOIN memo_contents c ON c.memo_id = m.id
              LEFT JOIN memos p ON p.id=m.row_table_id AND p.is_deleted=0 AND m.row_record_id IS NOT NULL
              WHERE {full_where}
              ORDER BY {coverage_order}{pinned_order}{order} LIMIT ? OFFSET ?"
        );
        let mut statement = database.prepare(&query).map_err(|e| e.to_string())?;
        let rows = statement
            .query_map(params_from_iter(list_params), summary_from_row)
            .map_err(|e| e.to_string())?;
        let memos: Result<Vec<_>, _> = rows.collect();
        Ok((total, memos.map_err(|e| e.to_string())?))
    };

    let (total, memos) = match search_plan {
        None => execute_query(None, &[], None)?,
        Some(plan) => {
            let strict_clause = plan
                .strict_tokens
                .iter()
                .map(|_| format!("instr({HAYSTACK_SQL}, ?) > 0"))
                .collect::<Vec<_>>()
                .join(" AND ");
            let (strict_total, strict_memos) =
                execute_query(Some(&strict_clause), &plan.strict_tokens, None)?;

            if strict_total > 0 || plan.relaxed_groups.is_empty() {
                (strict_total, strict_memos)
            } else {
                let mut relaxed_binds = Vec::new();
                let group_clauses = plan
                    .relaxed_groups
                    .iter()
                    .map(|group| {
                        let terms = group
                            .iter()
                            .map(|token| {
                                relaxed_binds.push(token.clone());
                                format!("instr({HAYSTACK_SQL}, ?) > 0")
                            })
                            .collect::<Vec<_>>();
                        if terms.len() == 1 {
                            terms[0].clone()
                        } else {
                            format!("({})", terms.join(" AND "))
                        }
                    })
                    .collect::<Vec<_>>()
                    .join(" OR ");
                execute_query(
                    Some(&group_clauses),
                    &relaxed_binds,
                    Some(&plan.coverage_terms),
                )?
            }
        }
    };

    let next_cursor = if offset + (memos.len() as i64) < total {
        Some((offset + memos.len() as i64).to_string())
    } else {
        None
    };
    Ok(json!({ "memos": memos, "totalCount": total, "nextCursor": next_cursor }))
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
    let mut payload = json!({
        "memoId": memo_id, "expectedRevision": expected_revision,
        "expectedContentHash": expected_content_hash,
        "title": params.get("title").and_then(Value::as_str).unwrap_or(""),
        "contentJson": content_json, "contentMarkdown": markdown, "tags": tags,
        "tableBase": params.get("tableBase")
    });
    if params
        .get("allowDestructiveOverwrite")
        .and_then(Value::as_bool)
        == Some(true)
    {
        payload["allowDestructiveOverwrite"] = json!(true);
    }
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

#[cfg(test)]
mod search_tests {
    use super::*;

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
        conn.execute_batch(include_str!("../../../migrations/0113_memo_title_keys.sql"))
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
                    &list_memos(&conn, &json!({"sort": sort, "offset": offset, "limit": 2}))
                        .unwrap(),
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
}
