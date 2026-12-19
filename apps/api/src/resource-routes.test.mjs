import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { fetchEdgeEverApp } from "./index.ts";
import { registerResourceRoutes } from "./resource-routes.ts";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter.ts";

const resourceRow = {
  id: "res_1",
  memo_id: "memo_1",
  original_memo_id: null,
  bucket_name: "resources",
  object_key: "resource-key",
  storage_config_id: "builtin",
  kind: "attachment",
  mime_type: "application/pdf",
  filename: "report.pdf",
  byte_size: 256,
  sha256: "checksum",
  width: null,
  height: null,
  created_at: "2026-08-08T00:00:00.000Z",
  updated_at: "2026-08-08T00:00:00.000Z",
  memo_title: "Report",
  memo_excerpt: "Quarterly report",
  memo_is_deleted: 0,
};

const agentAuth = {
  kind: "agent",
  actorType: "agent",
  actorId: "token_1",
  username: "automation",
  displayName: null,
  scopes: ["read:resources"],
  workspaceId: "ws_1",
  role: "member",
};

const createEnvironment = () => ({
  storage: {
    db: {
      prepare: (sql) => ({
        first: async () => null,
        bind: () => ({
          all: async () => ({ results: sql.includes("ORDER BY r.created_at") ? [resourceRow] : [] }),
          first: async () => sql.includes("COUNT(*)") ? {
            total_count: 1,
            total_bytes: 256,
            image_count: 0,
            attachment_count: 1,
          } : null,
        }),
      }),
      batch: async () => [],
    },
    resources: {},
  },
});

const createApp = (auth = agentAuth, getResourceRow = async () => null, overrides = {}) => {
  const app = new Hono();
  app.onError((error, context) => context.json({ error: { message: error.message } }, 500));
  app.use("/api/v1/*", async (context, next) => {
    context.set("auth", auth);
    await next();
  });
  registerResourceRoutes(app, {
    clampNumber: (value, min, max) => Math.min(Math.max(value, min), max),
    createAttachmentResource: async () => { throw new Error("Unexpected upload"); },
    createImageResource: async () => { throw new Error("Unexpected upload"); },
    getMemoDetail: async () => null,
    getResourceRow,
    initiateResourceUpload: async () => { throw new Error("Unexpected multipart initialization"); },
    uploadResourcePart: async () => { throw new Error("Unexpected multipart part"); },
    completeResourceUpload: async () => { throw new Error("Unexpected multipart completion"); },
    abortResourceUpload: async () => { throw new Error("Unexpected multipart abort"); },
    replaceResourceContent: async () => { throw new Error("Unexpected resource replacement"); },
    ...overrides,
  });
  return app;
};

describe("resource route contracts", () => {
  test("returns mapped resources and aggregate storage usage", async () => {
    const response = await createApp().request(
      "/api/v1/resources?limit=9999",
      {},
      createEnvironment(),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      resources: [{
        id: "res_1",
        memoId: "memo_1",
        filename: "report.pdf",
        memoTitle: "Report",
      }],
      summary: {
        totalCount: 1,
        totalBytes: 256,
        imageCount: 0,
        attachmentCount: 1,
      },
    });
  });

  test("enforces write scope before parsing an upload", async () => {
    const response = await createApp().request(
      "/api/v1/memos/memo_1/resources",
      { method: "POST" },
      createEnvironment(),
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "forbidden" } });
  });

  test("lets a memo writer attach an image without the attachment-management scope", async () => {
    const form = new FormData();
    form.append("file", new File([Uint8Array.of(0xff, 0xd8, 0xff)], "cat.jpg", { type: "image/jpeg" }));
    let uploaded = null;
    const response = await createApp(
      { ...agentAuth, scopes: ["write:memos"] },
      async () => null,
      {
        getMemoDetail: async () => ({ id: "memo_1" }),
        createImageResource: async (_context, input) => {
          uploaded = input;
          return { id: "res_1" };
        },
      },
    ).request(
      "/api/v1/memos/memo_1/resources",
      { method: "POST", body: form },
      createEnvironment(),
    );

    expect(response.status).toBe(201);
    expect(uploaded.memoId).toBe("memo_1");
    expect(uploaded.filename).toBe("cat.jpg");
    expect(await response.json()).toMatchObject({ resource: { id: "res_1" } });
  });

  test("replaces resource content with an explicit optimistic-concurrency baseline", async () => {
    let replacement;
    const form = new FormData();
    form.append("file", new File(["scene"], "drawing.excalidraw", { type: "application/vnd.excalidraw+json" }));
    form.append("expectedContentHash", "checksum");
    form.append("mimeType", "application/vnd.excalidraw+json");
    form.append("filename", "drawing.excalidraw");
    const response = await createApp(
      { ...agentAuth, scopes: ["write:resources"] },
      async () => resourceRow,
      {
        replaceResourceContent: async (_context, input) => {
          replacement = input;
          return { ...resourceRow, sha256: "next-checksum", byte_size: 5 };
        },
      },
    ).request(
      "/api/v1/resources/res_1/blob",
      { method: "PUT", body: form },
      createEnvironment(),
    );

    expect(response.status).toBe(200);
    expect(replacement).toMatchObject({
      resourceId: "res_1",
      expectedContentHash: "checksum",
      filename: "drawing.excalidraw",
      mimeType: "application/vnd.excalidraw+json",
    });
    expect(new TextDecoder().decode(replacement.bytes)).toBe("scene");
    expect(await response.json()).toMatchObject({ resource: { id: "res_1", sha256: "next-checksum" } });
  });

  test("only authorized writers can discover safe writeback support", async () => {
    expect((await createApp().request("/api/v1/resources/writeback-capabilities", {}, createEnvironment())).status).toBe(403);
    const response = await createApp({ ...agentAuth, scopes: ["write:resources"] })
      .request("/api/v1/resources/writeback-capabilities", {}, createEnvironment());
    expect(response.status).toBe(200); expect(await response.json()).toEqual({ preserveFilename: true });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  test("the dedicated writeback route always preserves filenames even if the optional field is disabled", async () => {
    let replacement;
    const form = new FormData(); form.append("file", new File(["edit"], "local-copy.xlsx"));
    form.append("expectedContentHash", "checksum"); form.append("preserveFilename", "false");
    const response = await createApp({ ...agentAuth, scopes: ["write:resources"] }, async () => resourceRow, {
      replaceResourceContent: async (_context, input) => { replacement = input; return resourceRow; },
    }).request("/api/v1/resources/res_1/blob/writeback", { method: "PUT", body: form }, createEnvironment());
    expect(response.status).toBe(200); expect(replacement.preserveFilename).toBe(true);
    expect(response.headers.get("X-EdgeEver-Writeback")).toBe("preserve-filename");
  });

  test("initializes a bounded multipart upload after memo authorization", async () => {
    let input;
    const response = await createApp(
      { ...agentAuth, scopes: ["write:resources"] },
      async () => null,
      {
        getMemoDetail: async () => ({ id: "memo_1" }),
        initiateResourceUpload: async (_context, value) => {
          input = value;
          return {
            id: "upload_1",
            resourceId: "res_1",
            partSize: 8 * 1024 * 1024,
            partCount: 2,
            byteSize: 9 * 1024 * 1024,
            expiresAt: "2026-09-01T00:00:00.000Z",
          };
        },
      },
    ).request(
      "/api/v1/memos/memo_1/resource-uploads",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: "archive.zip",
          mimeType: "application/zip",
          byteSize: 9 * 1024 * 1024,
        }),
      },
      createEnvironment(),
    );

    expect(response.status).toBe(201);
    expect(input).toEqual({
      memoId: "memo_1",
      filename: "archive.zip",
      mimeType: "application/zip",
      byteSize: 9 * 1024 * 1024,
    });
    expect(await response.json()).toMatchObject({ upload: { id: "upload_1", partCount: 2 } });
  });

  test("streams an exact-sized upload part to the multipart service", async () => {
    let streamed = "";
    const response = await createApp(
      { ...agentAuth, scopes: ["write:resources"] },
      async () => null,
      {
        uploadResourcePart: async (_context, uploadId, partNumber, body, byteSize) => {
          streamed = await new Response(body).text();
          expect({ uploadId, partNumber, byteSize }).toEqual({ uploadId: "upload_1", partNumber: 2, byteSize: 4 });
          return { partNumber, byteSize };
        },
      },
    ).request(
      "/api/v1/resource-uploads/upload_1/parts/2",
      {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream", "Content-Length": "4" },
        body: "part",
      },
      createEnvironment(),
    );

    expect(response.status).toBe(200);
    expect(streamed).toBe("part");
  });

  test("returns active upload status with uploaded part numbers", async () => {
    const response = await createApp(
      { ...agentAuth, scopes: ["write:resources"] },
      async () => null,
      {
        getResourceUploadStatus: async (_context, uploadId) => ({
          id: uploadId,
          resourceId: "res_1",
          memoId: "memo_1",
          partSize: 5 * 1024 * 1024,
          partCount: 3,
          byteSize: 12 * 1024 * 1024,
          expiresAt: "2026-09-01T00:00:00.000Z",
          uploadedPartNumbers: [1, 2],
          uploadedBytes: 10 * 1024 * 1024,
        }),
      },
    ).request("/api/v1/resource-uploads/upload_1", {}, createEnvironment());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      upload: {
        id: "upload_1",
        resourceId: "res_1",
        memoId: "memo_1",
        partSize: 5 * 1024 * 1024,
        partCount: 3,
        byteSize: 12 * 1024 * 1024,
        expiresAt: "2026-09-01T00:00:00.000Z",
        uploadedPartNumbers: [1, 2],
        uploadedBytes: 10 * 1024 * 1024,
      },
    });
  });

  test("serves PDF attachments with UTF-8 filenames inline using an ASCII-safe header", async () => {
    const environment = createEnvironment();
    environment.storage.resources = {
      get: async () => ({
        body: new Blob([new Uint8Array(256)]).stream(),
        size: 256,
        writeHttpMetadata: () => {},
      }),
    };
    const response = await createApp(agentAuth, async () => ({
      ...resourceRow,
      filename: "季度报告.pdf",
      storage_config_id: null,
    })).request(
      "/api/v1/resources/res_1/blob",
      {},
      environment,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("Content-Disposition")).toBe(
      "inline; filename=\"download.pdf\"; filename*=UTF-8''%E5%AD%A3%E5%BA%A6%E6%8A%A5%E5%91%8A.pdf",
    );
    expect(response.headers.get("Accept-Ranges")).toBe("bytes");
  });

  test("serves a validated PDF byte range without reading the whole object", async () => {
    const environment = createEnvironment();
    let requestedOptions;
    environment.storage.resources = {
      get: async (_key, options) => {
        requestedOptions = options;
        return {
          body: new Blob([new TextEncoder().encode("2345")]).stream(),
          size: 256,
          range: { offset: 2, length: 4 },
          writeHttpMetadata: () => {},
        };
      },
    };
    const response = await createApp(agentAuth, async () => ({ ...resourceRow, storage_config_id: null })).request(
      "/api/v1/resources/res_1/blob",
      { headers: { Range: "bytes=2-5" } },
      environment,
    );

    expect(requestedOptions).toEqual({ range: { offset: 2, length: 4 } });
    expect(response.status).toBe(206);
    expect(response.headers.get("Content-Range")).toBe("bytes 2-5/256");
    expect(response.headers.get("Content-Length")).toBe("4");
    expect(await response.text()).toBe("2345");
  });

  test("serves filename-detected audio inline with a playable MIME type", async () => {
    const environment = createEnvironment();
    environment.storage.resources = {
      get: async () => ({
        body: new Blob([new Uint8Array(256)]).stream(),
        size: 256,
        writeHttpMetadata: () => {},
      }),
    };
    const response = await createApp(agentAuth, async () => ({
      ...resourceRow,
      filename: "访谈.flac",
      mime_type: "application/octet-stream",
      storage_config_id: null,
    })).request(
      "/api/v1/resources/res_1/blob",
      {},
      environment,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("audio/flac");
    expect(response.headers.get("Content-Disposition")).toBe(
      "inline; filename=\"download.flac\"; filename*=UTF-8''%E8%AE%BF%E8%B0%88.flac",
    );
    expect(response.headers.get("Accept-Ranges")).toBe("bytes");
  });

  test("serves filename-detected video inline with a playable MIME type", async () => {
    const environment = createEnvironment();
    environment.storage.resources = {
      get: async () => ({
        body: new Blob([new Uint8Array(256)]).stream(),
        size: 256,
        writeHttpMetadata: () => {},
      }),
    };
    const response = await createApp(agentAuth, async () => ({
      ...resourceRow,
      filename: "录屏.mp4",
      mime_type: "application/octet-stream",
      storage_config_id: null,
    })).request(
      "/api/v1/resources/res_1/blob",
      {},
      environment,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("video/mp4");
    expect(response.headers.get("Content-Disposition")).toBe(
      "inline; filename=\"download.mp4\"; filename*=UTF-8''%E5%BD%95%E5%B1%8F.mp4",
    );
    expect(response.headers.get("Accept-Ranges")).toBe("bytes");
  });

  test("rejects unsatisfiable ranges before object storage is read", async () => {
    const environment = createEnvironment();
    let reads = 0;
    environment.storage.resources = { get: async () => { reads += 1; return null; } };
    const response = await createApp(agentAuth, async () => ({ ...resourceRow, storage_config_id: null })).request(
      "/api/v1/resources/res_1/blob",
      { headers: { Range: "bytes=999-" } },
      environment,
    );

    expect(response.status).toBe(416);
    expect(response.headers.get("Content-Range")).toBe("bytes */256");
    expect(reads).toBe(0);
  });

  test("requires write:resources to delete a resource", async () => {
    const response = await createApp(agentAuth).request(
      "/api/v1/resources/res_1",
      { method: "DELETE" },
      createEnvironment(),
    );

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden");
  });
});


test("SVG image and legacy attachment responses are sandboxed without changing original bytes", async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
  for (const kind of ["image", "attachment"]) {
    const environment = createEnvironment();
    environment.storage.resources = {
      get: async () => ({ body: new Blob([svg]).stream(), writeHttpMetadata: () => {} }),
    };
    const response = await createApp(agentAuth, async () => ({
      ...resourceRow, kind, mime_type: "image/svg+xml", filename: "diagram.svg",
      byte_size: new TextEncoder().encode(svg).length, storage_config_id: null,
    })).request("/api/v1/resources/res_1/blob", {}, environment);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/svg+xml");
    expect(response.headers.get("content-security-policy")).toBe("default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; sandbox");
    expect(response.headers.get("content-disposition")).toStartWith(kind === "image" ? "inline;" : "attachment;");
    expect(await response.text()).toBe(svg);
  }
});

test("resource size metadata checks workspace authorization without touching object storage", async () => {
  let reads = 0;
  const environment = createEnvironment();
  environment.storage.resources = { get: () => { throw new Error("Object storage must not be read"); } };
  const app = createApp(agentAuth, async (_db, workspaceId, id) => {
    reads += 1;
    expect(workspaceId).toBe("ws_1");
    return id === "res_1" ? resourceRow : null;
  });
  const response = await app.request("/api/v1/resources/res_1/metadata", {}, environment);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ byteSize: 256, updatedAt: resourceRow.updated_at });
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(reads).toBe(1);
  const denied = await createApp({ ...agentAuth, scopes: [] }, () => { throw new Error("Unauthorized DB lookup"); })
    .request("/api/v1/resources/res_1/metadata", {}, environment);
  expect(denied.status).toBe(403);
  expect((await app.request("/api/v1/resources/not-owned/metadata", {}, environment)).status).toBe(404);
});

test("metadata cannot reveal a resource size from a different workspace", async () => {
  const environment = createEnvironment();
  const app = createApp({ ...agentAuth, workspaceId: "ws_other" }, async (_db, workspaceId) => workspaceId === "ws_1" ? resourceRow : null);
  expect((await app.request("/api/v1/resources/res_1/metadata", {}, environment)).status).toBe(404);
});

// --- Notebook-access boundary for the metadata endpoint --------------------
// The metadata route must enforce the same owning-notebook read guard as the
// blob route. The db mock answers the whitelist-expansion CTE and the
// owning-memo notebook lookup so a restricted token's grant can be resolved.
const notebookEnvironment = ({ memoNotebookId, grantedIds, pendingRow = null }) => ({
  storage: {
    db: {
      prepare: (sql) => ({
        first: async () => null,
        bind: () => ({
          all: async () => ({
            results: sql.includes("WITH RECURSIVE accessible") ? grantedIds.map((id) => ({ id })) : [],
            success: true,
            meta: {},
          }),
          first: async () => {
            if (sql.includes("SELECT notebook_id FROM memos")) return { notebook_id: memoNotebookId };
            if (sql.includes("FROM pending_resources")) return pendingRow;
            return null;
          },
          run: async () => ({ success: true, meta: {} }),
        }),
      }),
      batch: async () => [],
    },
    resources: {},
  },
});

const restrictedAuth = (notebookAccess, level = "read") => ({ ...agentAuth, notebookAccess, notebookAccessLevel: level });
const notebookGrant = (notebookId) => ({ notebookId, read: true, write: false });
const pendingResourceRow = {
  id: "res_pending", kind: "attachment", mime_type: "application/pdf",
  filename: "pending.pdf", byte_size: 128, object_key: "pending-key", storage_config_id: "builtin",
};

describe("resource metadata notebook access", () => {
  test("a restricted token cannot read metadata of a resource outside its whitelist", async () => {
    const environment = notebookEnvironment({ memoNotebookId: "nb_blocked", grantedIds: ["nb_allowed"] });
    const app = createApp(restrictedAuth([notebookGrant("nb_allowed")]), async () => resourceRow);
    const response = await app.request("/api/v1/resources/res_1/metadata", {}, environment);
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("notebook_access_denied");
  });

  test("a restricted token reads metadata of a resource inside its whitelist", async () => {
    const environment = notebookEnvironment({ memoNotebookId: "nb_allowed", grantedIds: ["nb_allowed"] });
    const app = createApp(restrictedAuth([notebookGrant("nb_allowed")]), async () => resourceRow);
    const response = await app.request("/api/v1/resources/res_1/metadata", {}, environment);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ byteSize: 256, updatedAt: resourceRow.updated_at });
  });

  test("a zero-grant token cannot read metadata of any bound resource", async () => {
    const environment = notebookEnvironment({ memoNotebookId: "nb_allowed", grantedIds: [] });
    const app = createApp(restrictedAuth([]), async () => resourceRow);
    expect((await app.request("/api/v1/resources/res_1/metadata", {}, environment)).status).toBe(403);
  });

  test("pending (unbound) resources stay workspace-readable, matching the blob route", async () => {
    const environment = notebookEnvironment({ memoNotebookId: "nb_blocked", grantedIds: [], pendingRow: pendingResourceRow });
    const app = createApp(restrictedAuth([]), async () => null); // not a bound resource
    const response = await app.request("/api/v1/resources/res_pending/metadata", {}, environment);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ byteSize: 128, updatedAt: null });
  });
});

describe("resource detail route", () => {
  const detailResourceRow = {
    ...resourceRow,
    public_code: "res_public_1",
    workspace_id: "ws_1",
    folder_id: "rf_root_ws_1",
    asset_category: "document",
    name_key: "report.pdf",
    revision: 1,
    is_deleted: 0,
  };

  test("returns an owned resource without reading object storage", async () => {
    const environment = createEnvironment();
    environment.storage.resources = { get: () => { throw new Error("Object storage must not be read"); } };
    const app = createApp(agentAuth, async (_database, workspaceId, resourceId) => (
      workspaceId === "ws_1" && resourceId === "res_1" ? detailResourceRow : null
    ));

    const response = await app.request("/api/v1/resources/res_1/detail", {}, environment);

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      resource: {
        id: "res_1",
        workspaceId: "ws_1",
        folderId: "rf_root_ws_1",
        filename: "report.pdf",
        url: "/api/v1/resources/res_1/blob",
      },
    });
  });

  test("requires the resource read scope before looking up the row", async () => {
    const response = await createApp(
      { ...agentAuth, scopes: [] },
      () => { throw new Error("Unauthorized database lookup"); },
    ).request("/api/v1/resources/res_1/detail", {}, createEnvironment());

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("forbidden");
  });

  test("does not reveal a resource from another workspace", async () => {
    const response = await createApp(
      { ...agentAuth, workspaceId: "ws_other" },
      async (_database, workspaceId) => workspaceId === "ws_1" ? detailResourceRow : null,
    ).request("/api/v1/resources/res_1/detail", {}, createEnvironment());

    expect(response.status).toBe(404);
    expect((await response.json()).error.code).toBe("resource_not_found");
  });

  test("enforces attachment folder access", async () => {
    const response = await createApp(
      { ...agentAuth, resourceAccess: [], resourceAccessLevel: "read" },
      async () => detailResourceRow,
    ).request("/api/v1/resources/res_1/detail", {}, createEnvironment());

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("resource_access_denied");
  });

  test("enforces the owning notebook access", async () => {
    const environment = notebookEnvironment({ memoNotebookId: "nb_blocked", grantedIds: ["nb_allowed"] });
    const response = await createApp(
      restrictedAuth([notebookGrant("nb_allowed")]),
      async () => detailResourceRow,
    ).request("/api/v1/resources/res_1/detail", {}, environment);

    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("notebook_access_denied");
  });
});

describe("self-hosted HTTP range and validator headers", () => {
  test("serves 200, 206, and HEAD over Bun.serve with Content-Length, ETag, Last-Modified, and no chunked encoding", async () => {
    const directory = await mkdtemp(join(tmpdir(), "edgeever-948-test-"));
    const database = new Database(":memory:");
    let server;
    try {
      database.exec("PRAGMA foreign_keys = ON");
      const migrations = new URL("../../../migrations/", import.meta.url);
      for (const name of (await readdir(migrations)).filter((item) => item.endsWith(".sql")).sort()) {
        database.exec(await readFile(new URL(name, migrations), "utf8"));
      }
      database.run("INSERT OR IGNORE INTO workspaces (id, name, is_personal) VALUES ('ws_default', 'Personal', 1)");
      const storage = createSelfHostedStorageAdapter(database, directory);
      const payload = new Uint8Array(16384);
      for (let i = 0; i < payload.length; i += 1) payload[i] = i & 0xff;
      await storage.resources.put("video/sample.mp4", payload);
      database.run("INSERT INTO notebooks (id, workspace_id, name, created_at, updated_at) VALUES ('nb_1', 'ws_default', 'NB', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')");
      database.run("INSERT INTO memos (id, workspace_id, notebook_id, title, created_at, updated_at) VALUES ('memo_1', 'ws_default', 'nb_1', 'Video', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')");
      database.run(
        `INSERT INTO resources (
           id, workspace_id, folder_id, memo_id, kind, asset_category, mime_type,
           filename, name_key, byte_size, object_key, created_at
         ) VALUES (
           'res_video', 'ws_default', 'rf_root_ws_default', 'memo_1', 'attachment', 'other',
           'video/mp4', 'sample.mp4', 'sample.mp4', 16384, 'video/sample.mp4',
           '2026-01-01T00:00:00Z'
         )`,
      );

      const environment = {
        storage,
        EDGE_EVER_ALLOW_UNAUTHENTICATED: "true",
        EDGE_EVER_RUNTIME: "self-hosted-bun",
      };
      const executionContext = { waitUntil() {}, passThroughOnException() {} };
      server = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch: (request) => fetchEdgeEverApp(request, environment, executionContext),
      });
      const blobUrl = `${server.url}api/v1/resources/res_video/blob`;

      const headResponse = await fetch(blobUrl, { method: "HEAD" });
      expect(headResponse.status).toBe(200);
      expect(headResponse.headers.get("content-length")).toBe("16384");
      expect(headResponse.headers.get("etag")).toMatch(/^"16384-\d+"$/);
      expect(headResponse.headers.get("last-modified")).toBeTruthy();

      const fullResponse = await fetch(blobUrl);
      expect(fullResponse.status).toBe(200);
      expect(fullResponse.headers.get("content-length")).toBe("16384");
      expect(fullResponse.headers.get("transfer-encoding")).toBeNull();
      expect(fullResponse.headers.get("etag")).toBe(headResponse.headers.get("etag"));
      expect(new Uint8Array(await fullResponse.arrayBuffer())).toEqual(payload);

      const cases = [
        { header: "bytes=0-1023", start: 0, end: 1023 },
        { header: "bytes=15000-", start: 15000, end: 16383 },
        { header: "bytes=-128", start: 16256, end: 16383 },
      ];
      for (const item of cases) {
        const expectedLength = item.end - item.start + 1;
        const rangeResponse = await fetch(blobUrl, { headers: { Range: item.header } });
        expect(rangeResponse.status).toBe(206);
        expect(rangeResponse.headers.get("content-length")).toBe(String(expectedLength));
        expect(rangeResponse.headers.get("content-range")).toBe(`bytes ${item.start}-${item.end}/16384`);
        expect(rangeResponse.headers.get("transfer-encoding")).toBeNull();
        expect(rangeResponse.headers.get("etag")).toBe(headResponse.headers.get("etag"));
        expect(rangeResponse.headers.get("last-modified")).toBe(headResponse.headers.get("last-modified"));
        const body = new Uint8Array(await rangeResponse.arrayBuffer());
        expect(body).toEqual(payload.subarray(item.start, item.end + 1));
      }
    } finally {
      server?.stop(true);
      database.close();
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("propagates R2-style httpEtag and uploaded validators when writeHttpMetadata omits them", async () => {
    const uploaded = new Date("2026-12-02T08:00:00.000Z");
    const environment = createEnvironment();
    environment.storage.resources = {
      get: async () => ({
        body: new Blob([new TextEncoder().encode("2345")]).stream(),
        blob: async () => new Blob([new TextEncoder().encode("2345")]),
        size: 256,
        range: { offset: 2, length: 4 },
        httpEtag: "\"r2-etag\"",
        uploaded,
        writeHttpMetadata: () => {},
      }),
    };
    const response = await createApp(agentAuth, async () => ({ ...resourceRow, storage_config_id: null })).request(
      "/api/v1/resources/res_1/blob",
      { headers: { Range: "bytes=2-5" } },
      environment,
    );

    expect(response.status).toBe(206);
    expect(response.headers.get("content-length")).toBe("4");
    expect(response.headers.get("etag")).toBe("\"r2-etag\"");
    expect(response.headers.get("last-modified")).toBe(uploaded.toUTCString());
    expect(await response.text()).toBe("2345");
  });

  test("ignores native R2ObjectBody.blob() method and streams actual resource bytes on 200", async () => {
    const payload = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
    const environment = createEnvironment();
    environment.storage.resources = {
      get: async () => ({
        body: new Blob([payload]).stream(),
        // Cloudflare R2ObjectBody inherits a Body-style blob() method.
        blob() {
          return Promise.resolve(new Blob([payload]));
        },
        size: payload.byteLength,
        httpEtag: "\"r2-webp-etag\"",
        writeHttpMetadata: (headers) => headers.set("Content-Type", "image/webp"),
      }),
    };
    const response = await createApp(agentAuth, async () => ({
      ...resourceRow,
      kind: "image",
      mime_type: "image/webp",
      filename: "shared.webp",
      byte_size: payload.byteLength,
      storage_config_id: null,
    })).request("/api/v1/resources/res_1/blob", {}, environment);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/webp");
    expect(response.headers.get("content-length")).toBe(String(payload.byteLength));
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(payload);
  });

  test("excludes internal whiteboard resources from resource list and cleans up unreferenced snapshots while preserving revisions", async () => {
    const directory = await mkdtemp(join(tmpdir(), "edgeever-1037-test-"));
    const database = new Database(":memory:");
    try {
      database.exec("PRAGMA foreign_keys = ON");
      const migrations = new URL("../../../migrations/", import.meta.url);
      for (const name of (await readdir(migrations)).filter((item) => item.endsWith(".sql")).sort()) {
        database.exec(await readFile(new URL(name, migrations), "utf8"));
      }
      database.run("INSERT OR IGNORE INTO workspaces (id, name, is_personal) VALUES ('ws_default', 'Personal', 1)");
      const storage = createSelfHostedStorageAdapter(database, directory);
      const environment = {
        storage,
        EDGE_EVER_ALLOW_UNAUTHENTICATED: "true",
        EDGE_EVER_RUNTIME: "self-hosted-bun",
      };
      const executionContext = { waitUntil() {}, passThroughOnException() {} };
      const { createWhiteboardDocument, serializeWhiteboardDocument, markdownToDoc, whiteboardFallbackMarkdown } =
        await import("@edgeever/shared");
      const { updateMemoRecord } = await import("./memo-service.ts");

      database.run("INSERT INTO notebooks (id, workspace_id, name, created_at, updated_at) VALUES ('nb_1', 'ws_default', 'NB', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')");

      const docV1 = { ...createWhiteboardDocument(), sceneResourceId: "res_wb_rev1", previewResourceId: "res_wb_rev1_png" };
      const docV2 = { ...createWhiteboardDocument(), sceneResourceId: "res_wb_cur", previewResourceId: "res_wb_cur_png" };
      const docV3 = { ...createWhiteboardDocument(), sceneResourceId: "res_wb_next", previewResourceId: "res_wb_next_png" };

      const wbMarkdownV1 = serializeWhiteboardDocument(docV1);
      const wbMarkdownV2 = serializeWhiteboardDocument(docV2);
      const wbMarkdownV3 = serializeWhiteboardDocument(docV3);

      database.run(
        "INSERT INTO memos (id, workspace_id, notebook_id, title, excerpt, created_at, updated_at) VALUES ('memo_wb', 'ws_default', 'nb_1', 'WB', '', '2026-01-01T00:00:00Z', '2026-01-01T00:10:00Z')",
      );
      database.run(
        "INSERT INTO memo_contents (memo_id, content_json, content_markdown, content_text, content_hash, revision, created_at, updated_at) VALUES ('memo_wb', ?, ?, '', 'hash_v2', 2, '2026-01-01T00:00:00Z', '2026-01-01T00:10:00Z')",
        [JSON.stringify(markdownToDoc(whiteboardFallbackMarkdown(docV2))), wbMarkdownV2],
      );
      // Historical revision referencing docV1
      database.run(
        "INSERT INTO memo_revisions (id, memo_id, revision, title, content_json, content_markdown, content_hash, created_by, created_at) VALUES ('rev_1', 'memo_wb', 1, 'WB', ?, ?, 'hash_v1', 'user', '2026-01-01T00:00:00Z')",
        [JSON.stringify(markdownToDoc(whiteboardFallbackMarkdown(docV1))), wbMarkdownV1],
      );

      // Regular note with a user-uploaded .excalidraw attachment (must stay visible)
      database.run(
        "INSERT INTO memos (id, workspace_id, notebook_id, title, excerpt, created_at, updated_at) VALUES ('memo_note', 'ws_default', 'nb_1', 'Note', '', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
      );
      database.run(
        "INSERT INTO memo_contents (memo_id, content_json, content_markdown, content_text, content_hash, revision, created_at, updated_at) VALUES ('memo_note', '{\"type\":\"doc\",\"content\":[]}', 'hello', 'hello', 'hash_note', 1, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')",
      );

      const putRes = async (id, memoId, filename, mimeType, kind, createdAt) => {
        const key = `workspaces/ws_default/memos/${memoId}/${id}`;
        const folderId = `rf_${id}`;
        database.run(
          "INSERT INTO resource_folders (id, workspace_id, parent_id, name, name_key) VALUES (?, 'ws_default', 'rf_root_ws_default', ?, lower(?))",
          [folderId, id, id],
        );
        await storage.resources.put(key, new TextEncoder().encode("payload"));
        database.run(
          `INSERT INTO resources (
             id, workspace_id, folder_id, memo_id, bucket_name, object_key,
             storage_config_id, kind, asset_category, mime_type, filename,
             name_key, byte_size, created_at, updated_at
           ) VALUES (?, 'ws_default', ?, ?, 'builtin', ?, 'builtin', ?, ?, ?, ?, ?, 7, ?, ?)`,
          [id, folderId, memoId, key, kind, kind === "image" ? "image" : "other", mimeType, filename, filename.toLowerCase(), createdAt, createdAt],
        );
      };

      await putRes("res_wb_rev1", "memo_wb", "whiteboard.excalidraw", "application/vnd.excalidraw+json", "attachment", "2026-01-01T00:00:00Z");
      await putRes("res_wb_rev1_png", "memo_wb", "whiteboard-preview.png", "image/png", "image", "2026-01-01T00:00:01Z");
      await putRes("res_wb_orphan_1", "memo_wb", "whiteboard.excalidraw", "application/octet-stream", "attachment", "2026-01-01T00:02:00Z");
      await putRes("res_wb_orphan_2", "memo_wb", "whiteboard.excalidraw", "application/octet-stream", "attachment", "2026-01-01T00:03:00Z");
      await putRes("res_wb_cur", "memo_wb", "whiteboard.excalidraw", "application/vnd.excalidraw+json", "attachment", "2026-01-01T00:10:00Z");
      await putRes("res_wb_cur_png", "memo_wb", "whiteboard-preview.png", "image/png", "image", "2026-01-01T00:10:00Z");
      await putRes("res_wb_next", "memo_wb", "whiteboard.excalidraw", "application/vnd.excalidraw+json", "attachment", "2026-01-01T00:11:00Z");
      await putRes("res_wb_next_png", "memo_wb", "whiteboard-preview.png", "image/png", "image", "2026-01-01T00:11:00Z");
      await putRes("res_wb_concurrent", "memo_wb", "whiteboard.excalidraw", "application/vnd.excalidraw+json", "attachment", "2026-01-01T00:12:00Z");
      await putRes("res_user_excalidraw", "memo_note", "whiteboard.excalidraw", "application/vnd.excalidraw+json", "attachment", "2026-01-01T00:05:00Z");

      // 1. GET /api/v1/resources hides internal whiteboard resources but keeps regular note attachments
      const listResponse = await fetchEdgeEverApp(new Request("http://localhost/api/v1/resources"), environment, executionContext);
      expect(listResponse.status).toBe(200);
      const listBody = await listResponse.json();
      expect(listBody.resources.map((item) => item.id)).toEqual(["res_user_excalidraw"]);
      expect(listBody.summary).toEqual({ totalCount: 1, totalBytes: 7, imageCount: 0, attachmentCount: 1, documentCount: 0, otherCount: 1 });

      // 2. Updating whiteboard within revision snapshot throttle (at 00:11:05Z < 5min after rev_1? Wait: rev_1 was 00:00:00Z so use updatedAt 00:02:00Z or update rev_1 to 00:10:00Z)
      database.run("UPDATE memo_revisions SET created_at = '2026-01-01T00:10:00Z' WHERE id = 'rev_1'");
      const updated = await updateMemoRecord(
        storage.db,
        "ws_default",
        "memo_wb",
        {
          expectedRevision: 2,
          contentMarkdown: wbMarkdownV3,
          contentJson: markdownToDoc(whiteboardFallbackMarkdown(docV3)),
          updatedAt: "2026-01-01T00:11:05Z",
        },
        { actorType: "user", actorId: "user_1" },
        "user:user_1",
      );
      expect("memo" in updated).toBe(true);
      expect(updated.releasedResources.map((item) => item.id).sort()).toEqual([
        "res_wb_cur",
        "res_wb_cur_png",
        "res_wb_orphan_1",
        "res_wb_orphan_2",
      ]);

      const remaining = database.query(
        "SELECT id, is_deleted FROM resources WHERE memo_id = 'memo_wb' ORDER BY id",
      ).all();
      expect(remaining).toEqual([
        { id: "res_wb_concurrent", is_deleted: 0 },
        { id: "res_wb_cur", is_deleted: 1 },
        { id: "res_wb_cur_png", is_deleted: 1 },
        { id: "res_wb_next", is_deleted: 0 },
        { id: "res_wb_next_png", is_deleted: 0 },
        { id: "res_wb_orphan_1", is_deleted: 1 },
        { id: "res_wb_orphan_2", is_deleted: 1 },
        { id: "res_wb_rev1", is_deleted: 0 },
        { id: "res_wb_rev1_png", is_deleted: 0 },
      ]);
    } finally {
      database.close();
      await rm(directory, { recursive: true, force: true });
    }
  });

  test("excludes embedded canvas snapshot resources from list and cleans up unreferenced snapshots", async () => {
    const directory = await mkdtemp(join(tmpdir(), "edgeever-1079-test-"));
    const database = new Database(":memory:");
    try {
      database.exec("PRAGMA foreign_keys = ON");
      const migrations = new URL("../../../migrations/", import.meta.url);
      for (const name of (await readdir(migrations)).filter((item) => item.endsWith(".sql")).sort()) {
        database.exec(await readFile(new URL(name, migrations), "utf8"));
      }
      database.run("INSERT OR IGNORE INTO workspaces (id, name, is_personal) VALUES ('ws_default', 'Personal', 1)");
      const storage = createSelfHostedStorageAdapter(database, directory);
      const environment = {
        storage,
        EDGE_EVER_ALLOW_UNAUTHENTICATED: "true",
        EDGE_EVER_RUNTIME: "self-hosted-bun",
      };
      const executionContext = { waitUntil() {}, passThroughOnException() {} };
      const { EMBEDDED_CANVAS_NODE_TYPE, EMBEDDED_CANVAS_PREVIEW_FILENAME, EMBEDDED_CANVAS_SCENE_FILENAME } =
        await import("@edgeever/shared");
      const { updateMemoRecord } = await import("./memo-service.ts");

      database.run("INSERT INTO notebooks (id, workspace_id, name, created_at, updated_at) VALUES ('nb_1', 'ws_default', 'NB', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')");

      const docWithCanvas = (resourceId, previewResourceId) => ({
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Sketch" }] },
          {
            type: EMBEDDED_CANVAS_NODE_TYPE,
            attrs: { kind: "whiteboard", resourceId, previewResourceId, title: "Block" },
          },
        ],
      });

      const docV1 = docWithCanvas("res_ec_rev1", "res_ec_rev1_png");
      const docV2 = docWithCanvas("res_ec_cur", "res_ec_cur_png");
      const docV3 = docWithCanvas("res_ec_next", "res_ec_next_png");

      database.run(
        "INSERT INTO memos (id, workspace_id, notebook_id, title, excerpt, created_at, updated_at) VALUES ('memo_ec', 'ws_default', 'nb_1', 'Rich', '', '2026-01-01T00:00:00Z', '2026-01-01T00:10:00Z')",
      );
      database.run(
        "INSERT INTO memo_contents (memo_id, content_json, content_markdown, content_text, content_hash, revision, created_at, updated_at) VALUES ('memo_ec', ?, 'Sketch', 'Sketch', 'hash_v2', 2, '2026-01-01T00:00:00Z', '2026-01-01T00:10:00Z')",
        [JSON.stringify(docV2)],
      );
      database.run(
        "INSERT INTO memo_revisions (id, memo_id, revision, title, content_json, content_markdown, content_hash, created_by, created_at) VALUES ('rev_ec_1', 'memo_ec', 1, 'Rich', ?, 'Sketch', 'hash_v1', 'user', '2026-01-01T00:10:00Z')",
        [JSON.stringify(docV1)],
      );

      const putRes = async (id, filename, mimeType, kind, createdAt) => {
        const key = `workspaces/ws_default/memos/memo_ec/${id}`;
        const folderId = `rf_${id}`;
        database.run(
          "INSERT INTO resource_folders (id, workspace_id, parent_id, name, name_key) VALUES (?, 'ws_default', 'rf_root_ws_default', ?, lower(?))",
          [folderId, id, id],
        );
        await storage.resources.put(key, new TextEncoder().encode("payload"));
        database.run(
          `INSERT INTO resources (
             id, workspace_id, folder_id, memo_id, bucket_name, object_key,
             storage_config_id, kind, asset_category, mime_type, filename,
             name_key, byte_size, created_at, updated_at
           ) VALUES (?, 'ws_default', ?, 'memo_ec', 'builtin', ?, 'builtin', ?, ?, ?, ?, ?, 7, ?, ?)`,
          [id, folderId, key, kind, kind === "image" ? "image" : "other", mimeType, filename, filename.toLowerCase(), createdAt, createdAt],
        );
      };

      await putRes("res_ec_rev1", EMBEDDED_CANVAS_SCENE_FILENAME, "application/vnd.excalidraw+json", "attachment", "2026-01-01T00:00:00Z");
      await putRes("res_ec_rev1_png", EMBEDDED_CANVAS_PREVIEW_FILENAME, "image/png", "image", "2026-01-01T00:00:01Z");
      await putRes("res_ec_orphan", EMBEDDED_CANVAS_SCENE_FILENAME, "application/vnd.excalidraw+json", "attachment", "2026-01-01T00:05:00Z");
      await putRes("res_ec_cur", EMBEDDED_CANVAS_SCENE_FILENAME, "application/vnd.excalidraw+json", "attachment", "2026-01-01T00:10:00Z");
      await putRes("res_ec_cur_png", EMBEDDED_CANVAS_PREVIEW_FILENAME, "image/png", "image", "2026-01-01T00:10:00Z");
      await putRes("res_ec_next", EMBEDDED_CANVAS_SCENE_FILENAME, "application/vnd.excalidraw+json", "attachment", "2026-01-01T00:11:00Z");
      await putRes("res_ec_next_png", EMBEDDED_CANVAS_PREVIEW_FILENAME, "image/png", "image", "2026-01-01T00:11:00Z");
      await putRes("res_ec_user_img", "photo.png", "image/png", "image", "2026-01-01T00:06:00Z");

      const listResponse = await fetchEdgeEverApp(new Request("http://localhost/api/v1/resources"), environment, executionContext);
      expect(listResponse.status).toBe(200);
      const listBody = await listResponse.json();
      expect(listBody.resources.map((item) => item.id)).toEqual(["res_ec_user_img"]);

      const updated = await updateMemoRecord(
        storage.db,
        "ws_default",
        "memo_ec",
        {
          expectedRevision: 2,
          contentMarkdown: "Sketch",
          contentJson: docV3,
          updatedAt: "2026-01-01T00:11:05Z",
        },
        { actorType: "user", actorId: "user_1" },
        "user:user_1",
      );
      expect("memo" in updated).toBe(true);
      expect(updated.releasedResources.map((item) => item.id).sort()).toEqual([
        "res_ec_cur",
        "res_ec_cur_png",
        "res_ec_orphan",
      ]);

      const remaining = database.query(
        "SELECT id, is_deleted FROM resources WHERE memo_id = 'memo_ec' ORDER BY id",
      ).all();
      expect(remaining).toEqual([
        { id: "res_ec_cur", is_deleted: 1 },
        { id: "res_ec_cur_png", is_deleted: 1 },
        { id: "res_ec_next", is_deleted: 0 },
        { id: "res_ec_next_png", is_deleted: 0 },
        { id: "res_ec_orphan", is_deleted: 1 },
        { id: "res_ec_rev1", is_deleted: 0 },
        { id: "res_ec_rev1_png", is_deleted: 0 },
        { id: "res_ec_user_img", is_deleted: 0 },
      ]);
    } finally {
      database.close();
      await rm(directory, { recursive: true, force: true });
    }
  });
});

describe("resource upload recovery routes", () => {
  const recoveryResourceRow = {
    ...resourceRow,
    workspace_id: "ws_1",
    folder_id: "rf_root_ws_1",
    asset_category: "document",
    revision: 1,
    is_deleted: 0,
    filename: "report (2).pdf",
    metadata_json: JSON.stringify({
      requestedFilename: "report.pdf",
      originalFilename: "report (2).pdf",
    }),
  };

  test("returns owned committed upload metadata for recovery", async () => {
    const environment = createEnvironment();
    const app = createApp(
      agentAuth,
      async (_database, workspaceId, resourceId) => (
        workspaceId === "ws_1" && resourceId === "res_1" ? recoveryResourceRow : null
      ),
    );
    const response = await app.request("/api/v1/resources/res_1/upload-recovery", {}, environment);

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      resource: {
        id: "res_1",
        workspaceId: "ws_1",
        folderId: "rf_root_ws_1",
        memoId: "memo_1",
        filename: "report (2).pdf",
        url: "/api/v1/resources/res_1/blob",
      },
      originalFilename: "report.pdf",
    });
  });

  test("allows upload-capable tokens to recover their committed uploads", async () => {
    const environment = createEnvironment();
    for (const scopes of [["write:resources"], ["write:memos"]]) {
      const response = await createApp(
        { ...agentAuth, scopes },
        async () => recoveryResourceRow,
      ).request("/api/v1/resources/res_1/upload-recovery", {}, environment);
      expect(response.status).toBe(200);
    }

    const denied = await createApp(
      { ...agentAuth, scopes: [] },
      async () => { throw new Error("Unauthorized database lookup"); },
    ).request("/api/v1/resources/res_1/upload-recovery", {}, environment);
    expect(denied.status).toBe(403);
  });

  test("does not recover a resource from another workspace", async () => {
    const environment = createEnvironment();
    const app = createApp(
      { ...agentAuth, workspaceId: "ws_other" },
      async (_database, workspaceId) => workspaceId === "ws_1" ? recoveryResourceRow : null,
    );
    const response = await app.request("/api/v1/resources/res_1/upload-recovery", {}, environment);
    expect(response.status).toBe(404);
  });

  test("enforces folder access when recovering an upload", async () => {
    const environment = createEnvironment();
    const app = createApp(
      { ...agentAuth, resourceAccess: [], resourceAccessLevel: "read" },
      async () => recoveryResourceRow,
    );
    const response = await app.request("/api/v1/resources/res_1/upload-recovery", {}, environment);
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("resource_access_denied");
  });

  test("enforces notebook access when recovering a memo attachment", async () => {
    const environment = notebookEnvironment({ memoNotebookId: "nb_blocked", grantedIds: ["nb_allowed"] });
    const app = createApp(
      restrictedAuth([notebookGrant("nb_allowed")]),
      async () => recoveryResourceRow,
    );
    const response = await app.request("/api/v1/resources/res_1/upload-recovery", {}, environment);
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("notebook_access_denied");
  });

  test("forwards client resource ids through direct and multipart memo uploads", async () => {
    let directInput = null;
    const form = new FormData();
    form.append("file", new File(["hello"], "hello.txt", { type: "text/plain" }));
    form.append("resourceId", "res_client_direct");
    const directResponse = await createApp(
      { ...agentAuth, scopes: ["write:memos"] },
      async () => null,
      {
        getMemoDetail: async () => ({ id: "memo_1" }),
        createAttachmentResource: async (_context, input) => {
          directInput = input;
          return { id: input.resourceId };
        },
      },
    ).request(
      "/api/v1/memos/memo_1/resources",
      { method: "POST", body: form },
      createEnvironment(),
    );
    expect(directResponse.status).toBe(201);
    expect(directInput).toMatchObject({ memoId: "memo_1", resourceId: "res_client_direct" });

    let multipartInput = null;
    const multipartResponse = await createApp(
      { ...agentAuth, scopes: ["write:resources"] },
      async () => null,
      {
        getMemoDetail: async () => ({ id: "memo_1" }),
        initiateResourceUpload: async (_context, input) => {
          multipartInput = input;
          return {
            id: "upload_1",
            resourceId: input.resourceId,
            partSize: 5 * 1024 * 1024,
            partCount: 2,
            byteSize: input.byteSize,
            expiresAt: "2026-09-01T00:00:00.000Z",
          };
        },
      },
    ).request(
      "/api/v1/memos/memo_1/resource-uploads",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: "archive.zip",
          mimeType: "application/zip",
          byteSize: 6 * 1024 * 1024,
          resourceId: "res_client_multipart",
        }),
      },
      createEnvironment(),
    );
    expect(multipartResponse.status).toBe(201);
    expect(multipartInput).toMatchObject({ memoId: "memo_1", resourceId: "res_client_multipart" });
  });
});
