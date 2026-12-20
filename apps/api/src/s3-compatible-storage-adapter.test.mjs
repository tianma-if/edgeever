import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { S3Client } from "@aws-sdk/client-s3";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchEdgeEverApp } from "./index.ts";
import { createS3CompatibleStorageAdapter } from "./s3-compatible-storage-adapter.ts";

const temporaryDirectories = [];
const activeServers = [];

afterEach(async () => {
  while (activeServers.length > 0) {
    activeServers.pop()?.stop(true);
  }
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

const startMockS3Server = () => {
  const objects = new Map();
  const uploads = new Map();
  let uploadSequence = 0;

  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      const parts = url.pathname.replace(/^\/+/, "").split("/");
      const key = parts.slice(1).join("/");

      if (request.method === "POST" && url.searchParams.has("uploads")) {
        const uploadId = `upload-${++uploadSequence}`;
        uploads.set(uploadId, new Map());
        return new Response(
          `<?xml version="1.0" encoding="UTF-8"?><InitiateMultipartUploadResult><UploadId>${uploadId}</UploadId></InitiateMultipartUploadResult>`,
          { status: 200, headers: { "Content-Type": "application/xml" } },
        );
      }

      if (request.method === "PUT" && url.searchParams.has("uploadId") && url.searchParams.has("partNumber")) {
        const uploadId = url.searchParams.get("uploadId");
        const partNumber = Number(url.searchParams.get("partNumber"));
        const bytes = new Uint8Array(await request.arrayBuffer());
        const etag = `"part-${partNumber}-${bytes.byteLength}"`;
        uploads.get(uploadId)?.set(partNumber, bytes);
        return new Response(null, { status: 200, headers: { ETag: etag } });
      }

      if (request.method === "POST" && url.searchParams.has("uploadId")) {
        const uploadId = url.searchParams.get("uploadId");
        const partMap = uploads.get(uploadId);
        if (!partMap) return new Response(null, { status: 404 });
        const ordered = [...partMap.entries()].sort((left, right) => left[0] - right[0]).map(([, bytes]) => bytes);
        const total = ordered.reduce((sum, item) => sum + item.byteLength, 0);
        const merged = new Uint8Array(total);
        let offset = 0;
        for (const chunk of ordered) {
          merged.set(chunk, offset);
          offset += chunk.byteLength;
        }
        objects.set(key, {
          bytes: merged,
          contentType: "application/octet-stream",
        });
        uploads.delete(uploadId);
        return new Response(
          '<?xml version="1.0" encoding="UTF-8"?><CompleteMultipartUploadResult><ETag>"complete-1"</ETag></CompleteMultipartUploadResult>',
          { status: 200, headers: { "Content-Type": "application/xml" } },
        );
      }

      if (request.method === "DELETE" && url.searchParams.has("uploadId")) {
        uploads.delete(url.searchParams.get("uploadId"));
        return new Response(null, { status: 204 });
      }

      if (request.method === "PUT") {
        const bytes = new Uint8Array(await request.arrayBuffer());
        objects.set(key, {
          bytes,
          contentType: request.headers.get("content-type") ?? "application/octet-stream",
        });
        return new Response(null, { status: 200, headers: { ETag: '"put-1"' } });
      }

      if (request.method === "GET") {
        const entry = objects.get(key);
        if (!entry) return new Response(null, { status: 404 });
        const rangeHeader = request.headers.get("range");
        if (rangeHeader) {
          const match = /^bytes=(\d+)-(\d+)$/.exec(rangeHeader);
          if (match) {
            const start = Number(match[1]);
            const end = Number(match[2]);
            const slice = entry.bytes.slice(start, end + 1);
            return new Response(slice, {
              status: 206,
              headers: {
                "Content-Type": entry.contentType,
                "Content-Length": String(slice.byteLength),
                "Content-Range": `bytes ${start}-${end}/${entry.bytes.byteLength}`,
              },
            });
          }
        }
        return new Response(entry.bytes, {
          status: 200,
          headers: {
            "Content-Type": entry.contentType,
            "Content-Length": String(entry.bytes.byteLength),
          },
        });
      }

      return new Response(null, { status: 405 });
    },
  });
  activeServers.push(server);
  return { server, objects };
};

const createAdapterForMock = (database, port) => {
  const client = new S3Client({
    region: "us-east-1",
    endpoint: `http://127.0.0.1:${port}`,
    forcePathStyle: true,
    credentials: { accessKeyId: "test-access", secretAccessKey: "test-secret" },
  });
  return createS3CompatibleStorageAdapter(database, {
    bucket: "edgeever-test",
    region: "us-east-1",
    endpoint: `http://127.0.0.1:${port}`,
    forcePathStyle: true,
    accessKeyId: "test-access",
    secretAccessKey: "test-secret",
  }, client);
};

describe("S3-compatible storage adapter under Bun", () => {
  test("uploadPart and put accept web ReadableStream, Blob, ArrayBuffer, and typed arrays", async () => {
    const directory = await mkdtemp(`${tmpdir()}/edgeever-s3-adapter-`);
    temporaryDirectories.push(directory);
    const database = new Database(join(directory, "edgeever.sqlite"), { create: true });
    const { server, objects } = startMockS3Server();
    const storage = createAdapterForMock(database, server.port);

    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]));
        controller.enqueue(new Uint8Array([3, 4]));
        controller.close();
      },
    });
    const multipart = await storage.resources.createMultipartUpload("multipart/file.bin");
    const part1 = await multipart.uploadPart(1, stream);
    const part2 = await multipart.uploadPart(2, new Blob([new Uint8Array([5, 6])]));
    const part3 = await multipart.uploadPart(3, new Uint8Array([7, 8]).buffer);
    await multipart.complete([part1, part2, part3]);

    expect([...(objects.get("multipart/file.bin")?.bytes ?? [])]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

    const putStream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([9, 10, 11]));
        controller.close();
      },
    });
    await storage.resources.put("single/stream.bin", putStream, {
      httpMetadata: { contentType: "application/octet-stream" },
    });
    expect([...(objects.get("single/stream.bin")?.bytes ?? [])]).toEqual([9, 10, 11]);
  });

  test("completes resumable multipart upload end-to-end through resource routes", async () => {
    const directory = await mkdtemp(`${tmpdir()}/edgeever-s3-route-`);
    temporaryDirectories.push(directory);
    const database = new Database(join(directory, "edgeever.sqlite"), { create: true });
    database.exec("PRAGMA foreign_keys = ON");
    const migrationDirectory = new URL("../../../migrations/", import.meta.url);
    for (const name of (await readdir(migrationDirectory)).filter((value) => value.endsWith(".sql")).sort()) {
      database.exec(await readFile(new URL(name, migrationDirectory), "utf8"));
    }
    database.query("INSERT OR IGNORE INTO workspaces (id, name, is_personal) VALUES ('ws_default', 'Personal', 1)").run();

    const { server } = startMockS3Server();
    const environment = {
      storage: createAdapterForMock(database, server.port),
      EDGE_EVER_ALLOW_UNAUTHENTICATED: "true",
      EDGE_EVER_RUNTIME: "self-hosted-bun",
    };

    const reqJson = async (path, init = {}) => {
      const response = await fetchEdgeEverApp(
        new Request(`http://edgeever.test${path}`, init),
        environment,
        { waitUntil: () => undefined, passThroughOnException: () => undefined },
      );
      const payload = await response.json();
      if (!response.ok) throw new Error(`${response.status}: ${JSON.stringify(payload)}`);
      return payload;
    };

    const { notebook } = await reqJson("/api/v1/notebooks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "S3 Uploads" }),
    });
    const { memo } = await reqJson("/api/v1/memos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notebookId: notebook.id, title: "S3 Multipart", contentMarkdown: "" }),
    });

    const totalBytes = 6 * 1024 * 1024;
    const payload = new Uint8Array(totalBytes);
    for (let i = 0; i < totalBytes; i += 4096) payload[i] = i % 251;

    const { upload } = await reqJson(`/api/v1/memos/${memo.id}/resource-uploads`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filename: "archive.bin",
        mimeType: "application/octet-stream",
        byteSize: totalBytes,
      }),
    });
    expect(upload.partCount).toBe(2);

    const part1 = payload.slice(0, upload.partSize);
    const part2 = payload.slice(upload.partSize);
    await reqJson(`/api/v1/resource-uploads/${upload.id}/parts/1`, {
      method: "PUT",
      headers: { "Content-Length": String(part1.byteLength) },
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(part1);
          controller.close();
        },
      }),
    });
    await reqJson(`/api/v1/resource-uploads/${upload.id}/parts/2`, {
      method: "PUT",
      headers: { "Content-Length": String(part2.byteLength) },
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(part2);
          controller.close();
        },
      }),
    });

    const completed = await reqJson(`/api/v1/resource-uploads/${upload.id}/complete`, {
      method: "POST",
    });
    expect(completed.resource.byteSize).toBe(totalBytes);

    const download = await fetchEdgeEverApp(
      new Request(`http://edgeever.test/api/v1/resources/${completed.resource.id}/blob`, {
        headers: { Range: "bytes=0-15" },
      }),
      environment,
      { waitUntil: () => undefined, passThroughOnException: () => undefined },
    );
    expect(download.status).toBe(206);
    expect(new Uint8Array(await download.arrayBuffer())).toEqual(payload.slice(0, 16));
  });
});
