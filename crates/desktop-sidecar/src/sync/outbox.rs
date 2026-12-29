use rusqlite::Connection;
use serde_json::{json, Value};

use crate::memo::{create_memo, memo_value};
use crate::{
    bool_param, enqueue_change, memo_remap_base_key, record_id_remap, set_meta, string_param,
};

use super::apply::{apply_one_sync_change, apply_sync_changes};

pub(crate) fn sync_outbox_list(database: &Connection, params: &Value) -> Result<Value, String> {
    let limit = params
        .get("limit")
        .and_then(Value::as_i64)
        .unwrap_or(50)
        .clamp(1, 200);
    let include_conflicts = bool_param(params, "includeConflicts", false);
    let entity_id = params["entityId"].as_str();
    let sql = if include_conflicts {
        "SELECT o.id, o.kind, o.entity_id, o.payload_json, o.attempt_count, o.status, o.last_error,
                o.version, o.last_error_code, o.retryable, o.next_attempt_at, o.created_at, o.updated_at,
                m.row_table_id, m.row_record_id,
                o.status='conflict' AND o.kind='memo.update' AND m.id IS NULL
         FROM _edgeever_sidecar_outbox o
         LEFT JOIN memos m ON o.status='conflict' AND o.kind='memo.update' AND m.id=o.entity_id
         WHERE (?2 IS NULL OR o.entity_id=?2) AND o.status IN ('pending', 'error', 'conflict')
         ORDER BY o.id LIMIT ?1"
    } else {
        "SELECT id, kind, entity_id, payload_json, attempt_count, status, last_error, version, last_error_code, retryable, next_attempt_at, created_at, updated_at FROM _edgeever_sidecar_outbox WHERE (?2 IS NULL OR entity_id = ?2) AND (status = 'pending' OR (status = 'error' AND retryable = 1 AND (next_attempt_at IS NULL OR next_attempt_at <= strftime('%Y-%m-%dT%H:%M:%fZ','now')))) ORDER BY id LIMIT ?1"
    };
    let mut statement = database.prepare(sql).map_err(|e| e.to_string())?;
    let rows = statement.query_map(rusqlite::params![limit, entity_id], |row| {
        let payload: String = row.get(3)?;
        let mut item = json!({ "id": row.get::<_, i64>(0)?, "kind": row.get::<_, String>(1)?, "entityId": row.get::<_, String>(2)?, "payload": serde_json::from_str::<Value>(&payload).unwrap_or_else(|_| json!({})), "attemptCount": row.get::<_, i64>(4)?, "status": row.get::<_, String>(5)?, "lastError": row.get::<_, Option<String>>(6)?, "version": row.get::<_, i64>(7)?, "lastErrorCode": row.get::<_, Option<String>>(8)?, "retryable": row.get::<_, bool>(9)?, "nextAttemptAt": row.get::<_, Option<String>>(10)?, "createdAt": row.get::<_, String>(11)?, "updatedAt": row.get::<_, String>(12)? });
        if include_conflicts {
            if row.get::<_, bool>(15)? {
                item["memoMissing"] = json!(true);
            }
            if let (Some(table), Some(record)) = (row.get::<_, Option<String>>(13)?, row.get::<_, Option<String>>(14)?) {
                item["rowPage"] = json!({"tableId": table, "recordId": record});
            }
        }
        Ok(item)
    }).map_err(|e| e.to_string())?;
    let items: Result<Vec<_>, _> = rows.collect();
    Ok(json!({ "items": items.map_err(|e| e.to_string())? }))
}

fn remove_memo_conflict(
    database: &Connection,
    id: i64,
    version: i64,
    memo_id: &str,
    params: &Value,
) -> rusqlite::Result<usize> {
    let Some(page) = params.get("expectedRowPage") else {
        return Ok(0);
    };
    database.execute(
        "DELETE FROM _edgeever_sidecar_outbox
         WHERE id=?1 AND version=?2 AND entity_id=?3 AND kind='memo.update' AND status='conflict'
           AND EXISTS (SELECT 1 FROM memos WHERE id=entity_id
                       AND row_table_id IS ?4 AND row_record_id IS ?5)",
        rusqlite::params![
            id,
            version,
            memo_id,
            page["tableId"].as_str(),
            page["recordId"].as_str()
        ],
    )
}

pub(crate) fn sync_outbox_ack(database: &Connection, params: &Value) -> Result<Value, String> {
    let id = params
        .get("id")
        .and_then(Value::as_i64)
        .ok_or_else(|| "Missing outbox id".to_owned())?;
    let (kind, entity_id, payload_json, current_version): (String, String, String, i64) = database
        .query_row(
            "SELECT kind, entity_id, payload_json, version FROM _edgeever_sidecar_outbox WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .map_err(|e| e.to_string())?;
    let requested_version = params.get("version").and_then(Value::as_i64);
    let superseded = requested_version.is_some_and(|version| version != current_version);
    let remote_memo = params.get("remoteMemo").cloned();
    let remote_notebook = params.get("remoteNotebook").cloned();
    let remote_template = params.get("remoteTemplate").cloned();
    let temporary_memo_base = if kind == "memo.create" || kind == "memo.merge" {
        memo_value(database, &entity_id, true).ok().map(|memo| {
            (
                memo.get("revision").and_then(Value::as_i64).unwrap_or(0),
                memo.get("contentHash")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_owned(),
            )
        })
    } else {
        None
    };

    if kind == "memo.update" {
        let version = requested_version.ok_or("Missing memo update version")?;
        let remote = remote_memo.as_ref().ok_or("Missing remote memo")?;
        if string_param(remote, "id")? != entity_id {
            return Err("Mismatched memo acknowledgement".to_owned());
        }
        let adopt = bool_param(params, "adoptCloud", false);
        if !superseded {
            let tx = database
                .unchecked_transaction()
                .map_err(|e| e.to_string())?;
            let deleted = if adopt {
                remove_memo_conflict(&tx, id, version, &entity_id, params)
            } else {
                tx.execute(
                    "DELETE FROM _edgeever_sidecar_outbox WHERE id=?1 AND version=?2
                     AND kind='memo.update' AND entity_id=?3",
                    rusqlite::params![id, version, entity_id],
                )
            }
            .map_err(|e| e.to_string())?;
            if deleted != 1 {
                return Err("Memo update changed during acknowledgement".to_owned());
            }
            // A body upload cannot recreate a link removed while it was in flight.
            let mut remote = remote.clone();
            if !adopt && remote["rowPage"].is_object() {
                let page = tx
                    .query_row(
                        "SELECT row_table_id, row_record_id FROM memos WHERE id=?1",
                        [&entity_id],
                        |row| {
                            Ok((
                                row.get::<_, Option<String>>(0)?,
                                row.get::<_, Option<String>>(1)?,
                            ))
                        },
                    )
                    .map_err(|e| e.to_string())?;
                if let (Some(table), Some(record)) = page {
                    remote["rowPage"] = json!({"tableId":table,"recordId":record});
                } else if let Some(object) = remote.as_object_mut() {
                    object.remove("rowPage");
                }
            }
            apply_one_sync_change(
                &tx,
                &json!({
                    "entityType":"memo", "operation":"upsert", "entityId":entity_id, "memo":remote
                }),
                false,
                true,
            )?;
            tx.commit().map_err(|e| e.to_string())?;
            return Ok(
                json!({"ok":true, "superseded":false, "memo":remote, "notebook":null, "template":null}),
            );
        }
        if adopt || version > current_version {
            return Err("Memo update changed during acknowledgement".to_owned());
        }
        let remote_revision = remote.get("revision").and_then(Value::as_i64).unwrap_or(0);
        let remote_hash = remote
            .get("contentHash")
            .and_then(Value::as_str)
            .unwrap_or("");
        let mut payload: Value = serde_json::from_str(&payload_json).unwrap_or_else(|_| json!({}));
        if payload["expectedRevision"]
            .as_i64()
            .is_some_and(|base| remote_revision < base)
        {
            return Ok(json!({ "ok": true, "superseded": true, "memo": null }));
        }
        if let Some(table_version) = payload
            .pointer("/tableAttempt/version")
            .and_then(Value::as_i64)
        {
            if Some(table_version) != requested_version {
                return Ok(json!({ "ok": true, "superseded": true, "memo": null }));
            }
        }
        if let Some(object) = payload.as_object_mut() {
            object.remove("tableAttempt");
        }
        payload["expectedRevision"] = json!(remote_revision);
        payload["expectedContentHash"] = json!(remote_hash);
        if payload.get("tableBase").is_some_and(Value::is_object) {
            payload["tableBase"] = json!({
                "title": remote.get("title").and_then(Value::as_str).unwrap_or(""),
                "tags": remote.get("tags"),
                "contentMarkdown": remote.get("contentMarkdown"),
            });
        }
        let tx = database
            .unchecked_transaction()
            .map_err(|e| e.to_string())?;
        // Preserve the successor draft's content while advancing only its
        // acknowledged cloud base. The next flush will send that draft on
        // top of the response that just succeeded.
        tx.execute(
            "UPDATE memo_contents SET revision = ?1 WHERE memo_id = ?2",
            rusqlite::params![remote_revision, entity_id],
        )
        .map_err(|e| e.to_string())?;
        let updated = tx
            .execute(
                "UPDATE _edgeever_sidecar_outbox
                 SET payload_json = ?1, status = 'pending', last_error = NULL,
                     updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
                 WHERE id = ?2 AND version = ?3 AND status <> 'conflict'",
                rusqlite::params![payload.to_string(), id, current_version],
            )
            .map_err(|e| e.to_string())?;
        if updated != 1 {
            return Err("Memo update changed during acknowledgement".to_owned());
        }
        tx.commit().map_err(|e| e.to_string())?;
        return Ok(json!({
            "ok": true,
            "superseded": true,
            "memo": remote_memo,
            "notebook": remote_notebook,
            "template": remote_template
        }));
    }

    if let Some(remote) = remote_memo.as_ref() {
        let remote_id = string_param(remote, "id")?;
        apply_sync_changes(
            database,
            &json!({
                "changes": [{
                    "entityType": "memo",
                    "operation": "upsert",
                    "entityId": remote_id,
                    "memo": remote,
                    "notebook": null
                }]
            }),
        )?;
    }
    if kind == "memo.create" || kind == "memo.merge" {
        if let Some(remote) = remote_memo.as_ref() {
            let remote_id = string_param(remote, "id")?;
            let remote_exists: bool = database
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM memos WHERE id = ?1)",
                    [&remote_id],
                    |row| row.get(0),
                )
                .map_err(|e| e.to_string())?;
            if remote_exists {
                // The acknowledgement caches the remote memo before reconciling
                // the local placeholder, so the remote id exists here.
                // A merged local memo can still own resources moved from its
                // sources. Deleting it directly is rejected by the resources
                // foreign key and leaves both the local placeholder and remote
                // memo visible forever. Repoint every surviving relationship
                // before removing the placeholder, and keep the reconciliation
                // atomic so a crash cannot strand a partially remapped merge.
                let tx = database
                    .unchecked_transaction()
                    .map_err(|e| e.to_string())?;
                tx.execute(
                    "UPDATE resources SET memo_id = ?1 WHERE memo_id = ?2",
                    rusqlite::params![remote_id, entity_id],
                )
                .map_err(|e| e.to_string())?;
                tx.execute(
                    "UPDATE resources SET original_memo_id = ?1 WHERE original_memo_id = ?2",
                    rusqlite::params![remote_id, entity_id],
                )
                .map_err(|e| e.to_string())?;
                tx.execute(
                    "UPDATE memos SET merged_into_memo_id = ?1 WHERE merged_into_memo_id = ?2",
                    rusqlite::params![remote_id, entity_id],
                )
                .map_err(|e| e.to_string())?;
                tx.execute("DELETE FROM memos WHERE id = ?1", [&entity_id])
                    .map_err(|e| e.to_string())?;
                record_id_remap(&tx, "memo", &entity_id, &remote_id)?;
                tx.commit().map_err(|e| e.to_string())?;
            } else {
                let tx = database
                    .unchecked_transaction()
                    .map_err(|e| e.to_string())?;
                tx.execute(
                    "UPDATE memos SET id = ?1 WHERE id = ?2",
                    rusqlite::params![remote_id, entity_id],
                )
                .map_err(|e| e.to_string())?;
                record_id_remap(&tx, "memo", &entity_id, &remote_id)?;
                tx.commit().map_err(|e| e.to_string())?;
            }
            let mut pending = database.prepare("SELECT id, entity_id, payload_json FROM _edgeever_sidecar_outbox WHERE id <> ?1").map_err(|e| e.to_string())?;
            let rows: Vec<(i64, String, String)> = pending
                .query_map([id], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
                .map_err(|e| e.to_string())?
                .collect::<Result<_, _>>()
                .map_err(|e| e.to_string())?;
            for (outbox_id, outbox_entity, payload_text) in rows {
                if outbox_entity != entity_id && !payload_text.contains(&entity_id) {
                    continue;
                }
                let mut payload: Value =
                    serde_json::from_str(&payload_text).unwrap_or_else(|_| json!({}));
                if payload.get("memoId").and_then(Value::as_str) == Some(entity_id.as_str()) {
                    payload["memoId"] = json!(remote_id);
                }
                if payload.get("temporaryId").and_then(Value::as_str) == Some(entity_id.as_str()) {
                    payload["temporaryId"] = json!(remote_id);
                }
                if let Some(memo_ids) = payload.get_mut("memoIds").and_then(Value::as_array_mut) {
                    for memo_id in memo_ids {
                        if memo_id.as_str() == Some(entity_id.as_str()) {
                            *memo_id = json!(remote_id);
                        }
                    }
                }
                if payload.get("memoId").and_then(Value::as_str) == Some(remote_id.as_str()) {
                    if let Some(revision) = remote.get("revision") {
                        payload["expectedRevision"] = revision.clone();
                    }
                    if let Some(hash) = remote.get("contentHash") {
                        payload["expectedContentHash"] = hash.clone();
                    }
                    if payload.get("tableBase").is_some_and(Value::is_object) {
                        payload["tableBase"] = json!({
                            "title": remote.get("title").and_then(Value::as_str).unwrap_or(""),
                            "tags": remote.get("tags"),
                            "contentMarkdown": remote.get("contentMarkdown"),
                        });
                    }
                }
                let next_entity = if outbox_entity == entity_id {
                    remote_id.clone()
                } else {
                    outbox_entity
                };
                database.execute("UPDATE _edgeever_sidecar_outbox SET entity_id = ?1, payload_json = ?2, version = version + 1,
                  status = CASE WHEN status = 'error' AND last_error_code = 'memo_not_found' THEN 'pending' ELSE status END,
                  retryable = CASE WHEN status = 'error' AND last_error_code = 'memo_not_found' THEN 1 ELSE retryable END,
                  next_attempt_at = CASE WHEN status = 'error' AND last_error_code = 'memo_not_found' THEN NULL ELSE next_attempt_at END
                  WHERE id = ?3", rusqlite::params![next_entity, payload.to_string(), outbox_id]).map_err(|e| e.to_string())?;
            }
            if kind == "memo.create" || kind == "memo.merge" {
                if let Some((temporary_revision, temporary_content_hash)) =
                    temporary_memo_base.as_ref()
                {
                    set_meta(
                        database,
                        &memo_remap_base_key(&remote_id),
                        &json!({
                            "temporaryRevision": temporary_revision,
                            "temporaryContentHash": temporary_content_hash,
                            "remoteRevision": remote.get("revision").and_then(Value::as_i64).unwrap_or(0),
                            "remoteContentHash": remote.get("contentHash").and_then(Value::as_str).unwrap_or("")
                        })
                        .to_string(),
                    )?;
                }
            }
        }
    }
    if kind == "notebook.create" {
        if let Some(remote) = remote_notebook.as_ref() {
            let remote_id = string_param(remote, "id")?;
            let tx = database
                .unchecked_transaction()
                .map_err(|e| e.to_string())?;
            let remote_exists: bool = tx
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM notebooks WHERE id = ?1)",
                    [&remote_id],
                    |row| row.get(0),
                )
                .map_err(|e| e.to_string())?;
            if remote_exists && remote_id != entity_id {
                // The renderer caches the cloud notebook before acknowledging it.
                // Move notes and children before deleting the local placeholder.
                tx.execute(
                    "UPDATE memos SET notebook_id = ?1 WHERE notebook_id = ?2",
                    rusqlite::params![remote_id, entity_id],
                )
                .map_err(|e| e.to_string())?;
                tx.execute(
                    "UPDATE notebooks SET parent_id = ?1 WHERE parent_id = ?2",
                    rusqlite::params![remote_id, entity_id],
                )
                .map_err(|e| e.to_string())?;
                tx.execute(
                    "INSERT OR IGNORE INTO all_notes_hidden_notebooks(user_id, notebook_id)
                     SELECT user_id, ?1 FROM all_notes_hidden_notebooks WHERE user_id = 'local' AND notebook_id = ?2",
                    rusqlite::params![remote_id, entity_id],
                )
                .map_err(|e| e.to_string())?;
                tx.execute("DELETE FROM notebooks WHERE id = ?1", [&entity_id])
                    .map_err(|e| e.to_string())?;
            } else if !remote_exists {
                tx.execute(
                    "UPDATE notebooks SET id = ?1 WHERE id = ?2",
                    rusqlite::params![remote_id, entity_id],
                )
                .map_err(|e| e.to_string())?;
            }
            let mut pending = tx.prepare("SELECT id, entity_id, payload_json FROM _edgeever_sidecar_outbox WHERE id <> ?1").map_err(|e| e.to_string())?;
            let rows: Vec<(i64, String, String)> = pending
                .query_map([id], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
                .map_err(|e| e.to_string())?
                .collect::<Result<_, _>>()
                .map_err(|e| e.to_string())?;
            for (outbox_id, outbox_entity, payload_text) in rows {
                if outbox_entity != entity_id && !payload_text.contains(&entity_id) {
                    continue;
                }
                let mut payload: Value =
                    serde_json::from_str(&payload_text).unwrap_or_else(|_| json!({}));
                if payload.get("notebookId").and_then(Value::as_str) == Some(entity_id.as_str()) {
                    payload["notebookId"] = json!(remote_id);
                }
                if let Some(notebook_ids) =
                    payload.get_mut("notebookIds").and_then(Value::as_array_mut)
                {
                    for notebook_id in notebook_ids {
                        if notebook_id.as_str() == Some(entity_id.as_str()) {
                            *notebook_id = json!(remote_id);
                        }
                    }
                }
                if payload.get("parentId").and_then(Value::as_str) == Some(entity_id.as_str()) {
                    payload["parentId"] = json!(remote_id);
                }
                if payload.get("temporaryId").and_then(Value::as_str) == Some(entity_id.as_str()) {
                    payload["temporaryId"] = json!(remote_id);
                }
                let next_entity = if outbox_entity == entity_id {
                    remote_id.clone()
                } else {
                    outbox_entity
                };
                tx.execute("UPDATE _edgeever_sidecar_outbox SET entity_id = ?1, payload_json = ?2, version = version + 1,
                  status = CASE WHEN status = 'error' AND last_error_code = 'not_found' THEN 'pending' ELSE status END,
                  retryable = CASE WHEN status = 'error' AND last_error_code = 'not_found' THEN 1 ELSE retryable END,
                  next_attempt_at = CASE WHEN status = 'error' AND last_error_code = 'not_found' THEN NULL ELSE next_attempt_at END
                  WHERE id = ?3", rusqlite::params![next_entity, payload.to_string(), outbox_id]).map_err(|e| e.to_string())?;
            }
            drop(pending);
            // Commit the remap and acknowledgement together. Otherwise a crash
            // can leave an already-created notebook queued for another create.
            record_id_remap(&tx, "notebook", &entity_id, &remote_id)?;
            let deleted = tx.execute(
                "DELETE FROM _edgeever_sidecar_outbox WHERE id = ?1 AND (?2 IS NULL OR version = ?2)",
                rusqlite::params![id, requested_version],
            ).map_err(|e| e.to_string())?;
            tx.commit().map_err(|e| e.to_string())?;
            return Ok(json!({
                "ok": true,
                "superseded": deleted == 0,
                "memo": remote_memo,
                "notebook": remote_notebook,
                "template": remote_template
            }));
        }
    }
    if kind == "template.create" {
        if let Some(remote) = remote_template.as_ref() {
            let remote_id = string_param(remote, "id")?;
            let remote_exists: bool = database
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM memo_templates WHERE id = ?1)",
                    [&remote_id],
                    |row| row.get(0),
                )
                .map_err(|e| e.to_string())?;
            if remote_exists {
                let tx = database
                    .unchecked_transaction()
                    .map_err(|e| e.to_string())?;
                tx.execute("DELETE FROM memo_templates WHERE id = ?1", [&entity_id])
                    .map_err(|e| e.to_string())?;
                record_id_remap(&tx, "template", &entity_id, &remote_id)?;
                tx.commit().map_err(|e| e.to_string())?;
            } else {
                let tx = database
                    .unchecked_transaction()
                    .map_err(|e| e.to_string())?;
                tx.execute(
                    "UPDATE memo_templates SET id = ?1 WHERE id = ?2",
                    rusqlite::params![remote_id, entity_id],
                )
                .map_err(|e| e.to_string())?;
                record_id_remap(&tx, "template", &entity_id, &remote_id)?;
                tx.commit().map_err(|e| e.to_string())?;
            }
            let mut pending = database.prepare("SELECT id, entity_id, payload_json FROM _edgeever_sidecar_outbox WHERE id <> ?1").map_err(|e| e.to_string())?;
            let rows: Vec<(i64, String, String)> = pending
                .query_map([id], |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)))
                .map_err(|e| e.to_string())?
                .collect::<Result<_, _>>()
                .map_err(|e| e.to_string())?;
            for (outbox_id, outbox_entity, payload_text) in rows {
                if outbox_entity != entity_id && !payload_text.contains(&entity_id) {
                    continue;
                }
                let mut payload: Value =
                    serde_json::from_str(&payload_text).unwrap_or_else(|_| json!({}));
                if payload.get("templateId").and_then(Value::as_str) == Some(entity_id.as_str()) {
                    payload["templateId"] = json!(remote_id);
                }
                if payload.get("temporaryId").and_then(Value::as_str) == Some(entity_id.as_str()) {
                    payload["temporaryId"] = json!(remote_id);
                }
                let next_entity = if outbox_entity == entity_id {
                    remote_id.clone()
                } else {
                    outbox_entity
                };
                database.execute("UPDATE _edgeever_sidecar_outbox SET entity_id = ?1, payload_json = ?2, version = version + 1 WHERE id = ?3", rusqlite::params![next_entity, payload.to_string(), outbox_id]).map_err(|e| e.to_string())?;
            }
        }
    }
    let tx = database
        .unchecked_transaction()
        .map_err(|e| e.to_string())?;
    let deleted = if let Some(version) = requested_version {
        tx.execute(
            "DELETE FROM _edgeever_sidecar_outbox WHERE id = ?1 AND version = ?2",
            rusqlite::params![id, version],
        )
        .map_err(|e| e.to_string())?
    } else {
        tx.execute("DELETE FROM _edgeever_sidecar_outbox WHERE id = ?1", [id])
            .map_err(|e| e.to_string())?
    };
    if deleted == 1
        && matches!(
            kind.as_str(),
            "memo.delete" | "memo.deleteBatch" | "memo.emptyTrash"
        )
    {
        let payload: Value = serde_json::from_str(&payload_json).unwrap_or_else(|_| json!({}));
        let memo_ids: Vec<&str> = if kind == "memo.delete" {
            vec![entity_id.as_str()]
        } else {
            payload
                .get("memoIds")
                .and_then(Value::as_array)
                .map(|ids| ids.iter().filter_map(Value::as_str).collect())
                .unwrap_or_default()
        };
        for memo_id in memo_ids {
            // Delete only older conflicted edits after the server accepted the
            // delete. A failed delete must leave its local draft recoverable.
            tx.execute(
                "DELETE FROM _edgeever_sidecar_outbox WHERE kind = 'memo.update' AND entity_id = ?1 AND status = 'conflict' AND id < ?2",
                rusqlite::params![memo_id, id],
            ).map_err(|e| e.to_string())?;
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(
        json!({ "ok": true, "superseded": deleted == 0, "memo": remote_memo, "notebook": remote_notebook, "template": remote_template }),
    )
}

pub(crate) fn sync_outbox_remember_table(
    database: &Connection,
    params: &Value,
) -> Result<Value, String> {
    let id = params
        .get("id")
        .and_then(Value::as_i64)
        .ok_or("Missing outbox id")?;
    let version = params
        .get("version")
        .and_then(Value::as_i64)
        .ok_or("Missing outbox version")?;
    let draft = params
        .get("draft")
        .filter(|draft| draft.is_object())
        .ok_or("Missing table draft")?;
    let updated = database
        .execute(
            "UPDATE _edgeever_sidecar_outbox
         SET payload_json = json_set(payload_json, '$.tableAttempt', json(?1))
         WHERE id = ?2 AND version = ?3 AND kind = 'memo.update'
           AND json_type(payload_json, '$.tableAttempt') IS NULL",
            rusqlite::params![
                json!({ "version": version, "draft": draft }).to_string(),
                id,
                version
            ],
        )
        .map_err(|error| error.to_string())?;
    Ok(json!({ "remembered": updated == 1 }))
}

pub(crate) fn sync_outbox_fail(database: &Connection, params: &Value) -> Result<Value, String> {
    let id = params
        .get("id")
        .and_then(Value::as_i64)
        .ok_or_else(|| "Missing outbox id".to_owned())?;
    let error = params
        .get("error")
        .and_then(Value::as_str)
        .unwrap_or("sync failed");
    let status = if bool_param(params, "conflict", false) {
        "conflict"
    } else {
        "error"
    };
    let error_code = params.get("errorCode").and_then(Value::as_str);
    let retryable = params
        .get("retryable")
        .and_then(Value::as_bool)
        .unwrap_or(true);
    let next_attempt_at = params.get("nextAttemptAt").and_then(Value::as_str);
    let updated = if let Some(version) = params.get("version").and_then(Value::as_i64) {
        database.execute("UPDATE _edgeever_sidecar_outbox SET status = ?1, payload_json = CASE WHEN ?1 = 'conflict' THEN json_remove(payload_json, '$.tableAttempt') ELSE payload_json END, attempt_count = attempt_count + 1, last_error = ?2, last_error_code = ?3, retryable = ?4, next_attempt_at = ?5, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?6 AND version = ?7", rusqlite::params![status, error, error_code, retryable, next_attempt_at, id, version]).map_err(|e| e.to_string())?
    } else {
        database.execute("UPDATE _edgeever_sidecar_outbox SET status = ?1, payload_json = CASE WHEN ?1 = 'conflict' THEN json_remove(payload_json, '$.tableAttempt') ELSE payload_json END, attempt_count = attempt_count + 1, last_error = ?2, last_error_code = ?3, retryable = ?4, next_attempt_at = ?5, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?6", rusqlite::params![status, error, error_code, retryable, next_attempt_at, id]).map_err(|e| e.to_string())?
    };
    Ok(json!({ "ok": true, "superseded": updated == 0 }))
}

pub(crate) fn sync_outbox_retry(database: &Connection, params: &Value) -> Result<Value, String> {
    let id = params
        .get("id")
        .and_then(Value::as_i64)
        .ok_or_else(|| "Missing outbox id".to_owned())?;
    let version = params.get("version").and_then(Value::as_i64);
    let updated = if let Some(version) = version {
        database.execute(
            "UPDATE _edgeever_sidecar_outbox SET status = 'pending', retryable = 1, next_attempt_at = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?1 AND version = ?2 AND status = 'error'",
            rusqlite::params![id, version],
        )
    } else {
        database.execute(
            "UPDATE _edgeever_sidecar_outbox SET status = 'pending', retryable = 1, next_attempt_at = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?1 AND status = 'error'",
            [id],
        )
    }
    .map_err(|e| e.to_string())?;
    if updated == 0 {
        return Err("The failed sync item changed before retry".to_owned());
    }
    Ok(json!({ "ok": true }))
}

pub(crate) fn sync_outbox_recover_memo_update(
    database: &Connection,
    params: &Value,
) -> Result<Value, String> {
    let id = params
        .get("id")
        .and_then(Value::as_i64)
        .ok_or_else(|| "Missing outbox id".to_owned())?;
    let notebook_id = string_param(params, "notebookId")?;
    let requested_version = params.get("version").and_then(Value::as_i64);
    let (kind, payload_text, version, status): (String, String, i64, String) = database
        .query_row(
            "SELECT kind, payload_json, version, status FROM _edgeever_sidecar_outbox WHERE id = ?1",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .map_err(|e| e.to_string())?;
    if kind != "memo.update" || status != "error" {
        return Err("Only failed memo updates can be recovered".to_owned());
    }
    if requested_version.is_some_and(|value| value != version) {
        return Err("The failed update changed before recovery".to_owned());
    }
    let notebook_exists: bool = database
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM notebooks WHERE id = ?1 AND is_deleted = 0)",
            [&notebook_id],
            |row| row.get(0),
        )
        .map_err(|e| e.to_string())?;
    if !notebook_exists {
        return Err("Recovery notebook not found".to_owned());
    }
    let mut payload: Value = serde_json::from_str(&payload_text).map_err(|e| e.to_string())?;
    let object = payload
        .as_object_mut()
        .ok_or_else(|| "Invalid failed memo payload".to_owned())?;
    object.insert("notebookId".to_owned(), json!(notebook_id));
    let memo = create_memo(database, &payload)?;
    let recovered_id = string_param(&memo, "id")?;
    payload["memoId"] = json!(recovered_id);
    payload["expectedRevision"] = json!(0);
    payload["expectedContentHash"] = memo
        .get("contentHash")
        .cloned()
        .unwrap_or_else(|| json!(""));
    enqueue_change(database, "memo.update", &recovered_id, &payload)?;
    let removed = database
        .execute(
            "DELETE FROM _edgeever_sidecar_outbox WHERE id = ?1 AND version = ?2 AND status = 'error'",
            rusqlite::params![id, version],
        )
        .map_err(|e| e.to_string())?;
    if removed == 0 {
        database
            .execute(
                "DELETE FROM _edgeever_sidecar_outbox WHERE entity_id = ?1",
                [&recovered_id],
            )
            .ok();
        database
            .execute("DELETE FROM memos WHERE id = ?1", [&recovered_id])
            .ok();
        return Err("The failed update changed before recovery".to_owned());
    }
    Ok(json!({ "ok": true, "memo": memo }))
}

pub(crate) fn sync_outbox_discard(database: &Connection, params: &Value) -> Result<Value, String> {
    let id = params
        .get("id")
        .and_then(Value::as_i64)
        .ok_or_else(|| "Missing outbox id".to_owned())?;
    let version = params.get("version").and_then(Value::as_i64);
    let removed = if params.get("expectedRowPage").is_some() || params.get("expectedMemoId").is_some() {
        let version = version.ok_or("Missing memo update version")?;
        let memo_id = string_param(params, "expectedMemoId")?;
        if bool_param(params, "expectedMemoMissing", false) {
            if !params["expectedRowPage"].is_null() {
                return Err("Invalid missing memo snapshot".to_owned());
            }
            database.execute(
                "DELETE FROM _edgeever_sidecar_outbox
                 WHERE id=?1 AND version=?2 AND entity_id=?3 AND kind='memo.update' AND status='conflict'
                   AND NOT EXISTS (SELECT 1 FROM memos WHERE id=?3)",
                rusqlite::params![id, version, memo_id],
            )
        } else {
            remove_memo_conflict(database, id, version, &memo_id, params)
        }
    } else if let Some(version) = version {
        database.execute(
            "DELETE FROM _edgeever_sidecar_outbox WHERE id = ?1 AND version = ?2",
            rusqlite::params![id, version],
        )
    } else {
        database.execute("DELETE FROM _edgeever_sidecar_outbox WHERE id = ?1", [id])
    }
    .map_err(|e| e.to_string())?;
    if removed == 0 {
        return Err("The sync item changed before it was discarded".to_owned());
    }
    Ok(json!({ "ok": true }))
}

pub(crate) fn sync_outbox_reconcile_orphans(database: &Connection) -> Result<Value, String> {
    let mut statement = database
        .prepare(
            "SELECT DISTINCT o.entity_id
             FROM _edgeever_sidecar_outbox o
             WHERE o.status = 'pending'
               AND o.kind = 'memo.update'
               AND o.entity_id LIKE 'memo_local_%'
               AND NOT EXISTS (
                 SELECT 1 FROM _edgeever_sidecar_outbox c
                 WHERE c.entity_id = o.entity_id
                   AND c.kind IN ('memo.create', 'memo.merge')
               )",
        )
        .map_err(|e| e.to_string())?;
    let orphan_ids: Vec<String> = statement
        .query_map([], |row| row.get(0))
        .map_err(|e| e.to_string())?
        .collect::<Result<_, _>>()
        .map_err(|e| e.to_string())?;

    let mut healed = 0i64;
    let mut failed = 0i64;
    for local_id in orphan_ids {
        let local_memo = memo_value(database, &local_id, false).ok();
        let can_heal = local_memo.as_ref().is_some_and(|memo| {
            let Some(notebook_id) = memo.get("notebookId").and_then(Value::as_str) else {
                return false;
            };
            if notebook_id.is_empty() {
                return false;
            }
            let notebook_valid: bool = database
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM notebooks WHERE id = ?1 AND is_deleted = 0)",
                    [notebook_id],
                    |row| row.get(0),
                )
                .unwrap_or(false);
            if !notebook_valid {
                return false;
            }
            if !notebook_id.starts_with("nb_local_") {
                return true;
            }
            database
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM _edgeever_sidecar_outbox WHERE entity_id = ?1 AND kind = 'notebook.create')",
                    [notebook_id],
                    |row| row.get(0),
                )
                .unwrap_or(false)
        });

        if can_heal {
            let memo = local_memo.unwrap();
            let create_payload = json!({
                "temporaryId": local_id,
                "notebookId": memo.get("notebookId").and_then(Value::as_str).unwrap_or(""),
                "title": memo.get("title").and_then(Value::as_str).unwrap_or(""),
                "contentJson": memo.get("contentJson").cloned().unwrap_or_else(|| json!({"type":"doc","content":[]})),
                "contentMarkdown": memo.get("contentMarkdown").and_then(Value::as_str).unwrap_or(""),
                "tags": memo.get("tags").cloned().unwrap_or_else(|| json!([])),
                "createdAt": memo.get("createdAt").and_then(Value::as_str).unwrap_or(""),
                "updatedAt": memo.get("updatedAt").and_then(Value::as_str).unwrap_or("")
            });
            enqueue_change(database, "memo.create", &local_id, &create_payload)?;
            healed += 1;
        } else {
            let updated = database
                .execute(
                    "UPDATE _edgeever_sidecar_outbox
                     SET status = 'error',
                         attempt_count = attempt_count + 1,
                         last_error = 'Missing note creation task',
                         last_error_code = 'memo_not_found',
                         retryable = 0,
                         next_attempt_at = NULL,
                         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
                     WHERE entity_id = ?1 AND kind = 'memo.update' AND status = 'pending'",
                    [&local_id],
                )
                .map_err(|e| e.to_string())?;
            failed += updated as i64;
        }
    }

    Ok(json!({ "healed": healed, "failed": failed }))
}
