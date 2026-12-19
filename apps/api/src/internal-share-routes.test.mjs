import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { globSync, readFileSync } from "node:fs";
import { Hono } from "hono";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter";
import { registerInternalShareRoutes } from "./internal-share-routes";
import { registerMemoRoutes } from "./memo-routes";
import { registerResourceRoutes } from "./resource-routes";
import { registerShareManagementRoutes } from "./share-management-routes";
import { clampNumber } from "./entity-utils";
import {
  createMemoEditSession,
  createMemoRecord,
  deleteMemoRecord,
  deleteMemosRecord,
  emptyTrashMemosRecord,
  getMemoDetail,
  mergeMemosRecord,
  moveMemosRecord,
  restoreMemoRecord,
  updateMemoRecord,
} from "./memo-service";
import { duplicateMemoRecord } from "./memo-duplicate-service";
import { listMemos } from "./memo-list-service";
import { listMemoRevisions } from "./memo-revision-service";
import {
  createAttachmentResource,
  createImageResource,
  getResourceRow,
  replaceResourceContent,
} from "./resource-service";
import {
  abortResourceUpload,
  completeResourceUpload,
  getResourceUploadStatus,
  initiateResourceUpload,
  uploadResourcePart,
} from "./resource-upload-service";

const databases = [];
afterEach(() => databases.splice(0).forEach((db) => db.close()));

const authProfiles = {
  alice: {
    kind: "user",
    actorType: "user",
    actorId: "usr_alice",
    workspaceId: "ws_alice",
    role: "owner",
    scopes: [],
    username: "alice",
    displayName: "Alice Owner",
  },
  bob: {
    kind: "user",
    actorType: "user",
    actorId: "usr_bob",
    workspaceId: "ws_bob",
    role: "member",
    scopes: [],
    username: "bob",
    displayName: "Bob Member",
  },
  carol: {
    kind: "user",
    actorType: "user",
    actorId: "usr_carol",
    workspaceId: "ws_carol",
    role: "member",
    scopes: [],
    username: "carol",
    displayName: "Carol Member",
  },
  daveDisabled: {
    kind: "user",
    actorType: "user",
    actorId: "usr_dave",
    workspaceId: "ws_dave",
    role: "member",
    scopes: [],
    username: "dave",
    displayName: "Dave Disabled",
  },
  bobAgent: {
    kind: "agent",
    actorType: "agent",
    actorId: "tok_bob",
    workspaceId: "ws_bob",
    role: "member",
    scopes: ["read:memos", "write:memos", "read:resources", "write:resources"],
    username: "bob",
    displayName: "Bob Agent Token",
  },
};

const createFixture = ({ upgradeFromPre0110 = true } = {}) => {
  const db = new Database(":memory:");
  databases.push(db);
  const migrations = globSync("migrations/*.sql")
    .map((file) => file.replaceAll("\\", "/"))
    .sort();
  const preMigrations = upgradeFromPre0110
    ? migrations.filter((file) => file < "migrations/0110_internal_shares.sql")
    : migrations;
  for (const file of preMigrations) {
    db.exec(readFileSync(file, "utf8"));
  }

  // Seed multi-user data before 0110 to validate real schema upgrade.
  for (const [userId, username, displayName, disabled, wsId, role] of [
    ["usr_alice", "alice", "Alice Owner", 0, "ws_alice", "owner"],
    ["usr_bob", "bob", "Bob Member", 0, "ws_bob", "member"],
    ["usr_carol", "carol", "Carol Member", 0, "ws_carol", "member"],
    ["usr_dave", "dave", "Dave Disabled", 1, "ws_dave", "member"],
  ]) {
    db.run(
      "INSERT INTO users (id, username, password_hash, display_name, is_disabled) VALUES (?, ?, 'hash', ?, ?)",
      [userId, username, displayName, disabled],
    );
    db.run("INSERT INTO workspaces (id, name, is_personal) VALUES (?, ?, 1)", [wsId, `${displayName} WS`]);
    db.run("INSERT INTO workspace_members (workspace_id, user_id, role) VALUES (?, ?, ?)", [wsId, userId, role]);
  }

  for (const [id, parentId, wsId, name, isDeleted] of [
    ["nb_alice_root", null, "ws_alice", "Team Docs", 0],
    ["nb_alice_child", "nb_alice_root", "ws_alice", "Q4 Specs", 0],
    ["nb_alice_deleted_child", "nb_alice_root", "ws_alice", "Old Archive", 1],
    ["nb_alice_private", null, "ws_alice", "Private Diary", 0],
    ["nb_bob_root", null, "ws_bob", "Bob Notes", 0],
  ]) {
    db.run(
      "INSERT INTO notebooks (id, parent_id, workspace_id, name, is_deleted) VALUES (?, ?, ?, ?, ?)",
      [id, parentId, wsId, name, isDeleted],
    );
  }

  const seedMemo = ({ id, notebookId, workspaceId, title, text, isDeleted = 0, updatedAt = "2026-12-04T12:00:00.000Z" }) => {
    db.run(
      `INSERT INTO memos (id, notebook_id, workspace_id, title, excerpt, tags_json, is_deleted, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, '["project"]', ?, ?, ?)`,
      [id, notebookId, workspaceId, title, text, isDeleted, updatedAt, updatedAt],
    );
    db.run(
      `INSERT INTO memo_contents (memo_id, content_json, content_markdown, content_text, content_hash, revision, updated_at)
       VALUES (?, '{"type":"doc","content":[]}', ?, ?, ?, 1, ?)`,
      [id, `# ${title}\n\n${text}`, text, `hash_${id}`, updatedAt],
    );
    db.run(
      `INSERT INTO memo_search_documents (memo_id, title, content_text, tags) VALUES (?, ?, ?, 'project')`,
      [id, title, text],
    );
  };

  seedMemo({
    id: "memo_alice_root",
    notebookId: "nb_alice_root",
    workspaceId: "ws_alice",
    title: "Onboarding Guide",
    text: "Welcome to EdgeEver team workspace",
    updatedAt: "2026-12-04T12:02:00.000Z",
  });
  seedMemo({
    id: "memo_alice_child",
    notebookId: "nb_alice_child",
    workspaceId: "ws_alice",
    title: "Architecture RFC",
    text: "Readonly sharing specification",
    updatedAt: "2026-12-04T12:03:00.000Z",
  });
  seedMemo({
    id: "memo_alice_in_deleted_nb",
    notebookId: "nb_alice_deleted_child",
    workspaceId: "ws_alice",
    title: "Hidden In Deleted Child Notebook",
    text: "Should stay invisible",
    updatedAt: "2026-12-04T12:04:00.000Z",
  });
  seedMemo({
    id: "memo_alice_trashed",
    notebookId: "nb_alice_root",
    workspaceId: "ws_alice",
    title: "Trashed Note",
    text: "Should stay hidden when deleted",
    isDeleted: 1,
    updatedAt: "2026-12-04T12:05:00.000Z",
  });
  seedMemo({
    id: "memo_alice_private",
    notebookId: "nb_alice_private",
    workspaceId: "ws_alice",
    title: "Private Note",
    text: "Personal secret",
    updatedAt: "2026-12-04T12:01:00.000Z",
  });
  seedMemo({
    id: "memo_bob_own",
    notebookId: "nb_bob_root",
    workspaceId: "ws_bob",
    title: "Bob Note",
    text: "Shared from member Bob",
    updatedAt: "2026-12-04T12:06:00.000Z",
  });

  if (upgradeFromPre0110) {
    for (const file of migrations.filter((path) => path >= "migrations/0110_internal_shares.sql")) {
      db.exec(readFileSync(file, "utf8"));
    }
  }

  const storage = createSelfHostedStorageAdapter(db, "/tmp/edgeever-internal-share-unused");
  const blobPayloads = new Map([
    ["obj_shared", new TextEncoder().encode("shared-png-bytes")],
    ["obj_private", new TextEncoder().encode("private-png-bytes")],
    ["obj_transfer", new TextEncoder().encode("transfer-attachment")],
  ]);
  storage.resources = {
    async get(key) {
      const bytes = blobPayloads.get(key);
      if (!bytes) return null;
      return {
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(bytes);
            controller.close();
          },
        }),
        size: bytes.byteLength,
        httpMetadata: { contentType: "image/png" },
        writeHttpMetadata(headers) {
          headers.set("content-type", "image/png");
        },
      };
    },
    async put() {},
    async delete() {},
  };

  db.run(
    `INSERT INTO resource_folders (id, workspace_id, parent_id, name, name_key)
     VALUES
       ('rf_alice_shared', 'ws_alice', 'rf_root_ws_alice', 'Shared assets', 'shared assets'),
       ('rf_alice_shared_child', 'ws_alice', 'rf_alice_shared', 'Child assets', 'child assets'),
       ('rf_alice_sibling', 'ws_alice', 'rf_root_ws_alice', 'Private assets', 'private assets')`,
  );
  db.run(
    `INSERT INTO resources (
       id, workspace_id, folder_id, memo_id, bucket_name, object_key, storage_config_id,
       kind, asset_category, mime_type, filename, name_key, byte_size, sha256
     )
     VALUES
       ('res_shared', 'ws_alice', 'rf_alice_shared_child', 'memo_alice_child', 'builtin', 'obj_shared', 'builtin', 'image', 'image', 'image/png', 'diagram.png', 'diagram.png', 16, 'sha_shared'),
       ('res_private', 'ws_alice', 'rf_alice_sibling', 'memo_alice_private', 'builtin', 'obj_private', 'builtin', 'image', 'image', 'image/png', 'secret.png', 'secret.png', 17, 'sha_private'),
       ('res_transfer', 'ws_alice', 'rf_alice_sibling', 'memo_alice_private', 'builtin', 'obj_transfer', 'builtin', 'attachment', 'other', 'text/plain', 'transfer.txt', 'transfer.txt', 19, 'sha_transfer')`,
  );
  db.run("INSERT INTO memo_resource_references (memo_id, resource_id) VALUES ('memo_alice_child', 'res_shared')");
  let activeAuth = authProfiles.alice;
  let sqlPrepareCount = 0;
  let preparedSql = [];
  let dbOperationCount = 0;
  const wrapStatement = (statement) => ({
    raw: statement,
    bind(...bindings) {
      return wrapStatement(statement.bind(...bindings));
    },
    async first(...args) {
      dbOperationCount += 1;
      return statement.first(...args);
    },
    async all() {
      dbOperationCount += 1;
      return statement.all();
    },
    async run() {
      dbOperationCount += 1;
      return statement.run();
    },
  });
  const wrappedDb = {
    prepare(sql) {
      sqlPrepareCount += 1;
      preparedSql.push(sql);
      return wrapStatement(storage.db.prepare(sql));
    },
    async batch(statements) {
      dbOperationCount += 1;
      return storage.db.batch(statements.map((statement) => statement.raw));
    },
    exec(sql) {
      return storage.db.exec(sql);
    },
  };
  const env = { storage: { ...storage, db: wrappedDb } };
  const app = new Hono();
  app.use("*", async (c, next) => {
    c.env = env;
    c.set("auth", activeAuth);
    await next();
  });
  registerInternalShareRoutes(app);
  registerMemoRoutes(app, {
    clampNumber,
    createImageResource,
    createMemo: createMemoRecord,
    createMemoEditSession,
    deleteMemo: deleteMemoRecord,
    deleteMemos: deleteMemosRecord,
    emptyTrash: emptyTrashMemosRecord,
    getMemoDetail,
    listMemos,
    listMemoRevisions: (...args) => listMemoRevisions(...args, getMemoDetail, false),
    duplicateMemo: duplicateMemoRecord,
    mergeMemos: mergeMemosRecord,
    moveMemos: moveMemosRecord,
    restoreMemo: restoreMemoRecord,
    restoreMemoRevision: async () => { throw new Error("unused"); },
    updateMemo: updateMemoRecord,
  });
  registerResourceRoutes(app, {
    clampNumber,
    createAttachmentResource,
    createImageResource,
    getMemoDetail,
    getResourceRow,
    initiateResourceUpload,
    getResourceUploadStatus,
    uploadResourcePart,
    completeResourceUpload,
    abortResourceUpload,
    replaceResourceContent,
  });
  registerShareManagementRoutes(app);

  const requestAs = async (profileName, path, init = {}) => {
    activeAuth = authProfiles[profileName];
    const headers = new Headers(init.headers);
    if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
    return app.request(path, { ...init, headers });
  };

  return {
    db,
    requestAs,
    seedMemo,
    getSqlPrepareCount: () => sqlPrepareCount,
    getPreparedSql: () => preparedSql,
    getDbOperationCount: () => dbOperationCount,
    resetDbOperationCount: () => {
      dbOperationCount = 0;
    },
    resetSqlPrepareCount: () => {
      sqlPrepareCount = 0;
      preparedSql = [];
    },
  };
};

describe("internal read-only sharing (Phase 1)", () => {
  test("lists active recipients excluding self and disabled users, and blocks agent tokens", async () => {
    const { requestAs } = createFixture();
    const res = await requestAs("bob", "/api/v1/share/recipients");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.recipients.map((r) => r.username)).toEqual(["alice", "carol"]);
    expect(body.recipients[0]).not.toHaveProperty("role");
    expect(body.recipients[0]).not.toHaveProperty("password_hash");

    const filtered = await requestAs("bob", "/api/v1/share/recipients?q=car");
    expect(filtered.status).toBe(200);
    expect((await filtered.json()).recipients.map((r) => r.username)).toEqual(["carol"]);

    const agentRes = await requestAs("bobAgent", "/api/v1/share/recipients");
    expect(agentRes.status).toBe(403);
  });

  test("share management keeps raw links on the sharer's own public notes, including locked and expired ones", async () => {
    const { db, requestAs } = createFixture();
    db.run(
      `INSERT INTO memo_shares (id, memo_id, workspace_id, token, created_by, password_hash, expires_at)
       VALUES
         ('ms_raw_plain', 'memo_alice_root', 'ws_alice', 'raw_plain_token', 'usr_alice', NULL, NULL),
         ('ms_raw_locked', 'memo_alice_child', 'ws_alice', 'raw_locked_token', 'usr_alice', 'locked-hash', NULL),
         ('ms_raw_expired', 'memo_alice_private', 'ws_alice', 'raw_expired_token', 'usr_alice', NULL, '2020-01-01T00:00:00.000Z')`,
    );

    const response = await requestAs("alice", "/api/v1/share-management/outgoing/note");
    expect(response.status).toBe(200);
    const records = (await response.json()).records;
    expect(records.find((record) => record.contentId === "memo_alice_root")).toMatchObject({
      passwordProtected: false,
      status: "valid",
      rawLink: "/share/note/raw_plain_token.md",
    });
    // The sharer keeps the entry on their own shares; the raw endpoint enforces the password itself.
    expect(records.find((record) => record.contentId === "memo_alice_child")).toMatchObject({
      passwordProtected: true,
      rawLink: "/share/note/raw_locked_token.md",
    });
    expect(records.find((record) => record.contentId === "memo_alice_private")).toMatchObject({
      status: "expired",
      rawLink: "/share/note/raw_expired_token.md",
    });
  });

  test("memo share grants read-only access and attachments to recipient while blocking mutations and third parties", async () => {
    const { requestAs } = createFixture();

    const selfShare = await requestAs("alice", "/api/v1/memos/memo_alice_private/internal-shares", {
      method: "POST",
      body: JSON.stringify({ username: "alice" }),
    });
    expect(selfShare.status).toBe(400);

    const disabledShare = await requestAs("alice", "/api/v1/memos/memo_alice_private/internal-shares", {
      method: "POST",
      body: JSON.stringify({ username: "dave" }),
    });
    expect(disabledShare.status).toBe(404);

    // Bob shares one of his notes with Carol (verifying non-owner members can share too).
    const bobGrant = await requestAs("bob", "/api/v1/memos/memo_bob_own/internal-shares", {
      method: "POST",
      body: JSON.stringify({ username: "carol" }),
    });
    expect(bobGrant.status).toBe(201);
    const carolList = await (await requestAs("carol", "/api/v1/shared-with-me/memos")).json();
    expect(carolList.memos.map((m) => m.id)).toEqual(["memo_bob_own"]);
    expect(carolList.memos[0].owner.username).toBe("bob");
    expect(carolList.memos[0].permission).toBe("read");

    // Alice shares memo_alice_child with Bob directly.
    const grantRes = await requestAs("alice", "/api/v1/memos/memo_alice_child/internal-shares", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob" }),
    });
    expect(grantRes.status).toBe(201);

    const bobSharedList = await (await requestAs("bob", "/api/v1/shared-with-me/memos")).json();
    expect(bobSharedList.memos.map((m) => m.id)).toEqual(["memo_alice_child"]);
    expect(bobSharedList.memos[0].shareSource).toBe("memo");

    const bobDetail = await requestAs("bob", "/api/v1/shared-with-me/memos/memo_alice_child");
    expect(bobDetail.status).toBe(200);
    expect((await bobDetail.json()).memo.contentMarkdown).toContain("Readonly sharing specification");

    // Bob can read the shared memo's resource blob, but NOT an unshared private memo's resource.
    const sharedBlob = await requestAs("bob", "/api/v1/resources/res_shared/blob");
    expect(sharedBlob.status).toBe(200);
    expect(await sharedBlob.text()).toBe("shared-png-bytes");

    const privateBlob = await requestAs("bob", "/api/v1/resources/res_private/blob");
    expect(privateBlob.status).toBe(404);

    // Carol cannot access Alice -> Bob's shared memo or resource.
    expect((await requestAs("carol", "/api/v1/shared-with-me/memos/memo_alice_child")).status).toBe(404);
    expect((await requestAs("carol", "/api/v1/resources/res_shared/blob")).status).toBe(404);

    // Agent API token cannot read internal shared endpoints or cross-workspace resource blobs.
    expect((await requestAs("bobAgent", "/api/v1/shared-with-me/memos")).status).toBe(403);
    expect((await requestAs("bobAgent", "/api/v1/resources/res_shared/blob")).status).toBe(404);

    // Bob cannot edit, delete, or re-share Alice's memo.
    const patchRes = await requestAs("bob", "/api/v1/memos/memo_alice_child", {
      method: "PATCH",
      body: JSON.stringify({ title: "Tampered" }),
    });
    expect(patchRes.status).toBe(404);
    const delRes = await requestAs("bob", "/api/v1/memos/memo_alice_child", { method: "DELETE" });
    expect([200, 404]).toContain(delRes.status);
    // Confirm Alice's memo was NOT deleted or altered.
    expect((await requestAs("bob", "/api/v1/shared-with-me/memos/memo_alice_child")).status).toBe(200);
    const reshareRes = await requestAs("bob", "/api/v1/memos/memo_alice_child/internal-shares", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_carol" }),
    });
    expect(reshareRes.status).toBe(404);

    // Revoking immediately removes access to both memo and its resource blob.
    const revokeRes = await requestAs("alice", "/api/v1/memos/memo_alice_child/internal-shares/usr_bob", {
      method: "DELETE",
    });
    expect(revokeRes.status).toBe(200);
    expect((await requestAs("bob", "/api/v1/shared-with-me/memos/memo_alice_child")).status).toBe(404);
    expect((await requestAs("bob", "/api/v1/resources/res_shared/blob")).status).toBe(404);
  });

  test("notebook share expands non-deleted descendant subtree, excludes deleted memos/folders, and supports filtering & search", async () => {
    const { db, requestAs } = createFixture();

    const grant = await requestAs("alice", "/api/v1/notebooks/nb_alice_root/internal-shares", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob" }),
    });
    expect(grant.status).toBe(201);

    const nbRes = await requestAs("bob", "/api/v1/shared-with-me/notebooks");
    expect(nbRes.status).toBe(200);
    const { notebooks } = await nbRes.json();
    expect(notebooks.map((n) => ({ id: n.id, parentId: n.parentId }))).toEqual([
      { id: "nb_alice_root", parentId: null },
      { id: "nb_alice_child", parentId: "nb_alice_root" },
    ]);

    const memosRes = await requestAs("bob", "/api/v1/shared-with-me/memos");
    expect(memosRes.status).toBe(200);
    const allShared = await memosRes.json();
    // Includes root + child; excludes trashed memo, deleted child notebook memo, and private notebook memo.
    expect(allShared.memos.map((m) => m.id)).toEqual(["memo_alice_child", "memo_alice_root"]);
    expect(allShared.memos.every((m) => m.shareSource === "notebook")).toBe(true);

    // Filtering by parent notebook includes its non-deleted child notebook memos.
    const parentFiltered = await (await requestAs("bob", "/api/v1/shared-with-me/memos?notebookId=nb_alice_root")).json();
    expect(parentFiltered.memos.map((m) => m.id)).toEqual(["memo_alice_child", "memo_alice_root"]);

    // Filtering by child notebook returns only child memos.
    const childFiltered = await (await requestAs("bob", "/api/v1/shared-with-me/memos?notebookId=nb_alice_child")).json();
    expect(childFiltered.memos.map((m) => m.id)).toEqual(["memo_alice_child"]);

    // Filtering by an unshared notebook ID fails closed with empty list.
    const unsharedFiltered = await (await requestAs("bob", "/api/v1/shared-with-me/memos?notebookId=nb_alice_private")).json();
    expect(unsharedFiltered.memos).toEqual([]);

    // Search scoped to shared memos.
    const searched = await (await requestAs("bob", "/api/v1/shared-with-me/memos?q=Onboarding")).json();
    expect(searched.memos.map((m) => m.id)).toEqual(["memo_alice_root"]);

    const management = await (await requestAs("bob", "/api/v1/share-management")).json();
    expect(management.incoming.notes.records).toEqual([]);
    expect(management.incoming.notebooks.records).toMatchObject([{
      title: "Team Docs",
      noteCount: 1,
      childNotebookCount: 1,
    }]);
    const preview = await requestAs(
      "bob",
      "/api/v1/share-management/preview/incoming/notebook/nb_alice_root",
    );
    expect(preview.status).toBe(200);
    expect((await preview.json()).preview.notes.map((note) => note.id)).toEqual([
      "memo_alice_child",
      "memo_alice_root",
    ]);

    // Disabling recipient revokes access without deleting share row.
    db.run("UPDATE users SET is_disabled = 1 WHERE id = 'usr_bob'");
    expect((await requestAs("bob", "/api/v1/shared-with-me/memos/memo_alice_child")).status).toBe(404);
    expect((await (await requestAs("bob", "/api/v1/shared-with-me/memos")).json()).memos).toEqual([]);
  });

  test("received note records include direct memo shares without expanding shared notebook notes", async () => {
    const { requestAs } = createFixture();

    await requestAs("alice", "/api/v1/memos/memo_alice_root/internal-shares", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob" }),
    });
    await requestAs("alice", "/api/v1/notebooks/nb_alice_root/internal-shares", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob" }),
    });

    const management = await (await requestAs("bob", "/api/v1/share-management")).json();
    expect(management.incoming.notes.records.map((record) => record.contentId)).toEqual([
      "memo_alice_root",
    ]);
    expect(management.incoming.notes.records[0]).toMatchObject({
      canDeleteRecord: true,
      inherited: false,
    });
    expect(management.incoming.notebooks.records.map((record) => record.contentId)).toEqual([
      "nb_alice_root",
    ]);

    const sharedNotes = await (await requestAs("bob", "/api/v1/shared-with-me/memos")).json();
    expect(sharedNotes.memos.map((memo) => [memo.id, memo.shareSource])).toEqual([
      ["memo_alice_child", "notebook"],
      ["memo_alice_root", "memo"],
    ]);
  });

  test("lists incoming shares from member workspaces and keeps counts aligned", async () => {
    const { db, requestAs } = createFixture();
    db.run(
      `INSERT INTO resources (
         id, workspace_id, folder_id, memo_id, bucket_name, object_key, storage_config_id,
         kind, asset_category, mime_type, filename, name_key, byte_size, sha256
       )
       VALUES (
         'res_bob', 'ws_bob', 'rf_root_ws_bob', 'memo_bob_own', 'builtin', 'obj_bob', 'builtin',
         'attachment', 'other', 'text/plain', 'bob.txt', 'bob.txt', 12, 'sha_bob'
       )`,
    );

    const grants = [
      await requestAs("bob", "/api/v1/memos/memo_bob_own/internal-shares", {
        method: "POST",
        body: JSON.stringify({ userId: "usr_alice" }),
      }),
      await requestAs("bob", "/api/v1/notebooks/nb_bob_root/internal-shares", {
        method: "POST",
        body: JSON.stringify({ userId: "usr_alice" }),
      }),
      await requestAs("bob", "/api/v1/assets/files/res_bob/grants", {
        method: "POST",
        body: JSON.stringify({ userId: "usr_alice" }),
      }),
    ];
    for (const grant of grants) expect(grant.status).toBe(201);

    db.run("UPDATE users SET display_name = 'Bob Renamed' WHERE id = 'usr_bob'");

    const counts = await (await requestAs("alice", "/api/v1/share-management/counts")).json();
    expect(counts.incoming).toEqual({ notes: 1, notebooks: 1, assets: 1 });

    const sections = await Promise.all([
      requestAs("alice", "/api/v1/share-management/incoming/note").then((response) => response.json()),
      requestAs("alice", "/api/v1/share-management/incoming/notebook").then((response) => response.json()),
      requestAs("alice", "/api/v1/share-management/incoming/asset").then((response) => response.json()),
    ]);
    expect(sections.map((section) => section.totalCount)).toEqual([1, 1, 1]);
    expect(sections.map((section) => section.records[0]?.owner)).toEqual([
      { id: "usr_bob", username: "bob", displayName: "Bob Renamed" },
      { id: "usr_bob", username: "bob", displayName: "Bob Renamed" },
      { id: "usr_bob", username: "bob", displayName: "Bob Renamed" },
    ]);

    db.run("UPDATE users SET is_disabled = 1 WHERE id = 'usr_bob'");
    const disabledCounts = await (await requestAs("alice", "/api/v1/share-management/counts")).json();
    expect(disabledCounts.incoming).toEqual({ notes: 0, notebooks: 0, assets: 0 });
    const disabledNotes = await (await requestAs("alice", "/api/v1/share-management/incoming/note")).json();
    expect(disabledNotes.records).toEqual([]);
  });

  test("asset shares expose only the granted file or folder subtree to the recipient", async () => {
    const { requestAs } = createFixture();

    const directGrant = await requestAs("alice", "/api/v1/assets/files/res_private/grants", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob" }),
    });
    expect(directGrant.status).toBe(201);
    const preview = await requestAs("bob", "/api/v1/share-management/preview/incoming/asset/res_private");
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({
      preview: {
        kind: "asset",
        resourceId: "res_private",
        title: "secret.png",
      },
    });
    expect((await requestAs("bob", "/api/v1/resources/res_private/metadata")).status).toBe(200);
    expect((await requestAs("bob", "/api/v1/resources/res_private/blob")).status).toBe(200);
    expect((await requestAs("carol", "/api/v1/resources/res_private/blob")).status).toBe(404);

    const directShares = await (await requestAs("bob", "/api/v1/assets/received")).json();
    expect(directShares.assets).toMatchObject([
      { targetType: "resource", resourceId: "res_private", owner: { username: "alice" } },
    ]);

    await requestAs("alice", "/api/v1/assets/files/res_private/grants/usr_bob", {
      method: "DELETE",
    });
    expect((await requestAs("bob", "/api/v1/resources/res_private/blob")).status).toBe(404);

    const folderGrant = await requestAs("alice", "/api/v1/assets/folders/rf_alice_shared/grants", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob" }),
    });
    expect(folderGrant.status).toBe(201);
    const folderShares = await (await requestAs("bob", "/api/v1/assets/received")).json();
    expect(folderShares.assets).toMatchObject([
      { targetType: "folder", folderId: "rf_alice_shared", owner: { username: "alice" } },
    ]);

    const rootItems = await requestAs("bob", "/api/v1/assets/received/folders/rf_alice_shared/items");
    expect(rootItems.status).toBe(200);
    expect((await rootItems.json()).folders.map((folder) => folder.id)).toEqual(["rf_alice_shared_child"]);
    const countedItems = await requestAs("bob", "/api/v1/assets/received/folders/rf_alice_shared/items?includeRecursiveCounts=1");
    expect(countedItems.status).toBe(200);
    expect(await countedItems.json()).toMatchObject({
      folder: { id: "rf_alice_shared", recursiveFileCount: 1, recursiveFolderCount: 1 },
      folders: [{ id: "rf_alice_shared_child", recursiveFileCount: 1, recursiveFolderCount: 0 }],
    });
    const childItems = await requestAs("bob", "/api/v1/assets/received/folders/rf_alice_shared_child/items");
    expect(childItems.status).toBe(200);
    expect((await childItems.json()).resources.map((resource) => resource.id)).toEqual(["res_shared"]);
    expect((await requestAs("bob", "/api/v1/resources/res_shared/blob")).status).toBe(200);
    expect((await requestAs("bob", "/api/v1/resources/res_private/blob")).status).toBe(404);
    expect((await requestAs("carol", "/api/v1/resources/res_shared/blob")).status).toBe(404);

    await requestAs("alice", "/api/v1/assets/folders/rf_alice_shared/grants/usr_bob", {
      method: "DELETE",
    });
    expect((await requestAs("bob", "/api/v1/resources/res_shared/blob")).status).toBe(404);
  });

  test("share management aggregates recursive folder file matches into one received record", async () => {
    const { requestAs } = createFixture();
    const grant = await requestAs("alice", "/api/v1/assets/folders/rf_alice_shared/grants", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob", permission: "download", showLocation: false }),
    });
    expect(grant.status).toBe(201);
    const secondGrant = await requestAs("alice", "/api/v1/assets/folders/rf_alice_shared/grants", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_carol", permission: "download" }),
    });
    expect(secondGrant.status).toBe(201);

    const incomingResponse = await requestAs("bob", "/api/v1/share-management?q=diagram");
    expect(incomingResponse.status).toBe(200);
    const incoming = await incomingResponse.json();
    expect(incoming.incoming.assets.records).toHaveLength(1);
    expect(incoming.incoming.assets.records[0]).toMatchObject({
      title: "Shared assets",
      path: "Shared assets",
      showLocation: false,
      folderId: "rf_alice_shared",
      searchHits: [{
        resourceId: "res_shared",
        title: "diagram.png",
        relativePath: "Child assets / diagram.png",
        folderPath: "Child assets",
      }],
    });

    const outgoingResponse = await requestAs("alice", "/api/v1/share-management?q=diagram");
    expect(outgoingResponse.status).toBe(200);
    const outgoing = await outgoingResponse.json();
    expect(outgoing.outgoing.assets.records[0]?.searchHits?.[0]).toMatchObject({
      resourceId: "res_shared",
      relativePath: "Child assets / diagram.png",
    });
    expect(outgoing.outgoing.assets.records[0]?.shareIds).toHaveLength(2);
    expect(outgoing.outgoing.assets.records[0]?.searchHits).toHaveLength(1);
  });

  test("lists matched folders alongside files and keeps hits inside the shared folder", async () => {
    const { requestAs } = createFixture();
    const grant = await requestAs("alice", "/api/v1/assets/folders/rf_alice_shared/grants", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob", permission: "download" }),
    });
    expect(grant.status).toBe(201);

    const folderOnly = await requestAs("bob", "/api/v1/share-management/incoming/asset?q=Child");
    expect(folderOnly.status).toBe(200);
    const folderRecords = (await folderOnly.json()).records;
    expect(folderRecords).toHaveLength(1);
    expect(folderRecords[0].searchHits).toMatchObject([
      {
        targetType: "folder",
        id: "rf_alice_shared_child",
        resourceId: null,
        title: "Child assets",
        relativePath: "Child assets",
        folderPath: "",
        assetType: "folder",
      },
    ]);

    const mixed = await requestAs("bob", "/api/v1/share-management/incoming/asset?q=a");
    expect(mixed.status).toBe(200);
    const mixedHits = (await mixed.json()).records[0]?.searchHits ?? [];
    expect(mixedHits.some((hit) => hit.targetType === "folder" && hit.id === "rf_alice_shared_child")).toBe(true);
    expect(mixedHits.some((hit) => hit.targetType === "resource" && hit.id === "res_shared")).toBe(true);

    const outgoing = await requestAs("alice", "/api/v1/share-management/outgoing/asset?q=Child");
    expect(outgoing.status).toBe(200);
    const outgoingHits = (await outgoing.json()).records[0]?.searchHits ?? [];
    expect(outgoingHits).toMatchObject([
      { targetType: "folder", id: "rf_alice_shared_child", resourceId: null },
    ]);

    const outside = await requestAs("bob", "/api/v1/share-management/incoming/asset?q=Private");
    expect(outside.status).toBe(200);
    expect((await outside.json()).records).toHaveLength(0);
  });

  test("keeps received folder browsing inside the shared folder", async () => {
    const { requestAs } = createFixture();
    const grant = await requestAs("alice", "/api/v1/assets/folders/rf_alice_shared/grants", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob", permission: "download" }),
    });
    expect(grant.status).toBe(201);

    expect((await requestAs("bob", "/api/v1/assets/received/folders/rf_alice_shared/items")).status).toBe(200);
    expect((await requestAs("bob", "/api/v1/assets/received/folders/rf_alice_shared_child/items")).status).toBe(200);
    expect((await requestAs("bob", "/api/v1/assets/received/folders/rf_root_ws_alice/items")).status).toBe(404);
    expect((await requestAs("bob", "/api/v1/assets/received/folders/rf_alice_sibling/items")).status).toBe(404);
    expect((await requestAs("carol", "/api/v1/assets/received/folders/rf_alice_shared/items")).status).toBe(404);
  });

  test("hides shared paths and search metadata while keeping content searchable", async () => {
    const { requestAs } = createFixture();
    expect((await requestAs("alice", "/api/v1/memos/memo_alice_child/internal-shares", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob", showLocation: false }),
    })).status).toBe(201);
    expect((await requestAs("alice", "/api/v1/assets/files/res_private/grants", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob", showLocation: false }),
    })).status).toBe(201);

    expect((await (await requestAs("bob", "/api/v1/share-management/incoming/note?q=Q4%20Specs")).json()).records)
      .toHaveLength(0);
    expect((await (await requestAs("bob", "/api/v1/share-management/incoming/note?q=Architecture")).json()).records[0])
      .toMatchObject({
        contentId: "memo_alice_child",
        path: "Architecture RFC",
        notebookName: null,
        showLocation: false,
      });
    expect((await (await requestAs("bob", "/api/v1/share-management/incoming/asset?q=Private%20assets")).json()).records)
      .toHaveLength(0);
    expect((await (await requestAs("bob", "/api/v1/share-management/incoming/asset?q=secret.png")).json()).records[0])
      .toMatchObject({
        contentId: "res_private",
        path: "secret.png",
        showLocation: false,
      });

    const reveal = await requestAs("alice", "/api/v1/internal-shares/batch", {
      method: "POST",
      body: JSON.stringify({
        action: "grant",
        userId: "usr_bob",
        targets: [
          { kind: "memo", targetId: "memo_alice_child" },
          { kind: "resource", targetId: "res_private" },
        ],
        permission: "read",
        expiresAt: null,
        trackViews: false,
        showLocation: true,
      }),
    });
    expect(reveal.status).toBe(200);
    expect(await reveal.json()).toMatchObject({ changed: 2 });
    expect((await (await requestAs("bob", "/api/v1/share-management/incoming/note?q=Q4%20Specs")).json()).records[0])
      .toMatchObject({
        path: "Q4 Specs / Architecture RFC",
        notebookName: "Q4 Specs",
        showLocation: true,
      });
    expect((await (await requestAs("bob", "/api/v1/share-management/incoming/asset?q=Private%20assets")).json()).records[0])
      .toMatchObject({
        path: "附件 / Private assets / secret.png",
        showLocation: true,
      });
  });

  test("batches grants, updates, revocations, deduplication, and missing targets", async () => {
    const { db, requestAs, getDbOperationCount } = createFixture();
    const initial = await requestAs("alice", "/api/v1/internal-shares/batch", {
      method: "POST",
      body: JSON.stringify({
        action: "grant",
        userId: "usr_bob",
        targets: [
          { kind: "memo", targetId: "memo_alice_child" },
          { kind: "memo", targetId: "memo_alice_child" },
          { kind: "notebook", targetId: "nb_alice_root" },
          { kind: "resource", targetId: "res_shared" },
          { kind: "folder", targetId: "rf_alice_shared" },
          { kind: "memo", targetId: "memo_missing" },
        ],
        permission: "read",
        expiresAt: "2999-01-01T00:00:00.000Z",
        trackViews: true,
        showLocation: false,
      }),
    });
    expect(initial.status).toBe(200);
    expect(await initial.json()).toMatchObject({ action: "grant", changed: 4, skipped: 1 });
    expect(getDbOperationCount()).toBeLessThanOrEqual(3);
    expect(db.query(
      "SELECT permission, expires_at, track_views, show_location, created_by FROM internal_memo_shares WHERE memo_id = ? AND target_user_id = ?",
    ).get("memo_alice_child", "usr_bob")).toMatchObject({
      permission: "read",
      expires_at: "2999-01-01T00:00:00.000Z",
      track_views: 1,
      show_location: 0,
      created_by: "usr_alice",
    });
    expect(db.query(
      "SELECT track_views, show_location FROM internal_notebook_shares WHERE notebook_id = ? AND target_user_id = ?",
    ).get("nb_alice_root", "usr_bob")).toEqual({ track_views: 1, show_location: 0 });
    expect(db.query(
      "SELECT COUNT(*) AS count FROM internal_asset_shares WHERE target_user_id = ? AND (resource_id IS NOT NULL OR folder_id IS NOT NULL)",
    ).get("usr_bob").count).toBe(2);

    const update = await requestAs("alice", "/api/v1/internal-shares/batch", {
      method: "POST",
      body: JSON.stringify({
        action: "grant",
        userId: "usr_bob",
        targets: [
          { kind: "memo", targetId: "memo_alice_child" },
          { kind: "resource", targetId: "res_shared" },
        ],
        permission: "download",
        expiresAt: null,
        trackViews: false,
        showLocation: true,
      }),
    });
    expect(update.status).toBe(200);
    expect(await update.json()).toMatchObject({ changed: 2, skipped: 0 });
    expect(db.query(
      "SELECT permission, expires_at, track_views, show_location FROM internal_memo_shares WHERE memo_id = ? AND target_user_id = ?",
    ).get("memo_alice_child", "usr_bob")).toEqual({
      permission: "download",
      expires_at: null,
      track_views: 0,
      show_location: 1,
    });
    expect(db.query(
      "SELECT track_views, show_location FROM internal_notebook_shares WHERE notebook_id = ? AND target_user_id = ?",
    ).get("nb_alice_root", "usr_bob")).toEqual({ track_views: 1, show_location: 0 });

    const unchanged = await requestAs("alice", "/api/v1/internal-shares/batch", {
      method: "POST",
      body: JSON.stringify({
        action: "grant",
        userId: "usr_bob",
        targets: [
          { kind: "memo", targetId: "memo_alice_child" },
          { kind: "resource", targetId: "res_shared" },
        ],
        permission: "download",
        expiresAt: null,
        trackViews: false,
        showLocation: true,
      }),
    });
    expect(await unchanged.json()).toMatchObject({ changed: 0, skipped: 2 });

    const revoke = await requestAs("alice", "/api/v1/internal-shares/batch", {
      method: "POST",
      body: JSON.stringify({
        action: "revoke",
        userId: "usr_bob",
        targets: [
          { kind: "folder", targetId: "rf_alice_shared" },
          { kind: "memo", targetId: "memo_bob_own" },
        ],
      }),
    });
    expect(revoke.status).toBe(200);
    expect(await revoke.json()).toMatchObject({ action: "revoke", changed: 1, skipped: 1 });
    expect(db.query(
      "SELECT COUNT(*) AS count FROM internal_asset_shares WHERE folder_id = ? AND target_user_id = ?",
    ).get("rf_alice_shared", "usr_bob").count).toBe(0);
    expect(db.query(
      "SELECT COUNT(*) AS count FROM internal_memo_shares WHERE memo_id = ? AND target_user_id = ?",
    ).get("memo_alice_child", "usr_bob").count).toBe(1);

    expect((await requestAs("bobAgent", "/api/v1/internal-shares/batch", {
      method: "POST",
      body: JSON.stringify({ action: "grant", userId: "usr_carol", targets: [{ kind: "memo", targetId: "memo_bob_own" }] }),
    })).status).toBe(403);
  });
  test("batch sharing cannot edit or revoke shares created by another user", async () => {
    const { db, requestAs } = createFixture();
    const initial = await requestAs("alice", "/api/v1/internal-shares/batch", {
      method: "POST",
      body: JSON.stringify({
        action: "grant",
        userId: "usr_bob",
        targets: [{ kind: "memo", targetId: "memo_alice_child" }],
        permission: "read",
      }),
    });
    expect(initial.status).toBe(200);
    db.run(
      "UPDATE internal_memo_shares SET created_by = 'usr_other' WHERE memo_id = 'memo_alice_child' AND target_user_id = 'usr_bob'",
    );

    for (const action of ["grant", "revoke"]) {
      const response = await requestAs("alice", "/api/v1/internal-shares/batch", {
        method: "POST",
        body: JSON.stringify({
          action,
          userId: "usr_bob",
          targets: [{ kind: "memo", targetId: "memo_alice_child" }],
          ...(action === "grant" ? { permission: "download" } : {}),
        }),
      });
      expect(response.status).toBe(403);
    }
    expect(db.query(
      "SELECT permission, created_by FROM internal_memo_shares WHERE memo_id = ? AND target_user_id = ?",
    ).get("memo_alice_child", "usr_bob")).toEqual({
      permission: "read",
      created_by: "usr_other",
    });
  });
  test("share management download checks permission and file transfer creates an independent copy", async () => {
    const { db, requestAs } = createFixture();
    const readGrant = await requestAs("alice", "/api/v1/assets/folders/rf_alice_shared/grants", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob", permission: "read" }),
    });
    expect(readGrant.status).toBe(201);
    expect((await requestAs("bob", "/api/v1/share-management/resource-bytes/incoming/asset/rf_alice_shared/res_shared")).status).toBe(200);
    expect((await requestAs("bob", "/api/v1/share-management/resource-bytes/incoming/asset/rf_alice_shared/res_shared?download=1")).status).toBe(403);
    await requestAs("alice", "/api/v1/assets/folders/rf_alice_shared/grants/usr_bob", { method: "DELETE" });

    const transferGrant = await requestAs("alice", "/api/v1/assets/files/res_transfer/grants", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob", permission: "download" }),
    });
    expect(transferGrant.status).toBe(201);
    const share = (await transferGrant.json()).share;
    const transfer = await requestAs("bob", "/api/v1/share-management/transfers", {
      method: "POST",
      body: JSON.stringify({
        records: [{ kind: "asset", contentId: "res_transfer", shareId: share.id }],
        targetFolderId: null,
      }),
    });
    expect(transfer.status).toBe(200);
    expect(await transfer.json()).toMatchObject({ transferred: 1, assets: 1 });
    const copied = db.query(
      `SELECT id, workspace_id, filename FROM resources
       WHERE workspace_id = 'ws_bob' AND filename LIKE 'transfer%' AND is_deleted = 0`,
    ).all();
    expect(copied).toHaveLength(1);
    expect(copied[0].filename).toStartWith("transfer");
  });

  test("notebook transfers attach the shared root notebook to the chosen target notebook", async () => {
    const { db, requestAs } = createFixture();
    const grant = await requestAs("alice", "/api/v1/notebooks/nb_alice_child/internal-shares", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob", permission: "download" }),
    });
    expect(grant.status).toBe(201);
    const share = (await grant.json()).share;

    const transfer = await requestAs("bob", "/api/v1/share-management/transfers", {
      method: "POST",
      body: JSON.stringify({
        records: [{ kind: "notebook", contentId: "nb_alice_child", shareId: share.id }],
        targetNotebookId: "nb_bob_root",
        targetFolderId: null,
      }),
    });
    expect(transfer.status).toBe(200);
    expect(await transfer.json()).toMatchObject({ transferred: 1, notebooks: 1, notes: 1 });

    const copiedNotebook = db.query(
      `SELECT id, parent_id FROM notebooks
       WHERE workspace_id = 'ws_bob' AND name = 'Q4 Specs' AND is_deleted = 0`,
    ).get();
    expect(copiedNotebook?.parent_id).toBe("nb_bob_root");

    const copiedMemo = db.query(
      `SELECT notebook_id FROM memos
       WHERE workspace_id = 'ws_bob' AND title = 'Architecture RFC' AND is_deleted = 0`,
    ).get();
    expect(copiedMemo?.notebook_id).toBe(copiedNotebook?.id);

    const copiedResource = db.query(
      `SELECT id FROM resources
       WHERE workspace_id = 'ws_bob' AND filename = 'diagram.png' AND is_deleted = 0`,
    ).get();
    expect(copiedResource).toBeTruthy();
  });

  test("share-management capabilities keep read shares preview-only and unlock download shares", async () => {
    const { db, requestAs } = createFixture();
    const grant = await requestAs("alice", "/api/v1/memos/memo_alice_child/internal-shares", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob", permission: "read" }),
    });
    expect(grant.status).toBe(201);
    const readRecord = (await (await requestAs("bob", "/api/v1/share-management/incoming/note")).json()).records
      .find((record) => record.contentId === "memo_alice_child");
    expect(readRecord).toMatchObject({
      permission: "read",
      canPreview: true,
      canCopy: false,
      canDownload: false,
      canTransfer: false,
    });
    expect((await requestAs("bob", "/api/v1/share-management/preview/incoming/note/memo_alice_child")).status).toBe(200);
    expect((await requestAs("bob", "/api/v1/share-management/resource-bytes/incoming/note/memo_alice_child/res_shared?download=1")).status).toBe(403);
    expect((await requestAs("bob", "/api/v1/share-management/transfers", {
      method: "POST",
      body: JSON.stringify({
        records: [{ kind: "note", contentId: "memo_alice_child", shareId: readRecord.shareId }],
        targetNotebookId: "nb_bob_root",
      }),
    })).status).toBe(403);

    db.run(
      "UPDATE internal_memo_shares SET permission = 'download' WHERE memo_id = 'memo_alice_child' AND target_user_id = 'usr_bob'",
    );
    const downloadRecord = (await (await requestAs("bob", "/api/v1/share-management/incoming/note")).json()).records
      .find((record) => record.contentId === "memo_alice_child");
    expect(downloadRecord).toMatchObject({
      permission: "download",
      canPreview: true,
      canCopy: true,
      canDownload: true,
      canTransfer: true,
    });
    expect((await requestAs("bob", "/api/v1/share-management/resource-bytes/incoming/note/memo_alice_child/res_shared?download=1")).status).toBe(200);
  });

  test("expired internal shares disappear from received lists and block preview and transfer", async () => {
    const { db, requestAs } = createFixture();
    const grant = await requestAs("alice", "/api/v1/memos/memo_alice_child/internal-shares", {
      method: "POST",
      body: JSON.stringify({
        userId: "usr_bob",
        permission: "download",
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      }),
    });
    expect(grant.status).toBe(201);
    const share = (await grant.json()).share;

    db.run(
      "UPDATE internal_memo_shares SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?",
      [share.id],
    );

    const management = await (await requestAs("bob", "/api/v1/share-management")).json();
    expect(management.incoming.notes.records).toContainEqual(expect.objectContaining({
      contentId: "memo_alice_child",
      status: "expired",
      canPreview: false,
      canDownload: false,
      canTransfer: false,
    }));
    const received = await (await requestAs("bob", "/api/v1/shared-with-me/memos")).json();
    expect(received.memos).toContainEqual(expect.objectContaining({
      id: "memo_alice_child",
      expired: true,
      canPreview: false,
      canDownload: false,
      canTransfer: false,
    }));
    expect((await requestAs("bob", "/api/v1/share-management/preview/incoming/note/memo_alice_child")).status).toBe(410);
    expect((await requestAs("bob", "/api/v1/share-management/transfers", {
      method: "POST",
      body: JSON.stringify({
        records: [{ kind: "note", contentId: "memo_alice_child", shareId: share.id }],
        targetNotebookId: "nb_bob_root",
      }),
    })).status).toBe(410);
  });

  test("sharers keep previewing their own expired shares and attachments", async () => {
    const { db, requestAs } = createFixture();
    db.run(
      `INSERT INTO memo_shares (id, memo_id, workspace_id, token, created_by, expires_at)
       VALUES ('ms_expired_public', 'memo_alice_child', 'ws_alice', 'expired_public_token', 'usr_alice', '2020-01-01T00:00:00.000Z')`,
    );

    const scope = "?method=public&shareId=ms_expired_public";
    const preview = await requestAs("alice", `/api/v1/share-management/preview/outgoing/note/memo_alice_child${scope}`);
    expect(preview.status).toBe(200);
    expect(await preview.json()).toMatchObject({
      preview: { kind: "note", id: "memo_alice_child", status: "expired" },
    });
    expect((await requestAs(
      "alice",
      `/api/v1/share-management/resource-bytes/outgoing/note/memo_alice_child/res_shared${scope}`,
    )).status).toBe(200);
  });

  test("preview resolves the opened share record instead of any share of the same content", async () => {
    const { db, requestAs } = createFixture();
    db.run(
      `INSERT INTO memo_shares (id, memo_id, workspace_id, token, created_by, created_at, updated_at)
       VALUES (
         'ms_valid_public', 'memo_alice_child', 'ws_alice', 'valid_public_token', 'usr_alice',
         '2026-12-04T12:00:00.000Z', '2026-12-04T12:00:00.000Z'
       )`,
    );
    const grant = await requestAs("alice", "/api/v1/memos/memo_alice_child/internal-shares", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob" }),
    });
    expect(grant.status).toBe(201);
    const internalShareId = (await grant.json()).share.id;
    db.run(
      "UPDATE internal_memo_shares SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?",
      [internalShareId],
    );

    const publicPreview = await requestAs(
      "alice",
      `/api/v1/share-management/preview/outgoing/note/memo_alice_child?method=public&shareId=ms_valid_public`,
    );
    expect(publicPreview.status).toBe(200);
    expect(await publicPreview.json()).toMatchObject({ preview: { status: "valid" } });

    const internalPreview = await requestAs(
      "alice",
      `/api/v1/share-management/preview/outgoing/note/memo_alice_child?method=internal&shareId=${internalShareId}`,
    );
    expect(internalPreview.status).toBe(200);
    expect(await internalPreview.json()).toMatchObject({ preview: { status: "expired" } });

    // A scope that names another record must not silently fall back to the content id.
    expect((await requestAs(
      "alice",
      "/api/v1/share-management/preview/outgoing/note/memo_alice_child?method=public&shareId=ms_missing",
    )).status).toBe(404);
    expect((await requestAs(
      "alice",
      "/api/v1/share-management/preview/outgoing/note/memo_alice_child?method=team",
    )).status).toBe(400);
    // Recipients stay bound by expiry even when they name the share.
    expect((await requestAs(
      "bob",
      `/api/v1/share-management/preview/incoming/note/memo_alice_child?method=internal&shareId=${internalShareId}`,
    )).status).toBe(410);
  });

  test("partial folder transfers honor include and exclude overrides inside the shared folder", async () => {
    const { db, requestAs } = createFixture();
    db.run(
      `INSERT INTO resources (
        id, workspace_id, folder_id, memo_id, bucket_name, object_key, storage_config_id,
        kind, asset_category, mime_type, filename, name_key, byte_size, sha256
      ) VALUES (
        'res_partial_skip', 'ws_alice', 'rf_alice_shared', NULL, 'builtin', 'obj_partial_skip', 'builtin',
        'attachment', 'other', 'text/plain', 'skip.txt', 'skip.txt', 4, 'sha_partial_skip'
      )`,
    );
    const grant = await requestAs("alice", "/api/v1/assets/folders/rf_alice_shared/grants", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob", permission: "download" }),
    });
    expect(grant.status).toBe(201);
    const share = (await grant.json()).share;

    const transfer = await requestAs("bob", "/api/v1/share-management/transfers", {
      method: "POST",
      body: JSON.stringify({
        records: [{
          kind: "asset",
          contentId: "rf_alice_shared",
          shareId: share.id,
          assetSelection: {
            includeNodeIds: ["res_shared"],
            excludeNodeIds: ["rf_alice_shared_child", "res_partial_skip"],
          },
        }],
        targetFolderId: null,
      }),
    });
    expect(transfer.status).toBe(200);
    expect(await transfer.json()).toMatchObject({ transferred: 1, assets: 1 });
    const copied = db.query(
      `SELECT folder_id, filename FROM resources
       WHERE workspace_id = 'ws_bob' AND filename IN ('diagram.png', 'skip.txt') AND is_deleted = 0`,
    ).all();
    expect(copied).toMatchObject([{ filename: "diagram.png" }]);
    expect(copied[0].folder_id).not.toBe("rf_alice_shared_child");
  });

  test("folder transfers leave no destination data when a shared file is missing from storage", async () => {
    const { db, requestAs } = createFixture();
    db.run(
      `INSERT INTO resources (
        id, workspace_id, folder_id, memo_id, bucket_name, object_key, storage_config_id,
        kind, asset_category, mime_type, filename, name_key, byte_size, sha256
      ) VALUES (
        'res_missing', 'ws_alice', 'rf_alice_shared_child', NULL, 'builtin', 'obj_missing', 'builtin',
        'attachment', 'other', 'text/plain', 'missing.txt', 'missing.txt', 11, 'sha_missing'
      )`,
    );
    const grant = await requestAs("alice", "/api/v1/assets/folders/rf_alice_shared/grants", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob", permission: "download" }),
    });
    expect(grant.status).toBe(201);
    const share = (await grant.json()).share;
    const countDestination = () => ({
      folders: db.query("SELECT COUNT(*) AS count FROM resource_folders WHERE workspace_id = 'ws_bob'").get().count,
      resources: db.query("SELECT COUNT(*) AS count FROM resources WHERE workspace_id = 'ws_bob'").get().count,
    });
    const before = countDestination();

    const transfer = await requestAs("bob", "/api/v1/share-management/transfers", {
      method: "POST",
      body: JSON.stringify({
        records: [{
          kind: "asset",
          contentId: "rf_alice_shared",
          shareId: share.id,
        }],
        targetFolderId: null,
      }),
    });

    expect(transfer.status).toBe(409);
    expect(await transfer.json()).toMatchObject({
      error: { code: "shared_resource_missing" },
    });
    expect(countDestination()).toEqual(before);
  });

  test("share-management attachment reads report missing storage objects distinctly", async () => {
    const { db, requestAs } = createFixture();
    db.run(
      "INSERT INTO resources (id, workspace_id, folder_id, memo_id, bucket_name, object_key, storage_config_id, kind, asset_category, mime_type, filename, name_key, byte_size, sha256) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      ["res_missing", "ws_alice", "rf_alice_shared_child", "builtin", "obj_missing", "builtin", "attachment", "other", "text/plain", "missing.txt", "missing.txt", 11, "sha_missing"],
    );
    const grant = await requestAs("alice", "/api/v1/assets/folders/rf_alice_shared/grants", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob", permission: "download" }),
    });
    expect(grant.status).toBe(201);
    const share = (await grant.json()).share;

    const response = await requestAs(
      "bob",
      "/api/v1/share-management/resource-bytes/incoming/asset/rf_alice_shared/res_missing?method=internal&shareId=" + share.id,
    );

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "shared_resource_missing" },
    });
  });

  test("received record deletion only removes the current recipient's direct grant", async () => {
    const { requestAs } = createFixture();
    const grantResponse = await requestAs("alice", "/api/v1/memos/memo_alice_child/internal-shares", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob", permission: "download" }),
    });
    expect(grantResponse.status).toBe(201);
    const shareId = (await grantResponse.json()).share.id;

    expect((await requestAs("carol", `/api/v1/share-management/incoming/note/${shareId}`, {
      method: "DELETE",
    })).status).toBe(404);
    expect((await requestAs("bob", "/api/v1/shared-with-me/memos/memo_alice_child")).status).toBe(200);

    expect((await requestAs("bob", `/api/v1/share-management/incoming/note/${shareId}`, {
      method: "DELETE",
    })).status).toBe(200);
    expect((await requestAs("bob", "/api/v1/shared-with-me/memos/memo_alice_child")).status).toBe(404);
    expect((await requestAs("alice", "/api/v1/memos/memo_alice_child")).status).toBe(200);
  });

  test("cursor pagination covers all shared memos with bounded SQL reads per page", async () => {
    const { db, requestAs, seedMemo, getSqlPrepareCount, resetSqlPrepareCount } = createFixture();
    for (let i = 0; i < 23; i += 1) {
      const id = `memo_page_${String(i).padStart(2, "0")}`;
      const ts = `2026-12-04T11:${String(i).padStart(2, "0")}:00.000Z`;
      seedMemo({
        id,
        notebookId: "nb_alice_root",
        workspaceId: "ws_alice",
        title: `Shared Doc ${i}`,
        text: `Shared body ${i}`,
        updatedAt: ts,
      });
    }
    for (let i = 0; i < 40; i += 1) {
      seedMemo({
        id: `memo_unshared_${i}`,
        notebookId: "nb_alice_private",
        workspaceId: "ws_alice",
        title: `Private Doc ${i}`,
        text: `Private body ${i}`,
        updatedAt: `2026-12-04T10:${String(i).padStart(2, "0")}:00.000Z`,
      });
    }

    await requestAs("alice", "/api/v1/notebooks/nb_alice_root/internal-shares", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob" }),
    });

    const collected = [];
    let cursor = null;
    const perPagePrepares = [];
    do {
      resetSqlPrepareCount();
      const url = `/api/v1/shared-with-me/memos?limit=5${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
      const res = await requestAs("bob", url);
      expect(res.status).toBe(200);
      const page = await res.json();
      perPagePrepares.push(getSqlPrepareCount());
      collected.push(...page.memos.map((m) => m.id));
      cursor = page.nextCursor;
    } while (cursor);

    // 25 shared memos: 23 seeded + memo_alice_root + memo_alice_child
    expect(collected).toHaveLength(25);
    expect(new Set(collected).size).toBe(25);
    // Bounded constant number of SQL prepares per page (notebooks CTE + memo page query = 2).
    for (const count of perPagePrepares) {
      expect(count).toBeLessThanOrEqual(3);
    }
    // Confirm the unshared private memos were never leaked.
    expect(collected.some((id) => id.startsWith("memo_unshared_"))).toBe(false);
    expect(db.query("SELECT COUNT(*) AS count FROM memos WHERE workspace_id = 'ws_alice'").get().count).toBe(68);
  });

  test("shared-with-me summary reports active shares in a single SQL read and ignores deleted/disabled items", async () => {
    const { db, requestAs, getSqlPrepareCount, resetSqlPrepareCount } = createFixture();

    resetSqlPrepareCount();
    const initialRes = await requestAs("bob", "/api/v1/shared-with-me/summary");
    expect(initialRes.status).toBe(200);
    expect(await initialRes.json()).toEqual({ hasShared: false });
    expect(getSqlPrepareCount()).toBe(1);

    // Agent tokens cannot read shared-with-me summary.
    expect((await requestAs("bobAgent", "/api/v1/shared-with-me/summary")).status).toBe(403);

    // Granting a memo share flips summary to true for the recipient only.
    const memoGrant = await requestAs("alice", "/api/v1/memos/memo_alice_child/internal-shares", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob" }),
    });
    expect(memoGrant.status).toBe(201);

    resetSqlPrepareCount();
    expect(await (await requestAs("bob", "/api/v1/shared-with-me/summary")).json()).toEqual({ hasShared: true });
    expect(getSqlPrepareCount()).toBe(1);
    expect(await (await requestAs("carol", "/api/v1/shared-with-me/summary")).json()).toEqual({ hasShared: false });

    // Trashing the shared memo makes summary false again.
    db.run("UPDATE memos SET is_deleted = 1 WHERE id = 'memo_alice_child'");
    expect(await (await requestAs("bob", "/api/v1/shared-with-me/summary")).json()).toEqual({ hasShared: false });

    // Granting a notebook share flips summary to true.
    const nbGrant = await requestAs("alice", "/api/v1/notebooks/nb_alice_root/internal-shares", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob" }),
    });
    expect(nbGrant.status).toBe(201);
    expect(await (await requestAs("bob", "/api/v1/shared-with-me/summary")).json()).toEqual({ hasShared: true });

    // Disabling the owner hides the share from summary.
    db.run("UPDATE users SET is_disabled = 1 WHERE id = 'usr_alice'");
    expect(await (await requestAs("bob", "/api/v1/shared-with-me/summary")).json()).toEqual({ hasShared: false });

    // Re-enabling owner restores it; deleting the shared notebook hides it again.
    db.run("UPDATE users SET is_disabled = 0 WHERE id = 'usr_alice'");
    expect(await (await requestAs("bob", "/api/v1/shared-with-me/summary")).json()).toEqual({ hasShared: true });

    db.run("UPDATE notebooks SET is_deleted = 1 WHERE id = 'nb_alice_root'");
    expect(await (await requestAs("bob", "/api/v1/shared-with-me/summary")).json()).toEqual({ hasShared: false });

    // A direct attachment grant also exposes the shared-with-me entry.
    const assetGrant = await requestAs("alice", "/api/v1/assets/files/res_private/grants", {
      method: "POST",
      body: JSON.stringify({ userId: "usr_bob" }),
    });
    expect(assetGrant.status).toBe(201);
    expect(await (await requestAs("bob", "/api/v1/shared-with-me/summary")).json()).toEqual({ hasShared: true });
    expect(await (await requestAs("carol", "/api/v1/shared-with-me/summary")).json()).toEqual({ hasShared: false });

    db.run("UPDATE resources SET is_deleted = 1 WHERE id = 'res_private'");
    expect(await (await requestAs("bob", "/api/v1/shared-with-me/summary")).json()).toEqual({ hasShared: false });
  });

  test("shared asset cursor pages include interleaved files and folders without truncation", async () => {
    const { db, requestAs } = createFixture();
    for (let i = 0; i < 4; i += 1) {
      const resourceSuffix = String(i * 2).padStart(2, "0");
      const folderSuffix = String(i * 2 + 1).padStart(2, "0");
      db.run(
        `INSERT INTO resources (
          id, workspace_id, folder_id, memo_id, bucket_name, object_key, storage_config_id,
          kind, asset_category, mime_type, filename, name_key, byte_size, sha256
        ) VALUES (?, 'ws_alice', 'rf_alice_shared', NULL, 'builtin', ?, 'builtin',
          'attachment', 'other', 'application/octet-stream', ?, ?, 1, ?)`,
        `res_page_${resourceSuffix}`,
        `obj_page_${resourceSuffix}`,
        `file_${resourceSuffix}.bin`,
        `file_${resourceSuffix}.bin`,
        `hash_page_${resourceSuffix}`,
      );
      db.run(
        `INSERT INTO resource_folders (id, workspace_id, parent_id, name, name_key)
         VALUES (?, 'ws_alice', 'rf_alice_shared', ?, ?)`,
        `rf_page_${folderSuffix}`,
        `folder_${folderSuffix}`,
        `folder_${folderSuffix}`,
      );
      db.run(
        `INSERT INTO internal_asset_shares (
          id, workspace_id, resource_id, folder_id, target_user_id, permission,
          created_by, created_at, updated_at
        ) VALUES (?, 'ws_alice', ?, NULL, 'usr_bob', 'read', 'usr_alice', ?, ?)`,
        `ias_page_${resourceSuffix}`,
        `res_page_${resourceSuffix}`,
        `2026-12-04T12:${resourceSuffix}:00.000Z`,
        `2026-12-04T12:${resourceSuffix}:00.000Z`,
      );
      db.run(
        `INSERT INTO internal_asset_shares (
          id, workspace_id, resource_id, folder_id, target_user_id, permission,
          created_by, created_at, updated_at
        ) VALUES (?, 'ws_alice', NULL, ?, 'usr_bob', 'read', 'usr_alice', ?, ?)`,
        `ias_page_${folderSuffix}`,
        `rf_page_${folderSuffix}`,
        `2026-12-04T12:${folderSuffix}:00.000Z`,
        `2026-12-04T12:${folderSuffix}:00.000Z`,
      );
    }

    const collected = [];
    let cursor = null;
    do {
      const query = cursor ? `?limit=2&cursor=${encodeURIComponent(cursor)}` : "?limit=2";
      const page = await (await requestAs("bob", `/api/v1/assets/received${query}`)).json();
      collected.push(...page.assets.map((asset) => asset.id));
      cursor = page.nextCursor;
    } while (cursor);

    expect(collected).toHaveLength(8);
    expect(new Set(collected).size).toBe(8);
  });

  test("filters received assets by file name, sender and share creation time", async () => {
    const { db, requestAs } = createFixture();
    db.run(
      `INSERT INTO internal_asset_shares (
        id, workspace_id, resource_id, folder_id, target_user_id, permission,
        created_by, created_at, updated_at
      ) VALUES ('ias_filter_file', 'ws_alice', 'res_shared', NULL, 'usr_bob', 'read',
        'usr_alice', '2026-12-01T08:00:00.000Z', '2026-12-10T08:00:00.000Z')`,
    );
    db.run(
      `INSERT INTO internal_asset_shares (
        id, workspace_id, resource_id, folder_id, target_user_id, permission,
        created_by, created_at, updated_at
      ) VALUES ('ias_filter_folder', 'ws_alice', NULL, 'rf_alice_shared', 'usr_bob', 'read',
        'usr_carol', '2026-12-05T08:00:00.000Z', '2026-12-05T08:00:00.000Z')`,
    );

    const byFile = await (await requestAs("bob", "/api/v1/assets/received?q=diagram")).json();
    expect(byFile.assets).toHaveLength(1);
    expect(byFile.assets[0]).toMatchObject({
      id: "ias_filter_file",
      name: "diagram.png",
      sharedAt: "2026-12-01T08:00:00.000Z",
    });

    const bySender = await (await requestAs("bob", "/api/v1/assets/received?q=carol")).json();
    expect(bySender.assets.map((asset) => asset.id)).toEqual(["ias_filter_folder"]);

    const byTime = await (await requestAs(
      "bob",
      "/api/v1/assets/received?sharedFrom=2026-12-04T00%3A00%3A00.000Z&sharedTo=2026-12-06T00%3A00%3A00.000Z",
    )).json();
    expect(byTime.assets.map((asset) => asset.id)).toEqual(["ias_filter_folder"]);

    const combined = await (await requestAs(
      "bob",
      "/api/v1/assets/received?q=car&sharedFrom=2026-12-04T00%3A00%3A00.000Z&sharedTo=2026-12-06T00%3A00%3A00.000Z",
    )).json();
    expect(combined.assets.map((asset) => asset.id)).toEqual(["ias_filter_folder"]);

    const invalid = await requestAs("bob", "/api/v1/assets/received?sharedFrom=not-a-date");
    expect(invalid.status).toBe(400);
  });

  test("searches matching files recursively inside shared folders with bounded SQL prepares", async () => {
    const { db, requestAs, getSqlPrepareCount, resetSqlPrepareCount } = createFixture();
    db.run(
      `INSERT INTO resources (
        id, workspace_id, folder_id, memo_id, bucket_name, object_key, storage_config_id,
        kind, asset_category, mime_type, filename, name_key, byte_size, sha256
      ) VALUES (
        'res_nested_main', 'ws_alice', 'rf_alice_shared_child', 'memo_alice_child',
        'builtin', 'obj_nested_main', 'builtin', 'attachment', 'document',
        'text/x-python', 'main.py', 'main.py', 12, 'sha_nested_main'
      )`,
    );
    db.run(
      `INSERT INTO internal_asset_shares (
        id, workspace_id, resource_id, folder_id, target_user_id, permission,
        created_by, created_at, updated_at
      ) VALUES (
        'ias_nested_folder', 'ws_alice', NULL, 'rf_alice_shared', 'usr_bob', 'read',
        'usr_alice', '2026-12-05T08:00:00.000Z', '2026-12-05T08:00:00.000Z'
      )`,
    );

    resetSqlPrepareCount();
    const byFile = await requestAs("bob", "/api/v1/assets/received?q=main.py");
    expect(byFile.status).toBe(200);
    const byFileBody = await byFile.json();
    expect(byFileBody.assets).toHaveLength(1);
    expect(byFileBody.assets[0]).toMatchObject({
      id: "ias_nested_folder:res_nested_main",
      targetType: "resource",
      resourceId: "res_nested_main",
      name: "main.py",
      folderId: null,
      owner: { username: "alice" },
      sharedAt: "2026-12-05T08:00:00.000Z",
    });
    expect(byFileBody.assets[0].path.map((item) => item.name).slice(-2)).toEqual([
      "Shared assets",
      "Child assets",
    ]);
    expect(getSqlPrepareCount()).toBe(3);

    const bySender = await (await requestAs("bob", "/api/v1/assets/received?q=alice")).json();
    expect(bySender.assets).toMatchObject([
      { id: "ias_nested_folder", targetType: "folder", folderId: "rf_alice_shared" },
    ]);
    expect(bySender.assets.some((asset) => asset.resourceId === "res_nested_main")).toBe(false);

    const combined = await (await requestAs(
      "bob",
      "/api/v1/assets/received?q=main&sharedFrom=2026-12-05T00%3A00%3A00.000Z&sharedTo=2026-12-06T00%3A00%3A00.000Z",
    )).json();
    expect(combined.assets.map((asset) => asset.resourceId)).toEqual(["res_nested_main"]);

    const outsideRange = await (await requestAs(
      "bob",
      "/api/v1/assets/received?q=main&sharedFrom=2026-12-06T00%3A00%3A00.000Z&sharedTo=2026-12-07T00%3A00%3A00.000Z",
    )).json();
    expect(outsideRange.assets).toEqual([]);

    db.run(
      `INSERT INTO internal_asset_shares (
        id, workspace_id, resource_id, folder_id, target_user_id, permission,
        created_by, created_at, updated_at
      ) VALUES (
        'ias_nested_child_folder', 'ws_alice', NULL, 'rf_alice_shared_child', 'usr_bob', 'read',
        'usr_carol', '2026-12-06T08:00:00.000Z', '2026-12-06T08:00:00.000Z'
      )`,
    );
    const deduplicated = await (await requestAs("bob", "/api/v1/assets/received?q=main.py")).json();
    expect(deduplicated.assets).toHaveLength(1);
    expect(deduplicated.assets[0]).toMatchObject({
      resourceId: "res_nested_main",
      sharedAt: "2026-12-06T08:00:00.000Z",
      owner: { username: "carol" },
    });

    db.run("UPDATE resource_folders SET deleted_at = '2026-12-07T00:00:00.000Z' WHERE id = 'rf_alice_shared_child'");
    const deletedNested = await (await requestAs("bob", "/api/v1/assets/received?q=main.py")).json();
    expect(deletedNested.assets).toEqual([]);
  });

  test("server-paginated share sections filter, sort stably, and skip totals after the first page", async () => {
    const { db, requestAs, getPreparedSql, getSqlPrepareCount, resetSqlPrepareCount } = createFixture();
    for (const memoId of ["memo_alice_root", "memo_alice_child", "memo_alice_private"]) {
      const grant = await requestAs("alice", `/api/v1/memos/${memoId}/internal-shares`, {
        method: "POST",
        body: JSON.stringify({ userId: "usr_bob" }),
      });
      expect(grant.status).toBe(201);
    }
    db.run(`UPDATE internal_memo_shares SET
      permission = CASE memo_id WHEN 'memo_alice_child' THEN 'read' ELSE 'download' END,
      expires_at = CASE memo_id
        WHEN 'memo_alice_root' THEN NULL
        WHEN 'memo_alice_child' THEN '2099-01-01T00:00:00.000Z'
        ELSE '2020-01-01T00:00:00.000Z' END,
      created_at = CASE memo_id
        WHEN 'memo_alice_root' THEN '2026-12-05T00:00:00.000Z'
        WHEN 'memo_alice_child' THEN '2026-12-06T00:00:00.000Z'
        ELSE '2026-12-07T00:00:00.000Z' END,
      view_count = CASE memo_id
        WHEN 'memo_alice_root' THEN 5
        WHEN 'memo_alice_child' THEN 1
        ELSE 9 END
      WHERE target_user_id = 'usr_bob'`);

    const counts = await (await requestAs("bob", "/api/v1/share-management/counts")).json();
    expect(counts.incoming.notes).toBe(3);

    resetSqlPrepareCount();
    const firstResponse = await requestAs("bob", "/api/v1/share-management/incoming/note?limit=2");
    expect(firstResponse.status).toBe(200);
    const first = await firstResponse.json();
    expect(first.records.map((record) => record.contentId)).toEqual(["memo_alice_private", "memo_alice_child"]);
    expect(first.totalCount).toBe(3);
    expect(first.nextCursor).toBeTruthy();
    const firstPagePrepares = getSqlPrepareCount();
    expect(firstPagePrepares).toBeLessThanOrEqual(2);
    expect(getPreparedSql().some((sql) => sql.includes("COUNT(*) OVER()"))).toBe(true);

    resetSqlPrepareCount();
    const secondResponse = await requestAs(
      "bob",
      `/api/v1/share-management/incoming/note?limit=2&cursor=${encodeURIComponent(first.nextCursor)}`,
    );
    expect(secondResponse.status).toBe(200);
    const second = await secondResponse.json();
    expect(second.records.map((record) => record.contentId)).toEqual(["memo_alice_root"]);
    expect(second.totalCount).toBeNull();
    expect(second.nextCursor).toBeNull();
    expect(getSqlPrepareCount()).toBe(firstPagePrepares);
    expect(getPreparedSql().some((sql) => sql.includes("COUNT(*) OVER()"))).toBe(false);

    const filtered = async (query) => (await (await requestAs(
      "bob",
      `/api/v1/share-management/incoming/note?${query}`,
    )).json()).records.map((record) => record.contentId);
    expect(await filtered("q=architecture")).toEqual(["memo_alice_child"]);
    expect(await filtered("permission=download")).toEqual(["memo_alice_private", "memo_alice_root"]);
    expect(await filtered("status=valid")).toEqual(["memo_alice_child", "memo_alice_root"]);
    expect(await filtered("status=expired")).toEqual(["memo_alice_private"]);
    expect(await filtered("method=internal")).toEqual([
      "memo_alice_private",
      "memo_alice_child",
      "memo_alice_root",
    ]);
    expect(await filtered("method=public")).toEqual([]);
    expect(await filtered("sharedFrom=2026-12-06&sharedTo=2026-12-06")).toEqual(["memo_alice_child"]);

    for (const sortBy of [
      "title",
      "method",
      "owner",
      "path",
      "permission",
      "createdAt",
      "expiresAt",
      "status",
      "viewCount",
    ]) {
      let cursor = null;
      const ids = [];
      do {
        const query = new URLSearchParams({ limit: "1", sortBy, sortDir: "asc" });
        if (cursor) query.set("cursor", cursor);
        const page = await (await requestAs(
          "bob",
          `/api/v1/share-management/incoming/note?${query}`,
        )).json();
        ids.push(...page.records.map((record) => record.contentId));
        cursor = page.nextCursor;
      } while (cursor);
      expect(new Set(ids).size).toBe(3);
    }

    const mismatchedCursor = await requestAs(
      "bob",
      `/api/v1/share-management/incoming/note?sortBy=title&cursor=${encodeURIComponent(first.nextCursor)}`,
    );
    expect(mismatchedCursor.status).toBe(400);
    expect((await mismatchedCursor.json()).error.code).toBe("invalid_cursor");
    expect((await requestAs("bob", "/api/v1/share-management/incoming/note?limit=51")).status).toBe(400);
    expect((await requestAs("bob", "/api/v1/share-management/incoming/note?sharedFrom=not-a-date")).status).toBe(400);
  });

  test("records received views explicitly for notes, notebooks, and attachments with authorization and expiry checks", async () => {
    const { db, requestAs } = createFixture();
    const grants = [
      await requestAs("alice", "/api/v1/memos/memo_alice_child/internal-shares", {
        method: "POST", body: JSON.stringify({ userId: "usr_bob" }),
      }),
      await requestAs("alice", "/api/v1/notebooks/nb_alice_root/internal-shares", {
        method: "POST", body: JSON.stringify({ userId: "usr_bob" }),
      }),
      await requestAs("alice", "/api/v1/assets/files/res_private/grants", {
        method: "POST", body: JSON.stringify({ userId: "usr_bob", permission: "download" }),
      }),
    ];
    for (const grant of grants) expect(grant.status).toBe(201);

    const cases = [
      {
        kind: "note",
        shareId: db.query("SELECT id FROM internal_memo_shares WHERE memo_id = 'memo_alice_child' AND target_user_id = 'usr_bob'").get().id,
        section: "/api/v1/share-management/incoming/note",
        preview: "/api/v1/share-management/preview/incoming/note/memo_alice_child",
      },
      {
        kind: "notebook",
        shareId: db.query("SELECT id FROM internal_notebook_shares WHERE notebook_id = 'nb_alice_root' AND target_user_id = 'usr_bob'").get().id,
        section: "/api/v1/share-management/incoming/notebook",
        preview: "/api/v1/share-management/preview/incoming/notebook/nb_alice_root",
      },
      {
        kind: "asset",
        shareId: db.query("SELECT id FROM internal_asset_shares WHERE resource_id = 'res_private' AND target_user_id = 'usr_bob'").get().id,
        section: "/api/v1/share-management/incoming/asset",
        preview: "/api/v1/share-management/preview/incoming/asset/res_private",
      },
    ];

    for (const item of cases) {
      const before = (await (await requestAs("bob", item.section)).json()).records
        .find((record) => record.shareId === item.shareId);
      expect(before.viewCount).toBe(0);
      expect((await requestAs("bob", item.preview)).status).toBe(200);
      const afterPreview = (await (await requestAs("bob", item.section)).json()).records
        .find((record) => record.shareId === item.shareId);
      expect(afterPreview.viewCount).toBe(0);

      const table = item.kind === "note"
        ? "internal_memo_shares"
        : item.kind === "notebook"
          ? "internal_notebook_shares"
          : "internal_asset_shares";
      const reportWhileOff = await requestAs("bob", "/api/v1/shared-with-me/views", {
        method: "POST",
        body: JSON.stringify({ kind: item.kind, shareId: item.shareId }),
      });
      expect(reportWhileOff.status).toBe(200);
      expect(await reportWhileOff.json()).toEqual({ ok: true, tracked: false });
      const afterOff = (await (await requestAs("bob", item.section)).json()).records
        .find((record) => record.shareId === item.shareId);
      expect(afterOff.viewCount).toBe(0);
      expect(afterOff.lastViewedAt).toBeNull();

      db.run(`UPDATE ${table} SET track_views = 1 WHERE id = ?`, [item.shareId]);
      const report = await requestAs("bob", "/api/v1/shared-with-me/views", {
        method: "POST",
        body: JSON.stringify({ kind: item.kind, shareId: item.shareId }),
      });
      expect(report.status).toBe(200);
      expect(await report.json()).toMatchObject({ ok: true, tracked: true, viewCount: 1 });
      const afterReport = (await (await requestAs("bob", item.section)).json()).records
        .find((record) => record.shareId === item.shareId);
      expect(afterReport.viewCount).toBe(1);
      expect(afterReport.lastViewedAt).toBeTruthy();

      db.run(`UPDATE ${table} SET track_views = 0 WHERE id = ?`, [item.shareId]);
      const reportAfterDisable = await requestAs("bob", "/api/v1/shared-with-me/views", {
        method: "POST",
        body: JSON.stringify({ kind: item.kind, shareId: item.shareId }),
      });
      expect(reportAfterDisable.status).toBe(200);
      expect(await reportAfterDisable.json()).toEqual({ ok: true, tracked: false });
      expect(db.query(`SELECT view_count FROM ${table} WHERE id = ?`).get(item.shareId).view_count).toBe(1);

      const forbidden = await requestAs("carol", "/api/v1/shared-with-me/views", {
        method: "POST",
        body: JSON.stringify({ kind: item.kind, shareId: item.shareId }),
      });
      expect(forbidden.status).toBe(404);
    }

    const agent = await requestAs("bobAgent", "/api/v1/shared-with-me/views", {
      method: "POST",
      body: JSON.stringify({ kind: "note", shareId: cases[0].shareId }),
    });
    expect(agent.status).toBe(403);

    db.run("UPDATE internal_memo_shares SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", [cases[0].shareId]);
    const expired = await requestAs("bob", "/api/v1/shared-with-me/views", {
      method: "POST",
      body: JSON.stringify({ kind: "note", shareId: cases[0].shareId }),
    });
    expect(expired.status).toBe(410);
    expect(db.query("SELECT view_count FROM internal_memo_shares WHERE id = ?").get(cases[0].shareId).view_count).toBe(1);
  });
});

describe("share management batch cancellation", () => {
  test("cancels mixed outgoing shares and records each internal recipient revoke", async () => {
    const { db, requestAs } = createFixture();
    db.run(
      `INSERT INTO memo_shares (id, memo_id, workspace_id, token, created_by)
       VALUES
         ('ms_cancel_public', 'memo_alice_root', 'ws_alice', 'tok_cancel_public', 'usr_alice'),
         ('ms_cancel_keep', 'memo_alice_private', 'ws_alice', 'tok_cancel_keep', 'usr_alice')`,
    );
    db.run(
      `INSERT INTO notebook_shares (id, notebook_id, workspace_id, token, created_by)
       VALUES ('ns_cancel_public', 'nb_alice_root', 'ws_alice', 'tok_nb_cancel', 'usr_alice')`,
    );
    db.run(
      `INSERT INTO asset_shares (id, workspace_id, resource_id, token, public_code, created_by)
       VALUES ('as_cancel_public', 'ws_alice', 'res_shared', 'tok_asset_cancel', 'cancelasset', 'usr_alice')`,
    );
    db.run(
      `INSERT INTO internal_memo_shares (
         id, memo_id, workspace_id, target_user_id, permission, created_by
       )
       VALUES
         ('ims_cancel_bob', 'memo_alice_child', 'ws_alice', 'usr_bob', 'read', 'usr_alice'),
         ('ims_cancel_carol', 'memo_alice_child', 'ws_alice', 'usr_carol', 'read', 'usr_alice')`,
    );
    db.run(
      `INSERT INTO internal_asset_shares (
         id, workspace_id, folder_id, target_user_id, permission, created_by
       )
       VALUES
         ('ias_cancel_bob', 'ws_alice', 'rf_alice_shared', 'usr_bob', 'read', 'usr_alice'),
         ('ias_cancel_carol', 'ws_alice', 'rf_alice_shared', 'usr_carol', 'read', 'usr_alice')`,
    );
    db.run(
      `INSERT INTO internal_asset_shares (
         id, workspace_id, resource_id, target_user_id, permission, created_by
       )
       VALUES ('ias_cancel_resource_bob', 'ws_alice', 'res_shared', 'usr_bob', 'read', 'usr_alice')`,
    );

    const items = [
      { method: "public", kind: "note", contentId: "memo_alice_root" },
      { method: "public", kind: "notebook", contentId: "nb_alice_root" },
      { method: "public", kind: "asset", contentId: "res_shared" },
      { method: "internal", kind: "note", contentId: "memo_alice_child" },
      { method: "internal", kind: "asset", contentId: "rf_alice_shared" },
      { method: "internal", kind: "asset", contentId: "res_shared" },
    ];
    const response = await requestAs("alice", "/api/v1/share-management/outgoing/batch-cancel", {
      method: "POST",
      body: JSON.stringify({ items }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, cancelled: 6, missing: 0 });
    expect(db.query("SELECT COUNT(*) AS count FROM memo_shares WHERE id = 'ms_cancel_public'").get().count).toBe(0);
    expect(db.query("SELECT COUNT(*) AS count FROM memo_shares WHERE id = 'ms_cancel_keep'").get().count).toBe(1);
    expect(db.query("SELECT COUNT(*) AS count FROM notebook_shares WHERE id = 'ns_cancel_public'").get().count).toBe(0);
    expect(db.query("SELECT COUNT(*) AS count FROM asset_shares WHERE id = 'as_cancel_public'").get().count).toBe(0);
    expect(db.query("SELECT COUNT(*) AS count FROM internal_memo_shares WHERE memo_id = 'memo_alice_child'").get().count).toBe(0);
    expect(db.query("SELECT COUNT(*) AS count FROM internal_asset_shares WHERE folder_id = 'rf_alice_shared'").get().count).toBe(0);
    expect(db.query("SELECT COUNT(*) AS count FROM internal_asset_shares WHERE resource_id = 'res_shared'").get().count).toBe(0);

    const audits = db.query(
      `SELECT action, entity_type, entity_id, metadata_json
       FROM audit_events
       WHERE action LIKE 'internal_%_share.revoke'
       ORDER BY action, metadata_json`,
    ).all();
    expect(audits).toEqual([
      {
        action: "internal_folder_share.revoke",
        entity_type: "resource_folder",
        entity_id: "rf_alice_shared",
        metadata_json: '{"targetUserId":"usr_bob"}',
      },
      {
        action: "internal_folder_share.revoke",
        entity_type: "resource_folder",
        entity_id: "rf_alice_shared",
        metadata_json: '{"targetUserId":"usr_carol"}',
      },
      {
        action: "internal_memo_share.revoke",
        entity_type: "memo",
        entity_id: "memo_alice_child",
        metadata_json: '{"targetUserId":"usr_bob"}',
      },
      {
        action: "internal_memo_share.revoke",
        entity_type: "memo",
        entity_id: "memo_alice_child",
        metadata_json: '{"targetUserId":"usr_carol"}',
      },
      {
        action: "internal_resource_share.revoke",
        entity_type: "resource",
        entity_id: "res_shared",
        metadata_json: '{"targetUserId":"usr_bob"}',
      },
    ]);

    const retry = await requestAs("alice", "/api/v1/share-management/outgoing/batch-cancel", {
      method: "POST",
      body: JSON.stringify({ items }),
    });
    expect(retry.status).toBe(200);
    expect(await retry.json()).toEqual({ ok: true, cancelled: 0, missing: 6 });
  });

  test("keeps one audit event per recipient when duplicate cancellation requests race", async () => {
    const { db, requestAs } = createFixture();
    db.run(
      `INSERT INTO internal_memo_shares (
         id, memo_id, workspace_id, target_user_id, permission, created_by
       )
       VALUES
         ('ims_race_bob', 'memo_alice_child', 'ws_alice', 'usr_bob', 'read', 'usr_alice'),
         ('ims_race_carol', 'memo_alice_child', 'ws_alice', 'usr_carol', 'read', 'usr_alice')`,
    );

    const path = "/api/v1/share-management/outgoing/batch-cancel";
    const init = {
      method: "POST",
      body: JSON.stringify({
        items: [{ method: "internal", kind: "note", contentId: "memo_alice_child" }],
      }),
    };
    const responses = await Promise.all([
      requestAs("alice", path, init),
      requestAs("alice", path, init),
    ]);

    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect(db.query(
      "SELECT COUNT(*) AS count FROM internal_memo_shares WHERE memo_id = 'memo_alice_child'",
    ).get().count).toBe(0);
    expect(db.query(
      "SELECT COUNT(*) AS count FROM audit_events WHERE action = 'internal_memo_share.revoke'",
    ).get().count).toBe(2);
  });
});

describe("share management cancellation performance", () => {
  test("cancels a single internal group with many recipients in constant database operations", async () => {
    const { db, requestAs, getDbOperationCount, resetDbOperationCount } = createFixture();
    for (let index = 0; index < 20; index += 1) {
      db.run(
        "INSERT INTO users (id, username, password_hash, display_name, is_disabled) VALUES (?, ?, 'hash', ?, 0)",
        [`usr_recipient_${index}`, `recipient${index}`, `Recipient ${index}`],
      );
      db.run(
        `INSERT INTO internal_notebook_shares (
           id, notebook_id, workspace_id, target_user_id, permission, created_by
         ) VALUES (?, 'nb_alice_root', 'ws_alice', ?, 'read', 'usr_alice')`,
        [`ins_bulk_${index}`, `usr_recipient_${index}`],
      );
    }

    resetDbOperationCount();
    const response = await requestAs(
      "alice",
      "/api/v1/share-management/outgoing/notebook/nb_alice_root?method=internal",
      { method: "DELETE" },
    );

    expect(response.status).toBe(200);
    expect(db.query(
      "SELECT COUNT(*) AS count FROM internal_notebook_shares WHERE notebook_id = 'nb_alice_root'",
    ).get().count).toBe(0);
    expect(db.query(
      "SELECT COUNT(*) AS count FROM audit_events WHERE action = 'internal_notebook_share.revoke'",
    ).get().count).toBe(20);
    expect(getDbOperationCount()).toBeLessThanOrEqual(3);
  });
});

describe("share management batch cancellation safeguards", () => {
  test("rejects a mixed batch before deleting any share when one item belongs to another creator", async () => {
    const { db, requestAs } = createFixture();
    db.run(
      `INSERT INTO memo_shares (id, memo_id, workspace_id, token, created_by)
       VALUES
         ('ms_owned_cancel', 'memo_alice_root', 'ws_alice', 'tok_owned_cancel', 'usr_alice'),
         ('ms_foreign_cancel', 'memo_alice_private', 'ws_alice', 'tok_foreign_cancel', 'usr_carol')`,
    );

    const response = await requestAs("alice", "/api/v1/share-management/outgoing/batch-cancel", {
      method: "POST",
      body: JSON.stringify({
        items: [
          { method: "public", kind: "note", contentId: "memo_alice_root" },
          { method: "public", kind: "note", contentId: "memo_alice_private" },
        ],
      }),
    });

    expect(response.status).toBe(403);
    expect(db.query("SELECT COUNT(*) AS count FROM memo_shares").get().count).toBe(2);
  });

  test("cancels fifty public shares in a single database batch", async () => {
    const { db, requestAs, seedMemo, getDbOperationCount, resetDbOperationCount } = createFixture();
    const items = [];
    for (let index = 0; index < 50; index += 1) {
      const memoId = `memo_bulk_cancel_${index}`;
      seedMemo({
        id: memoId,
        notebookId: "nb_alice_root",
        workspaceId: "ws_alice",
        title: `Bulk cancel ${index}`,
        text: "bulk cancel",
      });
      db.run(
        `INSERT INTO memo_shares (id, memo_id, workspace_id, token, created_by)
         VALUES (?, ?, 'ws_alice', ?, 'usr_alice')`,
        [`ms_bulk_cancel_${index}`, memoId, `tok_bulk_cancel_${index}`],
      );
      items.push({ method: "public", kind: "note", contentId: memoId });
    }

    resetDbOperationCount();
    const response = await requestAs("alice", "/api/v1/share-management/outgoing/batch-cancel", {
      method: "POST",
      body: JSON.stringify({ items }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, cancelled: 50, missing: 0 });
    expect(db.query("SELECT COUNT(*) AS count FROM memo_shares").get().count).toBe(0);
    expect(getDbOperationCount()).toBeLessThanOrEqual(3);
  });

  test("rejects more than one hundred cancellation items before touching shares", async () => {
    const { db, requestAs } = createFixture();
    db.run(
      `INSERT INTO memo_shares (id, memo_id, workspace_id, token, created_by)
       VALUES ('ms_limit_cancel', 'memo_alice_root', 'ws_alice', 'tok_limit_cancel', 'usr_alice')`,
    );
    const items = Array.from({ length: 101 }, (_, index) => ({
      method: "public",
      kind: "note",
      contentId: index === 0 ? "memo_alice_root" : `memo_limit_missing_${index}`,
    }));

    const response = await requestAs("alice", "/api/v1/share-management/outgoing/batch-cancel", {
      method: "POST",
      body: JSON.stringify({ items }),
    });

    expect(response.status).toBe(400);
    expect(db.query(
      "SELECT COUNT(*) AS count FROM memo_shares WHERE id = 'ms_limit_cancel'",
    ).get().count).toBe(1);
  });
});
