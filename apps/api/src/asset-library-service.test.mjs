import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter.ts";
import {
  createResourceFolder,
  createTextResource,
  listAssetLibrary,
  moveAssetEntries,
  readEditableResourceContent,
  renameResource,
  saveEditableResourceContent,
} from "./asset-library-service.ts";
import { getPublicAssetShare } from "./asset-share-service.ts";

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
  test("creates non-empty text files and enforces optimistic concurrency", async () => {
    const { context, sqlite } = createFixture();
    const rootId = "rf_root_ws_assets";
    const folder = await createResourceFolder(context(), { parentId: rootId, name: "Notes" });
    await expect(createTextResource(context(), {
      folderId: folder.id,
      filename: "empty.txt",
      bytes: new Uint8Array(),
    })).rejects.toMatchObject({ code: "editable_text_empty" });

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
    await expect(saveEditableResourceContent(
      context(),
      resource.id,
      saved.sha256,
      new Uint8Array(),
    )).rejects.toMatchObject({ code: "editable_text_empty" });
    expect(sqlite.query("SELECT byte_size FROM resources WHERE id = ?").get(resource.id)).toEqual({ byte_size: 6 });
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

  test("limits token listings and writes to the granted folder subtree", async () => {
    const { context, userAuth } = createFixture();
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

  test("paginates recursive folder shares without truncating later files", async () => {
    const { context, sqlite } = createFixture();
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
      `INSERT INTO asset_shares (id, workspace_id, folder_id, token)
       VALUES ('share_paged', 'ws_assets', ?, 'public-share-token')`,
    ).run(folder.id);

    const first = await getPublicAssetShare(context().env.storage.db, "public-share-token", null, 2);
    expect(first.resources).toHaveLength(2);
    expect(first.nextCursor).toBeTruthy();
    const second = await getPublicAssetShare(
      context().env.storage.db,
      "public-share-token",
      first.nextCursor,
      2,
    );
    expect(second.resources).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect([...first.resources, ...second.resources].map((resource) => resource.id).sort())
      .toEqual(created.map((resource) => resource.id).sort());
  });
});
