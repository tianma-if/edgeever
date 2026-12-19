use rusqlite::Connection;
use serde_json::{json, Value};

use crate::{bool_param, content_hash, enqueue_change, markdown_doc, now_id, string_param};

use super::memo_value;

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
