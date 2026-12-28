mod catalog;
mod database;
mod memo;
mod note_summary;
mod rpc;
mod sync;
#[cfg(test)]
mod tests;

use database::{data_dir, migrations_dir, open_database};
use rpc::{handle, RpcError, RpcRequest, PROTOCOL_VERSION};
use rusqlite::{Connection, OptionalExtension};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::{self, BufRead, Write};
use std::time::{SystemTime, UNIX_EPOCH};

fn enqueue_change(
    database: &Connection,
    kind: &str,
    entity_id: &str,
    payload: &Value,
) -> Result<(), String> {
    if kind == "memo.update" {
        let existing: Option<(i64, String, String)> = database
            .query_row(
                "SELECT id, payload_json, status FROM _edgeever_sidecar_outbox WHERE kind = 'memo.update' AND entity_id = ?1 AND status IN ('pending', 'error', 'conflict') ORDER BY id LIMIT 1",
                [entity_id],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        if let Some((outbox_id, existing_payload, existing_status)) = existing {
            let previous: Value =
                serde_json::from_str(&existing_payload).unwrap_or_else(|_| json!({}));
            let mut merged = payload.clone();
            if let (Some(merged_object), Some(previous_object)) =
                (merged.as_object_mut(), previous.as_object())
            {
                // Keep the original remote base while replacing the document
                // with the newest local snapshot. This avoids conflicts caused
                // solely by multiple offline autosaves.
                for key in [
                    "expectedRevision",
                    "expectedContentHash",
                    "editSessionId",
                    "tableBase",
                    "tableAttempt",
                ] {
                    if let Some(value) = previous_object.get(key) {
                        merged_object.insert(key.to_owned(), value.clone());
                    } else if key == "tableBase" {
                        merged_object.remove(key);
                    }
                }
            }
            database
                .execute(
                    "UPDATE _edgeever_sidecar_outbox
                 SET payload_json = ?1,
                     status = CASE WHEN ?2 = 'conflict' THEN 'conflict' ELSE 'pending' END,
                     last_error = CASE WHEN ?2 = 'conflict' THEN last_error ELSE NULL END,
                     last_error_code = CASE WHEN ?2 = 'conflict' THEN last_error_code ELSE NULL END,
                     retryable = 1,
                     next_attempt_at = NULL,
                     version = version + 1,
                     updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
                 WHERE id = ?3",
                    rusqlite::params![merged.to_string(), existing_status, outbox_id],
                )
                .map(|_| ())
                .map_err(|e| e.to_string())?;
            return Ok(());
        }
    }
    database.execute(
        "INSERT INTO _edgeever_sidecar_outbox (kind, entity_id, payload_json) VALUES (?1, ?2, ?3)",
        rusqlite::params![kind, entity_id, payload.to_string()],
    ).map(|_| ()).map_err(|e| e.to_string())
}

fn memo_remap_base_key(memo_id: &str) -> String {
    format!("memo.remap-base:{memo_id}")
}

fn id_remap_key(kind: &str, temporary_id: &str) -> String {
    format!("{kind}.remap:{temporary_id}")
}

fn record_id_remap(
    database: &Connection,
    kind: &str,
    temporary_id: &str,
    remote_id: &str,
) -> Result<(), String> {
    if temporary_id.is_empty() || remote_id.is_empty() || temporary_id == remote_id {
        return Ok(());
    }
    set_meta(database, &id_remap_key(kind, temporary_id), remote_id)
}

fn resolve_remapped_id(
    database: &Connection,
    kind: &str,
    temporary_prefix: &str,
    raw_id: &str,
) -> String {
    if !raw_id.starts_with(temporary_prefix) {
        return raw_id.to_owned();
    }
    let mut current = raw_id.to_owned();
    for _ in 0..4 {
        let Some(next) = meta_value(database, &id_remap_key(kind, &current)) else {
            break;
        };
        if next.is_empty() || next == current {
            break;
        }
        current = next;
        if !current.starts_with(temporary_prefix) {
            break;
        }
    }
    current
}

fn resolve_remapped_memo_base(
    database: &Connection,
    memo_id: &str,
    expected_revision: i64,
    expected_content_hash: &str,
) -> (i64, String, bool) {
    let key = memo_remap_base_key(memo_id);
    let Some(marker) =
        meta_value(database, &key).and_then(|value| serde_json::from_str::<Value>(&value).ok())
    else {
        return (expected_revision, expected_content_hash.to_owned(), false);
    };
    let matches_temporary_base = marker.get("temporaryRevision").and_then(Value::as_i64)
        == Some(expected_revision)
        && marker.get("temporaryContentHash").and_then(Value::as_str)
            == Some(expected_content_hash);
    if !matches_temporary_base {
        return (expected_revision, expected_content_hash.to_owned(), false);
    }
    (
        marker
            .get("remoteRevision")
            .and_then(Value::as_i64)
            .unwrap_or(expected_revision),
        marker
            .get("remoteContentHash")
            .and_then(Value::as_str)
            .unwrap_or(expected_content_hash)
            .to_owned(),
        true,
    )
}

fn meta_value(database: &Connection, key: &str) -> Option<String> {
    database
        .query_row(
            "SELECT value FROM _edgeever_sidecar_meta WHERE key = ?1",
            [key],
            |row| row.get(0),
        )
        .ok()
}

fn set_meta(database: &Connection, key: &str, value: &str) -> Result<(), String> {
    database.execute(
        "INSERT INTO _edgeever_sidecar_meta (key, value, updated_at) VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ','now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
        rusqlite::params![key, value],
    ).map(|_| ()).map_err(|e| e.to_string())
}

fn string_param(params: &Value, key: &str) -> Result<String, String> {
    params
        .get(key)
        .and_then(Value::as_str)
        .map(str::to_owned)
        .ok_or_else(|| format!("Missing string parameter: {key}"))
}

fn bool_param(params: &Value, key: &str, default: bool) -> bool {
    params.get(key).and_then(Value::as_bool).unwrap_or(default)
}

fn now_id(prefix: &str) -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    format!("{prefix}_{nanos}")
}

fn content_hash(markdown: &str, content_json: &str) -> String {
    let mut digest = Sha256::new();
    digest.update(markdown.as_bytes());
    digest.update(content_json.as_bytes());
    format!("{:x}", digest.finalize())
}

fn markdown_doc(markdown: &str) -> Value {
    let content: Vec<Value> = markdown
        .lines()
        .filter(|line| !line.trim().is_empty())
        .map(|line| json!({ "type": "paragraph", "content": [{ "type": "text", "text": line }] }))
        .collect();
    json!({ "type": "doc", "content": if content.is_empty() { vec![json!({ "type": "paragraph" })] } else { content } })
}

fn tags_from_json(value: &str) -> Vec<String> {
    serde_json::from_str(value).unwrap_or_default()
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let root = data_dir();
    let mut database = open_database(&root, &migrations_dir())?;
    println!(
        "{}",
        json!({ "event": "ready", "protocolVersion": PROTOCOL_VERSION })
    );
    io::stdout().flush()?;

    for line in io::stdin().lock().lines() {
        let line = line?;
        let request: RpcRequest = serde_json::from_str(&line)?;
        let request_id = request.id.clone();
        let result = match handle(request, &mut database, &root, &migrations_dir()) {
            Ok(value) => json!({ "id": request_id, "result": value }),
            Err(message) => json!({
                "id": request_id,
                "error": RpcError { code: "sidecar_error", message },
            }),
        };
        println!("{result}");
        io::stdout().flush()?;
    }
    Ok(())
}
