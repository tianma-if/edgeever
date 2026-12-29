use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::env;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use crate::catalog::{
    cache_resource, cache_template, create_notebook, create_template, delete_cached_resource,
    delete_notebook, delete_template, list_notebooks, list_resources, list_tags, list_templates,
    resource_integrity, restore_notebook, rewrite_tag, update_notebook, update_template,
};
use crate::database::{backup_database, list_backups, restore_database};
use crate::memo::{
    cache_memo_revision, create_memo, delete_memo, delete_memos, empty_trash, list_memo_revisions,
    list_memos, list_todo_memos, memo_value, merge_memos, move_memos, pin_memos, restore_memo,
    restore_memo_revision, update_memo,
};
use crate::sync::{
    apply_sync_changes, prepare_sync_bootstrap, sync_outbox_ack, sync_outbox_discard,
    sync_outbox_fail, sync_outbox_list, sync_outbox_reconcile_orphans,
    sync_outbox_recover_memo_update, sync_outbox_remember_table, sync_outbox_retry, sync_status,
    SYNC_BOOTSTRAP_RESET_KEY,
};
use crate::{bool_param, resolve_remapped_id, set_meta, string_param};

pub(crate) const PROTOCOL_VERSION: i64 = 2;

#[derive(Debug, Deserialize)]
pub(crate) struct RpcRequest {
    pub(crate) id: Value,
    method: String,
    #[serde(default)]
    params: Value,
}

#[derive(Debug, Serialize)]
pub(crate) struct RpcError<'a> {
    pub(crate) code: &'a str,
    pub(crate) message: String,
}

fn resolve_string_field(
    object: &mut serde_json::Map<String, Value>,
    database: &Connection,
    field: &str,
    kind: &str,
    prefix: &str,
) {
    let Some(raw) = object.get(field).and_then(Value::as_str) else {
        return;
    };
    let resolved = resolve_remapped_id(database, kind, prefix, raw);
    if resolved != raw {
        object.insert(field.to_owned(), Value::String(resolved));
    }
}

fn resolve_string_array_field(
    object: &mut serde_json::Map<String, Value>,
    database: &Connection,
    field: &str,
    kind: &str,
    prefix: &str,
) {
    let Some(items) = object.get_mut(field).and_then(Value::as_array_mut) else {
        return;
    };
    for item in items {
        if let Some(raw) = item.as_str() {
            let resolved = resolve_remapped_id(database, kind, prefix, raw);
            if resolved != raw {
                *item = Value::String(resolved);
            }
        }
    }
}

fn resolve_rpc_params(method: &str, database: &Connection, mut params: Value) -> Value {
    let Some(object) = params.as_object_mut() else {
        return params;
    };
    match method {
        "notebook.create" => {
            resolve_string_field(object, database, "parentId", "notebook", "nb_local_");
        }
        "notebook.update" => {
            resolve_string_field(object, database, "notebookId", "notebook", "nb_local_");
            resolve_string_field(object, database, "parentId", "notebook", "nb_local_");
        }
        "notebook.delete" | "notebook.trash" | "notebook.restore" => {
            resolve_string_field(object, database, "notebookId", "notebook", "nb_local_");
        }
        "template.create" => {
            resolve_string_field(object, database, "memoId", "memo", "memo_local_");
        }
        "template.update" | "template.delete" => {
            resolve_string_field(object, database, "templateId", "template", "tpl_local_");
        }
        "resource.cache" => {
            if let Some(resource) = object.get_mut("resource").and_then(Value::as_object_mut) {
                resolve_string_field(resource, database, "memoId", "memo", "memo_local_");
                resolve_string_field(resource, database, "originalMemoId", "memo", "memo_local_");
            }
        }
        "memo.moveBatch" | "memo.merge" => {
            resolve_string_field(object, database, "notebookId", "notebook", "nb_local_");
            resolve_string_array_field(object, database, "memoIds", "memo", "memo_local_");
        }
        "memo.deleteBatch" | "memo.pinBatch" => {
            resolve_string_array_field(object, database, "memoIds", "memo", "memo_local_");
        }
        "memo.list" | "memo.create" => {
            resolve_string_field(object, database, "notebookId", "notebook", "nb_local_");
        }
        "memo.rowPage" => {
            resolve_string_field(object, database, "tableId", "memo", "memo_local_");
        }
        "memo.get" | "memo.delete" | "memo.revisions" | "memo.restoreRevision" => {
            resolve_string_field(object, database, "memoId", "memo", "memo_local_");
        }
        "memo.update" | "memo.updateGuarded" | "memo.restore" => {
            resolve_string_field(object, database, "memoId", "memo", "memo_local_");
            resolve_string_field(object, database, "notebookId", "notebook", "nb_local_");
        }
        "memo.revision.cache" => {
            if let Some(revision) = object.get_mut("revision").and_then(Value::as_object_mut) {
                resolve_string_field(revision, database, "memoId", "memo", "memo_local_");
            }
        }
        _ => {}
    }
    params
}

pub(crate) fn handle(
    request: RpcRequest,
    database: &mut Connection,
    root: &Path,
    migrations: &Path,
) -> Result<Value, String> {
    let params = resolve_rpc_params(request.method.as_str(), database, request.params);
    match request.method.as_str() {
        "system.info" => Ok(json!({
            "platform": env::consts::OS,
            "architecture": env::consts::ARCH,
            "dataDir": root,
            "protocolVersion": PROTOCOL_VERSION,
        })),
        "storage.health" => database
            .query_row("SELECT 1", [], |row| row.get::<_, i64>(0))
            .map(|_| json!({ "ok": true }))
            .map_err(|error| error.to_string()),
        "storage.backup" => backup_database(database, root)
            .map(|path| json!({ "ok": true, "path": path }))
            .map_err(|error| error.to_string()),
        "storage.backups" => list_backups(root).map_err(|error| error.to_string()),
        "storage.restore" => restore_database(database, root, migrations, &params),
        "sync.status" => sync_status(database),
        "sync.bootstrap.prepare" => prepare_sync_bootstrap(database, &params),
        "sync.outbox.list" => sync_outbox_list(database, &params),
        "sync.outbox.rememberTable" => sync_outbox_remember_table(database, &params),
        "sync.outbox.ack" => sync_outbox_ack(database, &params),
        "sync.outbox.fail" => sync_outbox_fail(database, &params),
        "sync.outbox.retry" => sync_outbox_retry(database, &params),
        "sync.outbox.recoverMemoUpdate" => sync_outbox_recover_memo_update(database, &params),
        "sync.outbox.reconcileOrphans" => sync_outbox_reconcile_orphans(database),
        "sync.outbox.discard" => sync_outbox_discard(database, &params),
        "sync.apply" => apply_sync_changes(database, &params),
        "sync.cursor.set" => {
            set_meta(
                database,
                "sync.cursor",
                &params
                    .get("cursor")
                    .and_then(Value::as_i64)
                    .unwrap_or(0)
                    .to_string(),
            )?;
            set_meta(
                database,
                "sync.identity",
                params
                    .get("syncIdentity")
                    .and_then(Value::as_str)
                    .unwrap_or(""),
            )?;
            set_meta(database, "sync.last_synced_at", &chrono_like_now())?;
            database
                .execute(
                    "DELETE FROM _edgeever_sidecar_meta WHERE key = ?1",
                    [SYNC_BOOTSTRAP_RESET_KEY],
                )
                .map_err(|e| e.to_string())?;
            database
                .execute_batch(
                    "DROP TABLE IF EXISTS temp._edgeever_bootstrap_preserved_memos;
                     DROP TABLE IF EXISTS temp._edgeever_bootstrap_preserved_notebooks;",
                )
                .map_err(|e| e.to_string())?;
            Ok(json!({ "ok": true }))
        }
        "notebook.list" => list_notebooks(database),
        "notebook.create" => {
            create_notebook(database, &params).map(|notebook| json!({ "notebook": notebook }))
        }
        "notebook.update" => {
            update_notebook(database, &params).map(|notebook| json!({ "notebook": notebook }))
        }
        "notebook.delete" => delete_notebook(database, &params, false),
        "notebook.trash" => delete_notebook(database, &params, true),
        "notebook.restore" => {
            restore_notebook(database, &params).map(|notebook| json!({ "notebook": notebook }))
        }
        "template.list" => list_templates(database),
        "template.cache" => cache_template(database, &params),
        "template.create" => {
            create_template(database, &params).map(|template| json!({ "template": template }))
        }
        "template.update" => {
            update_template(database, &params).map(|template| json!({ "template": template }))
        }
        "template.delete" => delete_template(database, &params),
        "resource.list" => list_resources(database, &params),
        "resource.integrity" => resource_integrity(database, &params),
        "resource.cache" => cache_resource(database, &params),
        "resource.delete" => delete_cached_resource(database, &params),
        "tag.list" => list_tags(database),
        "tag.rename" => rewrite_tag(database, &params, false),
        "tag.delete" => rewrite_tag(database, &params, true),
        "memo.acknowledgeMove" => crate::memo::acknowledge_move(database, &params),
        "memo.moveBatch" => move_memos(database, &params),
        "memo.deleteBatch" => delete_memos(database, &params),
        "memo.emptyTrash" => empty_trash(database),
        "memo.pinBatch" => pin_memos(database, &params),
        "memo.merge" => merge_memos(database, &params),
        "memo.list" => list_memos(database, &params),
        "memo.listTodoMemos" => list_todo_memos(database),
        "memo.rowPage" => {
            let table = string_param(&params, "tableId")?;
            let record = string_param(&params, "recordId")?;
            database.query_row(
                "SELECT (SELECT id FROM memos WHERE row_table_id = ?1 AND row_record_id = ?2),
                 EXISTS(SELECT 1 FROM _edgeever_sidecar_outbox WHERE entity_id = ?1),
                 (SELECT coalesce(max(id),0) FROM mobile_sync_changes)",
                rusqlite::params![table, record],
                |row| Ok(json!({"id": row.get::<_, Option<String>>(0)?, "pending": row.get::<_, bool>(1)?, "observedChange": row.get::<_, i64>(2)?})),
            ).map_err(|e| e.to_string())
        }
        "memo.get" => {
            let memo_id = string_param(&params, "memoId")?;
            memo_value(
                database,
                &memo_id,
                bool_param(&params, "includeDeleted", false),
            )
            .map(|memo| json!({ "memo": memo }))
        }
        "memo.create" => create_memo(database, &params).map(|memo| json!({ "memo": memo })),
        "memo.update" => update_memo(database, &params).map(|memo| json!({ "memo": memo })),
        "memo.updateGuarded" => {
            if !params
                .get("expectedLocalSnapshot")
                .is_some_and(Value::is_object)
            {
                return Err("A local snapshot is required for guarded note edits".to_owned());
            }
            update_memo(database, &params).map(|memo| json!({ "memo": memo }))
        }
        "memo.delete" => delete_memo(database, &params),
        "memo.restore" => restore_memo(database, &params).map(|memo| json!({ "memo": memo })),
        "memo.revisions" => list_memo_revisions(database, &params),
        "memo.restoreRevision" => restore_memo_revision(database, &params),
        "memo.revision.cache" => cache_memo_revision(database, &params),
        "app.shutdown" => Ok(json!({ "ok": true })),
        _ => Err(format!("Unknown sidecar method: {}", request.method)),
    }
}

fn chrono_like_now() -> String {
    // SQLite owns persisted timestamps; this value is only a human-readable sync marker.
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
        .to_string()
}
