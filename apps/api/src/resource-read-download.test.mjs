import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sha256 } from "./hash-utils.ts";
import { fetchEdgeEverApp } from "./index.ts";
import { COMPANION_MCP_TOOLS } from "./companion-tool-catalog.ts";
import { MAX_INLINE_IMAGE_BYTES } from "./resource-read-service.ts";
import { RESOURCE_DOWNLOAD_OPEN_LIMIT } from "./resource-download-service.ts";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter.ts";

const ORIGIN = "https://notes.example.com";
const READ_TOKEN = "edgeever_resource_read_only_token";
const FULL_TOKEN = "edgeever_resource_full_access_token";
const RESTRICTED_TOKEN = "edgeever_resource_restricted_nb_token";
const NO_RESOURCE_SCOPE_TOKEN = "edgeever_resource_no_res_scope_token";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  "base64",
);
const executionContext = { waitUntil: () => undefined, passThroughOnException: () => undefined };

const temporaryDirectories = [];
afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

const createInstance = async () => {
  const directory = await mkdtemp(`${tmpdir()}/edgeever-resource-read-download-`);
  temporaryDirectories.push(directory);
  const sqlite = new Database(join(directory, "edgeever.sqlite"), { create: true });
  sqlite.exec("PRAGMA foreign_keys = ON");
  const migrationDirectory = new URL("../../../migrations/", import.meta.url);
  for (const name of (await readdir(migrationDirectory)).filter((value) => value.endsWith(".sql")).sort()) {
    sqlite.exec(await readFile(new URL(name, migrationDirectory), "utf8"));
  }

  sqlite.query("INSERT OR IGNORE INTO workspaces (id, name, is_personal) VALUES ('ws_default', 'Personal', 1)").run();
  sqlite.query("INSERT INTO workspaces (id, name, is_personal) VALUES ('ws_other', 'Other', 1)").run();
  sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES ('nb_allowed', 'ws_default', 'Allowed')").run();
  sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES ('nb_private', 'ws_default', 'Private')").run();
  sqlite.query("INSERT INTO notebooks (id, workspace_id, name) VALUES ('nb_other', 'ws_other', 'Other')").run();

  sqlite.query(
    `INSERT INTO api_tokens (id, workspace_id, name, token_hash, scopes_json)
     VALUES ('tok_read', 'ws_default', 'Read', ?, ?)`,
  ).run(await sha256(READ_TOKEN), JSON.stringify(["read:memos", "read:resources"]));
  sqlite.query(
    `INSERT INTO api_tokens (id, workspace_id, name, token_hash, scopes_json)
     VALUES ('tok_full', 'ws_default', 'Full', ?, ?)`,
  ).run(await sha256(FULL_TOKEN), JSON.stringify(["read:memos", "write:memos", "read:resources", "write:resources"]));
  sqlite.query(
    `INSERT INTO api_tokens (id, workspace_id, name, token_hash, scopes_json, notebook_access_json, notebook_access_level)
     VALUES ('tok_restricted', 'ws_default', 'Restricted', ?, ?, ?, 'read')`,
  ).run(
    await sha256(RESTRICTED_TOKEN),
    JSON.stringify(["read:memos", "read:resources"]),
    JSON.stringify([{ notebookId: "nb_allowed", read: true, write: false }]),
  );
  sqlite.query(
    `INSERT INTO api_tokens (id, workspace_id, name, token_hash, scopes_json)
     VALUES ('tok_memos_only', 'ws_default', 'MemosOnly', ?, ?)`,
  ).run(await sha256(NO_RESOURCE_SCOPE_TOKEN), JSON.stringify(["read:memos"]));

  const storage = createSelfHostedStorageAdapter(sqlite, join(directory, "resources"));
  const environment = {
    storage,
    EDGE_EVER_AUTH_PASSWORD: "configured",
    EDGE_EVER_RUNTIME: "self-hosted-bun",
  };
  const fetchApp = (path, init) => fetchEdgeEverApp(
    new Request(path.startsWith("http") ? path : `${ORIGIN}${path}`, init),
    environment,
    executionContext,
  );

  let rpcId = 0;
  const callTool = async (name, args, token = READ_TOKEN) => {
    const response = await fetchApp("/mcp", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } }),
    });
    expect(response.status).toBe(200);
    return (await response.json()).result;
  };

  const insertMemoWithResource = async ({
    workspaceId = "ws_default",
    notebookId = "nb_allowed",
    memoId = `memo_${crypto.randomUUID().slice(0, 8)}`,
    resourceId = `res_${crypto.randomUUID().slice(0, 8)}`,
    kind = "attachment",
    mimeType = "text/plain",
    filename = "sample.txt",
    bytes = Buffer.from("hello"),
    declaredByteSize,
    isDeleted = 0,
  }) => {
    const now = "2026-06-01T00:00:00.000Z";
    sqlite.query(
      `INSERT INTO memos (id, workspace_id, notebook_id, title, excerpt, created_at, updated_at)
       VALUES (?, ?, ?, ?, '', ?, ?)`,
    ).run(memoId, workspaceId, notebookId, `Note ${memoId}`, now, now);
    sqlite.query(
      `INSERT INTO memo_contents (memo_id, content_markdown, content_json, content_text, content_hash, updated_at)
       VALUES (?, '', '{}', '', 'hash', ?)`,
    ).run(memoId, now);
    const objectKey = `workspaces/${workspaceId}/memos/${memoId}/${resourceId}`;
    await storage.resources.put(objectKey, new Uint8Array(bytes), {
      httpMetadata: { contentType: mimeType },
    });
    sqlite.query(
      `INSERT INTO resources (
        id, memo_id, bucket_name, object_key, storage_config_id, kind, mime_type,
        filename, byte_size, sha256, created_at, updated_at, is_deleted
      ) VALUES (?, ?, 'local', ?, 'builtin', ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      resourceId,
      memoId,
      objectKey,
      kind,
      mimeType,
      filename,
      declaredByteSize ?? bytes.byteLength,
      "deadbeef",
      now,
      now,
      isDeleted,
    );
    return { memoId, resourceId, objectKey };
  };

  return { sqlite, storage, fetchApp, callTool, insertMemoWithResource };
};

describe("MCP read_resource and create_resource_download_url", () => {
  test("reads raster images as MCP image content blocks without duplicating base64 in metadata", async () => {
    const instance = await createInstance();
    const { resourceId } = await instance.insertMemoWithResource({
      kind: "image",
      mimeType: "image/png",
      filename: "error-screenshot.png",
      bytes: PNG,
    });

    const result = await instance.callTool("read_resource", { resourceId });
    expect(result.isError).toBe(false);
    expect(result.structuredContent).toMatchObject({
      available: true,
      mode: "image",
      resource: { id: resourceId, filename: "error-screenshot.png", mimeType: "image/png" },
    });
    expect(result.structuredContent.image).toBeUndefined();
    expect(result.content).toHaveLength(2);
    expect(result.content[0].text).not.toContain(PNG.toString("base64"));
    expect(result.content[1]).toEqual({
      type: "image",
      data: PNG.toString("base64"),
      mimeType: "image/png",
    });
  });

  test("returns unavailable metadata for oversized images instead of buffering them", async () => {
    const instance = await createInstance();
    const { resourceId } = await instance.insertMemoWithResource({
      kind: "image",
      mimeType: "image/png",
      filename: "huge.png",
      bytes: PNG,
      declaredByteSize: MAX_INLINE_IMAGE_BYTES + 1,
    });

    const result = await instance.callTool("read_resource", { resourceId });
    expect(result.isError).toBe(false);
    expect(result.content).toHaveLength(1);
    expect(result.structuredContent).toMatchObject({
      available: false,
      mode: "unavailable",
      reason: "image_too_large",
      canDownload: true,
      maxBytes: MAX_INLINE_IMAGE_BYTES,
    });
  });

  test("reads and paginates multibyte UTF-8 text attachments cleanly on character boundaries", async () => {
    const instance = await createInstance();
    const fullText = "第一行报错：数据库连接失败🚀\n第二行：重试成功🎉";
    const { resourceId } = await instance.insertMemoWithResource({
      kind: "attachment",
      mimeType: "application/octet-stream",
      filename: "server.log",
      bytes: Buffer.from(fullText, "utf8"),
    });

    const chunks = [];
    let offset = 0;
    for (let guard = 0; guard < 30; guard += 1) {
      const page = await instance.callTool("read_resource", { resourceId, offset, maxBytes: 5 });
      expect(page.isError).toBe(false);
      expect(page.content).toHaveLength(1);
      expect(page.structuredContent.available).toBe(true);
      expect(page.structuredContent.mode).toBe("text");
      chunks.push(page.structuredContent.text);
      if (!page.structuredContent.hasMore) break;
      expect(page.structuredContent.nextOffset).toBeGreaterThan(offset);
      offset = page.structuredContent.nextOffset;
    }
    expect(chunks.join("")).toBe(fullText);

    // Tiny maxBytes (2 bytes) on a 3-byte Chinese character still makes forward progress.
    const tiny = await instance.callTool("read_resource", { resourceId, offset: 0, maxBytes: 2 });
    expect(tiny.isError).toBe(false);
    expect(tiny.structuredContent.text).toBe("第");
    expect(tiny.structuredContent.bytesRead).toBe(3);
    expect(tiny.structuredContent.nextOffset).toBe(3);
  });

  test("reads SVG as UTF-8 text and refuses binary/non-UTF-8/PDF files gracefully", async () => {
    const instance = await createInstance();
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>Architecture</text></svg>';
    const svgRes = await instance.insertMemoWithResource({
      kind: "image",
      mimeType: "image/svg+xml",
      filename: "arch.svg",
      bytes: Buffer.from(svg, "utf8"),
    });
    const svgResult = await instance.callTool("read_resource", { resourceId: svgRes.resourceId });
    expect(svgResult.structuredContent).toMatchObject({ available: true, mode: "text", text: svg });

    const binaryTextRes = await instance.insertMemoWithResource({
      kind: "attachment",
      mimeType: "text/plain",
      filename: "fake.txt",
      bytes: Buffer.from([0x41, 0x00, 0x42, 0x43]),
    });
    const binaryResult = await instance.callTool("read_resource", { resourceId: binaryTextRes.resourceId });
    expect(binaryResult.structuredContent).toMatchObject({
      available: false,
      mode: "unavailable",
      reason: "binary_content",
      canDownload: true,
    });

    const invalidUtf8Res = await instance.insertMemoWithResource({
      kind: "attachment",
      mimeType: "text/plain",
      filename: "gbk.txt",
      bytes: Buffer.from([0xff, 0xfe, 0xfd]),
    });
    const invalidUtf8Result = await instance.callTool("read_resource", { resourceId: invalidUtf8Res.resourceId });
    expect(invalidUtf8Result.structuredContent).toMatchObject({
      available: false,
      mode: "unavailable",
      reason: "non_utf8_content",
      canDownload: true,
    });

    const pdfRes = await instance.insertMemoWithResource({
      kind: "attachment",
      mimeType: "application/pdf",
      filename: "report.pdf",
      bytes: Buffer.from("%PDF-1.7\nbody"),
    });
    const pdfResult = await instance.callTool("read_resource", { resourceId: pdfRes.resourceId });
    expect(pdfResult.structuredContent).toMatchObject({
      available: false,
      mode: "unavailable",
      reason: "unsupported_media_type",
      canDownload: true,
    });

    const audioBytes = Buffer.from("ID3audio-bytes");
    const audioRes = await instance.insertMemoWithResource({
      kind: "attachment",
      mimeType: "audio/mpeg",
      filename: "meeting.mp3",
      bytes: audioBytes,
    });
    const audioResult = await instance.callTool("read_resource", { resourceId: audioRes.resourceId });
    expect(audioResult.isError).toBe(false);
    expect(audioResult.structuredContent).toMatchObject({
      available: true,
      mode: "audio",
      resource: { id: audioRes.resourceId, filename: "meeting.mp3", mimeType: "audio/mpeg" },
    });
    expect(audioResult.structuredContent.audio).toBeUndefined();
    expect(audioResult.content).toHaveLength(2);
    expect(audioResult.content[0].text).not.toContain(audioBytes.toString("base64"));
    expect(audioResult.content[1]).toEqual({
      type: "audio",
      data: audioBytes.toString("base64"),
      mimeType: "audio/mpeg",
    });

    const hugeAudioRes = await instance.insertMemoWithResource({
      kind: "attachment",
      mimeType: "audio/wav",
      filename: "huge.wav",
      bytes: audioBytes,
      declaredByteSize: MAX_INLINE_IMAGE_BYTES + 1,
    });
    const hugeAudioResult = await instance.callTool("read_resource", { resourceId: hugeAudioRes.resourceId });
    expect(hugeAudioResult.structuredContent).toMatchObject({
      available: false,
      mode: "unavailable",
      reason: "audio_too_large",
      canDownload: true,
      maxBytes: MAX_INLINE_IMAGE_BYTES,
    });
  });

  test("enforces read:resources scope, workspace isolation, deleted state, and notebook whitelist", async () => {
    const instance = await createInstance();
    const allowed = await instance.insertMemoWithResource({ notebookId: "nb_allowed", bytes: Buffer.from("allowed") });
    const hidden = await instance.insertMemoWithResource({ notebookId: "nb_private", bytes: Buffer.from("secret") });
    const otherWs = await instance.insertMemoWithResource({ workspaceId: "ws_other", notebookId: "nb_other", bytes: Buffer.from("other") });
    const deleted = await instance.insertMemoWithResource({ notebookId: "nb_allowed", bytes: Buffer.from("gone"), isDeleted: 1 });

    // Missing read:resources scope
    expect((await instance.callTool("read_resource", { resourceId: allowed.resourceId }, NO_RESOURCE_SCOPE_TOKEN)).isError).toBe(true);
    expect((await instance.callTool("create_resource_download_url", { resourceId: allowed.resourceId }, NO_RESOURCE_SCOPE_TOKEN)).isError).toBe(true);

    // Notebook whitelist: allowed passes, private fails
    expect((await instance.callTool("read_resource", { resourceId: allowed.resourceId }, RESTRICTED_TOKEN)).structuredContent.text).toBe("allowed");
    const deniedRead = await instance.callTool("read_resource", { resourceId: hidden.resourceId }, RESTRICTED_TOKEN);
    expect(deniedRead.isError).toBe(true);
    expect(deniedRead.structuredContent.error.code).toBe("notebook_access_denied");

    const deniedDownload = await instance.callTool("create_resource_download_url", { resourceId: hidden.resourceId }, RESTRICTED_TOKEN);
    expect(deniedDownload.isError).toBe(true);
    expect(deniedDownload.structuredContent.error.code).toBe("notebook_access_denied");

    // Cross-workspace and deleted resources return not_found
    expect((await instance.callTool("read_resource", { resourceId: otherWs.resourceId })).structuredContent.error.code).toBe("not_found");
    expect((await instance.callTool("read_resource", { resourceId: deleted.resourceId })).structuredContent.error.code).toBe("not_found");
    expect((await instance.callTool("create_resource_download_url", { resourceId: otherWs.resourceId })).structuredContent.error.code).toBe("not_found");
    expect((await instance.callTool("create_resource_download_url", { resourceId: deleted.resourceId })).structuredContent.error.code).toBe("not_found");
  });

  test("issues short-lived download URLs supporting Range, live revocation, scope loss, and notebook narrowing", async () => {
    const instance = await createInstance();
    const payload = Buffer.from("%PDF-1.7\n0123456789abcdef");
    const { memoId, resourceId } = await instance.insertMemoWithResource({
      notebookId: "nb_allowed",
      mimeType: "application/pdf",
      filename: "report.pdf",
      bytes: payload,
    });

    // Works with read-only restricted token and keeps the MCP token out of curl/URL.
    const issued = await instance.callTool("create_resource_download_url", { resourceId }, RESTRICTED_TOKEN);
    expect(issued.isError).toBe(false);
    const ticket = issued.structuredContent;
    const downloadToken = ticket.headers.Authorization.slice("Bearer ".length);
    expect(ticket.downloadUrl).toBe(`${ORIGIN}/api/public/resource-downloads`);
    expect(ticket.downloadUrl).not.toContain(downloadToken);
    expect(ticket.curl).toContain("-o <path-to-file>");
    expect(ticket.curl).not.toContain(RESTRICTED_TOKEN);
    expect(ticket.resource.id).toBe(resourceId);

    // Missing or invalid auth fails with 401 + WWW-Authenticate
    const unauth = await instance.fetchApp(ticket.downloadUrl);
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get("WWW-Authenticate")).toContain("invalid_token");

    // Full download returns exact bytes and no-store cache headers
    const fullRes = await instance.fetchApp(ticket.downloadUrl, { headers: ticket.headers });
    expect(fullRes.status).toBe(200);
    expect(fullRes.headers.get("Cache-Control")).toBe("no-store");
    expect(fullRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(Buffer.from(await fullRes.arrayBuffer()).equals(payload)).toBe(true);

    // Reusable within TTL and supports HTTP Range requests
    const rangeRes = await instance.fetchApp(ticket.downloadUrl, {
      headers: { ...ticket.headers, Range: "bytes=0-7" },
    });
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get("Content-Range")).toBe(`bytes 0-7/${payload.byteLength}`);
    expect(await rangeRes.text()).toBe("%PDF-1.7");

    // Moving the memo out of the whitelisted notebook immediately blocks downloads
    instance.sqlite.query("UPDATE memos SET notebook_id = 'nb_private' WHERE id = ?").run(memoId);
    const narrowedRes = await instance.fetchApp(ticket.downloadUrl, { headers: ticket.headers });
    expect(narrowedRes.status).toBe(403);
    instance.sqlite.query("UPDATE memos SET notebook_id = 'nb_allowed' WHERE id = ?").run(memoId);
    expect((await instance.fetchApp(ticket.downloadUrl, { headers: ticket.headers })).status).toBe(200);

    // Removing read:resources scope immediately invalidates the download URL
    instance.sqlite.query("UPDATE api_tokens SET scopes_json = ? WHERE id = 'tok_restricted'").run(JSON.stringify(["read:memos"]));
    expect((await instance.fetchApp(ticket.downloadUrl, { headers: ticket.headers })).status).toBe(401);
    instance.sqlite.query("UPDATE api_tokens SET scopes_json = ? WHERE id = 'tok_restricted'").run(JSON.stringify(["read:memos", "read:resources"]));

    // Revoking the creating token immediately invalidates the download URL
    instance.sqlite.query("UPDATE api_tokens SET is_revoked = 1 WHERE id = 'tok_restricted'").run();
    expect((await instance.fetchApp(ticket.downloadUrl, { headers: ticket.headers })).status).toBe(401);
    instance.sqlite.query("UPDATE api_tokens SET is_revoked = 0 WHERE id = 'tok_restricted'").run();

    // Soft-deleting the resource returns 404
    instance.sqlite.query("UPDATE resources SET is_deleted = 1 WHERE id = ?").run(resourceId);
    expect((await instance.fetchApp(ticket.downloadUrl, { headers: ticket.headers })).status).toBe(404);
    instance.sqlite.query("UPDATE resources SET is_deleted = 0 WHERE id = ?").run(resourceId);

    // Expiring the token returns 410
    instance.sqlite.query("UPDATE resource_download_tokens SET expires_at = '2000-01-01T00:00:00.000Z'").run();
    const expiredRes = await instance.fetchApp(ticket.downloadUrl, { headers: ticket.headers });
    expect(expiredRes.status).toBe(410);
  });

  test("enforces workspace open download URL cap, cleans up expired rows via index, and excludes download URL tool from Companion", async () => {
    const instance = await createInstance();
    const { resourceId } = await instance.insertMemoWithResource({ bytes: Buffer.from("data") });

    for (let index = 0; index < RESOURCE_DOWNLOAD_OPEN_LIMIT; index += 1) {
      const issued = await instance.callTool("create_resource_download_url", { resourceId });
      expect(issued.isError).toBe(false);
    }

    const capped = await instance.callTool("create_resource_download_url", { resourceId });
    expect(capped.isError).toBe(true);
    expect(capped.structuredContent.error.code).toBe("resource_download_limit");

    // Expiring existing rows allows issuing a new URL and prunes expired rows via index.
    instance.sqlite.query("UPDATE resource_download_tokens SET expires_at = '2000-01-01T00:00:00.000Z'").run();
    const afterExpiry = await instance.callTool("create_resource_download_url", { resourceId });
    expect(afterExpiry.isError).toBe(false);

    const plan = JSON.stringify(
      instance.sqlite.query(
        "EXPLAIN QUERY PLAN SELECT id FROM resource_download_tokens WHERE expires_at <= ? ORDER BY expires_at ASC LIMIT 25",
      ).all("2026-06-01T00:00:00.000Z"),
    );
    expect(plan).toContain("idx_resource_download_tokens_expires_at");

    expect(COMPANION_MCP_TOOLS.some((tool) => tool.name === "read_resource")).toBe(true);
    expect(COMPANION_MCP_TOOLS.some((tool) => tool.name === "create_resource_download_url")).toBe(false);
  });

  test("upgrades http origin to https when behind an HTTPS reverse proxy without trusting forwarded hosts", async () => {
    const instance = await createInstance();
    const { resourceId } = await instance.insertMemoWithResource({
      mimeType: "audio/webm",
      filename: "meeting.webm",
      bytes: Buffer.from("webm-bytes"),
    });

    const callAt = async (url, extraHeaders = {}) => {
      const response = await instance.fetchApp(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${READ_TOKEN}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          ...extraHeaders,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 99,
          method: "tools/call",
          params: { name: "create_resource_download_url", arguments: { resourceId } },
        }),
      });
      expect(response.status).toBe(200);
      return (await response.json()).result.structuredContent;
    };

    const viaXfp = await callAt("http://notes.example.com/mcp", { "X-Forwarded-Proto": "https, http" });
    expect(viaXfp.downloadUrl).toBe("https://notes.example.com/api/public/resource-downloads");
    expect(viaXfp.curl).toContain("'https://notes.example.com/api/public/resource-downloads'");

    const viaForwarded = await callAt("http://notes.example.com/mcp", {
      Forwarded: 'for=203.0.113.1;proto="https";host="evil.example.com"',
    });
    expect(viaForwarded.downloadUrl).toBe("https://notes.example.com/api/public/resource-downloads");

    const plainHttp = await callAt("http://notes.example.com/mcp");
    expect(plainHttp.downloadUrl).toBe("http://notes.example.com/api/public/resource-downloads");

    const neverDowngrade = await callAt("https://notes.example.com/mcp", { "X-Forwarded-Proto": "http" });
    expect(neverDowngrade.downloadUrl).toBe("https://notes.example.com/api/public/resource-downloads");
  });
});
