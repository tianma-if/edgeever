import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchEdgeEverApp } from "./index.ts";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter.ts";
import { createEdgeEverClient } from "../../../packages/client/src/index.ts";

const temporaryDirectories = [];
const openDatabases = [];
afterEach(async () => {
  for (const database of openDatabases.splice(0)) {
    try {
      database.close();
    } catch {
      // The test may already have closed its connection.
    }
  }
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

const createIntegrationFetch = (environment) => (input, init) => {
  const headers = new Headers(init?.headers);
  const body = init?.body;
  if (!headers.has("Content-Length")) {
    if (body instanceof Blob) headers.set("Content-Length", String(body.size));
    else if (body instanceof Uint8Array) headers.set("Content-Length", String(body.byteLength));
  }
  return fetchEdgeEverApp(
    new Request(input, { ...init, headers }),
    environment,
    { waitUntil: () => undefined, passThroughOnException: () => undefined },
  );
};

const requestJson = async (environment, path, init = {}) => {
  const response = await fetchEdgeEverApp(
    new Request(`http://edgeever.test${path}`, init),
    environment,
    { waitUntil: () => undefined, passThroughOnException: () => undefined },
  );
  const body = await response.json();
  if (!response.ok) throw new Error(`${response.status}: ${JSON.stringify(body)}`);
  return body;
};
const createIntegrationEnvironment = async () => {
  const directory = await mkdtemp(`${tmpdir()}/edgeever-upload-integration-`);
  temporaryDirectories.push(directory);
  const database = new Database(join(directory, "edgeever.sqlite"), { create: true });
  openDatabases.push(database);
  database.exec("PRAGMA foreign_keys = ON");
  const migrationDirectory = new URL("../../../migrations/", import.meta.url);
  for (const name of (await readdir(migrationDirectory)).filter((value) => value.endsWith(".sql")).sort()) {
    database.exec(await readFile(new URL(name, migrationDirectory), "utf8"));
  }
  database.query(
    "INSERT OR IGNORE INTO workspaces (id, name, is_personal) VALUES ('ws_default', 'Personal', 1)",
  ).run();

  const resourcesDirectory = join(directory, "resources");
  const environment = {
    storage: createSelfHostedStorageAdapter(database, resourcesDirectory),
    EDGE_EVER_ALLOW_UNAUTHENTICATED: "true",
    EDGE_EVER_RUNTIME: "self-hosted-bun",
  };

  return { database, resourcesDirectory, environment };
};

describe("resource upload integration", () => {
  test("uploads small images directly and assembles large resources through the filesystem adapter", async () => {
    const { database, resourcesDirectory, environment } = await createIntegrationEnvironment();
    const notebook = await requestJson(environment, "/api/v1/notebooks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Uploads" }),
    });
    const memo = await requestJson(environment, "/api/v1/memos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ notebookId: notebook.notebook.id, title: "Multipart", contentMarkdown: "" }),
    });

    const uploadPaths = [];
    const client = createEdgeEverClient({
      baseUrl: "http://edgeever.test",
      fetch: (input, init) => {
        uploadPaths.push(new URL(input).pathname);
        return fetchEdgeEverApp(new Request(input, init), environment,
          { waitUntil: () => undefined, passThroughOnException: () => undefined });
      },
    });
    const smallImage = new File([
      Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64"),
    ], "small.png", { type: "image/png" });
    const images = await Promise.all([0, 1].map(() => client.uploadMemoResource(memo.memo.id, smallImage)));
    expect(uploadPaths).toEqual(Array(2).fill(`/api/v1/memos/${memo.memo.id}/resources`));
    expect(images.map(({ resource }) => resource.filename).sort()).toEqual(["small (2).png", "small.png"]);
    for (const { resource } of images) {
      expect(resource).toMatchObject({ kind: "image", mimeType: "image/png", byteSize: smallImage.size });
      const imageRow = database.query("SELECT object_key FROM resources WHERE id = ?").get(resource.id);
      expect(await readFile(join(resourcesDirectory, imageRow.object_key)))
        .toEqual(Buffer.from(await smallImage.arrayBuffer()));
    }

    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><rect width="100" height="60" fill="#07130b"/></svg>';
    // Include file pickers that provide no type or a generic binary type.
    const svgTypes = ["image/svg+xml", "", "application/octet-stream"];
    const svgFilenames = ["diagram.SVG", "diagram (2).SVG", "diagram (3).SVG"];
    for (const [index, type] of svgTypes.entries()) {
      const { resource } = await client.uploadMemoResource(memo.memo.id, new File([svg], "diagram.SVG", { type }));
      expect(resource).toMatchObject({ kind: "image", mimeType: "image/svg+xml", filename: svgFilenames[index] });
      const response = await fetchEdgeEverApp(new Request(`http://edgeever.test${resource.url}`), environment,
        { waitUntil: () => undefined, passThroughOnException: () => undefined });
      expect(response.headers.get("content-disposition")).toStartWith("inline;");
      expect(response.headers.get("content-security-policy")).toContain("sandbox");
      expect(await response.text()).toBe(svg);
    }
    const svgUpload = await requestJson(environment, `/api/v1/memos/${memo.memo.id}/resource-uploads`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: "diagram.svg", mimeType: "application/octet-stream", byteSize: svg.length }),
    });
    await requestJson(environment, `/api/v1/resource-uploads/${svgUpload.upload.id}/parts/1`, {
      method: "PUT", headers: { "Content-Type": "application/octet-stream", "Content-Length": String(svg.length) }, body: svg,
    });
    const multipartSvg = await requestJson(environment, `/api/v1/resource-uploads/${svgUpload.upload.id}/complete`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
    });
    expect(multipartSvg.resource).toMatchObject({ kind: "image", mimeType: "image/svg+xml", filename: "diagram (4).svg" });
    const svgRow = database.query("SELECT object_key FROM resources WHERE id = ?").get(multipartSvg.resource.id);
    expect(await readFile(join(resourcesDirectory, svgRow.object_key), "utf8")).toBe(svg);

    const file = new Uint8Array(8 * 1024 * 1024 + 3);
    file.fill(7);
    file.set([1, 2, 3], file.byteLength - 3);
    const started = await requestJson(environment, `/api/v1/memos/${memo.memo.id}/resource-uploads`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: "archive.bin", mimeType: "application/octet-stream", byteSize: file.byteLength }),
    });
    expect(started.upload.partSize).toBe(5 * 1024 * 1024);
    expect(started.upload.partCount).toBe(2);

    for (let partNumber = 1; partNumber <= started.upload.partCount; partNumber += 1) {
      const start = (partNumber - 1) * started.upload.partSize;
      const chunk = file.slice(start, Math.min(start + started.upload.partSize, file.byteLength));
      await requestJson(environment, `/api/v1/resource-uploads/${started.upload.id}/parts/${partNumber}`, {
        method: "PUT",
        headers: { "Content-Type": "application/octet-stream", "Content-Length": String(chunk.byteLength) },
        body: chunk,
      });
      if (partNumber === 1) {
        const status = await requestJson(environment, `/api/v1/resource-uploads/${started.upload.id}`, { method: "GET" });
        expect(status.upload).toMatchObject({
          id: started.upload.id,
          memoId: memo.memo.id,
          partSize: 5 * 1024 * 1024,
          partCount: 2,
          byteSize: file.byteLength,
          uploadedPartNumbers: [1],
          uploadedBytes: started.upload.partSize,
        });
      }
    }
    const completed = await requestJson(environment, `/api/v1/resource-uploads/${started.upload.id}/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });

    expect(completed.resource).toMatchObject({
      memoId: memo.memo.id,
      filename: "archive.bin",
      byteSize: file.byteLength,
      sha256: null,
    });
    const row = database.query("SELECT object_key FROM resources WHERE id = ?").get(completed.resource.id);
    expect(await readFile(join(resourcesDirectory, row.object_key))).toEqual(file);
    expect(database.query("SELECT COUNT(*) AS count FROM resource_uploads").get().count).toBe(0);

    const restoredBytes = new Uint8Array([9, 8, 7, 6, 5]);
    const restoredMetadata = {
      id: "res_restored",
      memoId: memo.memo.id,
      originalMemoId: null,
      kind: "attachment",
      mimeType: "application/octet-stream",
      filename: "restored.bin",
      byteSize: restoredBytes.byteLength,
      sha256: "backup-checksum",
      width: null,
      height: null,
      createdAt: "2026-08-31T00:00:00.000Z",
      updatedAt: "2026-08-31T00:00:00.000Z",
      archivePath: "resources/res_restored/restored.bin",
    };
    const restoreStarted = await requestJson(
      environment,
      "/api/v1/restores/json/resources/res_restored/uploads",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(restoredMetadata),
      },
    );
    expect(restoreStarted.upload.resourceId).toBe("res_restored");
    await requestJson(environment, `/api/v1/resource-uploads/${restoreStarted.upload.id}/parts/1`, {
      method: "PUT",
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(restoredBytes.byteLength),
      },
      body: restoredBytes,
    });
    const restored = await requestJson(environment, `/api/v1/resource-uploads/${restoreStarted.upload.id}/complete`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    expect(restored.resource).toMatchObject({
      id: "res_restored",
      memoId: memo.memo.id,
      filename: "restored.bin",
      byteSize: restoredBytes.byteLength,
      sha256: "backup-checksum",
    });
    const restoredRow = database.query("SELECT object_key FROM resources WHERE id = ?").get("res_restored");
    expect(await readFile(join(resourcesDirectory, restoredRow.object_key))).toEqual(restoredBytes);
    database.close();
  }, 30_000);

  test("keeps direct folder uploads idempotent and rejects conflicting resource ids", async () => {
    const { database, resourcesDirectory, environment } = await createIntegrationEnvironment();
    const client = createEdgeEverClient({
      baseUrl: "http://edgeever.test",
      fetch: createIntegrationFetch(environment),
    });
    const folderId = "rf_root_ws_default";
    const resourceId = "res_upload_direct_retry";
    const file = new File(["hello"], "report.txt", { type: "text/plain" });

    const first = await client.uploadFolderResource(folderId, file, { resourceId });
    const retried = await client.uploadFolderResource(folderId, file, { resourceId });
    expect(first.resource.id).toBe(resourceId);
    expect(retried.resource).toEqual(first.resource);
    expect(database.query("SELECT COUNT(*) AS count FROM resources WHERE id = ?").get(resourceId).count).toBe(1);
    const stored = database.query("SELECT object_key, metadata_json FROM resources WHERE id = ?").get(resourceId);
    expect(JSON.parse(stored.metadata_json).requestedFilename).toBe("report.txt");
    expect(await readFile(join(resourcesDirectory, stored.object_key), "utf8")).toBe("hello");

    await expect(client.uploadFolderResource(
      folderId,
      new File(["world"], "report.txt", { type: "text/plain" }),
      { resourceId },
    )).rejects.toMatchObject({ status: 409, code: "resource_id_conflict" });

    const renamedId = "res_upload_direct_renamed";
    const renamed = await client.uploadFolderResource(folderId, file, { resourceId: renamedId });
    expect(renamed.resource.filename).toBe("report (2).txt");
    const recoveryResponse = await fetchEdgeEverApp(
      new Request(`http://edgeever.test/api/v1/resources/${renamedId}/upload-recovery`),
      environment,
      { waitUntil: () => undefined, passThroughOnException: () => undefined },
    );
    expect(recoveryResponse.status).toBe(200);
    expect(recoveryResponse.headers.get("Cache-Control")).toBe("no-store");
    expect(await recoveryResponse.json()).toMatchObject({
      resource: { id: renamedId, filename: "report (2).txt", folderId },
      originalFilename: "report.txt",
    });

    const raceId = "res_upload_direct_race";
    const bytesA = new Uint8Array([1, 2, 3, 4]);
    const bytesB = new Uint8Array([5, 6, 7, 8]);
    const outcomes = await Promise.allSettled([
      client.uploadFolderResource(folderId, new File([bytesA], "race.bin"), { resourceId: raceId }),
      client.uploadFolderResource(folderId, new File([bytesB], "race.bin"), { resourceId: raceId }),
    ]);
    const fulfilled = outcomes.filter((outcome) => outcome.status === "fulfilled");
    const rejected = outcomes.filter((outcome) => outcome.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toMatchObject({ status: 409, code: "resource_id_conflict" });
    const winner = fulfilled[0].value.resource;
    const expectedBytes = winner.sha256 === createHash("sha256").update(bytesA).digest("hex") ? bytesA : bytesB;
    const raceRow = database.query("SELECT object_key, sha256 FROM resources WHERE id = ?").get(raceId);
    expect(raceRow.sha256).toBe(createHash("sha256").update(expectedBytes).digest("hex"));
    expect(await readFile(join(resourcesDirectory, raceRow.object_key))).toEqual(Buffer.from(expectedBytes));
    database.close();
  }, 30_000);

  test("reuses multipart sessions and recovers completed folder uploads", async () => {
    const { database, resourcesDirectory, environment } = await createIntegrationEnvironment();
    const client = createEdgeEverClient({
      baseUrl: "http://edgeever.test",
      fetch: createIntegrationFetch(environment),
    });
    const folderId = "rf_root_ws_default";
    const resourceId = "res_upload_multipart_retry";
    const bytes = new Uint8Array(5 * 1024 * 1024 + 2);
    bytes.fill(9);
    bytes.set([1, 2], bytes.byteLength - 2);
    const file = new File([bytes], "archive.bin", { type: "application/octet-stream" });
    const payload = {
      filename: file.name,
      mimeType: file.type,
      byteSize: file.size,
      resourceId,
    };
    const init = (body) => requestJson(environment, `/api/v1/assets/folders/${folderId}/uploads`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

    const firstUpload = await init(payload);
    const secondUpload = await init(payload);
    expect(secondUpload.upload.id).toBe(firstUpload.upload.id);
    expect(database.query("SELECT COUNT(*) AS count FROM resource_uploads WHERE resource_id = ?").get(resourceId).count).toBe(1);

    const conflictResponse = await fetchEdgeEverApp(
      new Request(`http://edgeever.test/api/v1/assets/folders/${folderId}/uploads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, filename: "other.bin" }),
      }),
      environment,
      { waitUntil: () => undefined, passThroughOnException: () => undefined },
    );
    expect(conflictResponse.status).toBe(409);
    expect((await conflictResponse.json()).error.code).toBe("resource_id_conflict");

    const completed = await client.uploadFolderResource(folderId, file, {
      resourceId,
      uploadId: firstUpload.upload.id,
    });
    expect(completed.resource).toMatchObject({
      id: resourceId,
      filename: "archive.bin",
      byteSize: file.size,
    });
    expect(database.query("SELECT COUNT(*) AS count FROM resource_uploads WHERE resource_id = ?").get(resourceId).count).toBe(0);
    const stored = database.query("SELECT object_key FROM resources WHERE id = ?").get(resourceId);
    expect(await readFile(join(resourcesDirectory, stored.object_key))).toEqual(Buffer.from(bytes));

    const duplicateInit = await fetchEdgeEverApp(
      new Request(`http://edgeever.test/api/v1/assets/folders/${folderId}/uploads`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }),
      environment,
      { waitUntil: () => undefined, passThroughOnException: () => undefined },
    );
    expect(duplicateInit.status).toBe(409);
    expect((await duplicateInit.json()).error.code).toBe("resource_already_exists");

    const recovered = await client.uploadFolderResource(folderId, file, {
      resourceId,
      uploadId: firstUpload.upload.id,
      recoverCompleted: true,
    });
    expect(recovered.resource.id).toBe(resourceId);
    expect(database.query("SELECT COUNT(*) AS count FROM resources WHERE id = ?").get(resourceId).count).toBe(1);
    database.close();
  }, 30_000);
});
