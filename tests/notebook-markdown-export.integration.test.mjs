import { afterEach, beforeEach, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync } from "fflate";
import { fetchEdgeEverApp } from "../apps/api/src/index.ts";
import { createSelfHostedStorageAdapter } from "../apps/api/src/self-hosted-storage-adapter.ts";
import { createEdgeEverClient } from "../packages/client/src/index.ts";
import { exportNotebookMarkdown, exportNotebookMarkdownArchive } from "../apps/web/src/lib/notebook-markdown-export.ts";

let db, directory, client, controller;
const resourceOrigin = "http://local.test";
beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), "notebook-export-"));
  db = new Database(":memory:");
  for (const file of globSync("migrations/*.sql").sort()) db.exec(readFileSync(file, "utf8"));
  const env = {
    storage: createSelfHostedStorageAdapter(db, directory),
    EDGE_EVER_ALLOW_UNAUTHENTICATED: "true",
    EDGE_EVER_RUNTIME: "self-hosted-bun",
  };
  client = createEdgeEverClient({
    baseUrl: resourceOrigin,
    fetch: (url, init) => fetchEdgeEverApp(new Request(url, init), env, { waitUntil() {}, passThroughOnException() {} }),
  });
  await client.getSession();
  controller = new AbortController();
  db.exec(`
    INSERT INTO notebooks(id,workspace_id,name,parent_id) VALUES
      ('root','ws_default','Root',NULL), ('child','ws_default','Child','root'),
      ('other','ws_default','Other',NULL), ('empty','ws_default','Empty',NULL);
    INSERT INTO memos(id,workspace_id,notebook_id,title,created_at) VALUES
      ('a','ws_default','root','A','2026-01-01'), ('b','ws_default','child','B','2026-01-02'),
      ('c','ws_default','other','C','2026-01-03');
    INSERT INTO memo_contents(memo_id,content_json,content_markdown,content_text,content_hash,revision)
      SELECT id,'{}',title,title,id,1 FROM memos WHERE id IN ('a','b','c');
  `);
});
afterEach(() => {
  db.close();
  rmSync(directory, { recursive: true, force: true });
});

const page = (notebookId, limit) => client.getMarkdownExportPage(0, limit, undefined, undefined, { notebookId, signal: controller.signal });
const archive = (notebookId, first, onProgress) => exportNotebookMarkdownArchive({
  client, notebookId, first, signal: controller.signal, resourceOrigin, onProgress,
});

test("rejects a real unscoped response and distinguishes an empty notebook", async () => {
  expect(await archive("root", await client.getMarkdownExportPage())).toBe("unsupported");
  expect(await archive("empty", await page("empty", 1))).toBe("empty");
});

test("includes the child across pages but excludes a sibling", async () => {
  const blob = await archive("root", await page("root", 1));
  expect(Object.keys(unzipSync(new Uint8Array(await blob.arrayBuffer()))).sort()).toEqual(["Root/A.md", "Root/Child/B.md"]);
});

test("rejects a child moved outside the subtree after the first page", async () => {
  const first = await page("root", 2);
  db.exec("UPDATE notebooks SET parent_id = 'other' WHERE id = 'child'");
  await expect(archive("root", first)).rejects.toThrow("Notebook contents changed");
});

test("reports the changed revision before the missing note", async () => {
  const first = await page("root", 1);
  expect(first.totalCount).toBe(2);
  db.exec("UPDATE memos SET notebook_id = 'other' WHERE id = 'b'");
  let completed;
  await expect(archive("root", first, progress => { completed = progress.completed; })).rejects.toMatchObject({ code: "backup_source_changed" });
  expect(completed).toBe(1);
});

test("still rejects an incomplete archive if the revision stays unchanged", async () => {
  const first = await page("root", 1);
  db.exec("UPDATE memos SET notebook_id = 'other' WHERE id = 'b'");
  db.query("UPDATE workspaces SET backup_revision = ? WHERE id = 'ws_default'").run(first.version.backupRevision);
  await expect(archive("root", first)).rejects.toThrow("Incomplete notebook export");
});

test("a pre-cancelled export stops before opening a save picker", async () => {
  controller.abort();
  await expect(exportNotebookMarkdown("root", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
});

test("aborting during the first page stops the export", async () => {
  const first = await page("root", 1);
  await expect(archive("root", first, ({ completed }) => {
    if (completed === 1) controller.abort();
  })).rejects.toMatchObject({ name: "AbortError" });
});
