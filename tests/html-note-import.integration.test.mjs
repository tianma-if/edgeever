import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fetchEdgeEverApp } from "../apps/api/src/index.ts";
import { createSelfHostedStorageAdapter } from "../apps/api/src/self-hosted-storage-adapter.ts";
import { createEdgeEverClient } from "../packages/client/src/index.ts";
import { createHtmlDocument, parseHtmlDocument, serializeHtmlDocument } from "../packages/shared/src/index.ts";
import { MemoryImportIndex, NoteImportSession } from "../packages/shared/src/note-import/index.ts";
import { executeNoteImport } from "../apps/web/src/lib/note-import/execute.ts";
import { convertImportEnml } from "../apps/web/src/lib/note-import/enml.ts";

const directories = [];
const servers = [];
const removeDirectory = async (dir) => {
  for (let attempt = 0; ; attempt += 1) {
    try { await rm(dir, { recursive: true, force: true }); return; }
    catch (error) {
      if (error?.code !== "EBUSY" || attempt >= 10) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
};
afterEach(async () => {
  for (const server of servers.splice(0)) await server.stop(true);
  for (const dir of directories.splice(0)) await removeDirectory(dir);
});

const target = async () => {
  const dir = await mkdtemp(join(tmpdir(), "edgeever-html-import-"));
  directories.push(dir);
  const db = new Database(join(dir, "db.sqlite"), { create: true });
  db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;");
  const migrations = new URL("../migrations/", import.meta.url);
  for (const name of (await readdir(migrations)).filter((entry) => entry.endsWith(".sql")).sort()) {
    db.exec(await readFile(new URL(name, migrations), "utf8"));
  }
  db.exec("INSERT OR IGNORE INTO workspaces (id, name, is_personal) VALUES ('ws_default', 'Personal', 1)");
  const env = { storage: createSelfHostedStorageAdapter(db, join(dir, "resources")), EDGE_EVER_ALLOW_UNAUTHENTICATED: "true", EDGE_EVER_RUNTIME: "self-hosted-bun" };
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (request) => fetchEdgeEverApp(request, env, { waitUntil() {}, passThroughOnException() {} }) });
  servers.push(server);
  let intercept = null;
  const client = createEdgeEverClient({ baseUrl: server.url.toString(), fetch: (url, init) => intercept?.(url, init) ?? fetch(url, init) });
  await client.getSession();
  return { client, db, intercept: (fn) => { intercept = fn; } };
};

const sessionFor = (files, index = new MemoryImportIndex()) =>
  new NoteImportSession("html", files.map(({ path, file }) => ({ path, file })), index);

describe("native HTML import through the real API", () => {
  test("imports .html/.htm files as listable HTML notes with exact source and idempotent retries", async () => {
    const { client, db } = await target();
    try {
      expect((await client.getImportCapabilities()).formats).toContain("html");
      const { notebook } = await client.createNotebook({ name: "HTML import" });
      const countInNotebook = () => db.query("SELECT COUNT(*) AS n FROM memos WHERE notebook_id = ?").get(notebook.id).n;
      const landing = [
        "<!DOCTYPE html>",
        "<html lang=\"zh-CN\">",
        "<head><style>.hero { color: #16a06e; }</style></head>",
        "<body><main class=\"hero\"><h1>导入页面</h1><p>importneedle &amp; 原样源码</p>",
        "<script>document.querySelector('.hero').dataset.ready = 'yes'; if (1 < 2) console.log('ok');</script>",
        "</main></body>",
        "</html>",
      ].join("\r\n");
      const legacy = "<p>Legacy page</p>";
      const files = [
        { path: "Landing.html", file: new File([landing], "Landing.html") },
        { path: "Legacy.HTM", file: new File([legacy], "Legacy.HTM") },
      ];
      const index = new MemoryImportIndex();
      const session = sessionFor(files, index);
      try {
        expect(await session.scan()).toMatchObject({ format: "html", notes: 2, notebooks: 0, resources: 0, errors: 0, warnings: 0 });
        const options = { reader: session, index, client, parentId: notebook.id, convertEnml: convertImportEnml };
        expect(await executeNoteImport(options)).toMatchObject({ completed: 2, failed: 0, resources: 0 });
        expect(countInNotebook()).toBe(2);
        expect(db.query("SELECT COUNT(*) AS n FROM resources r JOIN memos m ON m.id = r.memo_id WHERE m.notebook_id = ?").get(notebook.id).n).toBe(0);

        const results = await index.page("result");
        expect(results.map((result) => result.path).sort()).toEqual(["Landing.html", "Legacy.HTM"]);
        const expected = new Map([
          ["Landing", { title: "Landing", html: landing }],
          ["Legacy", { title: "Legacy", html: legacy }],
        ]);
        for (const result of results) {
          const { memo } = await client.getMemo(result.memo.id);
          const source = expected.get(memo.title);
          expect(source).toBeTruthy();
          expect(memo).toMatchObject({ id: result.memo.id, notebookId: notebook.id, html: true, title: source.title });
          expect(memo.contentMarkdown).toBe(serializeHtmlDocument(createHtmlDocument(source.html)));
          expect(parseHtmlDocument(memo.contentMarkdown)).toEqual({ schemaVersion: 1, html: source.html, height: 720 });
          expect(memo.contentMarkdown).not.toContain("<main class=");
        }
        const listed = await client.listMemos({ limit: 50 });
        const listedInNotebook = listed.memos.filter((memo) => memo.notebookId === notebook.id);
        expect(listedInNotebook).toHaveLength(2);
        expect(listedInNotebook.every((memo) => memo.html === true)).toBe(true);

        expect(await executeNoteImport(options)).toMatchObject({ completed: 2, failed: 0, resources: 0 });
        expect(countInNotebook()).toBe(2);

        const first = results.find((result) => result.path === "Landing.html");
        const notes = await index.page("note");
        const firstNote = notes.find((note) => note.path === "Landing.html");
        const replay = await client.importMemos({
          importId: session.id, format: "html", notebookId: notebook.id,
          items: [{ externalId: firstNote.key, title: firstNote.title, tags: [], contentMarkdown: serializeHtmlDocument(createHtmlDocument(landing)) }],
        });
        expect(replay).toMatchObject({ created: 0, skipped: 1, failed: 0 });
        expect(replay.results[0].memo.id).toBe(first.memo.id);
        expect(countInNotebook()).toBe(2);

        const canonical = serializeHtmlDocument(createHtmlDocument(landing));
        const { template } = await client.createTemplate({ name: "Landing template", title: "Landing", contentMarkdown: canonical, tags: [] });
        expect(template).toMatchObject({ name: "Landing template", title: "Landing", contentMarkdown: canonical });
        const { memo: fromTemplate } = await client.useTemplate(template.id, notebook.id);
        expect(fromTemplate).toMatchObject({ title: "Landing", html: true, contentMarkdown: canonical });
        expect(parseHtmlDocument(fromTemplate.contentMarkdown)).toEqual({ schemaVersion: 1, html: landing, height: 720 });
      } finally {
        await session.close();
      }
    } finally {
      db.close();
    }
  });

  test("retries a lost HTML create response without duplicating the note or rewriting its source", async () => {
    const { client, db, intercept } = await target();
    try {
      const { notebook } = await client.createNotebook({ name: "HTML retry" });
      const countInNotebook = () => db.query("SELECT COUNT(*) AS n FROM memos WHERE notebook_id = ?").get(notebook.id).n;
      const html = "<!doctype html><html><body><h1>Retry exact</h1><script>const n = 1;</script></body></html>";
      const index = new MemoryImportIndex();
      const session = sessionFor([{ path: "retry.html", file: new File([html], "retry.html") }], index);
      try {
        expect(await session.scan()).toMatchObject({ notes: 1, errors: 0 });
        const abort = new AbortController();
        let loseReply = true;
        intercept(async (url, init) => {
          const response = await fetch(url, init);
          if (loseReply && init?.method === "POST" && new URL(url).pathname.endsWith("/imports/memos")) {
            loseReply = false;
            abort.abort();
            throw new Error("Lost create response");
          }
          return response;
        });
        const options = { reader: session, index, client, parentId: notebook.id, convertEnml: convertImportEnml };
        expect(await executeNoteImport({ ...options, signal: abort.signal })).toMatchObject({ completed: 0, cancelled: true });
        expect(countInNotebook()).toBe(1);
        expect(await executeNoteImport(options)).toMatchObject({ completed: 1, failed: 0, resources: 0 });
        expect(countInNotebook()).toBe(1);
        const [result] = await index.page("result");
        const { memo } = await client.getMemo(result.memo.id);
        expect(memo.html).toBe(true);
        expect(memo.contentMarkdown).toBe(serializeHtmlDocument(createHtmlDocument(html)));
        expect(parseHtmlDocument(memo.contentMarkdown)).toEqual({ schemaVersion: 1, html, height: 720 });
      } finally {
        await session.close();
      }
    } finally {
      db.close();
    }
  });

  test("blocks invalid HTML files during preflight without writing any note", async () => {
    const { client, db } = await target();
    try {
      const { notebook } = await client.createNotebook({ name: "HTML preflight" });
      const countInNotebook = () => db.query("SELECT COUNT(*) AS n FROM memos WHERE notebook_id = ?").get(notebook.id).n;
      const index = new MemoryImportIndex();
      const session = sessionFor([
        { path: "good.html", file: new File(["<p>valid</p>"], "good.html") },
        { path: "empty.html", file: new File([""], "empty.html") },
      ], index);
      try {
        expect(await session.scan()).toMatchObject({ notes: 1, errors: 1 });
        expect((await index.page("issue")).map((issue) => issue.code)).toEqual(["invalidHtml"]);
        await expect(executeNoteImport({ reader: session, index, client, parentId: notebook.id, convertEnml: convertImportEnml }))
          .rejects.toThrow("preflightErrors");
        expect(countInNotebook()).toBe(0);
      } finally {
        await session.close();
      }
    } finally {
      db.close();
    }
  });
});
