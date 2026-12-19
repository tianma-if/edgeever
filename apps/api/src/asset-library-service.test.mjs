import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter.ts";
import { registerAssetShareRoutes } from "./asset-share-routes.ts";
import {
  createResourceFolder,
  createTextResource,
  deleteResourceFolder,
  deleteResourceEntry,
  listAssetLibrary,
  listAssetFolderSearchHits,
  moveAssetEntries,
  readEditableResourceContent,
  renameResource,
  saveEditableResourceContent,
} from "./asset-library-service.ts";
import {
  createAssetShare,
  getAssetShareForManagement,
  getPublicAssetResource,
  getPublicAssetShare,
  listAssetShares,
  updateAssetShare,
} from "./asset-share-service.ts";
import {
  getSharedWithMeAssetResourceRow,
  grantAssetInternalShare,
  listAssetInternalShares,
  listSharedWithMeAssetFolderItems,
  listSharedWithMeAssets,
  revokeAssetInternalShare,
} from "./asset-internal-share-service.ts";
import { createAttachmentResource } from "./resource-service.ts";
import { initiateResourceUpload } from "./resource-upload-service.ts";

const cleanups = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

const createFixture = () => {
  const sqlite = new Database(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  for (const migration of globSync("migrations/*.sql").sort()) {
    sqlite.exec(readFileSync(migration, "utf8"));
  }
  const directory = mkdtempSync(join(tmpdir(), "edgeever-asset-library-"));
  cleanups.push(() => {
    sqlite.close();
    rmSync(directory, { recursive: true, force: true });
  });

  sqlite.query("INSERT INTO workspaces (id, name, is_personal) VALUES (?, ?, 1)")
    .run("ws_assets", "Asset workspace");
  sqlite.query(
    `INSERT INTO resource_folders (id, workspace_id, parent_id, name, name_key)
     VALUES ('rf_root_ws_assets', 'ws_assets', NULL, 'Attachments', 'attachments')`,
  ).run();
  sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES ('nb_assets', 'ws_assets', 'Assets')").run();

  const storage = createSelfHostedStorageAdapter(sqlite, directory);
  const userAuth = {
    kind: "user",
    actorType: "user",
    actorId: "user_owner",
    username: "owner",
    displayName: "Owner",
    scopes: [],
    workspaceId: "ws_assets",
    role: "owner",
  };
  const context = (auth = userAuth) => ({
    env: { storage },
    get: (key) => key === "auth" ? auth : undefined,
  });
  return { sqlite, storage, context, userAuth };
};

describe("attachment library service", () => {
  test("returns matching folders and their matching descendants independently", async () => {
    const { context } = createFixture();
    const matched = await createResourceFolder(context(), {
      parentId: "rf_root_ws_assets",
      name: "anyone",
    });
    const nested = await createResourceFolder(context(), {
      parentId: matched.id,
      name: "anything",
    });
    await createTextResource(context(), {
      folderId: matched.id,
      filename: "any.py",
      bytes: new TextEncoder().encode("direct child"),
    });
    await createTextResource(context(), {
      folderId: nested.id,
      filename: "any-deep.py",
      bytes: new TextEncoder().encode("nested child"),
    });

    const database = context().env.storage.db;
    const roots = [{ key: "root", workspaceId: "ws_assets", folderId: "rf_root_ws_assets" }];
    await createTextResource(context(), {
      folderId: "rf_root_ws_assets",
      filename: "anytime.txt",
      bytes: new TextEncoder().encode("outside"),
    });
    const hits = (await listAssetFolderSearchHits(database, { query: "any", roots })).get("root") ?? [];
    expect(hits.map((hit) => `${hit.targetType}:${hit.title}`).sort()).toEqual([
      "resource:any-deep.py",
      "resource:any.py",
      "folder:anyone",
      "folder:anything",
      "resource:anytime.txt",
    ].sort());
    expect(hits).toEqual(expect.arrayContaining([
      expect.objectContaining({
        targetType: "folder",
        id: matched.id,
        relativePath: "anyone",
        folderPath: "",
      }),
      expect.objectContaining({
        targetType: "resource",
        title: "any.py",
        relativePath: "anyone / any.py",
        folderPath: "anyone",
      }),
      expect.objectContaining({
        targetType: "folder",
        id: nested.id,
        relativePath: "anyone / anything",
        folderPath: "anyone",
      }),
      expect.objectContaining({
        targetType: "resource",
        title: "any-deep.py",
        relativePath: "anyone / anything / any-deep.py",
        folderPath: "anyone / anything",
      }),
    ]));
  });

  test("creates empty and filled text files and enforces optimistic concurrency", async () => {
    const { context, sqlite } = createFixture();
    const rootId = "rf_root_ws_assets";
    const folder = await createResourceFolder(context(), { parentId: rootId, name: "Notes" });
    const blank = await createTextResource(context(), {
      folderId: folder.id,
      filename: "empty.txt",
      bytes: new Uint8Array(),
    });
    expect(blank.byteSize).toBe(0);
    const openedBlank = await readEditableResourceContent(context(), blank.id);
    expect(openedBlank.text).toBe("");
    expect(openedBlank.byteSize).toBe(0);
    expect(openedBlank.etag).toBeTruthy();

    const resource = await createTextResource(context(), {
      folderId: folder.id,
      filename: "todo.txt",
      bytes: new TextEncoder().encode("first"),
    });
    const opened = await readEditableResourceContent(context(), resource.id);
    expect(opened.text).toBe("first");
    expect(opened.etag).toBeTruthy();

    const saved = await saveEditableResourceContent(
      context(),
      resource.id,
      opened.etag,
      new TextEncoder().encode("second"),
    );
    expect(saved.revision).toBe(resource.revision + 1);
    await expect(saveEditableResourceContent(
      context(),
      resource.id,
      opened.etag,
      new TextEncoder().encode("stale"),
    )).rejects.toMatchObject({ code: "resource_conflict" });
    const cleared = await saveEditableResourceContent(
      context(),
      resource.id,
      saved.sha256,
      new Uint8Array(),
    );
    expect(cleared.byteSize).toBe(0);
    expect(sqlite.query("SELECT byte_size FROM resources WHERE id = ?").get(resource.id)).toEqual({ byte_size: 0 });
  });

  test("reports every referencing note before deleting a library resource", async () => {
    const { context, sqlite } = createFixture();
    const resource = await createTextResource(context(), {
      folderId: "rf_root_ws_assets",
      filename: "referenced.txt",
      bytes: new TextEncoder().encode("referenced"),
    });
    sqlite.query(
      "INSERT INTO memos (id, workspace_id, notebook_id, title) VALUES (?, 'ws_assets', 'nb_assets', ?)",
    ).run("memo_referenced", "Referenced note");
    sqlite.query(
      "INSERT INTO memo_resource_references (memo_id, resource_id) VALUES (?, ?)",
    ).run("memo_referenced", resource.id);

    await expect(deleteResourceEntry(context(), resource.id)).rejects.toMatchObject({
      code: "resource_in_use",
      status: 409,
      details: {
        resourceId: resource.id,
        memoReferences: [{
          id: "memo_referenced",
          title: "Referenced note",
          notebookId: "nb_assets",
        }],
      },
    });
    expect(sqlite.query("SELECT is_deleted FROM resources WHERE id = ?").get(resource.id))
      .toEqual({ is_deleted: 0 });
  });

  test("keeps resources referenced by notes in the trash", async () => {
    const { context, sqlite } = createFixture();
    const resource = await createTextResource(context(), {
      folderId: "rf_root_ws_assets",
      filename: "trashed-reference.txt",
      bytes: new TextEncoder().encode("referenced"),
    });
    sqlite.query(
      "INSERT INTO memos (id, workspace_id, notebook_id, title, is_deleted, deleted_at) VALUES (?, 'ws_assets', 'nb_assets', ?, 1, ?)",
    ).run("memo_trashed_reference", "Trashed note", "2026-01-01T00:00:00.000Z");
    sqlite.query(
      "INSERT INTO memo_resource_references (memo_id, resource_id) VALUES (?, ?)",
    ).run("memo_trashed_reference", resource.id);

    await expect(deleteResourceEntry(context(), resource.id)).rejects.toMatchObject({
      code: "resource_in_use",
      details: {
        resourceId: resource.id,
        memoReferenceCount: 1,
      },
    });
    expect(sqlite.query("SELECT is_deleted FROM resources WHERE id = ?").get(resource.id))
      .toEqual({ is_deleted: 0 });
  });

  test("removes internal grants when deleting a resource or empty folder", async () => {
    const { context, sqlite } = createFixture();
    sqlite.query("INSERT INTO users (id, username, password_hash) VALUES ('usr_owner', 'owner', 'unused')").run();
    sqlite.query("INSERT INTO users (id, username, password_hash) VALUES ('usr_viewer', 'viewer', 'unused')").run();
    const folder = await createResourceFolder(context(), {
      parentId: "rf_root_ws_assets",
      name: "Shared folder",
    });
    const resource = await createTextResource(context(), {
      folderId: "rf_root_ws_assets",
      filename: "shared.txt",
      bytes: new TextEncoder().encode("shared"),
    });
    sqlite.query(
      `INSERT INTO internal_asset_shares (id, workspace_id, resource_id, target_user_id, created_by)
       VALUES ('ias_resource', 'ws_assets', ?, 'usr_viewer', 'usr_owner')`,
    ).run(resource.id);
    sqlite.query(
      `INSERT INTO internal_asset_shares (id, workspace_id, folder_id, target_user_id, created_by)
       VALUES ('ias_folder', 'ws_assets', ?, 'usr_viewer', 'usr_owner')`,
    ).run(folder.id);

    await deleteResourceEntry(context(), resource.id);
    await deleteResourceFolder(context(), folder.id);

    expect(sqlite.query("SELECT id FROM internal_asset_shares ORDER BY id").all()).toEqual([]);
  });

  test("marks a resource deleted before cleaning up its object", async () => {
    const { context, sqlite, storage } = createFixture();
    const resource = await createTextResource(context(), {
      folderId: "rf_root_ws_assets",
      filename: "cleanup.txt",
      bytes: new TextEncoder().encode("cleanup"),
    });
    const { object_key: objectKey } = sqlite.query(
      "SELECT object_key FROM resources WHERE id = ?",
    ).get(resource.id);
    const originalDelete = storage.resources.delete.bind(storage.resources);
    let stateDuringCleanup;
    storage.resources.delete = async (keys) => {
      stateDuringCleanup = sqlite.query(
        "SELECT is_deleted, deleted_at FROM resources WHERE id = ?",
      ).get(resource.id);
      await originalDelete(keys);
    };

    await deleteResourceEntry(context(), resource.id);

    expect(stateDuringCleanup).toEqual({
      is_deleted: 1,
      deleted_at: expect.any(String),
    });
    expect(await storage.resources.get(objectKey)).toBeNull();
  });

  test("keeps the row deleted when best-effort object cleanup fails", async () => {
    const { context, sqlite, storage } = createFixture();
    const resource = await createTextResource(context(), {
      folderId: "rf_root_ws_assets",
      filename: "orphan.txt",
      bytes: new TextEncoder().encode("orphan"),
    });
    storage.resources.delete = async () => {
      throw new Error("storage unavailable");
    };
    const originalError = console.error;
    console.error = () => {};
    try {
      await expect(deleteResourceEntry(context(), resource.id)).resolves.toBeUndefined();
    } finally {
      console.error = originalError;
    }

    expect(sqlite.query(
      "SELECT is_deleted FROM resources WHERE id = ?",
    ).get(resource.id)).toEqual({ is_deleted: 1 });
  });

  test("does not delete the object or audit again for an already deleted resource", async () => {
    const { context, sqlite, storage } = createFixture();
    const resource = await createTextResource(context(), {
      folderId: "rf_root_ws_assets",
      filename: "idempotent.txt",
      bytes: new TextEncoder().encode("idempotent"),
    });
    let objectDeletes = 0;
    let batches = 0;
    const originalDelete = storage.resources.delete.bind(storage.resources);
    const originalBatch = storage.db.batch.bind(storage.db);
    storage.resources.delete = async (keys) => {
      objectDeletes += 1;
      await originalDelete(keys);
    };
    storage.db.batch = async (statements) => {
      batches += 1;
      return originalBatch(statements);
    };

    await deleteResourceEntry(context(), resource.id);
    await deleteResourceEntry(context(), resource.id);

    expect(objectDeletes).toBe(1);
    expect(batches).toBe(1);
    expect(sqlite.query(
      "SELECT COUNT(*) AS count FROM audit_events WHERE entity_id = ? AND action = 'resource.delete'",
    ).get(resource.id)).toEqual({ count: 1 });
  });

  test("recursively deletes folders and cleans nested objects and shares", async () => {
    const { context, sqlite, storage } = createFixture();
    sqlite.query("INSERT INTO users (id, username, password_hash) VALUES ('usr_owner', 'owner', 'unused')").run();
    sqlite.query("INSERT INTO users (id, username, password_hash) VALUES ('usr_viewer', 'viewer', 'unused')").run();
    const folder = await createResourceFolder(context(), {
      parentId: "rf_root_ws_assets",
      name: "Archive",
    });
    const child = await createResourceFolder(context(), { parentId: folder.id, name: "2026" });
    const leaf = await createResourceFolder(context(), { parentId: child.id, name: "Reports" });
    const nested = await createTextResource(context(), {
      folderId: leaf.id,
      filename: "nested.txt",
      bytes: new TextEncoder().encode("nested"),
    });
    const sibling = await createTextResource(context(), {
      folderId: folder.id,
      filename: "sibling.txt",
      bytes: new TextEncoder().encode("sibling"),
    });
    const outside = await createTextResource(context(), {
      folderId: "rf_root_ws_assets",
      filename: "outside.txt",
      bytes: new TextEncoder().encode("outside"),
    });
    const objectKey = sqlite.query("SELECT object_key FROM resources WHERE id = ?").get(nested.id).object_key;
    expect(await storage.resources.get(objectKey)).not.toBeNull();

    sqlite.query(
      `INSERT INTO asset_shares (id, workspace_id, folder_id, token, public_code)
       VALUES ('share_folder', 'ws_assets', ?, 'token-folder', 'foldercode')`,
    ).run(folder.id);
    sqlite.query(
      `INSERT INTO asset_shares (id, workspace_id, resource_id, token, public_code)
       VALUES ('share_resource', 'ws_assets', ?, 'token-resource', 'resourcecode')`,
    ).run(nested.id);
    sqlite.query(
      `INSERT INTO internal_asset_shares (id, workspace_id, folder_id, target_user_id, created_by)
       VALUES ('internal_folder', 'ws_assets', ?, 'usr_viewer', 'usr_owner')`,
    ).run(leaf.id);
    sqlite.query(
      `INSERT INTO internal_asset_shares (id, workspace_id, resource_id, target_user_id, created_by)
       VALUES ('internal_resource', 'ws_assets', ?, 'usr_viewer', 'usr_owner')`,
    ).run(nested.id);

    await deleteResourceFolder(context(), folder.id);

    expect(sqlite.query(
      `SELECT COUNT(*) AS count FROM resource_folders
       WHERE id IN (?, ?, ?) AND deleted_at IS NOT NULL`,
    ).get(folder.id, child.id, leaf.id)).toEqual({ count: 3 });
    const resources = sqlite.query(
      `SELECT id, is_deleted FROM resources
       WHERE id IN (?, ?, ?) ORDER BY id`,
    ).all(nested.id, sibling.id, outside.id);
    expect(resources).toEqual([
      { id: outside.id, is_deleted: 0 },
      { id: sibling.id, is_deleted: 1 },
      { id: nested.id, is_deleted: 1 },
    ].sort((left, right) => left.id.localeCompare(right.id)));
    expect(sqlite.query("SELECT id FROM asset_shares ORDER BY id").all()).toEqual([]);
    expect(sqlite.query("SELECT id FROM internal_asset_shares ORDER BY id").all()).toEqual([]);
    expect(await storage.resources.get(objectKey)).toBeNull();
  });

  test("keeps the whole folder tree when a nested file is referenced", async () => {
    const { context, sqlite } = createFixture();
    const folder = await createResourceFolder(context(), {
      parentId: "rf_root_ws_assets",
      name: "Referenced tree",
    });
    const child = await createResourceFolder(context(), { parentId: folder.id, name: "Deep" });
    const nested = await createTextResource(context(), {
      folderId: child.id,
      filename: "linked.txt",
      bytes: new TextEncoder().encode("linked"),
    });
    const unreferenced = await createTextResource(context(), {
      folderId: child.id,
      filename: "free.txt",
      bytes: new TextEncoder().encode("free"),
    });
    sqlite.query(
      "INSERT INTO memos (id, workspace_id, notebook_id, title) VALUES (?, 'ws_assets', 'nb_assets', ?)",
    ).run("memo_nested_reference", "Nested reference");
    sqlite.query(
      "INSERT INTO memo_resource_references (memo_id, resource_id) VALUES (?, ?)",
    ).run("memo_nested_reference", nested.id);

    await expect(deleteResourceFolder(context(), folder.id)).rejects.toMatchObject({
      code: "resource_in_use",
      status: 409,
      details: {
        resourceId: nested.id,
        memoReferences: [{
          id: "memo_nested_reference",
          title: "Nested reference",
          notebookId: "nb_assets",
        }],
      },
    });

    expect(sqlite.query(
      `SELECT COUNT(*) AS count FROM resource_folders
       WHERE id IN (?, ?) AND deleted_at IS NULL`,
    ).get(folder.id, child.id)).toEqual({ count: 2 });
    expect(sqlite.query(
      `SELECT COUNT(*) AS count FROM resources
       WHERE id IN (?, ?) AND is_deleted = 0`,
    ).get(nested.id, unreferenced.id)).toEqual({ count: 2 });
  });

  test("rechecks note references inside the folder deletion batch", async () => {
    const { context, sqlite, storage } = createFixture();
    const folder = await createResourceFolder(context(), {
      parentId: "rf_root_ws_assets",
      name: "Racing tree",
    });
    const resource = await createTextResource(context(), {
      folderId: folder.id,
      filename: "racing.txt",
      bytes: new TextEncoder().encode("racing"),
    });
    sqlite.query(
      "INSERT INTO memos (id, workspace_id, notebook_id, title) VALUES (?, 'ws_assets', 'nb_assets', ?)",
    ).run("memo_racing_reference", "Racing reference");

    const originalDatabase = storage.db;
    let injected = false;
    storage.db = {
      prepare: originalDatabase.prepare.bind(originalDatabase),
      batch: async (statements) => {
        if (!injected) {
          injected = true;
          sqlite.query(
            "INSERT INTO memo_resource_references (memo_id, resource_id) VALUES (?, ?)",
          ).run("memo_racing_reference", resource.id);
        }
        return originalDatabase.batch(statements);
      },
    };

    await expect(deleteResourceFolder(context(), folder.id)).rejects.toMatchObject({
      code: "resource_in_use",
      status: 409,
      details: { resourceId: resource.id },
    });
    expect(injected).toBe(true);
    expect(sqlite.query("SELECT deleted_at FROM resource_folders WHERE id = ?").get(folder.id))
      .toEqual({ deleted_at: null });
    expect(sqlite.query("SELECT is_deleted FROM resources WHERE id = ?").get(resource.id))
      .toEqual({ is_deleted: 0 });
  });

  test("deletes a deep and wide folder tree in one set-based batch", async () => {
    const { context, sqlite } = createFixture();
    const root = await createResourceFolder(context(), {
      parentId: "rf_root_ws_assets",
      name: "Bulk tree",
    });
    const insertFolder = sqlite.query(
      `INSERT INTO resource_folders (id, workspace_id, parent_id, name, name_key)
       VALUES (?, 'ws_assets', ?, ?, ?)`,
    );
    const insertResource = sqlite.query(
      `INSERT INTO resources (
         id, workspace_id, folder_id, object_key, kind, asset_category, filename, name_key
       ) VALUES (?, 'ws_assets', ?, ?, 'attachment', 'document', ?, ?)`,
    );

    sqlite.transaction(() => {
      let parentId = root.id;
      for (let depth = 0; depth < 120; depth += 1) {
        const folderId = `rf_bulk_chain_${depth}`;
        const name = `chain-${depth}.txt`;
        insertFolder.run(folderId, parentId, `chain-${depth}`, `chain-${depth}`);
        insertResource.run(`res_bulk_chain_${depth}`, folderId, `bulk/chain/${depth}`, name, name);
        parentId = folderId;
      }
      for (let width = 0; width < 180; width += 1) {
        const folderId = `rf_bulk_wide_${width}`;
        insertFolder.run(folderId, root.id, `wide-${width}`, `wide-${width}`);
        for (let index = 0; index < 2; index += 1) {
          const name = `wide-${width}-${index}.txt`;
          insertResource.run(
            `res_bulk_wide_${width}_${index}`,
            folderId,
            `bulk/wide/${width}/${index}`,
            name,
            name,
          );
        }
      }
    })();

    expect(sqlite.query(
      "SELECT COUNT(*) AS count FROM resource_folders WHERE id LIKE 'rf_bulk_%' AND deleted_at IS NULL",
    ).get()).toEqual({ count: 300 });
    expect(sqlite.query(
      "SELECT COUNT(*) AS count FROM resources WHERE id LIKE 'res_bulk_%' AND is_deleted = 0",
    ).get()).toEqual({ count: 480 });

    await deleteResourceFolder(context(), root.id);

    expect(sqlite.query(
      "SELECT COUNT(*) AS count FROM resource_folders WHERE id LIKE 'rf_bulk_%' AND deleted_at IS NULL",
    ).get()).toEqual({ count: 0 });
    expect(sqlite.query(
      "SELECT COUNT(*) AS count FROM resources WHERE id LIKE 'res_bulk_%' AND is_deleted = 0",
    ).get()).toEqual({ count: 0 });
  });

  test("does not reveal referenced note metadata to write-only API tokens", async () => {
    const { context, sqlite, userAuth } = createFixture();
    const resource = await createTextResource(context(), {
      folderId: "rf_root_ws_assets",
      filename: "private-reference.txt",
      bytes: new TextEncoder().encode("private"),
    });
    sqlite.query(
      "INSERT INTO memos (id, workspace_id, notebook_id, title) VALUES (?, ?, ?, ?)",
    ).run("memo_private", "ws_assets", "nb_assets", "Private note");
    sqlite.query(
      "INSERT INTO memo_resource_references (memo_id, resource_id) VALUES (?, ?)",
    ).run("memo_private", resource.id);
    const agentAuth = {
      ...userAuth,
      kind: "agent",
      actorType: "agent",
      actorId: "token_write_resources",
      scopes: ["write:resources"],
      notebookAccess: null,
    };

    await expect(deleteResourceEntry(context(agentAuth), resource.id)).rejects.toMatchObject({
      code: "resource_in_use",
      status: 409,
      details: {
        resourceId: resource.id,
        memoReferenceCount: 1,
      },
    });
  });

  test("moves resources into a collision-free name without changing content", async () => {
    const { context } = createFixture();
    const rootId = "rf_root_ws_assets";
    const source = await createResourceFolder(context(), { parentId: rootId, name: "Source" });
    const target = await createResourceFolder(context(), { parentId: rootId, name: "Target" });
    const moving = await createTextResource(context(), {
      folderId: source.id,
      filename: "note.txt",
      bytes: new TextEncoder().encode("moving"),
    });
    const originalObjectKey = (await context().env.storage.db.prepare(
      "SELECT object_key FROM resources WHERE id = ?",
    ).bind(moving.id).first()).object_key;
    await createTextResource(context(), {
      folderId: target.id,
      filename: "note.txt",
      bytes: new TextEncoder().encode("existing"),
    });

    await moveAssetEntries(context(), {
      resourceIds: [moving.id],
      folderIds: [],
      targetFolderId: target.id,
    });
    const row = (await context().env.storage.db.prepare(
      "SELECT folder_id, filename, object_key, sha256 FROM resources WHERE id = ?",
    ).bind(moving.id).first());
    expect(row).toMatchObject({
      folder_id: target.id,
      filename: "note (2).txt",
      object_key: originalObjectKey,
      sha256: moving.sha256,
    });
  });

  test("does not rename entries when moving them within the same folder", async () => {
    const { context } = createFixture();
    const resource = await createTextResource(context(), {
      folderId: "rf_root_ws_assets",
      filename: "stay.txt",
      bytes: new TextEncoder().encode("stay"),
    });

    await moveAssetEntries(context(), {
      resourceIds: [resource.id],
      folderIds: [],
      targetFolderId: "rf_root_ws_assets",
    });

    expect((await context().env.storage.db.prepare(
      "SELECT filename, revision FROM resources WHERE id = ?",
    ).bind(resource.id).first())).toEqual({ filename: "stay.txt", revision: resource.revision });
  });

  test("returns a suggested name for manual rename conflicts and rejects invalid names", async () => {
    const { context } = createFixture();
    const first = await createTextResource(context(), {
      folderId: "rf_root_ws_assets",
      filename: "report.txt",
      bytes: new TextEncoder().encode("first"),
    });
    const second = await createTextResource(context(), {
      folderId: "rf_root_ws_assets",
      filename: "other.txt",
      bytes: new TextEncoder().encode("second"),
    });

    await expect(renameResource(context(), second.id, first.filename)).rejects.toMatchObject({
      code: "asset_name_conflict",
      details: { suggestedName: "report (2).txt" },
    });
    await expect(createResourceFolder(context(), {
      parentId: "rf_root_ws_assets",
      name: "invalid/name",
    })).rejects.toMatchObject({ code: "invalid_asset_name" });
    await expect(createTextResource(context(), {
      folderId: "rf_root_ws_assets",
      filename: "invalid\u0000.txt",
      bytes: new TextEncoder().encode("invalid"),
    })).rejects.toMatchObject({ code: "invalid_asset_name" });
  });

  test("maps a concurrent cross-table name conflict to the normal 409 response", async () => {
    const { context, sqlite, storage } = createFixture();
    storage.db.batch = async () => {
      sqlite.query(
        `INSERT INTO resource_folders (id, workspace_id, parent_id, name, name_key)
         VALUES ('rf_race', 'ws_assets', 'rf_root_ws_assets', 'Race', 'race')`,
      ).run();
      throw new Error("asset_name_conflict");
    };

    await expect(createResourceFolder(context(), {
      parentId: "rf_root_ws_assets",
      name: "Race",
    })).rejects.toMatchObject({
      code: "asset_name_conflict",
      status: 409,
      details: { suggestedName: "Race (2)" },
    });
  });

  test("limits token listings and writes to the granted folder subtree", async () => {
    const { context, userAuth, sqlite } = createFixture();
    const rootId = "rf_root_ws_assets";
    const granted = await createResourceFolder(context(), { parentId: rootId, name: "Granted" });
    const hidden = await createResourceFolder(context(), { parentId: rootId, name: "Hidden" });
    await createTextResource(context(), {
      folderId: granted.id,
      filename: "visible.txt",
      bytes: new TextEncoder().encode("visible"),
    });
    await createTextResource(context(), {
      folderId: hidden.id,
      filename: "hidden.txt",
      bytes: new TextEncoder().encode("hidden"),
    });

    const agentAuth = {
      ...userAuth,
      kind: "agent",
      actorType: "agent",
      actorId: "token_read",
      resourceAccess: [granted.id],
      resourceAccessLevel: "read",
    };
    const access = {
      restricted: true,
      browseFolderIds: [rootId, granted.id],
      readableFolderIds: [granted.id],
      writableFolderIds: [],
    };
    const listing = await listAssetLibrary(
      context().env.storage.db,
      "ws_assets",
      access,
      { limit: 50 },
    );
    expect(listing.resources.map((resource) => resource.filename)).toEqual(["visible.txt"]);
    expect(listing.summary.totalCount).toBe(1);
    await expect(createResourceFolder(context(agentAuth), {
      parentId: granted.id,
      name: "Denied",
    })).rejects.toMatchObject({ code: "resource_access_denied" });

    sqlite.query(
      "INSERT INTO memos (id, workspace_id, notebook_id, title) VALUES ('memo_acl', 'ws_assets', 'nb_assets', 'ACL')",
    ).run();
    await expect(createAttachmentResource(context(agentAuth), {
      memoId: "memo_acl",
      filename: "blocked.txt",
      mimeType: "text/plain",
      bytes: new TextEncoder().encode("blocked"),
      actor: agentAuth,
    })).rejects.toMatchObject({ code: "resource_access_denied" });
    await expect(initiateResourceUpload(context(agentAuth), {
      memoId: "memo_acl",
      filename: "blocked.txt",
      mimeType: "text/plain",
      byteSize: 7,
    })).rejects.toMatchObject({ code: "resource_access_denied" });
  });

  test("returns storage summaries only for the first cursor page", async () => {
    const { context } = createFixture();
    for (const filename of ["one.txt", "two.txt", "three.txt"]) {
      await createTextResource(context(), {
        folderId: "rf_root_ws_assets",
        filename,
        bytes: new TextEncoder().encode(filename),
      });
    }
    const first = await listAssetLibrary(
      context().env.storage.db,
      "ws_assets",
      { restricted: false, browseFolderIds: [], readableFolderIds: [], writableFolderIds: [] },
      { limit: 1 },
    );
    expect(first.summary?.totalCount).toBe(3);
    expect(first.nextCursor).toBeTruthy();
    const second = await listAssetLibrary(
      context().env.storage.db,
      "ws_assets",
      { restricted: false, browseFolderIds: [], readableFolderIds: [], writableFolderIds: [] },
      { limit: 1, cursor: first.nextCursor },
    );
    expect(second.summary).toBeUndefined();
  });

  test("renames cached labels in every note that references the resource", async () => {
    const { context, sqlite } = createFixture();
    const folder = await createResourceFolder(context(), {
      parentId: "rf_root_ws_assets",
      name: "Shared",
    });
    const resource = await createTextResource(context(), {
      folderId: folder.id,
      filename: "before.txt",
      bytes: new TextEncoder().encode("body"),
    });
    const url = resource.url;
    const insertMemo = sqlite.query(
      "INSERT INTO memos (id, workspace_id, notebook_id, title) VALUES (?, 'ws_assets', 'nb_assets', ?)",
    );
    const insertContent = sqlite.query(
      `INSERT INTO memo_contents
       (memo_id, content_json, content_markdown, content_text, content_hash, revision)
       VALUES (?, ?, ?, ?, ?, 1)`,
    );
    const insertReference = sqlite.query(
      "INSERT INTO memo_resource_references (memo_id, resource_id) VALUES (?, ?)",
    );
    for (const memoId of ["memo_one", "memo_two"]) {
      insertMemo.run(memoId, memoId);
      insertContent.run(
        memoId,
        JSON.stringify({ type: "doc", content: [{ type: "text", text: "before.txt", marks: [{ type: "link", attrs: { href: url } }] }] }),
        `[Attachment: before.txt](${url})`,
        "before.txt",
        `hash-${memoId}`,
      );
      insertReference.run(memoId, resource.id);
    }

    const renamed = await renameResource(context(), resource.id, "after.txt");
    expect(renamed.filename).toBe("after.txt");
    const contents = sqlite.query(
      "SELECT memo_id, content_json, content_markdown FROM memo_contents WHERE memo_id IN ('memo_one', 'memo_two') ORDER BY memo_id",
    ).all();
    for (const content of contents) {
      expect(content.content_markdown).toBe(`[Attachment: after.txt](${url})`);
      expect(content.content_json).toContain('"text":"after.txt"');
    }
  });

  test("resolves single-file shares by their public code", async () => {
    const { context } = createFixture();
    const folder = await createResourceFolder(context(), {
      parentId: "rf_root_ws_assets",
      name: "Public files",
    });
    const first = await createTextResource(context(), {
      folderId: folder.id,
      filename: "guide.txt",
      bytes: new TextEncoder().encode("guide"),
    });
    const second = await createTextResource(context(), {
      folderId: folder.id,
      filename: "other.txt",
      bytes: new TextEncoder().encode("other"),
    });
    const db = context().env.storage.db;
    const share = await createAssetShare(context(), { resourceId: first.id });
    expect(share.code).toMatch(/^[a-z0-9]{16}$/);
    const updated = await updateAssetShare(context(), share.id, { code: "downloadguide" });
    expect(updated.code).toBe("downloadguide");

    expect(await getPublicAssetShare(db, share.code)).toBeNull();
    expect((await getPublicAssetShare(db, "downloadguide"))?.resource?.id).toBe(first.id);
    expect((await getPublicAssetResource(db, "downloadguide", first.publicCode))?.id).toBe(first.id);

    const secondShare = await createAssetShare(context(), { resourceId: second.id });
    await expect(updateAssetShare(context(), secondShare.id, { code: "downloadguide" }))
      .rejects.toMatchObject({ code: "asset_share_code_taken" });

    const folderShare = await createAssetShare(context(), { folderId: folder.id });
    const updatedFolder = await updateAssetShare(context(), folderShare.id, { code: "folderdownload" });
    expect(updatedFolder.code).toBe("folderdownload");
  });
  test("recovers a managed share password without exposing it in share lists", async () => {
    const { context } = createFixture();
    const managedContext = () => {
      const value = context();
      return {
        ...value,
        env: { ...value.env, EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY: "managed-share-test-key" },
      };
    };
    const resource = await createTextResource(managedContext(), {
      folderId: "rf_root_ws_assets",
      filename: "protected.txt",
      bytes: new TextEncoder().encode("protected"),
    });
    const share = await createAssetShare(managedContext(), { resourceId: resource.id });
    const generated = await updateAssetShare(managedContext(), share.id, { passwordProtected: true });
    expect(generated.password).toMatch(/^[a-z0-9]{4}-[a-z0-9]{4}$/);
    const rotated = await updateAssetShare(managedContext(), share.id, { passwordProtected: true });
    expect(rotated.password).toMatch(/^[a-z0-9]{4}-[a-z0-9]{4}$/);
    expect(rotated.password).not.toBe(generated.password);

    const listed = await listAssetShares(managedContext().env.storage.db, "ws_assets", 10, 0);
    expect(listed.shares.find((item) => item.id === share.id)?.password).toBeUndefined();

    const managed = await getAssetShareForManagement(managedContext(), share.id);
    expect(managed.password).toBe(rotated.password);
  });
  test("regenerates a random code when a custom code is cleared", async () => {
    const { context, sqlite, userAuth } = createFixture();
    const firstFolder = await createResourceFolder(context(), {
      parentId: "rf_root_ws_assets",
      name: "First workspace",
    });
    const first = await createTextResource(context(), {
      folderId: firstFolder.id,
      filename: "first.txt",
      bytes: new TextEncoder().encode("first"),
    });
    const firstShare = await createAssetShare(context(), { resourceId: first.id });
    await updateAssetShare(context(), firstShare.id, { code: "releasedfile" });
    const regenerated = await updateAssetShare(context(), firstShare.id, { code: null });
    expect(regenerated.code).toMatch(/^[a-z0-9]{16}$/);
    expect(regenerated.code).not.toBe("releasedfile");

    sqlite.query("INSERT INTO workspaces (id, name, is_personal) VALUES ('ws_other', 'Other workspace', 1)").run();
    sqlite.query(
      `INSERT INTO resource_folders (id, workspace_id, parent_id, name, name_key)
       VALUES ('rf_root_ws_other', 'ws_other', NULL, 'Attachments', 'attachments')`,
    ).run();
    const otherContext = context({ ...userAuth, workspaceId: "ws_other" });
    const second = await createTextResource(otherContext, {
      folderId: "rf_root_ws_other",
      filename: "second.txt",
      bytes: new TextEncoder().encode("second"),
    });
    const secondShare = await createAssetShare(otherContext, { resourceId: second.id });
    expect((await updateAssetShare(otherContext, secondShare.id, { code: "releasedfile" })).code)
      .toBe("releasedfile");
  });
  test("shares attachment folders across workspaces without exposing sibling files", async () => {
    const { context, sqlite, storage } = createFixture();
    sqlite.query("INSERT INTO users (id, username, password_hash, display_name) VALUES ('usr_owner', 'owner', 'unused', 'Owner')").run();
    sqlite.query("INSERT INTO users (id, username, password_hash, display_name) VALUES ('usr_viewer', 'viewer', 'unused', 'Viewer')").run();
    sqlite.query("INSERT INTO workspaces (id, name, is_personal) VALUES ('ws_viewer', 'Viewer', 1)").run();
    sqlite.query("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ('ws_assets', 'usr_owner', 'owner')").run();
    sqlite.query("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ('ws_viewer', 'usr_viewer', 'member')").run();

    const shared = await createResourceFolder(context(), { parentId: "rf_root_ws_assets", name: "Shared" });
    const child = await createResourceFolder(context(), { parentId: shared.id, name: "Child" });
    const sibling = await createResourceFolder(context(), { parentId: "rf_root_ws_assets", name: "Sibling" });
    const nested = await createTextResource(context(), {
      folderId: child.id,
      filename: "visible.txt",
      bytes: new TextEncoder().encode("visible"),
    });
    const outside = await createTextResource(context(), {
      folderId: sibling.id,
      filename: "outside.txt",
      bytes: new TextEncoder().encode("outside"),
    });
    const db = context().env.storage.db;
    const actor = { actorType: "user", actorId: "usr_owner" };

    const granted = await grantAssetInternalShare(
      db,
      "ws_assets",
      "usr_owner",
      "folder",
      shared.id,
      { userId: "usr_viewer" },
      actor,
    );
    expect(granted.folderId).toBe(shared.id);
    expect(await listAssetInternalShares(db, "ws_assets", "folder", shared.id)).toHaveLength(1);
    expect((await listSharedWithMeAssets(db, "usr_viewer", "ws_viewer")).assets).toMatchObject([
      { targetType: "folder", folderId: shared.id },
    ]);
    const sharedRoot = await listSharedWithMeAssetFolderItems(db, {
      userId: "usr_viewer",
      viewerWorkspaceId: "ws_viewer",
      folderId: shared.id,
    });
    expect(sharedRoot.folders.map((folder) => folder.id)).toContain(child.id);
    const sharedChild = await listSharedWithMeAssetFolderItems(db, {
      userId: "usr_viewer",
      viewerWorkspaceId: "ws_viewer",
      folderId: child.id,
    });
    expect(sharedChild.resources.map((resource) => resource.id)).toEqual([nested.id]);
    expect((await getSharedWithMeAssetResourceRow(db, "usr_viewer", "ws_viewer", nested.id))?.id).toBe(nested.id);
    expect(await getSharedWithMeAssetResourceRow(db, "usr_viewer", "ws_viewer", outside.id)).toBeNull();

    await revokeAssetInternalShare(db, "ws_assets", "folder", shared.id, "usr_viewer", actor);
    expect((await listSharedWithMeAssets(db, "usr_viewer", "ws_viewer")).assets).toEqual([]);
    expect(await getSharedWithMeAssetResourceRow(db, "usr_viewer", "ws_viewer", nested.id)).toBeNull();

    await grantAssetInternalShare(
      db,
      "ws_assets",
      "usr_owner",
      "resource",
      outside.id,
      { userId: "usr_viewer" },
      actor,
    );
    expect((await getSharedWithMeAssetResourceRow(db, "usr_viewer", "ws_viewer", outside.id))?.id).toBe(outside.id);
    expect((await listSharedWithMeAssets(db, "usr_viewer", "ws_viewer")).assets.map((asset) => asset.resourceId)).toEqual([outside.id]);
    await grantAssetInternalShare(
      db,
      "ws_assets",
      "usr_owner",
      "folder",
      shared.id,
      { userId: "usr_viewer" },
      actor,
    );

    let pathQueries = 0;
    const prepare = storage.db.prepare.bind(storage.db);
    storage.db.prepare = (sql) => {
      if (sql.includes("WITH RECURSIVE path(target_id")) pathQueries += 1;
      return prepare(sql);
    };
    const firstPage = await listSharedWithMeAssets(db, "usr_viewer", "ws_viewer", { limit: 1 });
    expect(firstPage.assets).toHaveLength(1);
    expect(firstPage.nextCursor).toBeTruthy();
    const secondPage = await listSharedWithMeAssets(db, "usr_viewer", "ws_viewer", {
      limit: 1,
      cursor: firstPage.nextCursor,
    });
    expect(secondPage.assets).toHaveLength(1);
    expect(secondPage.nextCursor).toBeNull();
    expect(new Set([...firstPage.assets, ...secondPage.assets].map((asset) => asset.id)).size).toBe(2);
    expect(pathQueries).toBe(2);

    sqlite.query("UPDATE users SET is_disabled = 1 WHERE id = 'usr_viewer'").run();
    expect((await listSharedWithMeAssets(db, "usr_viewer", "ws_viewer")).assets).toEqual([]);
    expect(await getSharedWithMeAssetResourceRow(db, "usr_viewer", "ws_viewer", outside.id)).toBeNull();
  });
  test("paginates recursive folder shares without truncating later files", async () => {
    const { context, sqlite, storage } = createFixture();
    const folder = await createResourceFolder(context(), {
      parentId: "rf_root_ws_assets",
      name: "Published",
    });
    const child = await createResourceFolder(context(), { parentId: folder.id, name: "Child" });
    const created = [];
    for (const [index, folderId] of [folder.id, child.id, folder.id].entries()) {
      created.push(await createTextResource(context(), {
        folderId,
        filename: `page-${index}.txt`,
        bytes: new TextEncoder().encode(`page ${index}`),
      }));
    }
    sqlite.query(
      `INSERT INTO asset_shares (id, workspace_id, folder_id, token, public_code)
       VALUES ('share_paged', 'ws_assets', ?, 'public-share-token', 'pagedshare')`,
    ).run(folder.id);

    const first = await getPublicAssetShare(context().env.storage.db, "pagedshare", null, 2);
    expect(first.resources).toHaveLength(2);
    expect(first.nextCursor).toBeTruthy();
    const second = await getPublicAssetShare(
      context().env.storage.db,
      "pagedshare",
      first.nextCursor,
      2,
    );
    expect(second.resources).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect([...first.resources, ...second.resources].map((resource) => resource.id).sort())
      .toEqual(created.map((resource) => resource.id).sort());

    const app = new Hono();
    registerAssetShareRoutes(app);
    let folderListQueries = 0;
    const prepare = storage.db.prepare.bind(storage.db);
    storage.db.prepare = (sql) => {
      if (sql.includes("FROM resource_folders WHERE id IN (SELECT id FROM subtree)")) folderListQueries += 1;
      return prepare(sql);
    };
    const routeFirst = await app.request(
      "/share/asset/pagedshare/data?limit=2",
      {},
      { storage: context().env.storage },
    );
    expect(routeFirst.status).toBe(200);
    const routeFirstBody = await routeFirst.json();
    const routeSecond = await app.request(
      `/share/asset/pagedshare/data?limit=2&cursor=${encodeURIComponent(routeFirstBody.share.nextCursor)}`,
      {},
      { storage: context().env.storage },
    );
    expect(routeSecond.status).toBe(200);
    expect(folderListQueries).toBe(1);
    expect(sqlite.query("SELECT view_count FROM asset_shares WHERE id = 'share_paged'").get())
      .toEqual({ view_count: 0 });

    const untracked = await app.request("/share/asset/pagedshare/views", { method: "POST" }, { storage });
    expect(untracked.status).toBe(200);
    expect(await untracked.json()).toMatchObject({ ok: true, tracked: false });
    expect(sqlite.query("SELECT view_count FROM asset_shares WHERE id = 'share_paged'").get())
      .toEqual({ view_count: 0 });

    sqlite.query("UPDATE asset_shares SET track_views = 1 WHERE id = 'share_paged'").run();
    const recorded = await app.request("/share/asset/pagedshare/views", { method: "POST" }, { storage });
    expect(recorded.status).toBe(200);
    expect(await recorded.json()).toMatchObject({ ok: true, tracked: true, viewCount: 1 });
    expect((await app.request("/share/asset/pagedshare/data?limit=2", {}, { storage })).status).toBe(200);
    expect(sqlite.query("SELECT view_count FROM asset_shares WHERE id = 'share_paged'").get())
      .toEqual({ view_count: 1 });

    sqlite.query("UPDATE asset_shares SET track_views = 0 WHERE id = 'share_paged'").run();
    const paused = await app.request("/share/asset/pagedshare/views", { method: "POST" }, { storage });
    expect(paused.status).toBe(200);
    expect(await paused.json()).toMatchObject({ ok: true, tracked: false });
    expect(sqlite.query("SELECT view_count FROM asset_shares WHERE id = 'share_paged'").get())
      .toEqual({ view_count: 1 });

    sqlite.query("UPDATE asset_shares SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = 'share_paged'").run();
    expect((await app.request("/share/asset/pagedshare/views", { method: "POST" }, { storage })).status).toBe(410);
    expect(sqlite.query("SELECT view_count FROM asset_shares WHERE id = 'share_paged'").get())
      .toEqual({ view_count: 1 });
  });

  test("keeps legacy short codes readable while rejecting them for new addresses", async () => {
    const { context, sqlite, storage, userAuth } = createFixture();
    const resource = await createTextResource(context(), {
      folderId: "rf_root_ws_assets",
      filename: "legacy.txt",
      bytes: new TextEncoder().encode("legacy"),
    });
    const share = await createAssetShare(context(), { resourceId: resource.id });
    sqlite.query("UPDATE asset_shares SET public_code = 'abc' WHERE id = ?").run(share.id);

    const app = new Hono();
    app.use("/api/v1/*", async (c, next) => {
      c.set("auth", userAuth);
      await next();
    });
    registerAssetShareRoutes(app);

    expect((await app.request("/share/asset/abc/data", {}, { storage })).status).toBe(200);
    for (const code of ["abc", "abcde", "bad-code", "notebook"]) {
      const response = await app.request(`/api/v1/assets/shares/${share.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code }),
      }, { storage });
      expect(response.status).toBe(400);
    }
    const updated = await app.request(`/api/v1/assets/shares/${share.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "custom2026" }),
    }, { storage });
    expect(updated.status).toBe(200);
    expect((await updated.json()).share).toMatchObject({ code: "custom2026" });
  });

  test("serves shared text source inline without changing attachment content", async () => {
    const { context, storage } = createFixture();
    const source = "{\n  \"enabled\": true\n}\n";
    const resource = await createTextResource(context(), {
      folderId: "rf_root_ws_assets",
      filename: "config.json",
      bytes: new TextEncoder().encode(source),
    });
    const share = await createAssetShare(context(), { resourceId: resource.id });
    const app = new Hono();
    registerAssetShareRoutes(app);
    const basePath = `/share/asset/${share.code}`;

    const raw = await app.request(`${basePath}/raw`, {}, { storage });
    expect(raw.status).toBe(200);
    expect(raw.headers.get("Content-Type")).toBe("text/plain; charset=utf-8");
    expect(raw.headers.get("Content-Disposition")).toBe("inline");
    expect(raw.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(raw.headers.get("Cache-Control")).toBe("private, no-store");
    expect(raw.headers.get("X-Robots-Tag")).toBe("noindex, nofollow, noarchive");
    expect(await raw.text()).toBe(source);
    const download = await app.request(basePath + "/files/" + resource.publicCode, {}, { storage });
    expect(download.status).toBe(200);
    expect(download.headers.get("Content-Disposition")).toStartWith("attachment; filename=\"config.json\"");
    expect(await download.text()).toBe(source);

    const data = await app.request(`${basePath}/data`, {}, { storage });
    expect(data.status).toBe(200);
    expect((await data.json()).share.resources[0]).toMatchObject({
      id: resource.id,
      publicCode: resource.publicCode,
      url: `${basePath}/raw`,
    });
  });
});
