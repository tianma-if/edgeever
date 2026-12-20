import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { globSync } from "node:fs";

const migrations = globSync("migrations/*.sql")
  .map((path) => path.replaceAll("\\", "/"))
  .sort();
const attachmentLibraryMigration = "migrations/0124_attachment_library.sql";

const apply = (database: Database, path: string) => {
  database.exec(readFileSync(path, "utf8"));
};

describe("attachment library migration", () => {
  test("backfills folders, categories, and memo references without changing resource identity", () => {
    const database = new Database(":memory:");
    database.exec("PRAGMA foreign_keys = ON");
    for (const path of migrations.filter((path) => path < attachmentLibraryMigration)) apply(database, path);

    database.prepare(`INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)`)
      .run("nb_assets", "ws_default", "Assets");
    database.prepare(`INSERT INTO memos (id, workspace_id, notebook_id, title) VALUES (?, ?, ?, ?)`)
      .run("memo_assets", "ws_default", "nb_assets", "Assets memo");
    const insertResource = database.prepare(`INSERT INTO resources (
      id, memo_id, original_memo_id, bucket_name, object_key, storage_config_id,
      kind, mime_type, filename, byte_size, sha256, width, height, metadata_json,
      is_deleted, created_at, updated_at
    ) VALUES (?, ?, NULL, 'bucket', ?, 'builtin', ?, ?, ?, ?, ?, NULL, NULL, '{}', 0, ?, ?)`);
    insertResource.run("res_one", "memo_assets", "objects/one", "image", "image/png", "Photo.PNG", 12, "hash-one", "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z");
    insertResource.run("res_two", "memo_assets", "objects/two", "attachment", "text/plain", "photo.png", 8, "hash-two", "2026-01-02T00:00:00.000Z", "2026-01-02T00:00:00.000Z");
    insertResource.run("res_three", "memo_assets", "objects/three", "attachment", "application/zip", "archive.zip", 16, "hash-three", "2026-01-03T00:00:00.000Z", "2026-01-03T00:00:00.000Z");
    insertResource.run("res_four", "memo_assets", "objects/four", "attachment", "application/octet-stream", "worker.rb", 24, "hash-four", "2026-01-04T00:00:00.000Z", "2026-01-04T00:00:00.000Z");
    insertResource.run("res_five", "memo_assets", "objects/five", "attachment", "application/octet-stream", "manual.mobi", 32, "hash-five", "2026-01-05T00:00:00.000Z", "2026-01-05T00:00:00.000Z");

    apply(database, attachmentLibraryMigration);

    const root = database.query("SELECT * FROM resource_folders WHERE workspace_id = 'ws_default' AND parent_id IS NULL").get() as Record<string, unknown>;
    expect(root.name).toBe("附件");
    expect(database.query("SELECT id FROM resource_folders WHERE workspace_id = 'ws_default' AND parent_id IS NOT NULL").all()).toEqual([]);

    const rows = database.query("SELECT id, workspace_id, folder_id, filename, name_key, asset_category FROM resources ORDER BY created_at").all() as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(5);
    expect(rows[0]).toMatchObject({
      id: "res_one",
      workspace_id: "ws_default",
      folder_id: root.id,
      asset_category: "image",
    });
    expect(rows[1]).toMatchObject({ id: "res_two", asset_category: "image" });
    expect(rows[2]).toMatchObject({ id: "res_three", asset_category: "other" });
    expect(rows[3]).toMatchObject({ id: "res_four", asset_category: "document" });
    expect(rows[4]).toMatchObject({ id: "res_five", asset_category: "document" });
    expect(rows[0]).toMatchObject({ filename: "Photo.PNG", name_key: "photo.png" });
    expect(rows[1]).toMatchObject({ filename: "photo.png", name_key: "photo.png" });
    expect(database.query("SELECT object_key FROM resources WHERE id = 'res_one'").get()).toEqual({ object_key: "objects/one" });

    const references = database.query("SELECT memo_id, resource_id FROM memo_resource_references ORDER BY resource_id").all();
    expect(references).toEqual([
      { memo_id: "memo_assets", resource_id: "res_five" },
      { memo_id: "memo_assets", resource_id: "res_four" },
      { memo_id: "memo_assets", resource_id: "res_one" },
      { memo_id: "memo_assets", resource_id: "res_three" },
      { memo_id: "memo_assets", resource_id: "res_two" },
    ]);
  });

  test("backfills attachment roots for workspaces that exist when the library migration runs", () => {
    const database = new Database(":memory:");
    for (const path of migrations.filter((path) => path < attachmentLibraryMigration)) apply(database, path);

    database.query("INSERT INTO workspaces (id, name, is_personal) VALUES ('ws_before_library', 'Before library', 1)").run();

    apply(database, attachmentLibraryMigration);

    expect(database.query(
      "SELECT id, name FROM resource_folders WHERE workspace_id = 'ws_before_library' AND parent_id IS NULL",
    ).get()).toEqual({ id: "rf_root_ws_before_library", name: "附件" });
  });

  test("preserves resource download tokens while rebuilding resources", () => {
    const database = new Database(":memory:");
    database.exec("PRAGMA foreign_keys = ON");
    for (const path of migrations.filter((path) => path < attachmentLibraryMigration)) apply(database, path);

    database.prepare(`INSERT INTO notebooks (id, workspace_id, name) VALUES (?, ?, ?)`)
      .run("nb_tokens", "ws_default", "Tokens");
    database.prepare(`INSERT INTO memos (id, workspace_id, notebook_id, title) VALUES (?, ?, ?, ?)`)
      .run("memo_tokens", "ws_default", "nb_tokens", "Tokens memo");
    database.run(
      `INSERT INTO resources (
        id, memo_id, original_memo_id, bucket_name, object_key, storage_config_id,
        kind, mime_type, filename, byte_size, sha256, width, height, metadata_json,
        is_deleted, created_at, updated_at
      ) VALUES ('res_token', 'memo_tokens', NULL, 'bucket', 'objects/token', 'builtin',
        'attachment', 'text/plain', 'token.txt', 5, 'hash-token', NULL, NULL, '{}', 0,
        '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
    );
    database.run(
      `INSERT INTO resource_download_tokens (
        id, workspace_id, resource_id, token_hash, actor_type, actor_id, api_token_id,
        session_id, created_at, expires_at
      ) VALUES ('rdt_before_library', 'ws_default', 'res_token', 'hash', 'user', 'usr_default',
        NULL, NULL, '2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z')`,
    );

    apply(database, attachmentLibraryMigration);

    expect(database.query("SELECT id, resource_id FROM resource_download_tokens").all()).toEqual([
      { id: "rdt_before_library", resource_id: "res_token" },
    ]);
    expect(database.query("PRAGMA foreign_key_check").all()).toEqual([]);

    database.run("DELETE FROM resources WHERE id = 'res_token'");
    expect(database.query("SELECT COUNT(*) AS count FROM resource_download_tokens").get()).toEqual({ count: 0 });
  });

  test("enforces one library file namespace while allowing memo-bound duplicate names", () => {
    const database = new Database(":memory:");
    database.exec("PRAGMA foreign_keys = ON");
    for (const path of migrations) apply(database, path);
    const rootId = `rf_root_${"ws_default"}`;
    database.run("INSERT INTO notebooks (id, workspace_id, name) VALUES ('nb_namespace', 'ws_default', 'Namespace')");
    database.run(
      "INSERT INTO memos (id, workspace_id, notebook_id, title) VALUES ('memo_namespace', 'ws_default', 'nb_namespace', 'Namespace')",
    );
    database.run(
      `INSERT INTO resources (
         id, workspace_id, folder_id, memo_id, original_memo_id, bucket_name, object_key,
         storage_config_id, kind, asset_category, mime_type, filename, name_key, byte_size,
         sha256, revision, metadata_json, is_deleted, created_at, updated_at
       ) VALUES ('res_namespace', 'ws_default', ?, NULL, NULL, 'test', 'namespace.txt', 'builtin',
         'attachment', 'document', 'text/plain', 'shared.txt', 'shared.txt', 1, NULL, 1, '{}', 0,
         '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      [rootId],
    );

    expect(() => database.run(
      `INSERT INTO resource_folders (id, workspace_id, parent_id, name, name_key)
       VALUES ('rf_namespace_conflict', 'ws_default', ?, 'Shared.txt', 'shared.txt')`,
      [rootId],
    )).toThrow("asset_name_conflict");

    database.run(
      `INSERT INTO resource_folders (id, workspace_id, parent_id, name, name_key)
       VALUES ('rf_namespace_owner', 'ws_default', ?, 'Folder', 'folder')`,
      [rootId],
    );
    database.run(
      `INSERT INTO resources (
         id, workspace_id, folder_id, memo_id, original_memo_id, bucket_name, object_key,
         storage_config_id, kind, asset_category, mime_type, filename, name_key, byte_size,
         sha256, revision, metadata_json, is_deleted, created_at, updated_at
       ) VALUES ('res_memo_duplicate', 'ws_default', ?, 'memo_namespace', NULL, 'test', 'memo-duplicate.txt',
         'builtin', 'attachment', 'document', 'text/plain', 'shared.txt', 'shared.txt', 1, NULL, 1, '{}', 0,
         '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      [rootId],
    );
    database.run(
      `INSERT INTO resources (
         id, workspace_id, folder_id, memo_id, original_memo_id, bucket_name, object_key,
         storage_config_id, kind, asset_category, mime_type, filename, name_key, byte_size,
         sha256, revision, metadata_json, is_deleted, created_at, updated_at
       ) VALUES ('res_memo_folder_duplicate', 'ws_default', ?, 'memo_namespace', NULL, 'test', 'memo-folder.txt',
         'builtin', 'attachment', 'document', 'text/plain', 'Folder', 'folder', 1, NULL, 1, '{}', 0,
         '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      [rootId],
    );
    expect(() => database.run(
      `INSERT INTO resources (
         id, workspace_id, folder_id, memo_id, original_memo_id, bucket_name, object_key,
         storage_config_id, kind, asset_category, mime_type, filename, name_key, byte_size,
         sha256, revision, metadata_json, is_deleted, created_at, updated_at
       ) VALUES ('res_namespace_conflict', 'ws_default', ?, NULL, NULL, 'test', 'namespace-2.txt',
         'builtin', 'attachment', 'document', 'text/plain', 'Folder', 'folder', 1, NULL, 1, '{}', 0,
         '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')`,
      [rootId],
    )).toThrow("asset_name_conflict");
  });
});
