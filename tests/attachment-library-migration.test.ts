import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { globSync } from "node:fs";

const migrations = globSync("migrations/*.sql")
  .map((path) => path.replaceAll("\\", "/"))
  .sort();

const apply = (database: Database, path: string) => {
  database.exec(readFileSync(path, "utf8"));
};

describe("attachment library migration", () => {
  test("backfills folders, categories, and memo references without changing resource identity", () => {
    const database = new Database(":memory:");
    database.exec("PRAGMA foreign_keys = ON");
    for (const path of migrations.filter((path) => path < "migrations/0115")) apply(database, path);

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

    apply(database, "migrations/0115_attachment_library.sql");

    const root = database.query("SELECT * FROM resource_folders WHERE workspace_id = 'ws_default' AND parent_id IS NULL").get() as Record<string, unknown>;
    const legacy = database.query("SELECT * FROM resource_folders WHERE workspace_id = 'ws_default' AND parent_id = ?").get(root.id) as Record<string, unknown>;
    expect(root.name).toBe("附件");
    expect(legacy.name).toBe("旧附件");

    const rows = database.query("SELECT id, workspace_id, folder_id, filename, name_key, asset_category FROM resources ORDER BY created_at").all() as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      id: "res_one",
      workspace_id: "ws_default",
      folder_id: legacy.id,
      asset_category: "image",
    });
    expect(rows[1]).toMatchObject({ id: "res_two", asset_category: "image" });
    expect(rows[2]).toMatchObject({ id: "res_three", asset_category: "other" });
    expect(rows[1].name_key).not.toBe(rows[0].name_key);
    expect(database.query("SELECT object_key FROM resources WHERE id = 'res_one'").get()).toEqual({ object_key: "objects/one" });

    const references = database.query("SELECT memo_id, resource_id FROM memo_resource_references ORDER BY resource_id").all();
    expect(references).toEqual([
      { memo_id: "memo_assets", resource_id: "res_one" },
      { memo_id: "memo_assets", resource_id: "res_three" },
      { memo_id: "memo_assets", resource_id: "res_two" },
    ]);
  });

  test("backfills attachment roots for workspaces created after the library migration", () => {
    const database = new Database(":memory:");
    for (const path of migrations.filter((path) => path < "migrations/0117")) apply(database, path);

    database.query("INSERT INTO workspaces (id, name, is_personal) VALUES ('ws_after_library', 'After library', 1)").run();
    expect(database.query(
      "SELECT COUNT(*) AS count FROM resource_folders WHERE workspace_id = 'ws_after_library' AND parent_id IS NULL",
    ).get()).toEqual({ count: 0 });

    apply(database, "migrations/0117_backfill_attachment_roots.sql");

    expect(database.query(
      "SELECT id, name FROM resource_folders WHERE workspace_id = 'ws_after_library' AND parent_id IS NULL",
    ).get()).toEqual({ id: "rf_root_ws_after_library", name: "附件" });
  });
});
