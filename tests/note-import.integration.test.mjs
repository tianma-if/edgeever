import { afterEach, describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { readdir, readFile, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { BlobReader, ZipReader, ZipWriter, Uint8ArrayWriter, Uint8ArrayReader } from "@zip.js/zip.js/index-native.js";
import { pack } from "it-tar";
import { fetchEdgeEverApp } from "../apps/api/src/index.ts";
import { createSelfHostedStorageAdapter } from "../apps/api/src/self-hosted-storage-adapter.ts";
import { createEdgeEverClient } from "../packages/client/src/index.ts";
import { docToMarkdown, markdownToDoc } from "../packages/shared/src/index.ts";
import { NoteImportSession, MemoryImportIndex } from "../packages/shared/src/note-import/index.ts";
import { SpreadsheetSession } from "../apps/web/src/lib/note-import/spreadsheet-session.ts";
import { executeNoteImport } from "../apps/web/src/lib/note-import/execute.ts";
import { convertImportEnml } from "../apps/web/src/lib/note-import/enml.ts";
import { invalidImportResourceSize } from "../packages/shared/src/note-import/metadata.ts";

const directories = [];
const servers = [];
afterEach(async () => { for (const server of servers.splice(0)) server.stop(true); for (const dir of directories.splice(0)) await rm(dir, { recursive: true, force: true }); });
const fixtureFiles = async (name) => {
  const root = new URL(`./fixtures/note-import/${name}/`, import.meta.url);
  const walk = async (prefix = "") => {
    const result = [];
    for (const entry of await readdir(new URL(prefix, root), { withFileTypes: true })) {
      const path = prefix + entry.name;
      if (entry.isDirectory()) result.push(...await walk(path + "/"));
      else result.push({ path, file: new File([await readFile(new URL(path, root))], entry.name) });
    }
    return result;
  };
  return walk();
};
const archive = async (files, format) => {
  if (format === "zip") {
    const writer = new ZipWriter(new Uint8ArrayWriter());
    for (const entry of files) await writer.add(entry.path, new Uint8ArrayReader(new Uint8Array(await entry.file.arrayBuffer())));
    return [{ path: "export.zip", file: new File([await writer.close()], "export.zip") }];
  }
  const entries = [];
  for (const entry of files) entries.push({ header: { name: entry.path, size: entry.file.size }, body: [new Uint8Array(await entry.file.arrayBuffer())] });
  const chunks = [];
  for await (const part of pack()(entries)) chunks.push(part instanceof Uint8Array ? part : part.subarray());
  return [{ path: "export.jex", file: new File(chunks, "export.jex") }];
};
const target = async () => {
  const dir = await mkdtemp(join(tmpdir(), "edgeever-note-import-"));
  directories.push(dir);
  const db = new Database(join(dir, "db.sqlite"), { create: true });
  // Match the real self-hosted server: rollback-journal FULL sync makes this
  // query-budget regression depend on hundreds of unrelated disk flushes.
  db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 5000;");
  const migrations = new URL("../migrations/", import.meta.url);
  for (const name of (await readdir(migrations)).filter(x => x.endsWith(".sql")).sort()) db.exec(await readFile(new URL(name, migrations), "utf8"));
  db.exec("INSERT OR IGNORE INTO workspaces (id, name, is_personal) VALUES ('ws_default', 'Personal', 1)");
  const env = { storage: createSelfHostedStorageAdapter(db, join(dir, "resources")), EDGE_EVER_ALLOW_UNAUTHENTICATED: "true", EDGE_EVER_RUNTIME: "self-hosted-bun" };
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: request => fetchEdgeEverApp(request, env, { waitUntil() {}, passThroughOnException() {} }) });
  servers.push(server);
  let intercept = null;
  const client = createEdgeEverClient({ baseUrl: server.url.toString(), fetch: (url, init) => intercept?.(url, init) ?? fetch(url, init) });
  await client.getSession();
  await client.getImportCapabilities();
  return { client, db, env, intercept: (fn) => { intercept = fn; } };
};

describe("native third-party import through the real API", () => {
  test("DOCX imports each document into the selected notebook with editable text, tables and persistent images", async () => {
    const { client, db } = await target();
    const { notebook } = await client.createNotebook({ name: "Word import" });
    const [fixture] = await fixtureFiles("docx");
    const files = [fixture, { ...fixture, path: "Copy.DOCX" }];
    const index = new MemoryImportIndex();
    const reader = new NoteImportSession("docx", files, index);
    try {
      expect(await reader.scan()).toMatchObject({ notes: 2, notebooks: 0, resources: 2, errors: 0, warnings: 0 });
      const run = { reader, index, client, parentId: notebook.id };
      await expect(executeNoteImport({ ...run, parentId: null })).rejects.toThrow("chooseMarkdownDestination");
      await expect(executeNoteImport({ ...run, parentId: "missing" })).rejects.toThrow("missingParent");
      const stop = new AbortController();
      const cancelled = await executeNoteImport({ ...run, signal: stop.signal, onProgress(progress) {
        if (progress.phase === "resources" && progress.unit !== "bytes") stop.abort();
      } });
      expect(cancelled).toMatchObject({ completed: 0, cancelled: true });
      expect(await executeNoteImport(run)).toMatchObject({ completed: 2, resources: 2, failed: 0 });
      expect(await index.count("chunk")).toBe(0);
      expect(await executeNoteImport(run)).toMatchObject({ completed: 2, resources: 2, failed: 0 });
      expect(db.query("SELECT count(*) AS n FROM memos WHERE notebook_id = ?").get(notebook.id).n).toBe(2);
      const results = await index.page("result");
      const urls = results.map(result => Object.values(result.urls)[0]);
      expect(new Set(urls).size).toBe(2);
      for (const [i, result] of results.entries()) {
        const { memo } = await client.getMemo(result.memo.id);
        expect(memo).toMatchObject({ title: i === 0 ? "温室记录" : "Copy", notebookId: notebook.id });
        expect(memo.contentMarkdown).toContain("每日上午复核温度和湿度。");
        expect(memo.contentMarkdown).not.toContain("docx:");
        const blocks = memo.contentJson.content;
        expect(blocks.filter(node => node.type === "heading").map(node => node.attrs.level)).toEqual([1, 2, 2]);
        const table = blocks.find(node => node.type === "table");
        expect(table.content.map(row => row.content.length)).toEqual([3, 3, 3]);
        expect(table.content[1].content[0].content[0].content[0].text).toBe("东区 | 01");
        expect(blocks.find(node => node.type === "image").attrs.src).toBe(urls[i]);
        const blob = await client.getResourceBlob(urls[i]);
        expect(new Bun.CryptoHasher("sha256").update(await blob.arrayBuffer()).digest("hex")).toBe("fcee4f1264b769a22e9bb78a37f5a6b8ea2cddbce78bf3b0e33ba9b9d3997d76");
      }
    } finally { await reader.close(); db.close(); }
    expect(await index.count("entry")).toBe(0);
  });

  test("a corrupt DOCX blocks the whole batch before any writes", async () => {
    const { client, db } = await target();
    const { notebook } = await client.createNotebook({ name: "Preflight" });
    const [fixture] = await fixtureFiles("docx");
    const index = new MemoryImportIndex();
    const reader = new NoteImportSession("docx", [fixture, { path: "broken.docx", file: fixture.file.slice(0, 200) }], index);
    try {
      expect(await reader.scan()).toMatchObject({ notes: 1, errors: 1 });
      expect(await index.page("issue")).toMatchObject([{ code: "invalidDocx", path: "broken.docx" }]);
      await expect(executeNoteImport({ reader, index, client, parentId: notebook.id })).rejects.toThrow("preflightErrors");
      expect(db.query("SELECT count(*) AS n FROM memos WHERE notebook_id = ?").get(notebook.id).n).toBe(0);
    } finally { await reader.close(); db.close(); }
  });

  test("a lost spreadsheet create response resumes with the same shared records and completes the remaining sheets", async () => {
    const { client, db, intercept } = await target();
    db.exec("INSERT INTO ee_table_activation VALUES (1, 'sheet-import', 0, 0)");
    const { notebook } = await client.createNotebook({ name: "Import destination" });
    const files = ["First.csv", "Second.csv"].map(path => ({ path, file: new File(["编号,数量\n001,10"], path) }));
    const index = new MemoryImportIndex();
    const id = crypto.randomUUID();
    const session = new SpreadsheetSession(files, index, id);
    const abort = new AbortController();
    await session.scan(abort.signal, () => {});
    const reader = { id, format: "spreadsheet", readNote: key => session.readNote(key), releaseNote: async () => {} };
    const run = signal => executeNoteImport({ reader, index, client, parentId: notebook.id, signal });
    let loseReply = true;
    intercept(async (url, init) => {
      const response = await fetch(url, init);
      if (loseReply && new URL(url).pathname.endsWith("/imports/memos")) {
        loseReply = false;
        abort.abort();
        throw new Error("Lost create response");
      }
      return response;
    });
    try {
      expect(await run(abort.signal)).toMatchObject({ cancelled: true, completed: 0 });
      expect(db.query("SELECT row_count FROM ee_table_heads").all()).toEqual([{ row_count: 1 }]);
      expect(await run()).toMatchObject({ completed: 2, failed: 0 });
      expect(db.query("SELECT revision, row_count FROM ee_table_heads").all()).toEqual(Array(2).fill({ revision: 1, row_count: 1 }));
      expect(await index.count("result")).toBe(2);
    } finally { db.close(); }
  });

  test("a D1 size rejection of an Evernote note is a confirmed body-size failure", async () => {
    const { client, db, intercept } = await target();
    const path = "oversized.enex";
    const enex = "<en-export><note><title>Oversized note</title><content><![CDATA[<en-note>Body</en-note>]]></content></note></en-export>";
    const session = new NoteImportSession("evernote", [{ path, file: new File([enex], path) }], new MemoryImportIndex());
    try {
      await session.scan();
      intercept((url, init) => {
        if (init?.method !== "POST" || !new URL(url).pathname.endsWith("/imports/memos")) return;
        const { externalId } = JSON.parse(init.body).items[0];
        return Response.json({
          created: 0, skipped: 0, failed: 1, wouldCreate: 0,
          results: [{ externalId, status: "failed", error: "D1_ERROR: string or blob too big: SQLITE_TOOBIG" }],
        });
      });
      const options = { reader: session, index: session.index, client, convertEnml: convertImportEnml };
      expect(await executeNoteImport(options)).toMatchObject({
        completed: 0, failed: 1, failure: { message: "noteBodyTooLarge", uncertain: false },
      });
      expect(db.query("SELECT COUNT(*) AS n FROM memos WHERE title = 'Oversized note'").get().n).toBe(0);
    } finally { await session.close(); db.close(); }
  });

  test("Evernote long titles preserve their full text, Unicode, body and timestamps through retries", async () => {
    const { client, db } = await target();
    const titles = ["长".repeat(161), "a".repeat(159) + "😀完整标题 [原文](https://example.com)", "b".repeat(160)];
    const enex = `<en-export>${titles.map(title => `<note><title>${title}</title><content><![CDATA[<en-note><div>Original body</div></en-note>]]></content><created>20200101T000000Z</created><updated>20200102T000000Z</updated><tag>原始标签</tag></note>`).join("")}</en-export>`;
    const session = new NoteImportSession("evernote", [{ path: "titles.enex", file: new File([enex], "titles.enex") }], new MemoryImportIndex());
    try {
      expect(await session.scan()).toMatchObject({ notes: 3, errors: 0, warnings: 2 });
      expect((await session.index.page("issue")).every(issue => issue.code === "titleShortened" && issue.severity === "warning")).toBe(true);
      const options = { reader: session, index: session.index, client, convertEnml: convertImportEnml };
      for (let attempt = 0; attempt < 2; attempt++) expect(await executeNoteImport(options)).toMatchObject({ completed: 3, failed: 0 });
      const results = await session.index.page("result");
      expect(results).toHaveLength(3);
      for (const [i, result] of results.entries()) {
        const { memo } = await client.getMemo(result.memo.id);
        expect(memo.title).toBe(i === 0 ? "长".repeat(160) : i === 1 ? "a".repeat(159) : titles[i]);
        expect(memo.contentMarkdown).toContain("Original body");
        expect(memo.tags).toEqual(["原始标签"]);
        expect(memo.createdAt).toBe("2020-01-01T00:00:00.000Z");
        expect(memo.updatedAt).toBe("2020-01-02T00:00:00.000Z");
        if (i < 2) expect(markdownToDoc(memo.contentMarkdown).content[0].content.map(node => node.text ?? "").join("")).toBe(titles[i]);
        else expect(memo.contentMarkdown).toBe("Original body");
      }
    } finally { await session.close(); db.close(); }
  });

  test("Evernote unavailable attachments skip with placeholders by default and block when opted out", async () => {
    const { client, db } = await target();
    const good = Buffer.from("original attachment bytes");
    const hash = new Bun.CryptoHasher("md5").update(good).digest("hex");
    const emptyHash = "d41d8cd98f00b204e9800998ecf8427e";
    const missingHash = "f85b11346498e17633c05a41875f7605";
    const enex = `<en-export><note><title>Broken export</title><content><![CDATA[<en-note><div>Before</div><en-media hash="${emptyHash}" type="image/png"/><div>Between</div><en-media hash="${missingHash}" type="image/png" alt="Missing scan"/><en-media hash="${hash}" type="application/pdf"/><div>After</div></en-note>]]></content><resource><data encoding="base64"></data><mime>image/png</mime><resource-attributes><file-name>empty [scan].png</file-name></resource-attributes></resource><resource><data encoding="base64">${good.toString("base64")}</data><mime>application/pdf</mime><resource-attributes><file-name>good.pdf</file-name></resource-attributes></resource></note><note><title>Following note</title><content><![CDATA[<en-note>Following body</en-note>]]></content></note></en-export>`;
    const files = [{ path: "broken.enex", file: new File([enex], "broken.enex") }];
    const strict = new NoteImportSession("evernote", files, new MemoryImportIndex(), crypto.randomUUID(), { skipInvalidEvernoteAttachments: false });
    const session = new NoteImportSession("evernote", files, new MemoryImportIndex());
    try {
      expect(await strict.scan()).toMatchObject({ notes: 2, errors: 2 });
      await expect(executeNoteImport({ reader: strict, index: strict.index, client, convertEnml: convertImportEnml })).rejects.toThrow("preflightErrors");
      expect(await strict.index.count("result")).toBe(0);
      expect(await session.scan()).toMatchObject({ notes: 2, resources: 1, errors: 0, warnings: 2 });
      expect((await session.index.page("issue")).map(issue => issue.code).sort()).toEqual(["skippedMissingResource", "skippedResource"]);
      const options = { reader: session, index: session.index, client, convertEnml: convertImportEnml };
      for (let attempt = 0; attempt < 2; attempt++) expect(await executeNoteImport(options)).toMatchObject({ completed: 2, failed: 0, resources: 1 });
      const [result, following] = await session.index.page("result");
      const { memo } = await client.getMemo(result.memo.id);
      expect(memo.contentMarkdown).toContain("Before");
      expect(memo.contentMarkdown).toContain("Between");
      expect(memo.contentMarkdown).toContain("After");
      expect(memo.contentMarkdown).toContain("Attachment not imported:");
      expect(memo.contentMarkdown).toContain(emptyHash);
      expect(memo.contentMarkdown).toContain(missingHash);
      expect(JSON.stringify(markdownToDoc(memo.contentMarkdown))).toContain("empty [scan].png");
      expect(memo.contentMarkdown).not.toContain("evernote-resource:");
      expect(await (await client.getResourceBlob(Object.values(result.urls)[0])).text()).toBe(good.toString());
      expect((await client.getMemo(following.memo.id)).memo.contentMarkdown).toBe("Following body");
      expect(await session.index.count("chunk")).toBe(0);
      expect(await files[0].file.text()).toBe(enex);
    } finally { await strict.close(); await session.close(); db.close(); }
  });

  test("attachment recovery uses the existing image and file upload boundaries", () => {
    for (const [mimeType, maximum] of [["image/png", 100 * 1024 * 1024], ["application/pdf", 1024 * 1024 * 1024]]) {
      expect(invalidImportResourceSize({ mimeType, byteSize: 0 })).toBe(true);
      expect(invalidImportResourceSize({ mimeType, byteSize: maximum })).toBe(false);
      expect(invalidImportResourceSize({ mimeType, byteSize: maximum + 1 })).toBe(true);
    }
  });

  for (const kind of [null, "zip"]) test(`Obsidian ${kind ?? "directory"}: standalone attachments default on, keep folders and retry without duplicates`, async () => {
    const { client, db } = await target();
    const beforeNotes = db.query("SELECT COUNT(*) AS n FROM memos").get().n;
    const beforeResources = db.query("SELECT COUNT(*) AS n FROM resources WHERE is_deleted = 0").get().n;
    const files = [
      { path: "Vault/note.md", file: new File(["![used](used.svg)"], "note.md") },
      { path: "Vault/used.svg", file: new File(["<svg>used</svg>"], "used.svg") },
      { path: "Vault/media/独立 [图](1).svg", file: new File(["<svg>standalone</svg>"], "独立 [图](1).svg") },
      { path: "Vault/docs/paper.pdf", file: new File(["%PDF-1.4 test"], "paper.pdf") },
      ...["Vault/.env.local", "Vault/.tools/secret.txt", "Vault/cache/old.pdf", "Vault/data.json", "Vault/config.yaml"].map(path => ({ path, file: new File(["excluded"], path.split("/").at(-1)) })),
    ];
    const session = new NoteImportSession("obsidian", kind ? await archive(files, kind) : files, new MemoryImportIndex());
    try {
      expect(await session.scan()).toMatchObject({ notes: 3, resources: 3, errors: 0, warnings: 0 });
      for (let attempt = 0; attempt < 2; attempt++) {
        expect(await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 3, failed: 0 });
      }
      expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(beforeNotes + 3);
      const results = await session.index.page("result");
      for (const [path, image, content] of [["Vault/media/独立 [图](1).svg", true, "<svg>standalone</svg>"], ["Vault/docs/paper.pdf", false, "%PDF-1.4 test"]]) {
        const result = results.find(item => item.path === path);
        const { memo } = await client.getMemo(result.memo.id);
        expect(memo.title).toBe(path.split("/").at(-1));
        expect(memo.contentMarkdown.startsWith(image ? "![" : "[")).toBe(true);
        expect(memo.contentMarkdown).toContain(result.urls[path]);
        expect(await (await client.getResourceBlob(result.urls[path])).text()).toBe(content);
        const { notebooks } = await client.listNotebooks();
        const folder = notebooks.find(item => item.id === memo.notebookId);
        expect(folder.name).toBe(path.split("/").at(-2));
        expect(notebooks.find(item => item.id === folder.parentId).name).toBe("Vault");
      }
      expect(db.query("SELECT COUNT(*) AS n FROM resources WHERE is_deleted = 0").get().n).toBe(beforeResources + 3);
    } finally { await session.close(); db.close(); }
  });

  test("Obsidian attachment-only exports import by default and can be excluded", async () => {
    const [bundle] = await archive([{ path: "inside.txt", file: new File(["archive content"], "inside.txt") }], "zip");
    const files = [
      { path: "docs/paper.pdf", file: new File(["%PDF-1.4 test"], "paper.pdf") },
      { path: "docs/bundle.zip", file: bundle.file, expandArchive: false },
    ];
    for (const enabled of [true, false]) {
      const session = new NoteImportSession("obsidian", files, new MemoryImportIndex(), crypto.randomUUID(), { includeUnreferencedAttachments: enabled });
      try {
        expect(await session.scan()).toMatchObject({ notes: enabled ? 2 : 0, resources: enabled ? 2 : 0, errors: enabled ? 0 : 1 });
        if (!enabled) expect(await session.index.page("issue")).toMatchObject([{ code: "noNotes" }]);
      } finally { await session.close(); }
    }
  });

  for (const kind of [null, "zip"]) test(`Tolaria ${kind ?? "directory"}: vault titles, frontmatter, HTML media, root attachments and folders import together`, async () => {
    const { client, db } = await target();
    const entries = [
      ["project-alpha.md", `---
title: Ignored Frontmatter Title
type: Project
tags: [work, active]
created: 2025-01-02T03:04:05Z
modified: 2025-02-03T04:05:06Z
related_to: "[[Weekly Review]]"
---
# **Launch Alpha** Project

See [[weekly-review]] and ![Diagram](attachments/diagram.svg).

<img src="attachments/photo one.png" alt="Photo">`],
      ["weekly-review.md", "Plain review body."],
      ["research/source-notes.md", `---
title: "研究笔记"
---
See [report](../attachments/report.txt).`],
      ["sheet.md", `---
type: Project
_display: sheet
title: Quarter Metrics
---
Name,Value
Alpha,=SUM(1,2)`],
      ["attachments/diagram.svg", "<svg>diagram</svg>"],
      ["attachments/photo one.png", "photo bytes"],
      ["attachments/report.txt", "report bytes"],
      ["attachments/hidden-note.md", "# Attachment Markdown\n\nNot a note."],
      ["views/active-projects.yml", "name: Active\nfilters:\n  all:\n    - field: type\n      op: equals\n      value: Project"],
      [".laputa/settings.json", "{}"],
      [".git/config", "[core]"],
    ];
    const files = entries.map(([path, content]) => ({ path, file: new File([content], path.split("/").at(-1)) }));
    const wrapped = kind ? files.map(file => ({ ...file, path: `Tolaria Vault/${file.path}` })) : files;
    const session = new NoteImportSession("tolaria", kind ? await archive(wrapped, kind) : files, new MemoryImportIndex());
    try {
      expect(await session.scan()).toMatchObject({ notes: 4, notebooks: 2, resources: 3, errors: 0, warnings: 0 });
      expect((await session.index.page("note")).some(note => note.path.endsWith("attachments/hidden-note.md"))).toBe(false);
      expect(await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 4, failed: 0, resources: 3 });
      const results = await session.index.page("result");
      const byPath = new Map(results.map(result => [result.path.replace(/^Tolaria Vault\//, ""), result]));
      const resourceUrl = (item, suffix) => Object.entries(item.urls).find(([key]) => key.endsWith(suffix))?.[1];
      const project = byPath.get("project-alpha.md");
      const diagramUrl = resourceUrl(project, "attachments/diagram.svg");
      const photoUrl = resourceUrl(project, "attachments/photo one.png");
      const { memo } = await client.getMemo(project.memo.id);
      expect(memo).toMatchObject({ title: "Launch Alpha Project", tags: ["work", "active"], createdAt: "2025-01-02T03:04:05.000Z", updatedAt: "2025-02-03T04:05:06.000Z" });
      expect(memo.contentMarkdown).toContain('type: Project');
      expect(memo.contentMarkdown).toContain('related_to: "[[Weekly Review]]"');
      expect(memo.contentMarkdown).toContain("[[weekly-review]]");
      expect(memo.contentMarkdown).toContain(`![Diagram](${diagramUrl})`);
      expect(memo.contentMarkdown).toContain(`![Photo](${photoUrl})`);
      expect(memo.contentMarkdown).not.toContain("<img");
      expect(await (await client.getResourceBlob(diagramUrl)).text()).toBe("<svg>diagram</svg>");
      expect(await (await client.getResourceBlob(photoUrl)).text()).toBe("photo bytes");
      const review = byPath.get("weekly-review.md");
      expect((await client.getMemo(review.memo.id)).memo.title).toBe("Weekly Review");
      const source = byPath.get("research/source-notes.md");
      const sourceMemo = (await client.getMemo(source.memo.id)).memo;
      const reportUrl = resourceUrl(source, "attachments/report.txt");
      expect(sourceMemo.title).toBe("研究笔记");
      expect(sourceMemo.contentMarkdown).toContain(`[report](${reportUrl})`);
      expect(await (await client.getResourceBlob(reportUrl)).text()).toBe("report bytes");
      const sheet = byPath.get("sheet.md");
      const sheetMemo = (await client.getMemo(sheet.memo.id)).memo;
      expect(sheetMemo.title).toBe("Quarter Metrics");
      expect(sheetMemo.contentMarkdown).toContain("Name,Value\nAlpha,=SUM(1,2)");
      expect(sheetMemo.contentMarkdown).toContain("_display: sheet");
      const { notebooks } = await client.listNotebooks();
      const chain = [];
      let folder = notebooks.find(item => item.id === sourceMemo.notebookId);
      while (folder) { chain.unshift(folder.name); folder = notebooks.find(item => item.id === folder.parentId); }
      expect(chain).toEqual(kind ? ["Tolaria Vault", "research"] : ["research"]);
      const projectFolder = notebooks.find(item => item.id === memo.notebookId);
      expect(projectFolder.name).toBe(kind ? "Tolaria Vault" : "Tolaria");
      expect(db.query("SELECT count(*) AS n FROM memos WHERE title IN ('Attachment Markdown', 'active-projects')").get().n).toBe(0);
    } finally { await session.close(); db.close(); }
  });

  test("Tolaria unreferenced attachments are optional and markdown under attachments stays an asset", async () => {
    const files = [
      { path: "note.md", file: new File(["# Note\n\nBody"], "note.md") },
      { path: "attachments/extra.pdf", file: new File(["%PDF-extra"], "extra.pdf") },
      { path: "attachments/extra.md", file: new File(["# Not a note"], "extra.md") },
    ];
    for (const enabled of [true, false]) {
      const session = new NoteImportSession("tolaria", files, new MemoryImportIndex(), crypto.randomUUID(), { includeUnreferencedAttachments: enabled });
      try {
        expect(await session.scan()).toMatchObject({ notes: enabled ? 2 : 1, resources: enabled ? 1 : 0, errors: 0 });
      } finally { await session.close(); }
    }
  });

  test("Tolaria reselect resumes existing notes under the same source and adopts legacy import copies", async () => {
    const { client, db } = await target();
    const files = [
      { path: "note-one.md", file: new File(["---\ntitle: Note one\ncreated: 2025-01-02T03:04:05Z\nmodified: 2025-02-03T04:05:06Z\n---\n\n# Note one\n\n![pic](attachments/pic.svg)"], "note-one.md") },
      { path: "note-two.md", file: new File(["# Note two\n\nBody"], "note-two.md") },
      { path: "attachments/pic.svg", file: new File(["<svg>pic</svg>"], "pic.svg") },
    ];
    const importId = crypto.randomUUID();
    const first = new NoteImportSession("tolaria", files, new MemoryImportIndex(), importId);
    expect(await first.scan()).toMatchObject({ notes: 2, resources: 1, errors: 0 });
    expect(await executeNoteImport({ reader: first, index: first.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 2, failed: 0, resources: 1 });
    const notesAfterFirst = db.query("SELECT COUNT(*) AS n FROM memos").get().n;
    const resourcesAfterFirst = db.query("SELECT COUNT(*) AS n FROM resources WHERE is_deleted=0").get().n;
    const notebooksAfterFirst = db.query("SELECT COUNT(*) AS n FROM notebooks").get().n;
    const firstNotes = await first.index.page("note", 0, 100);
    const preview = await client.previewTolariaImport({
      importId,
      notes: firstNotes.map(note => ({ externalId: note.externalId ?? note.key, title: note.title, updatedAt: note.updatedAt ?? null })),
    });
    expect(preview.existingExternalIds.sort()).toEqual(firstNotes.map(note => note.externalId ?? note.key).sort());

    const reselected = new NoteImportSession("tolaria", files, new MemoryImportIndex(), importId);
    expect(await reselected.scan()).toMatchObject({ notes: 2, resources: 1, errors: 0 });
    expect(await executeNoteImport({ reader: reselected, index: reselected.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 2, failed: 0 });
    expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(notesAfterFirst);
    expect(db.query("SELECT COUNT(*) AS n FROM resources WHERE is_deleted=0").get().n).toBe(resourcesAfterFirst);
    expect(db.query("SELECT COUNT(*) AS n FROM notebooks").get().n).toBe(notebooksAfterFirst);

    const legacyId = crypto.randomUUID();
    const legacy = new NoteImportSession("tolaria", files, new MemoryImportIndex(), legacyId);
    await legacy.scan();
    expect(await executeNoteImport({ reader: legacy, index: legacy.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 2, failed: 0 });
    expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(notesAfterFirst);
    expect(db.query("SELECT COUNT(*) AS n FROM resources WHERE is_deleted=0").get().n).toBe(resourcesAfterFirst);
    expect(db.query("SELECT COUNT(*) AS n FROM notebooks").get().n).toBe(notebooksAfterFirst);
    await first.close(); await reselected.close(); await legacy.close(); db.close();
  });

  test("Tolaria repeat import with preflight skips existing notes and only progresses remaining", async () => {
    const { client, db } = await target();
    const baseFiles = [
      { path: "note-one.md", file: new File(["---\ntitle: Note one\ncreated: 2025-01-02T03:04:05Z\nmodified: 2025-02-03T04:05:06Z\n---\n\n# Note one\n\n![pic](attachments/pic.svg)"], "note-one.md") },
      { path: "note-two.md", file: new File(["# Note two\n\nBody"], "note-two.md") },
      { path: "attachments/pic.svg", file: new File(["<svg>pic</svg>"], "pic.svg") },
    ];
    const importId = crypto.randomUUID();
    const first = new NoteImportSession("tolaria", baseFiles, new MemoryImportIndex(), importId);
    expect(await first.scan()).toMatchObject({ notes: 2, resources: 1, errors: 0 });
    expect(await executeNoteImport({ reader: first, index: first.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 2, failed: 0 });
    const memosAfterFirst = db.query("SELECT COUNT(*) AS n FROM memos").get().n;
    const notebooksAfterFirst = db.query("SELECT COUNT(*) AS n FROM notebooks").get().n;

    const files = [...baseFiles, { path: "note-three.md", file: new File(["# Note three\n\nNew body"], "note-three.md") }];
    const reselected = new NoteImportSession("tolaria", files, new MemoryImportIndex(), importId);
    expect(await reselected.scan()).toMatchObject({ notes: 3, resources: 1, errors: 0 });
    const notes = await reselected.index.page("note", 0, 100);
    const preview = await client.previewTolariaImport({
      importId,
      notes: notes.map(note => ({ externalId: note.externalId ?? note.key, title: note.title, updatedAt: note.updatedAt ?? null })),
    });
    expect(preview.existingExternalIds).toHaveLength(2);
    const readKeys = [];
    const readNote = reselected.readNote.bind(reselected);
    reselected.readNote = async (key, signal) => { readKeys.push(key); return readNote(key, signal); };
    const progress = [];
    const outcome = await executeNoteImport({
      reader: reselected, index: reselected.index, client, convertEnml: convertImportEnml,
      existingExternalIds: preview.existingExternalIds,
      onProgress: entry => progress.push({ ...entry }),
    });
    expect(outcome).toMatchObject({ completed: 1, failed: 0 });
    expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(memosAfterFirst + 1);
    expect(db.query("SELECT COUNT(*) AS n FROM notebooks").get().n).toBe(notebooksAfterFirst);
    expect(readKeys).toHaveLength(1);
    expect(progress.some(entry => entry.phase === "folders")).toBe(false);
    const noteProgress = progress.filter(entry => entry.phase === "notes");
    expect(noteProgress.length).toBeGreaterThan(0);
    expect(noteProgress.every(entry => entry.total === 1)).toBe(true);
    expect(noteProgress.at(-1)).toMatchObject({ phase: "notes", path: "note-three.md", completed: 1, total: 1 });
    await first.close(); await reselected.close(); db.close();
  });

  test("Tolaria preflight and resume complete attachments after an interrupted upload", async () => {
    const { client, db, intercept } = await target();
    const files = [
      { path: "note.md", file: new File(["# Note\n\n![pic](attachments/pic.svg)"], "note.md") },
      { path: "attachments/pic.svg", file: new File(["<svg>pic</svg>"], "pic.svg") },
    ];
    const importId = crypto.randomUUID();
    const memosBefore = db.query("SELECT COUNT(*) AS n FROM memos").get().n;
    const resourcesBefore = db.query("SELECT COUNT(*) AS n FROM resources WHERE is_deleted=0").get().n;
    const first = new NoteImportSession("tolaria", files, new MemoryImportIndex(), importId);
    expect(await first.scan()).toMatchObject({ notes: 1, resources: 1, errors: 0 });
    intercept((url, init) => init?.method === "POST" && new URL(url).pathname.endsWith("/resource-uploads")
      ? Response.json({ error: { message: "interrupted" } }, { status: 503 })
      : null);
    expect(await executeNoteImport({ reader: first, index: first.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 0, failed: 1 });
    expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(memosBefore + 1);
    expect(db.query("SELECT COUNT(*) AS n FROM resources WHERE is_deleted=0").get().n).toBe(resourcesBefore);

    intercept(null);
    const resumed = new NoteImportSession("tolaria", files, new MemoryImportIndex(), importId);
    expect(await resumed.scan()).toMatchObject({ notes: 1, resources: 1, errors: 0 });
    const notes = await resumed.index.page("note", 0, 100);
    const preview = await client.previewTolariaImport({
      importId,
      notes: notes.map(note => ({
        externalId: note.externalId ?? note.key, title: note.title, updatedAt: note.updatedAt ?? null,
        resourceCount: note.resources.length,
      })),
    });
    expect(preview.existingExternalIds).toEqual([]);
    expect(await executeNoteImport({
      reader: resumed, index: resumed.index, client, convertEnml: convertImportEnml,
      existingExternalIds: preview.existingExternalIds,
    })).toMatchObject({ completed: 1, failed: 0, resources: 1 });
    expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(memosBefore + 1);
    expect(db.query("SELECT COUNT(*) AS n FROM resources WHERE is_deleted=0").get().n).toBe(resourcesBefore + 1);
    const [result] = await resumed.index.page("result");
    const memo = (await client.getMemo(result.memo.id)).memo;
    expect(memo.contentMarkdown).toContain("/api/v1/resources/");
    expect(memo.contentMarkdown).not.toContain("attachments/pic.svg");
    await first.close(); await resumed.close(); db.close();
  });

  test("Tolaria parallel import bounds concurrency and still completes every note", async () => {
    const { client, db, intercept } = await target();
    const files = Array.from({ length: 8 }, (_, index) => ({
      path: `note-${index}.md`,
      file: new File([`# Note ${index}\n\nBody ${index}`], `note-${index}.md`),
    }));
    const session = new NoteImportSession("tolaria", files, new MemoryImportIndex());
    await session.scan();
    const memosBefore = db.query("SELECT COUNT(*) AS n FROM memos").get().n;
    let activeImports = 0;
    let maxActiveImports = 0;
    intercept(async (url, init) => {
      if (new URL(url).pathname.endsWith("/imports/memos")) {
        activeImports += 1;
        maxActiveImports = Math.max(maxActiveImports, activeImports);
        try {
          await new Promise(resolve => setTimeout(resolve, 40));
          return await fetch(url, init);
        } finally {
          activeImports -= 1;
        }
      }
      return fetch(url, init);
    });
    try {
      const progress = [];
      const outcome = await executeNoteImport({
        reader: session, index: session.index, client, convertEnml: convertImportEnml, concurrency: 4,
        onProgress: entry => progress.push({ ...entry }),
      });
      expect(outcome).toMatchObject({ completed: 8, failed: 0 });
      expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(memosBefore + 8);
      expect(maxActiveImports).toBeGreaterThan(1);
      expect(maxActiveImports).toBeLessThanOrEqual(4);
      expect(progress.filter(entry => entry.phase === "notes").at(-1)).toMatchObject({
        completed: 8, total: 8,
        counts: { notebooks: { completed: 1, total: 1 }, notes: { completed: 8, total: 8 }, resources: { completed: 0, total: 0 } },
      });
    } finally { await session.close(); db.close(); }
  });

  test("Tolaria duplicate cleanup previews imported copies and only trashes after confirmation", async () => {
    const { client, db } = await target();
    const { notebook } = await client.createNotebook({ name: "Duplicate cleanup" });
    const created = [];
    for (let index = 0; index < 3; index++) {
      const { memo } = await client.createMemo({ notebookId: notebook.id, title: "Same imported note", contentMarkdown: "Body" });
      created.push(memo);
    }
    const workspaceId = db.query("SELECT workspace_id FROM memos WHERE id=?").get(created[0].id).workspace_id;
    for (const [index, memo] of created.entries()) {
      db.query(`INSERT INTO memo_import_sources (workspace_id, source, external_id, memo_id, source_updated_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .run(workspaceId, `third-party-tolaria-legacy-${index}`, "stable-note", memo.id, "2025-01-02T03:04:05.000Z", "2025-01-01T00:00:00.000Z", "2025-01-01T00:00:00.000Z");
    }
    for (const index of [0, 1]) {
      db.query(`INSERT INTO resources (id, memo_id, object_key, kind, filename, byte_size, metadata_json) VALUES (?, ?, ?, 'attachment', ?, 3, '{}')`)
        .run(`res_tolaria_dup_${index}`, created[1].id, `tolaria-dup-${index}.txt`, `file${index}.txt`);
    }
    const preview = await client.getTolariaDuplicates();
    expect(preview.total).toBe(2);
    expect(preview.groups).toMatchObject([{ title: "Same imported note", sourceUpdatedAt: "2025-01-02T03:04:05.000Z" }]);
    expect(preview.groups[0].keep).toMatchObject({ memoId: created[1].id, resourceCount: 2 });
    expect(preview.groups[0].duplicates).toHaveLength(2);
    await expect(client.trashTolariaDuplicates([preview.groups[0].keep.memoId])).rejects.toThrow();
    expect(db.query("SELECT COUNT(*) AS n FROM memos WHERE is_deleted=1").get().n).toBe(0);
    const trashed = await client.trashTolariaDuplicates(preview.groups[0].duplicates.map(memo => memo.memoId));
    expect(trashed).toEqual({ ok: true, trashed: 2 });
    expect(db.query("SELECT is_deleted FROM memos WHERE id=?").get(preview.groups[0].keep.memoId)).toEqual({ is_deleted: 0 });
    expect(db.query("SELECT COUNT(*) AS n FROM memos WHERE is_deleted=1").get().n).toBe(2);
    expect((await client.getTolariaDuplicates()).total).toBe(0);
    db.close();
  });

  test("Tolaria resume and duplicate cleanup use stable paths, not title alone", async () => {
    const { client, db } = await target();
    const { notebook } = await client.createNotebook({ name: "Tolaria path identity" });
    const workspaceId = db.query("SELECT workspace_id FROM notebooks WHERE id=?").get(notebook.id).workspace_id;
    const imported = await client.importMemos({
      importId: crypto.randomUUID(), format: "tolaria", notebookId: notebook.id,
      items: [{ externalId: "path-a", title: "Same title", contentMarkdown: "Path A" }],
    });
    expect(imported.results[0]).toMatchObject({ status: "created" });

    const differentPath = await client.importMemos({
      importId: crypto.randomUUID(), format: "tolaria", notebookId: notebook.id, resumeExisting: true,
      items: [{ externalId: "path-b", title: "Same title", contentMarkdown: "Path B" }],
    });
    expect(differentPath.results[0]).toMatchObject({ status: "created" });
    expect((await client.getTolariaDuplicates()).total).toBe(0);

    const samePathNewSource = await client.importMemos({
      importId: crypto.randomUUID(), format: "tolaria", notebookId: notebook.id, resumeExisting: true,
      items: [{ externalId: "path-a", title: "Same title", contentMarkdown: "Path A changed body" }],
    });
    expect(samePathNewSource.results[0]).toMatchObject({ status: "skipped", reason: "resumed" });
    expect(db.query("SELECT COUNT(*) AS n FROM memos WHERE title='Same title' AND is_deleted=0").get().n).toBe(2);
    db.close();
  });

  test("Tolaria preflight matches stable path IDs even when titles and times collide", async () => {
    const { client, db } = await target();
    const { notebook } = await client.createNotebook({ name: "Tolaria preview identity" });
    const importId = crypto.randomUUID();
    const imported = await client.importMemos({
      importId, format: "tolaria", notebookId: notebook.id,
      items: [{ externalId: "path-a", title: "Original title", contentMarkdown: "Path A" }],
    });
    db.query("UPDATE memos SET title = 'Renamed in EdgeEver' WHERE id = ?").run(imported.results[0].memo.id);
    const notes = [
      { externalId: "path-b", title: "Original title", updatedAt: null },
      { externalId: "path-a", title: "Original title", updatedAt: null },
    ];
    expect((await client.previewTolariaImport({ importId, notes })).existingExternalIds.sort()).toEqual(["path-a"]);
    expect((await client.previewTolariaImport({ importId: crypto.randomUUID(), notes })).existingExternalIds.sort()).toEqual(["path-a"]);
    expect((await client.previewTolariaImport({
      importId: crypto.randomUUID(),
      notes: [{ externalId: "path-b", title: "Original title", updatedAt: null }],
    })).existingExternalIds).toEqual([]);
    db.close();
  });

  test("Tolaria duplicate cleanup keeps one group when a memo has resumed and legacy mappings", async () => {
    const { client, db } = await target();
    const { notebook } = await client.createNotebook({ name: "Tolaria resumed duplicate group" });
    const items = [{ externalId: "same-path", title: "Same title", contentMarkdown: "Same body" }];
    const created = [];
    for (let index = 0; index < 2; index += 1) {
      created.push(await client.importMemos({
        importId: crypto.randomUUID(), format: "tolaria", notebookId: notebook.id, items,
      }));
    }
    const workspaceId = db.query("SELECT workspace_id FROM notebooks WHERE id=?").get(notebook.id).workspace_id;
    for (const [index, imported] of created.entries()) {
      db.query(`INSERT INTO memo_import_sources (workspace_id, source, external_id, memo_id, source_updated_at, content_hash, created_at, updated_at) VALUES (?, ?, ?, ?, NULL, NULL, ?, ?)`)
        .run(workspaceId, `third-party-tolaria-resumed-map-${index}`, "same-path", imported.results[0].memo.id, "2025-01-01T00:00:00.000Z", "2025-01-01T00:00:00.000Z");
    }
    const preview = await client.getTolariaDuplicates();
    expect(preview.total).toBe(1);
    expect(preview.groups).toHaveLength(1);
    expect(preview.groups[0]).toMatchObject({ title: "Same title" });
    expect(preview.groups[0].duplicates).toHaveLength(1);
    db.close();
  });

  test("flomo ZIP uses unified retries, new-task duplicates and local timestamps", async () => {
    const { client, db, intercept } = await target();
    const memo = `<div class="memo"><div class="time">2024-02-29 12:34:56</div><div class="content"><p><strong>flomo body</strong></p><p>正文#旅行#工作 #项目/ #️⃣ https://example.com/#fragment</p></div><div class="files"><img src="file/a.png"><img src="file/v.mp4" alt="memo image"></div></div>`;
    const files = await archive([
      { path: "export/notes.html", file: new File([`<div class="memos">${memo}${memo}</div>`], "notes.html") },
      { path: "export/file/a.png", file: new File(["image bytes"], "a.png") },
      { path: "export/file/v.mp4", file: new File(["video bytes"], "v.mp4") },
    ], "zip");
    const session = new NoteImportSession("flomo", files, new MemoryImportIndex());
    expect(await session.scan()).toMatchObject({ notes: 2, resources: 4, notebooks: 1, errors: 0 });
    const notes = await session.index.page("note");
    expect(notes[0].tags).toEqual(["旅行", "工作", "项目"]);
    expect(notes[0].createdAt).toBe(new Date(2024, 1, 29, 12, 34, 56).toISOString());
    let uploads = 0;
    intercept((url, init) => {
      if (init?.method === "POST" && new URL(url).pathname.endsWith("/resource-uploads") && ++uploads === 2) return new Response(JSON.stringify({ error: { code: "failure", message: "Controlled failure" } }), { status: 503, headers: { "Content-Type": "application/json" } });
    });
    const options = { reader: session, index: session.index, client, convertEnml: convertImportEnml };
    expect(await executeNoteImport(options)).toMatchObject({ completed: 0, failed: 1 });
    const [partial] = await session.index.page("result");
    const countBeforeRetry = db.query("SELECT COUNT(*) AS n FROM memos").get().n;
    expect(await executeNoteImport(options)).toMatchObject({ completed: 2, failed: 0, resources: 4 });
    expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(countBeforeRetry + 1);
    const saved = (await client.getMemo(partial.memo.id)).memo;
    expect(saved.contentMarkdown).toContain("**flomo body**");
    expect(saved.contentMarkdown).not.toContain("flomo-resource:");
    expect(saved.contentMarkdown).toContain("[v.mp4]");
    expect(saved.createdAt).toBe(notes[0].createdAt);
    const fresh = new NoteImportSession("flomo", files, new MemoryImportIndex());
    await fresh.scan();
    expect(await executeNoteImport({ ...options, reader: fresh, index: fresh.index })).toMatchObject({ completed: 2, failed: 0 });
    expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(countBeforeRetry + 3);
    await fresh.close(); await session.close(); db.close();
  });

  test("flomo capability rejection happens before creating destination notebooks", async () => {
    const { client, db, intercept } = await target();
    const html = '<div class="memos"><div class="memo"><div class="time">2024-01-01 00:00:00</div><div class="content">one</div></div></div>';
    const session = new NoteImportSession("flomo", [{ path: "notes.html", file: new File([html], "notes.html") }], new MemoryImportIndex());
    await session.scan();
    const before = db.query("SELECT COUNT(*) AS n FROM notebooks").get().n;
    intercept(url => new URL(url).pathname.endsWith("/imports/capabilities") ? new Response(JSON.stringify({ protocolVersion: 1, formats: ["evernote", "obsidian", "joplin"] }), { headers: { "Content-Type": "application/json" } }) : undefined);
    await expect(executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).rejects.toThrow("unsupportedImportServer");
    expect(db.query("SELECT COUNT(*) AS n FROM notebooks").get().n).toBe(before);
    await session.close(); db.close();
  });

  test("flomo inert conversion drops executable markup and unsafe link schemes", async () => {
    const html = `<div class="memos"><div class="memo"><div class="time">2024-01-01 00:00:00</div><div class="content"><p>safe</p><script>attack()</script><iframe srcdoc="bad"></iframe><a href="data:text/html,attack">label</a><a href="java&#10;script:attack()">other</a></div></div></div>`;
    const session = new NoteImportSession("flomo", [{ path: "notes.html", file: new File([html], "notes.html") }], new MemoryImportIndex());
    expect((await session.scan()).errors).toBe(0);
    const [note] = await session.index.page("note");
    const doc = await session.readNote(note.key);
    expect(doc.contentMarkdown).toContain("label");
    expect(doc.contentMarkdown).not.toMatch(/attack|data:|script:|iframe/);
    await session.close();
  });

  test("flomo skips missing attachments with warnings by default and blocks invalid dates or strict missing resources", async () => {
    const { client, db } = await target();
    const before = db.query("SELECT COUNT(*) AS n FROM memos").get().n;
    const html = `<div class="memos"><div class="memo"><div class="time">2024-02-30 12:00:00</div><div class="content">bad date</div></div><div class="memo"><div class="time">2024-02-29 12:00:00</div><div class="content">missing</div><div class="files"><img src="lost.png"></div></div></div>`;
    const session = new NoteImportSession("flomo", [{ path: "notes.html", file: new File([html], "notes.html") }], new MemoryImportIndex());
    expect(await session.scan()).toMatchObject({ notes: 1, errors: 1, warnings: 1 });
    await expect(executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).rejects.toThrow("preflightErrors");
    expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(before);
    await session.close();

    const strict = new NoteImportSession("flomo", [{ path: "notes.html", file: new File([html], "notes.html") }], new MemoryImportIndex(), crypto.randomUUID(), { skipInvalidEvernoteAttachments: false });
    expect((await strict.scan()).errors).toBeGreaterThanOrEqual(2);
    await strict.close();

    const missingOnly = `<div class="memos"><div class="memo"><div class="time">2024-02-29 12:00:00</div><div class="content">missing</div><div class="files"><img src="lost.png"></div></div></div>`;
    const smooth = new NoteImportSession("flomo", [{ path: "notes.html", file: new File([missingOnly], "notes.html") }], new MemoryImportIndex());
    expect(await smooth.scan()).toMatchObject({ notes: 1, errors: 0, warnings: 1 });
    expect((await smooth.index.page("issue")).map(item => item.code)).toEqual(["missingAttachment"]);
    expect(await executeNoteImport({ reader: smooth, index: smooth.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 1, failed: 0 });
    await smooth.close(); db.close();
  });

  for (const keepRoot of [true, false]) test(`generic Markdown imports reciprocal links and folders (keep root: ${keepRoot})`, async () => {
    const { client, db } = await target();
    const { notebook: targetNotebook } = await client.createNotebook({ name: "Migration" });
    const files = [
      ["A.md", "[计划][plan]\n\n[plan]: <项目 A/计划.markdown>"],
      ["项目 A/计划.markdown", "[Back](../A.md)\n\n![图](assets/图%201.svg)\n\n[Missing](missing.pdf)"],
      ["项目 B/计划.markdown", "Different note"],
      ["assets/图 1.svg", '<svg xmlns="http://www.w3.org/2000/svg"><text>Root</text></svg>'],
      ["项目 A/assets/图 1.svg", '<svg xmlns="http://www.w3.org/2000/svg"><text>Local</text></svg>'],
    ].map(([path, content]) => ({ path, file: new File([content], path.split("/").at(-1)), expandArchive: false }));
    const session = new NoteImportSession("markdown", files, new MemoryImportIndex(), crypto.randomUUID(), { markdownRootName: keepRoot ? "资料" : undefined });
    const before = db.query("SELECT COUNT(*) AS n FROM memos").get().n;
    expect(await session.scan()).toMatchObject({ notes: 3, notebooks: keepRoot ? 3 : 2, resources: 1, errors: 0 });
    expect(await session.index.page("issue")).toContainEqual(expect.objectContaining({ code: "missingAttachment", path: "项目 A/计划.markdown", detail: "missing.pdf" }));
    expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(before);
    const options = { reader: session, index: session.index, client, parentId: targetNotebook.id, convertEnml: convertImportEnml };
    expect(await executeNoteImport(options)).toMatchObject({ completed: 3, resources: 1, failed: 0 });
    const states = new Map((await session.index.page("result")).map(state => [state.path, state]));
    const a = states.get("A.md");
    const b = states.get("项目 A/计划.markdown");
    expect((await client.getMemo(a.memo.id)).memo.contentMarkdown).toContain(`#memo=${b.memo.id}`);
    const linked = (await client.getMemo(b.memo.id)).memo;
    expect(linked.contentMarkdown).toContain(`[Back](#memo=${a.memo.id})`);
    expect(linked.contentMarkdown).toContain("[Missing](missing.pdf)");
    expect(await (await client.getResourceBlob(b.urls["项目 A/assets/图 1.svg"])).text()).toContain("Local");
    const { notebooks } = await client.listNotebooks();
    const newRoot = keepRoot ? notebooks.find(nb => nb.name === "资料" && nb.parentId === targetNotebook.id) : targetNotebook;
    expect(a.memo.notebookId).toBe(newRoot.id);
    expect(notebooks.find(nb => nb.id === b.memo.notebookId)).toMatchObject({ name: "项目 A", parentId: newRoot.id });
    expect(await executeNoteImport(options)).toMatchObject({ completed: 3, resources: 1, failed: 0 });
    expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(before + 3);
    await session.close(); db.close();
  });

  test("generic Markdown imports local HTML images and reports missing ones", async () => {
    const { client, db } = await target();
    const { notebook } = await client.createNotebook({ name: "Destination" });
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text>Imported</text></svg>';
    const remote = '<img src="https://example.com/remote.svg" data-image-align="center" width="50%">';
    const code = '```html\n<img src="assets/example.svg">\n```';
    const body = [
      '<img src="assets/picture.svg" alt="Picture" width="400">',
      '<img src="assets/missing.svg" alt="Missing">',
      remote,
      code,
    ].join("\n\n");
    const files = [
      { path: "A.md", file: new File([body], "A.md") },
      { path: "assets/picture.svg", file: new File([svg], "picture.svg") },
    ];
    const session = new NoteImportSession("markdown", files, new MemoryImportIndex());
    expect(await session.scan()).toMatchObject({ notes: 1, resources: 1, warnings: 1, errors: 0 });
    expect(await session.index.page("issue")).toContainEqual(expect.objectContaining({
      code: "missingAttachment", path: "A.md", detail: "assets/missing.svg",
    }));
    const result = await executeNoteImport({ reader: session, index: session.index, client, parentId: notebook.id, convertEnml: convertImportEnml });
    expect(result).toMatchObject({ completed: 1, resources: 1, failed: 0 });
    const [state] = await session.index.page("result");
    const { memo } = await client.getMemo(state.memo.id);
    const imageUrl = state.urls["assets/picture.svg"];
    expect(memo.contentMarkdown).toContain(`![Picture](${imageUrl})`);
    expect(memo.contentMarkdown).toContain("![Missing](assets/missing.svg)");
    expect(memo.contentMarkdown).toContain(remote);
    expect(memo.contentMarkdown).toContain(code);
    expect(await (await client.getResourceBlob(imageUrl)).text()).toBe(svg);
    await session.close(); db.close();
  });

  test("generic Markdown can reuse preflight after cancellation before any write and deletion of the destination", async () => {
    const { client, db } = await target();
    const { notebook: original } = await client.createNotebook({ name: "Original destination" });
    const { notebook: replacement } = await client.createNotebook({ name: "Replacement destination" });
    const session = new NoteImportSession("markdown", [{ path: "A.md", file: new File(["Body"], "A.md") }], new MemoryImportIndex(), crypto.randomUUID(), { markdownRootName: "Selected folder" });
    expect(await session.scan()).toMatchObject({ notes: 1, notebooks: 1, errors: 0 });
    const options = { reader: session, index: session.index, client, parentId: original.id, convertEnml: convertImportEnml };
    const abort = new AbortController();
    expect(await executeNoteImport({
      ...options, signal: abort.signal,
      pauseSync: async () => { abort.abort(); return () => {}; },
    })).toMatchObject({ cancelled: true, completed: 0, failed: 0 });
    await client.deleteNotebook(original.id);
    await expect(executeNoteImport(options)).rejects.toThrow("missingParent");
    expect(await session.index.count("folderResult")).toBe(0);
    expect(await session.index.count("result")).toBe(0);
    expect((await client.listNotebooks()).notebooks.some(notebook => notebook.name === "Selected folder")).toBe(false);
    expect(await executeNoteImport({ ...options, parentId: replacement.id })).toMatchObject({ completed: 1, failed: 0 });
    expect((await client.listNotebooks()).notebooks).toContainEqual(expect.objectContaining({ name: "Selected folder", parentId: replacement.id }));
    await session.close(); db.close();
  });

  for (const keepRoot of [false, true]) test(`generic Markdown retains the destination after a write (keep root: ${keepRoot})`, async () => {
    const { client, db, intercept } = await target();
    const { notebook: original } = await client.createNotebook({ name: "Original destination" });
    const { notebook: replacement } = await client.createNotebook({ name: "Replacement destination" });
    const session = new NoteImportSession("markdown", [{ path: "A.md", file: new File(["Body"], "A.md") }], new MemoryImportIndex(), crypto.randomUUID(), { markdownRootName: keepRoot ? "Selected folder" : undefined });
    await session.scan();
    intercept(async (url, init) => {
      if (!new URL(url).pathname.endsWith("/imports/memos")) return fetch(url, init);
      if (keepRoot) return new Response(null, { status: 503 });
      await fetch(url, init);
      throw new TypeError("Controlled lost creation response");
    });
    const options = { reader: session, index: session.index, client, parentId: original.id, convertEnml: convertImportEnml };
    expect(await executeNoteImport(options)).toMatchObject({ completed: 0, failed: 1 });
    expect(await session.index.count("result")).toBe(0);
    intercept(null);
    await expect(executeNoteImport({ ...options, parentId: replacement.id })).rejects.toThrow("destinationChanged");
    expect(await executeNoteImport(options)).toMatchObject({ completed: 1, failed: 0 });
    const [state] = await session.index.page("result");
    const { notebooks } = await client.listNotebooks();
    expect(state.memo.notebookId).toBe(keepRoot ? notebooks.find(notebook => notebook.name === "Selected folder" && notebook.parentId === original.id)?.id : original.id);
    await session.close(); db.close();
  });

  test("generic Markdown repairs forward links after a target fails and is retried", async () => {
    const { client, db, intercept } = await target();
    const { notebook } = await client.createNotebook({ name: "Destination" });
    const files = [["A.md", "[Second](B.md)"], ["B.md", "[First](A.md)"]]
      .map(([path, content]) => ({ path, file: new File([content], path) }));
    const session = new NoteImportSession("markdown", files, new MemoryImportIndex());
    expect(await session.scan()).toMatchObject({ notes: 2, notebooks: 0, errors: 0 });
    const options = { reader: session, index: session.index, client, parentId: notebook.id, convertEnml: convertImportEnml };
    intercept((url, init) => new URL(url).pathname.endsWith("/imports/memos") && JSON.parse(init.body).items[0].title === "B"
      ? new Response(null, { status: 503 })
      : undefined);
    expect(await executeNoteImport(options)).toMatchObject({ failed: 1 });
    const [original] = await session.index.page("result");
    expect((await client.getMemo(original.memo.id)).memo.contentMarkdown).toContain("[Second](B.md)");
    intercept(null);
    expect(await executeNoteImport(options)).toMatchObject({ completed: 2, failed: 0 });
    const [a, b] = await session.index.page("result");
    expect(a.memo.id).toBe(original.memo.id);
    expect((await client.getMemo(a.memo.id)).memo.contentMarkdown).toContain(`[Second](#memo=${b.memo.id})`);
    expect((await client.getMemo(b.memo.id)).memo.contentMarkdown).toContain(`[First](#memo=${a.memo.id})`);
    await session.close(); db.close();
  });

  test("generic Markdown reports an unsupported server before creating the source folder", async () => {
    const { client, db, intercept } = await target();
    const files = [{ path: "Single.md", file: new File(["Body"], "Single.md") }];
    const session = new NoteImportSession("markdown", files, new MemoryImportIndex(), crypto.randomUUID(), { markdownRootName: "Unwritten" });
    expect(await session.scan()).toMatchObject({ notes: 1, notebooks: 1, errors: 0 });
    const notebooks = (await client.listNotebooks()).notebooks.length;
    intercept(url => new URL(url).pathname.endsWith("/imports/capabilities")
      ? Response.json({ protocolVersion: 1, formats: ["obsidian"] })
      : undefined);
    await expect(executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).rejects.toThrow("unsupportedImportServer");
    expect((await client.listNotebooks()).notebooks).toHaveLength(notebooks);
    expect((await session.index.page("result")).length).toBe(0);
    await session.close(); db.close();
  });

  test("generic Markdown preserves a concurrent edit and connects other imported notes", async () => {
    const { client, db, intercept } = await target();
    const { notebook } = await client.createNotebook({ name: "Destination" });
    const files = [["A.md", "[Second](B.md)"], ["B.md", "Target"], ["C.md", "[Second](B.md)"]].map(
      ([path, content]) => ({ path, file: new File([content], path) }),
    );
    const session = new NoteImportSession("markdown", files, new MemoryImportIndex());
    await session.scan();
    let changed = false;
    intercept(async (url, init) => {
      if (!changed && init?.method === "PATCH" && /\/memos\/[^/]+$/.test(new URL(url).pathname)) {
        changed = true;
        const id = new URL(url).pathname.split("/").at(-1);
        const { memo } = await client.getMemo(id);
        const { editSession } = await client.createMemoEditSession(id);
        await client.updateMemo(id, { contentMarkdown: "Human edit", expectedRevision: memo.revision, expectedContentHash: memo.contentHash, editSessionId: editSession.id });
      }
      return fetch(url, init);
    });
    const opts = { reader: session, index: session.index, client, parentId: notebook.id, convertEnml: convertImportEnml };
    expect(await executeNoteImport(opts)).toMatchObject({ completed: 2, failed: 1, failure: { message: "importConflict" } });
    const [a, b, c] = await session.index.page("result");
    expect((await client.getMemo(a.memo.id)).memo.contentMarkdown).toBe("Human edit");
    expect((await client.getMemo(c.memo.id)).memo.contentMarkdown).toBe(`[Second](#memo=${b.memo.id})`);
    await session.close(); db.close();
  });

  test("generic Markdown reconciles a committed link update after the response is lost", async () => {
    const { client, db, intercept } = await target();
    const { notebook } = await client.createNotebook({ name: "Destination" });
    const files = [["A.md", "[Second](B.md)"], ["B.md", "Target"]].map(
      ([path, content]) => ({ path, file: new File([content], path) }),
    );
    const session = new NoteImportSession("markdown", files, new MemoryImportIndex());
    await session.scan();
    let linkWrites = 0;
    intercept(async (url, init) => {
      const response = await fetch(url, init);
      if (init?.method === "PATCH" && /\/memos\/[^/]+$/.test(new URL(url).pathname) && ++linkWrites === 1) {
        throw new TypeError("Controlled lost response");
      }
      return response;
    });
    const opts = { reader: session, index: session.index, client, parentId: notebook.id, convertEnml: convertImportEnml };
    expect(await executeNoteImport(opts)).toMatchObject({ failed: 1, failure: { uncertain: true } });
    expect(await executeNoteImport(opts)).toMatchObject({ completed: 2, failed: 0 });
    const [a, b] = await session.index.page("result");
    expect((await client.getMemo(a.memo.id)).memo.contentMarkdown).toBe(`[Second](#memo=${b.memo.id})`);
    expect(linkWrites).toBe(1);
    await session.close(); db.close();
  });

  for (const unreferencedName of ["markdown:destinationRequired", "note:asset.txt"]) {
    test(`generic Markdown treats ${unreferencedName} as a source filename`, async () => {
      const { client, db } = await target();
      const { notebook } = await client.createNotebook({ name: "Destination" });
      const files = [["A.md", "[Attachment](asset.txt)"], ["asset.txt", "real attachment"], [unreferencedName, "unreferenced"]].map(
        ([path, content]) => ({ path, file: new File([content], path) }),
      );
      const session = new NoteImportSession("markdown", files, new MemoryImportIndex());
      expect(await session.scan()).toMatchObject({ notes: 1, resources: 1, errors: 0 });
      const opts = { reader: session, index: session.index, client, parentId: notebook.id, convertEnml: convertImportEnml };
      expect(await executeNoteImport(opts)).toMatchObject({ completed: 1, resources: 1, failed: 0 });
      const [result] = await session.index.page("result");
      expect(await (await client.getResourceBlob(result.urls["asset.txt"])).text()).toBe("real attachment");
      await session.close(); db.close();
    });
  }

  test("imports growing notebooks without recounting previously imported notes", async () => {
    for (const count of [64, 256]) {
      const { client, env } = await target();
      const queries = [];
      const prepare = env.storage.db.prepare.bind(env.storage.db);
      env.storage.db.prepare = (sql) => { queries.push(sql); return prepare(sql); };
      const session = new NoteImportSession("obsidian", Array.from({ length: count }, (_, index) => ({
        path: `Budget/note-${index}.md`, file: new File(["# Budget\n\nBody"], `note-${index}.md`),
      })), new MemoryImportIndex());
      await session.scan();
      const result = await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml });
      expect(result.completed).toBe(count);
      expect(result.failed).toBe(0);
      // Only the newly created, empty folder needs a full Notebook response.
      expect(queries.filter(sql => /COUNT\(m\.id\) AS memo_count/.test(sql))).toHaveLength(1);
      await session.close();
    }
  });

  test("creating child folders does not recount their populated parent", async () => {
    const { client, env, db } = await target();
    const { notebook: parent } = await client.createNotebook({ name: "Parent budget" });
    db.transaction(() => {
      for (let index = 0; index < 100; index++) db.query(
        "INSERT INTO memos(id,workspace_id,notebook_id,title) VALUES(?,'ws_default',?,'Existing')",
      ).run(`memo_parent_budget_${index}`, parent.id);
    })();
    let joinedMemoRows = 0;
    const prepare = env.storage.db.prepare.bind(env.storage.db);
    env.storage.db.prepare = (sql) => {
      const statement = prepare(sql);
      if (!/COUNT\(m\.id\) AS memo_count/.test(sql)) return statement;
      const bind = statement.bind.bind(statement);
      statement.bind = (...values) => {
        const bound = bind(...values), first = bound.first.bind(bound);
        bound.first = async (...args) => { const row = await first(...args); joinedMemoRows += row?.memo_count ?? 0; return row; };
        return bound;
      };
      return statement;
    };
    for (let index = 0; index < 8; index++) await client.createNotebook({ name: `Child ${index}`, parentId: parent.id });
    expect(joinedMemoRows).toBe(0);
  });

  for (const [format, fixture, kind, counts] of [
    ["evernote", "evernote", null, [3, 1, 1]],
    ["evernote", "evernote", "zip", [3, 1, 1]],
    ["obsidian", "obsidian", null, [1, 1, 2]],
    ["obsidian", "obsidian", "zip", [1, 1, 2]],
    ["joplin", "joplin", null, [2, 1, 1]],
    ["joplin", "joplin", "jex", [2, 1, 1]],
    ["joplin", "joplin-markdown", null, [2, 1, 1]],
    ["joplin", "joplin-markdown", "zip", [2, 1, 1]],
  ]) test(`${format} ${kind ?? "directory"}: preflight, import, resource readback, and timestamps`, async () => {
    const { client, db } = await target();
    const files = await fixtureFiles(fixture);
    const session = new NoteImportSession(format, kind ? await archive(files, kind) : files, new MemoryImportIndex());
    const before = db.query("SELECT COUNT(*) AS n FROM memos").get().n;
    const summary = await session.scan();
    expect(summary.errors).toBe(0);
    expect([summary.notebooks, summary.notes, summary.resources]).toEqual(counts);
    expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(before);
    const result = await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml });
    expect((await session.index.page("result", 0, 10)).map(item => item.error)).toEqual([undefined]);
    expect(result.completed).toBe(1);
    expect(result.failed).toBe(0);
    const states = await session.index.page("result", 0, 10);
    const memo = (await client.getMemo(states[0].memo.id)).memo;
    const { notebooks } = await client.listNotebooks();
    const chain = [];
    let folder = notebooks.find(item => item.id === memo.notebookId);
    while (folder) { chain.unshift(folder.name); folder = notebooks.find(item => item.id === folder.parentId); }
    const preview = await session.index.page("notebook");
    for (const [index, folder] of preview.entries()) if (folder.parentKey) {
      expect(preview.findIndex(parent => parent.key === folder.parentKey)).toBeLessThan(index);
    }
    expect(chain).toEqual(format === "evernote" ? ["工作", "项目", "资料"] : format === "obsidian" ? ["研究"] : fixture === "joplin" ? ["项目", "工作/研究"] : ["工作", "项目"]);
    expect(memo.createdAt).toBe("2020-01-02T03:04:05.000Z");
    expect(memo.updatedAt).toBe("2021-02-03T04:05:06.000Z");
    expect(memo.contentMarkdown).toContain("/api/v1/resources/");
    if (format === "obsidian") {
      expect(memo.tags).toEqual(["迁移", "资料"]);
      expect(memo.contentMarkdown).toContain("author: Test Author");
      expect(memo.contentMarkdown).toContain("`![不是图片](missing.png)`");
      expect(memo.contentMarkdown).toContain("![[missing.png]]");
    }
    if (format === "joplin") expect(memo.tags).toEqual(fixture === "joplin" ? ["研究"] : ["迁移"]);
    const rows = db.query("SELECT id, filename FROM resources WHERE memo_id = ? AND is_deleted = 0").all(memo.id);
    expect(rows).toHaveLength(counts[2]);
    for (const row of rows) {
      const blob = await client.getResourceBlob(`/api/v1/resources/${row.id}/blob`);
      expect(blob.size).toBeGreaterThan(0);
      if (row.filename.endsWith(".txt")) expect(await blob.text()).toBe("hello");
    }
    const repeated = await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml });
    expect(repeated.completed).toBe(1);
    expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(before + 1);
    await session.close();
    db.close();
  });

  test("REST import is scoped, preserves existing caller contracts, and replays a fixed key", async () => {
    const { client, db } = await target();
    expect(await client.getImportCapabilities()).toMatchObject({ protocolVersion: 1, maxBatchSize: 25 });
    const before = db.query("SELECT COUNT(*) AS n FROM memos").get().n;
    const { notebook } = await client.createNotebook({ name: "Existing" });
    const { memo } = await client.createMemo({ notebookId: notebook.id, title: "Existing", contentMarkdown: "keep" });
    const input = { importId: crypto.randomUUID(), format: "obsidian", notebookId: notebook.id, items: [{ externalId: "one", title: "Added", contentMarkdown: "new" }], dryRun: true };
    expect((await client.importMemos(input)).wouldCreate).toBe(1);
    expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(before + 1);
    input.dryRun = false;
    const first = await client.importMemos(input);
    const second = await client.importMemos(input);
    expect(first.created).toBe(1);
    expect(second.skipped).toBe(1);
    expect(second.results[0].memo.id).toBe(first.results[0].memo.id);
    expect((await client.getMemo(memo.id)).memo.contentMarkdown).toBe("keep");
    db.exec("INSERT INTO workspaces(id,name) VALUES('ws_import_foreign','Foreign'); INSERT INTO notebooks(id,workspace_id,name) VALUES('nb_import_foreign','ws_import_foreign','Foreign')");
    await expect(client.importMemos({ ...input, notebookId: "nb_import_foreign" })).rejects.toMatchObject({ status: 404 });
    db.query("UPDATE notebooks SET is_deleted=1 WHERE id=?").run(notebook.id);
    await expect(client.importMemos(input)).rejects.toMatchObject({ status: 404 });
    db.close();
  });

  test("a bound import context cannot write into a changed account", async () => {
    const { client, db } = await target();
    const capabilities = await client.getImportCapabilities();
    expect(typeof capabilities.importContext).toBe("string");
    const before = db.query("SELECT COUNT(*) AS n FROM notebooks").get().n;
    const base = servers.at(-1).url.toString();
    const changed = createEdgeEverClient({ baseUrl: base, fetch: (url, init) => {
      const headers = new Headers(init?.headers);
      headers.set("x-edgeever-import-context", "other-workspace");
      return fetch(url, { ...init, headers });
    }});
    await expect(changed.createNotebook({ name: "Must not exist" })).rejects.toThrow();
    expect(db.query("SELECT COUNT(*) AS n FROM notebooks").get().n).toBe(before);
    db.close();
  });

  test("partial attachment failure retries only missing steps and releases sync before refresh", async () => {
    const { client, db, intercept } = await target();
    const files = [
      { path: "A.md", file: new File(["# A"], "A.md") },
      { path: "B.md", file: new File(["[one](one.txt)\n\n[two](two.txt)"], "B.md") },
      { path: "C.md", file: new File(["# C"], "C.md") },
      { path: "one.txt", file: new File(["one"], "one.txt") },
      { path: "two.txt", file: new File(["two"], "two.txt") },
    ];
    const session = new NoteImportSession("obsidian", files, new MemoryImportIndex());
    expect((await session.scan()).errors).toBe(0);
    expect((await session.index.page("note")).map(note => note.path)).toEqual(["A.md", "B.md", "C.md"]);
    let uploads = 0;
    intercept((url, init) => {
      if (init?.method === "POST" && new URL(url).pathname.endsWith("/resource-uploads") && ++uploads === 2) return new Response(JSON.stringify({ error: { code: "test_failure", message: "Controlled failure" } }), { status: 503, headers: { "Content-Type": "application/json" } });
    });
    const events = [];
    const options = { reader: session, index: session.index, client, convertEnml: convertImportEnml, pauseSync: async () => { events.push("pause"); return () => { events.push("release"); }; }, refresh: async () => { expect(events.at(-1)).toBe("release"); events.push("refresh"); } };
    expect(await executeNoteImport(options)).toMatchObject({ completed: 1, failed: 1 });
    expect(db.query("SELECT title FROM memos WHERE title IN ('A','B','C') ORDER BY title").all()).toEqual([{ title: "A" }, { title: "B" }]);
    expect(await executeNoteImport(options)).toMatchObject({ completed: 3, failed: 0, resources: 2 });
    expect(db.query("SELECT COUNT(*) AS n FROM memos WHERE title IN ('A','B','C')").get().n).toBe(3);
    const b = db.query("SELECT id FROM memos WHERE title='B'").get();
    expect(db.query("SELECT COUNT(*) AS n FROM resources WHERE memo_id=?").get(b.id).n).toBe(2);
    expect(events).toEqual(["pause", "release", "refresh", "pause", "release", "refresh"]);
    await session.close(); db.close();
  });

  test("cancellation stops new note writes and still releases sync", async () => {
    const { client, db } = await target();
    const session = new NoteImportSession("obsidian", ["A", "B"].map(name => ({ path: name + ".md", file: new File([name], name + ".md") })), new MemoryImportIndex());
    await session.scan();
    const abort = new AbortController();
    let released = false;
    const result = await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml, signal: abort.signal, pauseSync: async () => () => { released = true; }, onProgress: progress => { if (progress.phase === "notes" && progress.path === "B.md") abort.abort(); } });
    expect(result).toMatchObject({ completed: 1, cancelled: true });
    expect(released).toBe(true);
    expect(db.query("SELECT COUNT(*) AS n FROM memos WHERE title='B'").get().n).toBe(0);
    await session.close(); db.close();
  });

  test(".notes blocks confirmation and missing Obsidian attachments warn by default (block when strict)", async () => {
    const notesSession = new NoteImportSession("evernote", [{ path: "bad.notes", file: new File(["not enex"], "bad.notes") }], new MemoryImportIndex());
    expect((await notesSession.scan()).errors).toBeGreaterThan(0);
    await notesSession.close();

    const obsidianFiles = [{ path: "note.md", file: new File(["![missing](lost.png)"], "note.md") }];
    const smooth = new NoteImportSession("obsidian", obsidianFiles, new MemoryImportIndex());
    expect(await smooth.scan()).toMatchObject({ notes: 1, errors: 0, warnings: 1 });
    expect((await smooth.index.page("issue")).map(item => item.code)).toEqual(["missingAttachment"]);
    await smooth.close();

    const strict = new NoteImportSession("obsidian", obsidianFiles, new MemoryImportIndex(), crypto.randomUUID(), { skipInvalidEvernoteAttachments: false });
    expect((await strict.scan()).errors).toBeGreaterThan(0);
    await strict.close();
  });
  test("cleanup failure still refreshes committed notes after releasing sync", async () => {
    const { client, db } = await target();
    const session = new NoteImportSession("obsidian", [{ path: "note.md", file: new File(["Body"], "note.md") }], new MemoryImportIndex());
    await session.scan();
    const finish = session.finishReading, events = [];
    session.finishReading = async () => { events.push("finish"); throw new Error("importWorkerFailed"); };
    try {
      await expect(executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml, pauseSync: async () => () => { events.push("release"); }, refresh: async () => { events.push("refresh"); } })).rejects.toThrow("importWorkerFailed");
      expect(events).toEqual(["release", "finish", "refresh"]);
      const [state] = await session.index.page("result");
      expect(state.complete).toBe(true);
      expect((await client.getMemo(state.memo.id)).memo.contentMarkdown).toBe("Body");
    } finally { session.finishReading = finish; await session.close(); db.close(); }
  });

  for (const selectedParent of [true, false]) test(`source folder __destination preserves ${selectedParent ? "selected-parent hierarchy" : "top-level retries"}`, async () => {
    const { client, db, intercept } = await target();
    const files = await fixtureFiles("evernote");
    files[0].path = "__destination.enex";
    const session = new NoteImportSession("evernote", files, new MemoryImportIndex());
    expect(await session.scan()).toMatchObject({ notes: 1, notebooks: 1, errors: 0 });
    const parentId = selectedParent ? (await client.createNotebook({ name: "Chosen parent" })).notebook.id : null;
    const before = db.query("SELECT COUNT(*) AS n FROM memos").get().n;
    const options = { reader: session, index: session.index, client, parentId, convertEnml: convertImportEnml };
    if (!selectedParent) {
      intercept((url, init) => init?.method === "POST" && new URL(url).pathname.endsWith("/imports/memos") ? new Response(JSON.stringify({ error: { code: "test_failure", message: "Controlled rejection" } }), { status: 503, headers: { "Content-Type": "application/json" } }) : undefined);
      expect(await executeNoteImport(options)).toMatchObject({ completed: 0, failed: 1 });
      intercept(null);
    }
    expect(await executeNoteImport(options)).toMatchObject({ completed: 1, failed: 0 });
    const [state] = await session.index.page("result");
    const memo = (await client.getMemo(state.memo.id)).memo;
    const folders = (await client.listNotebooks()).notebooks.filter(folder => folder.name === "__destination");
    expect(folders).toHaveLength(1);
    expect(folders[0]).toMatchObject({ id: memo.notebookId, parentId });
    expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(before + 1);
    await session.close(); db.close();
  });

  test("a concurrent human edit is not overwritten by link rewriting", async () => {
    const { client, db, intercept } = await target();
    const session = new NoteImportSession("obsidian", await fixtureFiles("obsidian"), new MemoryImportIndex());
    await session.scan();
    let changed = false;
    intercept(async (url, init) => {
      if (!changed && init?.method === "POST" && new URL(url).pathname.endsWith("/edit-sessions")) {
        changed = true;
        const id = new URL(url).pathname.split("/").at(-2);
        const { memo } = await client.getMemo(id);
        const { editSession } = await client.createMemoEditSession(id);
        await client.updateMemo(id, { contentMarkdown: "Human edit", expectedRevision: memo.revision, expectedContentHash: memo.contentHash, editSessionId: editSession.id });
      }
      return fetch(url, init);
    });
    const outcome = await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml });
    expect(outcome).toMatchObject({ completed: 0, failed: 1, failure: { message: "importConflict" } });
    const [state] = await session.index.page("result");
    expect((await client.getMemo(state.memo.id)).memo.contentMarkdown).toBe("Human edit");
    await session.close(); db.close();
  });

  test("a lost final response is reconciled without duplicating the note or attachments", async () => {
    const { client, db, intercept } = await target();
    const session = new NoteImportSession("obsidian", await fixtureFiles("obsidian"), new MemoryImportIndex());
    await session.scan();
    let lost = false;
    intercept(async (url, init) => {
      const response = await fetch(url, init);
      if (!lost && init?.method === "PATCH" && /\/memos\/[^/]+$/.test(new URL(url).pathname)) {
        lost = true;
        throw new TypeError("Controlled lost response");
      }
      return response;
    });
    const options = { reader: session, index: session.index, client, convertEnml: convertImportEnml };
    expect(await executeNoteImport(options)).toMatchObject({ completed: 0, failed: 1, failure: { uncertain: true } });
    const count = db.query("SELECT COUNT(*) AS n FROM resources").get().n;
    expect(await executeNoteImport(options)).toMatchObject({ completed: 1, failed: 0 });
    expect(db.query("SELECT COUNT(*) AS n FROM resources").get().n).toBe(count);
    await session.close(); db.close();
  });

  test("a missing but in-root relative reference is reported as missing, not an escape", async () => {
    const session = new NoteImportSession("obsidian", [{ path: "folder/note.md", file: new File(["[file](../missing.txt)"], "note.md") }], new MemoryImportIndex());
    await session.scan();
    expect((await session.index.page("issue")).map(item => item.code)).toContain("missingAttachment");
    await session.close();
  });

  test("cancelling an incomplete note retains its result without a transport error", async () => {
    const { client, db } = await target();
    const session = new NoteImportSession("obsidian", [
      { path: "note.md", file: new File(["[file](file.txt)"], "note.md") },
      { path: "file.txt", file: new File(["hello"], "file.txt") },
    ], new MemoryImportIndex());
    await session.scan();
    const abort = new AbortController();
    const outcome = await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml, signal: abort.signal, onProgress: progress => { if (progress.phase === "resources") abort.abort(); } });
    expect(outcome).toMatchObject({ cancelled: true, completed: 0, failure: { message: "incomplete" } });
    const [state] = await session.index.page("result");
    expect(state).toMatchObject({ complete: false, error: "incomplete" });
    expect((await client.getMemo(state.memo.id)).memo).toBeDefined();
    await session.close(); db.close();
  });

  for (const format of ["evernote", "obsidian", "joplin"]) test(`${format}: extra tags are ignored without blocking import or idempotent retry`, async () => {
    const { client, db, intercept } = await target();
    const count = format === "obsidian" ? 130 : 30;
    const tags = Array.from({ length: count }, (_, i) => `tag${i}`);
    const rawTags = ["  ", "#", "##", " tag0 ", "###tag0", "#tag0", ...tags.slice(1), "tag1"];
    let files;
    if (format === "evernote") {
      files = await fixtureFiles("evernote");
      files = await Promise.all(files.map(async input => ({ ...input, file: new File([(await input.file.text()).replace("<tag>研究</tag>", rawTags.map(tag => `<tag>${tag}</tag>`).join(""))], input.file.name) })));
    } else if (format === "joplin") {
      files = (await fixtureFiles("joplin")).filter(input => !/^(4444|5555)/.test(input.path));
      for (const [i, tag] of rawTags.entries()) {
        const tagId = (1000 + i).toString(16).padStart(32, "0");
        const associationId = (2000 + i).toString(16).padStart(32, "0");
        files.push({ path: tagId + ".md", file: new File([`${tag}\n\nid: ${tagId}\ntype_: 5\n`], tagId + ".md") });
        files.push({ path: associationId + ".md", file: new File([`\n\nid: ${associationId}\nnote_id: 22222222222222222222222222222222\ntag_id: ${tagId}\ntype_: 6\n`], associationId + ".md") });
      }
    } else {
      files = [{ path: "Tags.md", file: new File([`---\ntitle: Tags\ntags: ${JSON.stringify(rawTags)}\ncreated: 2020-01-02T03:04:05Z\nupdated: 2021-02-03T04:05:06Z\n---\n\nBody`], "Tags.md") }];
    }
    const session = new NoteImportSession(format, files, new MemoryImportIndex());
    const summary = await session.scan();
    expect(summary.errors).toBe(0);
    const warning = (await session.index.page("issue")).find(issue => issue.code === "ignoredTags");
    expect(warning).toMatchObject({ severity: "warning", detail: String(count - 24) });
    expect((await session.index.page("note"))[0].tags).toEqual(tags.slice(0, 24));
    const before = db.query("SELECT COUNT(*) AS n FROM memos").get().n;
    let lost = false;
    if (format === "obsidian") intercept(async (url, init) => {
      const response = await fetch(url, init);
      if (!lost && init?.method === "POST" && new URL(url).pathname.endsWith("/imports/memos")) {
        lost = true;
        throw new TypeError("Controlled lost create response");
      }
      return response;
    });
    const options = { reader: session, index: session.index, client, convertEnml: convertImportEnml };
    const first = await executeNoteImport(options);
    if (format === "obsidian") expect(first).toMatchObject({ completed: 0, failed: 1, failure: { uncertain: true } });
    else expect(first).toMatchObject({ completed: 1, failed: 0 });
    expect(await executeNoteImport(options)).toMatchObject({ completed: 1, failed: 0 });
    const [state] = await session.index.page("result");
    expect((await client.getMemo(state.memo.id)).memo.tags).toEqual(tags.slice(0, 24));
    expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(before + 1);
    await session.close(); db.close();
  });

  test("an uncertain attachment commit stays blocked across repeated retries", async () => {
    const { client, db, intercept } = await target();
    const session = new NoteImportSession("obsidian", [
      { path: "note.md", file: new File(["[file](file.txt)"], "note.md") },
      { path: "file.txt", file: new File(["hello"], "file.txt") },
    ], new MemoryImportIndex());
    await session.scan();
    let lost = false;
    intercept(async (url, init) => {
      const response = await fetch(url, init);
      if (!lost && init?.method === "POST" && new URL(url).pathname.endsWith("/complete")) {
        lost = true; throw new TypeError("Lost attachment commit response");
      }
      return response;
    });
    const uncertain = [], counts = [];
    for (let retry = 0; retry < 3; retry++) {
      await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml });
      uncertain.push((await session.index.page("result"))[0].uncertain);
      counts.push(db.query("SELECT COUNT(*) AS n FROM resources WHERE memo_id=?").get((await session.index.page("result"))[0].memo.id).n);
    }
    expect(counts).toEqual([1, 1, 1]);
    expect(uncertain).toEqual([true, true, true]);
    await session.close(); db.close();
  });

  for (const exit of ["failure", "cancel"]) test(`partial folder ${exit} refreshes after releasing sync before any note exists`, async () => {
    const { client, db, intercept } = await target();
    const session = new NoteImportSession("obsidian", [{ path: "Parent/Child/note.md", file: new File(["body"], "note.md") }], new MemoryImportIndex());
    await session.scan();
    let folders = 0;
    intercept((url, init) => {
      if (exit === "failure" && init?.method === "POST" && new URL(url).pathname.endsWith("/notebooks") && ++folders === 2) return new Response(JSON.stringify({ error: { code: "test_failure", message: "Folder failure" } }), { status: 503, headers: { "Content-Type": "application/json" } });
    });
    const abort = new AbortController(), events = [];
    const options = { reader: session, index: session.index, client, signal: abort.signal, convertEnml: convertImportEnml,
      pauseSync: async () => { events.push("pause"); return () => events.push("release"); },
      refresh: async () => { events.push("refresh"); expect((await client.listNotebooks()).notebooks.some(n => n.name === "Parent")).toBe(true); },
      onProgress: progress => { if (exit === "cancel" && progress.phase === "folders" && progress.completed === 1) abort.abort(); },
    };
    if (exit === "failure") await expect(executeNoteImport(options)).rejects.toThrow("Folder failure");
    else expect(await executeNoteImport(options)).toMatchObject({ cancelled: true, completed: 0 });
    expect(events).toEqual(["pause", "release", "refresh"]);
    expect(db.query("SELECT COUNT(*) AS n FROM notebooks WHERE name='Parent'").get().n).toBe(1);
    await session.close(); db.close();
  });

  test("failed resource mapping persistence cannot cause a duplicate commit on retry", async () => {
    const { client, db, intercept } = await target();
    let committed = false;
    class FailingIndex extends MemoryImportIndex {
      async put(kind, key, value) {
        if (committed && kind === "result") throw new DOMException("Mapping write failed", "QuotaExceededError");
        return super.put(kind, key, structuredClone(value));
      }
      async get(kind, key) { return structuredClone(await super.get(kind, key)); }
      async page(...args) { return structuredClone(await super.page(...args)); }
    }
    const session = new NoteImportSession("obsidian", [
      { path: "note.md", file: new File(["[file](file.txt)"], "note.md") },
      { path: "file.txt", file: new File(["hello"], "file.txt") },
    ], new FailingIndex());
    await session.scan();
    intercept(async (url, init) => {
      const response = await fetch(url, init);
      if (init?.method === "POST" && new URL(url).pathname.endsWith("/complete")) committed = true;
      return response;
    });
    const options = { reader: session, index: session.index, client, convertEnml: convertImportEnml };
    await expect(executeNoteImport(options)).rejects.toThrow("Mapping write failed");
    committed = false;
    expect((await session.index.page("result"))[0].uncertain).toBe(true);
    await executeNoteImport(options);
    expect(db.query("SELECT COUNT(*) AS n FROM resources WHERE memo_id=?").get((await session.index.page("result"))[0].memo.id).n).toBe(1);
    await session.close(); db.close();
  });

  for (const phase of ["before", "after"]) test(`folder persistence failure ${phase} creation cannot duplicate the directory`, async () => {
    const { client, db, intercept } = await target();
    let quota = phase === "before";
    class FailingIndex extends MemoryImportIndex {
      async put(kind, key, value) {
        if (quota && kind === "folderResult" && key.startsWith("folder:")) throw new DOMException("Folder mapping write failed", "QuotaExceededError");
        return super.put(kind, key, structuredClone(value));
      }
      async get(...args) { return structuredClone(await super.get(...args)); }
      async page(...args) { return structuredClone(await super.page(...args)); }
    }
    const session = new NoteImportSession("obsidian", [{ path: "Quota folder/note.md", file: new File(["Body"], "note.md") }], new FailingIndex());
    await session.scan();
    intercept(async (url, init) => {
      const response = await fetch(url, init);
      if (phase === "after" && init?.method === "POST" && new URL(url).pathname.endsWith("/notebooks") && response.ok) quota = true;
      return response;
    });
    const options = { reader: session, index: session.index, client, convertEnml: convertImportEnml };
    await expect(executeNoteImport(options)).rejects.toThrow("Folder mapping write failed");
    expect(db.query("SELECT COUNT(*) AS n FROM notebooks WHERE name='Quota folder'").get().n).toBe(phase === "before" ? 0 : 1);
    quota = false;
    if (phase === "before") expect(await executeNoteImport(options)).toMatchObject({ completed: 1, failed: 0 });
    else {
      expect(await session.index.get("folderResult", "folder:Quota folder")).toMatchObject({ uncertain: true });
      await expect(executeNoteImport(options)).rejects.toThrow("uncertainNotebook");
    }
    expect(db.query("SELECT COUNT(*) AS n FROM notebooks WHERE name='Quota folder'").get().n).toBe(1);
    await session.close(); db.close();
  });

  test("duplicate ENEX resources leave no chunks after releasing their note", async () => {
    const { client, db } = await target();
    const resource = '<resource><data encoding="base64">aGVsbG8=</data><mime>text/plain</mime><resource-attributes><file-name>file.txt</file-name></resource-attributes></resource>';
    const enex = `<en-export><note><title>Duplicate resources</title><content><![CDATA[<en-note>Body</en-note>]]></content><created>20200101T000000Z</created><updated>20200102T000000Z</updated>${resource}${resource}</note></en-export>`;
    const session = new NoteImportSession("evernote", [{ path: "notes.enex", file: new File([enex], "notes.enex") }], new MemoryImportIndex());
    expect(await session.scan()).toMatchObject({ notes: 1, resources: 1, errors: 0 });
    const release = session.releaseNote.bind(session), chunksAfterRelease = [];
    session.releaseNote = async note => { await release(note); chunksAfterRelease.push(await session.index.count("chunk")); };
    expect(await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 1, resources: 1 });
    expect(chunksAfterRelease).toEqual([0]);
    const [state] = await session.index.page("result");
    expect(await (await client.getResourceBlob(Object.values(state.urls)[0])).text()).toBe("hello");
    await session.close(); db.close();
  });

  test("unreadable encrypted ZIP entries finish preflight instead of hanging", async () => {
    const writer = new ZipWriter(new Uint8ArrayWriter(), { password: "fixture-password", useWebWorkers: false });
    await writer.add("note.md", new Uint8ArrayReader(new TextEncoder().encode("Encrypted note")));
    const session = new NoteImportSession("obsidian", [{ path: "vault.zip", file: new File([await writer.close()], "vault.zip") }], new MemoryImportIndex());
    try {
      expect((await session.scan()).errors).toBeGreaterThan(0);
      expect((await session.index.page("issue")).some(issue => issue.code === "invalidArchive")).toBe(true);
    } finally { await session.close(); }
  }, 3000);

  test("ZIP initialization cancellation settles its pending byte read", async () => {
    const session = new NoteImportSession("obsidian", await archive([{ path: "note.md", file: new File(["Body"], "note.md") }], "zip"), new MemoryImportIndex());
    await session.sources.scan();
    const [entry] = await session.index.page("entry"), abort = new AbortController();
    const bytes = session.sources.bytes(entry, abort.signal), pending = bytes.next();
    abort.abort();
    try { await expect(pending).rejects.toThrow(); }
    finally { await bytes.return(); await session.close(); }
  }, 3000);

  for (const name of ["toString", "constructor", "__proto__", "file.constructor"]) test(`legal prototype-like resource ${name} uploads and retries without duplication`, async () => {
    const { client, db, intercept } = await target();
    class CloningIndex extends MemoryImportIndex {
      async put(kind, key, value) { return super.put(kind, key, structuredClone(value)); }
      async get(...args) { return structuredClone(await super.get(...args)); }
      async page(...args) { return structuredClone(await super.page(...args)); }
    }
    const session = new NoteImportSession("obsidian", [
      { path: "note.md", file: new File([`[file](${name})`], "note.md") },
      { path: name, file: new File(["Attachment bytes"], name) },
    ], new CloningIndex());
    expect(await session.scan()).toMatchObject({ notes: 1, resources: 1, errors: 0 });
    let rejected = false;
    intercept((url, init) => {
      if (!rejected && init?.method === "PATCH" && /\/memos\/[^/]+$/.test(new URL(url).pathname)) {
        rejected = true;
        return new Response(JSON.stringify({ error: { code: "test_unavailable", message: "Try later" } }), { status: 503, headers: { "Content-Type": "application/json" } });
      }
    });
    const options = { reader: session, index: session.index, client, convertEnml: convertImportEnml };
    expect(await executeNoteImport(options)).toMatchObject({ completed: 0, failed: 1 });
    expect(await executeNoteImport(options)).toMatchObject({ completed: 1, failed: 0, resources: 1 });
    const [state] = await session.index.page("result");
    expect(Object.hasOwn(state.urls, name)).toBe(true);
    expect((await client.getMemo(state.memo.id)).memo.contentMarkdown).toBe(`[file](${state.urls[name]})`);
    expect(db.query("SELECT COUNT(*) AS n FROM resources WHERE memo_id=?").get(state.memo.id).n).toBe(1);
    expect(await (await client.getResourceBlob(state.urls[name])).text()).toBe("Attachment bytes");
    await session.close(); db.close();
  });

  test("completed large-note results retain version baselines instead of full bodies", async () => {
    const { client, db } = await target();
    const body = "x".repeat(1024 * 1024) + "\n\n[file](file.txt)";
    const session = new NoteImportSession("obsidian", [
      { path: "Memory/first.md", file: new File([body], "first.md") },
      { path: "Memory/second.md", file: new File([body], "second.md") },
      { path: "Memory/file.txt", file: new File(["Attachment bytes"], "file.txt") },
    ], new MemoryImportIndex());
    expect((await session.scan()).errors).toBe(0);
    expect(await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 2, resources: 2 });
    const states = await session.index.page("result");
    for (const state of states) {
      expect(state.memo).not.toHaveProperty("contentMarkdown");
      expect(state.memo).not.toHaveProperty("contentJson");
      expect(state.memo).not.toHaveProperty("contentText");
      expect(state.intendedMarkdown).toBeUndefined();
    }
    expect(JSON.stringify(states).length).toBeLessThan(8192);
    await session.close(); db.close();
  });

  test("Evernote todo labels and adjacent paragraphs survive real import", async () => {
    const { client, db } = await target();
    const files = await fixtureFiles("evernote");
    const enml = '<en-note><div><en-todo checked="true"/>完成</div><div><en-todo checked="false"/>未完成</div><div>尾文</div></en-note>';
    files[0].file = new File([(await files[0].file.text()).replace(/<content><!\[CDATA\[[\s\S]*?\]\]><\/content>/, `<content><![CDATA[${enml}]]></content>`)], files[0].file.name);
    const session = new NoteImportSession("evernote", files, new MemoryImportIndex());
    expect((await session.scan()).errors).toBe(0);
    await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml });
    const [state] = await session.index.page("result");
    const { memo } = await client.getMemo(state.memo.id);
    expect(memo.contentMarkdown).toContain("- [x] 完成");
    expect(memo.contentMarkdown).toContain("- [ ] 未完成");
    expect(memo.contentMarkdown).toContain("尾文");
    await session.close(); db.close();
  });

  test("ENML linked images retain outer links through saved documents", async () => {
    const { client, db } = await target();
    const data = await readFile(new URL("./fixtures/note-import/real-apps/assets/样本 图.png", import.meta.url));
    const hash = new Bun.CryptoHasher("md5").update(data).digest("hex");
    const links = [
      { href: "https://example.com/full", title: "Full image", alt: "Direct image" },
      { href: "https://example.com/details?view=full#photo", title: "Details", alt: "Nested image" },
    ];
    const media = alt => `<en-media type="image/png" hash="${hash}" alt="${alt}"/>`;
    const enml = `<en-note><a href="${links[0].href}" title="${links[0].title}">${media(links[0].alt)}</a><div>Before <a href="${links[1].href}" title="${links[1].title}"><span>${media(links[1].alt)}</span></a> after</div></en-note>`;
    const enex = `<en-export><note><title>Linked images</title><content><![CDATA[${enml}]]></content><created>20200102T030405Z</created><updated>20210203T040506Z</updated><resource><data encoding="base64">${data.toString("base64")}</data><mime>image/png</mime><resource-attributes><file-name>linked.png</file-name></resource-attributes></resource></note></en-export>`;
    const session = new NoteImportSession("evernote", [{ path: "linked.enex", file: new File([enex], "linked.enex") }], new MemoryImportIndex());
    try {
      expect(await session.scan()).toMatchObject({ notes: 1, resources: 1, errors: 0, warnings: 0 });
      expect(await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 1, failed: 0, resources: 1 });
      const [state] = await session.index.page("result");
      const imageUrl = Object.values(state.urls)[0];
      const checkImages = doc => {
        const images = [];
        const visit = node => { if (node.type === "image") images.push(node.attrs); node.content?.forEach(visit); };
        visit(doc);
        expect(images).toHaveLength(links.length);
        for (const [index, link] of links.entries()) expect(images[index]).toMatchObject({ src: imageUrl, alt: link.alt, link: { href: link.href, title: link.title } });
      };
      const { memo } = await client.getMemo(state.memo.id);
      checkImages(memo.contentJson);
      checkImages(markdownToDoc(docToMarkdown(memo.contentJson)));
      expect(memo.contentMarkdown).not.toContain("evernote-resource:");
      const edited = structuredClone(memo.contentJson);
      edited.content.push({ type: "paragraph", content: [{ type: "text", text: "Edited after import" }] });
      const { editSession } = await client.createMemoEditSession(memo.id);
      await client.updateMemo(memo.id, { contentJson: edited, contentMarkdown: docToMarkdown(edited), expectedRevision: memo.revision, expectedContentHash: memo.contentHash, editSessionId: editSession.id });
      const reopened = (await client.getMemo(memo.id)).memo;
      checkImages(reopened.contentJson);
      expect(reopened.contentMarkdown).toContain("Edited after import");
      const blob = await client.getResourceBlob(imageUrl);
      expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array(data));
    } finally { await session.close(); db.close(); }
  }, 30_000);

  for (const format of ["obsidian", "joplin"]) test(`${format}: external URIs survive preflight and real import`, async () => {
    const { client, db } = await target();
    const body = "---\ncreated: 2020-01-02T03:04:05Z\nupdated: 2021-02-03T04:05:06Z\n---\n\n[FTP](ftp://example.com/file)\n\n[Vault](obsidian://open?vault=Demo&file=Note)";
    const session = new NoteImportSession(format, [{ path: "external.md", file: new File([body], "external.md") }], new MemoryImportIndex());
    try {
      const before = db.query("SELECT COUNT(*) AS n FROM memos").get().n;
      expect(await session.scan()).toMatchObject({ notes: 1, resources: 0, errors: 0, warnings: 0 });
      expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(before);
      expect(await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 1, failed: 0, resources: 0 });
      const [state] = await session.index.page("result");
      expect((await client.getMemo(state.memo.id)).memo.contentMarkdown).toBe(body);
      expect(state.urls).toEqual({});
      expect(db.query("SELECT COUNT(*) AS n FROM resources WHERE memo_id=?").get(state.memo.id).n).toBe(0);
    } finally { await session.close(); db.close(); }
  }, 30_000);

  test("nested links, labels, titles and referenced definitions retain Markdown structure", async () => {
    const { client, db } = await target();
    const body = '[![thumb](assets/image.svg "Preview")](assets/manual.txt "Document")\n\n[section [A]](assets/manual.txt "See manual")\n\n[`code label`](assets/manual.txt)\n\n![reference][image]\n\n[image][]\n\n[image]\n\n[image]: assets/image.svg "Ref title"\n[unused]: missing.png\n\n`![code](missing.png)`';
    const session = new NoteImportSession("obsidian", [
      { path: "note.md", file: new File([body], "note.md") },
      { path: "assets/image.svg", file: new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], "image.svg") },
      { path: "assets/manual.txt", file: new File(["manual"], "manual.txt") },
    ], new MemoryImportIndex());
    expect((await session.scan()).errors).toBe(0);
    expect(await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 1, resources: 2 });
    const [state] = await session.index.page("result");
    const { memo } = await client.getMemo(state.memo.id);
    const image = state.urls["assets/image.svg"], manual = state.urls["assets/manual.txt"];
    expect(memo.contentMarkdown).toContain(`[![thumb](${image} "Preview")](${manual} "Document")`);
    expect(memo.contentMarkdown).toContain(`[section [A]](${manual} "See manual")`);
    expect(memo.contentMarkdown).toContain('[`code label`](' + manual + ')');
    expect(memo.contentMarkdown).toContain('![reference][image]');
    expect(memo.contentMarkdown).toContain('[image][]');
    expect(memo.contentMarkdown).toContain('\n\n[image]\n');
    expect(memo.contentMarkdown).toContain(`[image]: ${image} "Ref title"`);
    expect(memo.contentMarkdown).toContain('[unused]: missing.png');
    expect(memo.contentMarkdown).toContain('`![code](missing.png)`');
    const nodes = [];
    const visit = node => { nodes.push(node); node.content?.forEach(visit); };
    visit(memo.contentJson);
    expect(nodes.filter(node => node.type === "image").map(node => node.attrs.src)).toEqual([image, image]);
    expect(nodes.some(node => node.type === "image" && node.attrs.alt === "thumb")).toBe(true);
    expect(nodes.find(node => node.type === "image" && node.attrs.alt === "thumb").attrs.link).toEqual({ href: manual, title: "Document" });
    const edited = structuredClone(memo.contentJson);
    edited.content.push({ type: "paragraph", content: [{ type: "text", text: "Edited after import" }] });
    const { editSession } = await client.createMemoEditSession(memo.id);
    await client.updateMemo(memo.id, { contentJson: edited, contentMarkdown: docToMarkdown(edited), expectedRevision: memo.revision, expectedContentHash: memo.contentHash, editSessionId: editSession.id });
    const reopened = (await client.getMemo(memo.id)).memo;
    expect(reopened.contentMarkdown).toContain(`[![thumb](${image} "Preview")](${manual} "Document")`);
    expect(reopened.contentMarkdown).toContain("Edited after import");
    await session.close(); db.close();
  });

  for (const kind of ["zip", "jex"]) test(`directory ${kind} attachment is not expanded as another import`, async () => {
    const { client, db } = await target();
    const [container] = await archive([{ path: "inside.md", file: new File(["Inside archive, not a note to import"], "inside.md") }], kind);
    const path = `assets/bundle.${kind}`;
    const session = new NoteImportSession("obsidian", [
      { path: "notes/main.md", file: new File([`[bundle](../${path})`], "main.md"), expandArchive: false },
      { path, file: container.file, expandArchive: false },
    ], new MemoryImportIndex());
    expect(await session.scan()).toMatchObject({ errors: 0, notes: 1, notebooks: 1, resources: 1 });
    expect(await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 1, resources: 1 });
    const [state] = await session.index.page("result");
    expect(new Uint8Array(await (await client.getResourceBlob(state.urls[path])).arrayBuffer())).toEqual(new Uint8Array(await container.file.arrayBuffer()));
    await session.close(); db.close();
  });

  test("Vault-root folder paths win collisions and Wiki percent names remain literal", async () => {
    const { client, db } = await target();
    const session = new NoteImportSession("obsidian", [
      { path: "notes/main.md", file: new File(['![[assets/diagram.svg]]\n\n![MD](assets/diagram.svg)\n\n![[100% ready.svg]]'], "main.md") },
      { path: "assets/diagram.svg", file: new File(['<svg xmlns="http://www.w3.org/2000/svg"><text>ROOT</text></svg>'], "diagram.svg") },
      { path: "notes/assets/diagram.svg", file: new File(['<svg xmlns="http://www.w3.org/2000/svg"><text>LOCAL</text></svg>'], "diagram.svg") },
      { path: "100% ready.svg", file: new File(['<svg xmlns="http://www.w3.org/2000/svg"><text>Percent</text></svg>'], "100% ready.svg") },
    ], new MemoryImportIndex(), crypto.randomUUID(), { includeUnreferencedAttachments: false });
    expect(await session.scan()).toMatchObject({ errors: 0, notes: 1, resources: 2 });
    expect(await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 1, resources: 2 });
    const [state] = await session.index.page("result");
    expect(await (await client.getResourceBlob(state.urls["assets/diagram.svg"])).text()).toContain("ROOT");
    expect(await (await client.getResourceBlob(state.urls["100% ready.svg"])).text()).toContain("Percent");
    await session.close(); db.close();
  });

  test("Wiki PDF embeds and escaped fragments become consumable attachment links", async () => {
    const { client, db } = await target();
    const session = new NoteImportSession("obsidian", [
      { path: "note.md", file: new File(['![[paper.pdf#page=3]]\n\n[pdf](paper.pdf#name\\)value)'], "note.md") },
      { path: "paper.pdf", file: new File(["%PDF-1.4\n%%EOF"], "paper.pdf") },
    ], new MemoryImportIndex());
    expect((await session.scan()).errors).toBe(0);
    await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml });
    const [state] = await session.index.page("result");
    const { memo } = await client.getMemo(state.memo.id);
    expect(memo.contentMarkdown).toContain(`[paper.pdf](${state.urls["paper.pdf"]}#page=3)`);
    expect(memo.contentMarkdown).toContain(`[pdf](${state.urls["paper.pdf"]}#name%29value)`);
    expect(JSON.stringify(markdownToDoc(memo.contentMarkdown))).not.toContain('"type":"image"');
    await session.close(); db.close();
  });

  test("invalid calendar dates warn instead of inventing another original date", async () => {
    const session = new NoteImportSession("joplin", [{ path: "note.md", file: new File(['---\ncreated: 2021-02-30T00:00:00Z\nupdated: 2020-02-29T08:00:00+08:00\n---\n\nBody'], "note.md") }], new MemoryImportIndex());
    expect((await session.scan()).errors).toBe(0);
    const [note] = await session.index.page("note");
    expect(note.createdAt).toBeUndefined();
    expect(note.updatedAt).toBe("2020-02-29T00:00:00.000Z");
    expect((await session.index.page("issue")).some(issue => issue.code === "invalidTime")).toBe(true);
    await session.close();
  });

  test("renamed Joplin RAW entries are not imported again as Markdown", async () => {
    const { client, db } = await target();
    const files = await fixtureFiles("joplin");
    const note = files.find(entry => entry.path === "22222222222222222222222222222222.md");
    note.path = "Renamed.md";
    const session = new NoteImportSession("joplin", files, new MemoryImportIndex());
    expect(await session.scan()).toMatchObject({ notes: 1, notebooks: 2, resources: 1, errors: 0 });
    expect(await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 1, resources: 1 });
    await session.close(); db.close();
  });

  for (const rawShaped of [false, true]) test(`RAW Markdown attachment ${rawShaped ? "with record-shaped content" : "with a large body"} is not scanned as a note`, async () => {
    const { client, db } = await target();
    const noteId = "11111111111111111111111111111111", resourceId = "33333333333333333333333333333333";
    const attachment = rawShaped ? "Attached exported note\n\nAttachment text\n\nid: 77777777777777777777777777777777\nparent_id: \ntype_: 1\n" : "# Attached Markdown\n" + "x".repeat(1024 * 1024);
    const session = new NoteImportSession("joplin", [
      { path: `${noteId}.md`, file: new File([`Root\n\n[file](:/${resourceId})\n\nid: ${noteId}\nparent_id: \ntype_: 1\n`], `${noteId}.md`) },
      { path: `${resourceId}.md`, file: new File([`attached.md\n\nid: ${resourceId}\nmime: text/markdown\nfile_extension: md\ntype_: 4\n`], `${resourceId}.md`) },
      { path: `_resources/${resourceId}.md`, file: new File([attachment], `${resourceId}.md`) },
    ], new MemoryImportIndex());
    const text = session.sources.text.bind(session.sources), attachmentReads = [];
    session.sources.text = async (entry, ...args) => { if (entry.path.startsWith("_resources/")) attachmentReads.push(entry.path); return text(entry, ...args); };
    expect(await session.scan()).toMatchObject({ notes: 1, resources: 1, errors: 0 });
    expect(attachmentReads).toEqual([]);
    expect(await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 1, resources: 1 });
    const [state] = await session.index.page("result");
    expect(await (await client.getResourceBlob(Object.values(state.urls)[0])).text()).toBe(attachment);
    await session.close(); db.close();
  });

  test("a resource-shaped Markdown path without a RAW descriptor remains a note", async () => {
    const { client, db } = await target();
    const name = "33333333333333333333333333333333.md";
    const session = new NoteImportSession("joplin", [{ path: `_resources/${name}`, file: new File(["# A real Markdown note"], name) }], new MemoryImportIndex());
    expect(await session.scan()).toMatchObject({ notes: 1, notebooks: 1, resources: 0, errors: 0 });
    expect(await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 1, failed: 0 });
    const [state] = await session.index.page("result");
    expect((await client.getMemo(state.memo.id)).memo.contentMarkdown).toBe("# A real Markdown note");
    await session.close(); db.close();
  });

  test("a definite attachment commit rejection remains retryable", async () => {
    const { client, db, intercept } = await target();
    const session = new NoteImportSession("obsidian", [
      { path: "note.md", file: new File(["[file](file.txt)"], "note.md") },
      { path: "file.txt", file: new File(["hello"], "file.txt") },
    ], new MemoryImportIndex());
    await session.scan();
    let rejected = false;
    intercept((url, init) => {
      if (!rejected && init?.method === "POST" && new URL(url).pathname.endsWith("/complete")) {
        rejected = true; return new Response(JSON.stringify({ error: { code: "test_quota", message: "Try later" } }), { status: 429, headers: { "Content-Type": "application/json" } });
      }
    });
    const options = { reader: session, index: session.index, client, convertEnml: convertImportEnml };
    expect(await executeNoteImport(options)).toMatchObject({ completed: 0, failed: 1, failure: { uncertain: false } });
    expect(await executeNoteImport(options)).toMatchObject({ completed: 1, failed: 0 });
    const [state] = await session.index.page("result");
    expect(db.query("SELECT COUNT(*) AS n FROM resources WHERE memo_id=?").get(state.memo.id).n).toBe(1);
    await session.close(); db.close();
  });

  test("inline HTML prefixes and CRLF link labels retain their actual resources", async () => {
    const { client, db } = await target();
    const body = '[<div></div>]\n![real](assets/image.svg)\n\n[<div></div>]\n![[assets/image.svg]]\n\n[two\r\nlines](assets/manual.txt)\n\n![two\r\nlines](assets/image.svg)';
    const session = new NoteImportSession("obsidian", [
      { path: "note.md", file: new File([body], "note.md") },
      { path: "assets/image.svg", file: new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], "image.svg") },
      { path: "assets/manual.txt", file: new File(["manual"], "manual.txt") },
    ], new MemoryImportIndex());
    expect(await session.scan()).toMatchObject({ errors: 0, resources: 2 });
    expect(await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 1, resources: 2 });
    const [state] = await session.index.page("result");
    const { memo } = await client.getMemo(state.memo.id);
    expect(memo.contentMarkdown).toContain(`[<div></div>]\n![real](${state.urls["assets/image.svg"]})`);
    expect(memo.contentMarkdown).toContain(`[two\r\nlines](${state.urls["assets/manual.txt"]})`);
    expect(memo.contentMarkdown).toContain(`![two\r\nlines](${state.urls["assets/image.svg"]})`);
    await session.close(); db.close();
  });

  test("large valid properties retain source metadata while ignoring extra tags", async () => {
    const { client, db } = await target();
    const tags = Array.from({ length: 6000 }, (_, i) => `tag_${String(i).padStart(5, "0")}`);
    const body = `---\ntitle: Large properties\ntags:\n${tags.map(tag => `  - ${tag}\n`).join("")}created: 2020-01-02T03:04:05Z\nupdated: 2021-02-03T04:05:06Z\nauthor: Retained Author\n---\n\nBody retained`;
    const session = new NoteImportSession("obsidian", [{ path: "note.md", file: new File([body], "note.md") }], new MemoryImportIndex());
    expect(body.length).toBeGreaterThan(64 * 1024);
    expect(await session.scan()).toMatchObject({ errors: 0, warnings: 1, notes: 1 });
    expect(await session.index.page("issue")).toMatchObject([{ code: "ignoredTags", detail: "5976" }]);
    expect(await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 1, failed: 0 });
    const [state] = await session.index.page("result");
    const { memo } = await client.getMemo(state.memo.id);
    expect(memo).toMatchObject({ title: "Large properties", tags: tags.slice(0, 24), createdAt: "2020-01-02T03:04:05.000Z", updatedAt: "2021-02-03T04:05:06.000Z", contentMarkdown: body });
    await session.close(); db.close();
  });

  for (const subtree of [false, true]) test(`Joplin ${subtree ? "JEX subtree" : "RAW standalone note"} accepts an excluded ancestor`, async () => {
    const { client, db } = await target();
    const files = (await fixtureFiles("joplin")).filter(file => file.path !== "66666666666666666666666666666666.md" && (subtree || file.path !== "11111111111111111111111111111111.md"));
    const session = new NoteImportSession("joplin", subtree ? await archive(files, "jex") : files, new MemoryImportIndex());
    expect(await session.scan()).toMatchObject({ errors: 0, notes: 1, notebooks: 1, resources: 1 });
    expect(await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 1, failed: 0, resources: 1 });
    const [state] = await session.index.page("result");
    const { memo } = await client.getMemo(state.memo.id);
    const { notebooks } = await client.listNotebooks();
    expect(notebooks.find(folder => folder.id === memo.notebookId)).toMatchObject({ name: subtree ? "工作/研究" : "Joplin", parentId: null });
    expect(memo.contentMarkdown).toContain("# 正文");
    expect(memo.tags).toEqual(["研究"]);
    expect(await (await client.getResourceBlob(Object.values(state.urls)[0])).text()).toBe("hello");
    await session.close(); db.close();
  });

  for (const invalid of ["cycle", "non-folder"]) test(`Joplin ${invalid} parent still blocks preflight`, async () => {
    const files = await fixtureFiles("joplin");
    const parent = files.find(file => file.path === "66666666666666666666666666666666.md");
    parent.file = new File([(await parent.file.text()).replace("parent_id:\n", "parent_id: 11111111111111111111111111111111\n").replace("type_: 2", invalid === "cycle" ? "type_: 2" : "type_: 5")], parent.file.name);
    const session = new NoteImportSession("joplin", files, new MemoryImportIndex());
    expect((await session.scan()).errors).toBeGreaterThan(0);
    expect((await session.index.page("issue")).some(issue => issue.code === "invalidJoplin" && issue.detail.includes(invalid === "cycle" ? "cyclicNotebook" : "missingNotebook"))).toBe(true);
    await session.close();
  });

  test("untitled RAW create response loss is replayed using the server title default", async () => {
    const { client, db, intercept } = await target();
    const files = await fixtureFiles("joplin");
    const note = files.find(file => file.path === "22222222222222222222222222222222.md");
    note.file = new File([(await note.file.text()).replace(/^Joplin 笔记/, "")], note.file.name);
    const session = new NoteImportSession("joplin", files, new MemoryImportIndex());
    expect((await session.scan()).errors).toBe(0);
    let lost = false;
    intercept(async (url, init) => {
      const response = await fetch(url, init);
      if (!lost && init?.method === "POST" && new URL(url).pathname.endsWith("/imports/memos")) { lost = true; throw new TypeError("Lost create response"); }
      return response;
    });
    const options = { reader: session, index: session.index, client, convertEnml: convertImportEnml };
    expect(await executeNoteImport(options)).toMatchObject({ completed: 0, failed: 1 });
    expect(await executeNoteImport(options)).toMatchObject({ completed: 1, failed: 0 });
    const [state] = await session.index.page("result");
    expect((await client.getMemo(state.memo.id)).memo.title).toBe("无标题笔记");
    await session.close(); db.close();
  });

});

describe("real desktop-app exports", () => {
  const root = new URL("./fixtures/note-import/real-apps/", import.meta.url);
  test("ENEX media and unreferenced resources retain special-character labels through real import", async () => {
    const { client, db } = await target();
    const samples = [
      { filename: "photo ] &copy; 100%.png", mime: "image/png", media: true },
      { filename: "report [v1] ] &copy; 100%.pdf", mime: "application/pdf", media: true },
      { filename: "explicit alt.png", alt: "Alt [ unpaired ] ] \\ value", mime: "image/png", media: true },
      { filename: "unmatched [ note\\name.txt", storedFilename: "unmatched [ note-name.txt", mime: "text/plain", media: true },
      { filename: "line\r\n\r\nimage.png", storedFilename: "lineimage.png", mime: "image/png", media: true },
      { filename: "orphan ]\r\n\r\n100%.txt", storedFilename: "orphan ]100%.txt", mime: "text/plain", media: false },
    ].map((sample, index) => {
      const data = new TextEncoder().encode(`Independent resource ${index}`);
      return { ...sample, data, hash: new Bun.CryptoHasher("md5").update(data).digest("hex") };
    });
    const xml = value => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
    const enml = `<en-note>${samples.filter(sample => sample.media).map(sample => `<en-media type="${sample.mime}" hash="${sample.hash}"${sample.alt ? ` alt="${xml(sample.alt)}"` : ""}/>`).join("")}</en-note>`;
    const enex = `<en-export><note><title>Special labels</title><content><![CDATA[${enml}]]></content>${samples.map(sample => `<resource><data encoding="base64">${Buffer.from(sample.data).toString("base64")}</data><mime>${sample.mime}</mime><resource-attributes><file-name>${xml(sample.filename)}</file-name></resource-attributes></resource>`).join("")}</note></en-export>`;
    const session = new NoteImportSession("evernote", [{ path: "labels.enex", file: new File([enex], "labels.enex") }], new MemoryImportIndex());
    try {
      expect(await session.scan()).toMatchObject({ notes: 1, resources: samples.length, errors: 0 });
      expect(await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: 1, failed: 0, resources: samples.length });
      const [state] = await session.index.page("result");
      let { memo } = await client.getMemo(state.memo.id);
      expect(memo.contentMarkdown).not.toContain("evernote-resource:");
      const checkLabels = () => {
        const labels = [];
        const visit = node => {
          if (node.type === "image") labels.push(node.attrs.alt);
          if (node.type === "edgeeverPdfAttachment" || node.type === "edgeeverFileAttachment") labels.push(node.attrs.filename);
          node.content?.forEach(visit);
        };
        visit(memo.contentJson);
        for (const sample of samples) expect(labels).toContain((sample.alt ?? sample.filename).replace(/[\r\n]+/g, " "));
      };
      checkLabels();
      const { editSession } = await client.createMemoEditSession(memo.id);
      await client.updateMemo(memo.id, { contentMarkdown: docToMarkdown(memo.contentJson) + "\n\nEdited", expectedRevision: memo.revision, expectedContentHash: memo.contentHash, editSessionId: editSession.id });
      ({ memo } = await client.getMemo(memo.id));
      checkLabels();
      expect(memo.contentMarkdown).not.toContain("evernote-resource:");
      const resources = db.query("SELECT id,filename FROM resources WHERE memo_id=? AND is_deleted=0").all(memo.id);
      expect(resources).toHaveLength(samples.length);
      expect(resources.map(resource => resource.filename).sort()).toEqual(samples.map(sample => sample.storedFilename ?? sample.filename).sort());
      const received = [];
      for (const resource of resources) {
        const blob = await client.getResourceBlob(`/api/v1/resources/${resource.id}/blob`);
        received.push(await blob.text());
      }
      expect(received.sort()).toEqual(samples.map(sample => new TextDecoder().decode(sample.data)).sort());
    } finally { await session.close(); db.close(); }
  });
  test("Evernote 11.40.2 ENEX retains current task states, code blocks and original attachment bytes", async () => {
    const { client, db } = await target();
    const name = "evernote-11.40.2.enex";
    const session = new NoteImportSession("evernote", [{ path: name, file: new File([await readFile(new URL(name, root))], name) }], new MemoryImportIndex());
    const before = db.query("SELECT COUNT(*) AS n FROM memos").get().n;
    expect(await session.scan()).toMatchObject({ notes: 1, notebooks: 1, resources: 5, errors: 0 });
    expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(before);
    const options = { reader: session, index: session.index, client, convertEnml: convertImportEnml };
    expect(await executeNoteImport(options)).toMatchObject({ completed: 1, failed: 0, resources: 5 });
    const [state] = await session.index.page("result");
    const { memo } = await client.getMemo(state.memo.id);
    expect(memo).toMatchObject({ title: "EdgeEver QA · 正文与附件 🌿", tags: ["edgeever-import-qa", "迁移验收"], createdAt: "2026-10-31T03:38:38.000Z", updatedAt: "2026-10-31T03:41:05.000Z" });
    expect(memo.contentMarkdown).toMatch(/^- +\[ \] 尚未完成的导入检查/m);
    expect(memo.contentMarkdown).toMatch(/^- +\[x\] 已经完成的格式准备/m);
    expect(memo.contentMarkdown.startsWith("## 真实 ENEX 导出验收")).toBe(true);
    expect(memo.contentMarkdown).toContain("```\nconst message = 'ENEX & EdgeEver';\n```");
    expect(memo.contentMarkdown).toContain("| 项目");
    expect(memo.contentMarkdown).toContain("保留原字节");
    expect(memo.contentMarkdown).toContain("https://example.com/edgeever?q=100%25#section");
    const structure = { pdfs: [], files: [], tableRows: 0 };
    const emphasis = { bold: [], italic: [] };
    const visit = node => {
      if (node.type === "text") for (const mark of node.marks ?? []) if (Object.hasOwn(emphasis, mark.type)) emphasis[mark.type].push(node.text);
      if (node.type === "edgeeverPdfAttachment") structure.pdfs.push(node.attrs.filename);
      if (node.type === "edgeeverFileAttachment") structure.files.push(node.attrs.filename);
      if (node.type === "table") structure.tableRows = node.content.length;
      for (const child of node.content ?? []) visit(child);
    };
    visit(memo.contentJson);
    expect(structure).toEqual({ pdfs: ["迁移说明.pdf"], files: ["说明 100%.txt", "原样保留.zip"], tableRows: 2 });
    expect(emphasis.bold).toContain("粗体");
    expect(emphasis.italic).toContain("斜体");
    const resources = db.query("SELECT id,filename FROM resources WHERE is_deleted=0 AND memo_id=?").all(memo.id);
    expect(resources).toHaveLength(5);
    for (const resource of resources) {
      const blob = await client.getResourceBlob(`/api/v1/resources/${resource.id}/blob`);
      expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array(await readFile(new URL(`assets/${encodeURIComponent(resource.filename)}`, root))));
    }
    expect(await executeNoteImport(options)).toMatchObject({ completed: 1, failed: 0, resources: 5 });
    expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(before + 1);
    expect(db.query("SELECT COUNT(*) AS n FROM resources WHERE is_deleted=0 AND memo_id=?").get(memo.id).n).toBe(5);
    await session.close(); db.close();
  });
  for (const [name, format, directory, notes, notebooks] of [
    ["obsidian-1.14.5.zip", "obsidian", false, 6, 4],
    ["obsidian-1.14.5.zip", "obsidian", true, 6, 4],
    ["joplin-3.7.21.jex", "joplin", false, 5, 3],
    ["joplin-3.7.21-raw.zip", "joplin", false, 5, 3],
    ["joplin-3.7.21-raw.zip", "joplin", true, 5, 3],
    ["joplin-3.7.21-md.zip", "joplin", true, 5, 3],
    ["joplin-3.7.21-md-frontmatter.zip", "joplin", true, 5, 3],
  ]) test(`${name} ${directory ? "directory" : "archive"}: metadata and original attachment bytes`, async () => {
    const { client, db } = await target();
    const file = new File([await readFile(new URL(name, root))], name);
    let files = [{ path: name, file }];
    if (directory) {
      const reader = new ZipReader(new BlobReader(file));
      files = [];
      for (const entry of await reader.getEntries()) if (!entry.directory) {
        const path = entry.filename.split("/").slice(1).join("/");
        files.push({ path, file: new File([await entry.getData(new Uint8ArrayWriter())], path.split("/").at(-1)), expandArchive: false });
      }
      await reader.close();
    }
    const before = db.query("SELECT COUNT(*) AS n FROM memos").get().n;
    const session = new NoteImportSession(format, files, new MemoryImportIndex());
    expect(await session.scan()).toMatchObject({ notes, notebooks, resources: 6, errors: 0 });
    expect(db.query("SELECT COUNT(*) AS n FROM memos").get().n).toBe(before);
    expect(await executeNoteImport({ reader: session, index: session.index, client, convertEnml: convertImportEnml })).toMatchObject({ completed: notes, failed: 0, resources: 6 });
    const imported = [];
    for (const state of await session.index.page("result", 0, 100)) imported.push((await client.getMemo(state.memo.id)).memo);
    expect(imported.map(note => note.title).sort()).toEqual((format === "obsidian" ? ["迁移验收 · 欢迎 🌿", "图片与附件", "研究索引", "100% 完整", "任务清单", "代码示例"] : ["欢迎 🌿", "图片与附件", "任务清单", "代码示例", "空正文"]).sort());
    const plainMarkdown = name === "joplin-3.7.21-md.zip";
    for (const memo of imported) if (!plainMarkdown) {
      expect(memo.createdAt).toBe("2020-01-02T03:04:05.000Z");
      expect(memo.updatedAt).toBe("2021-02-03T04:05:06.000Z");
    }
    const picture = imported.find(note => note.title === "图片与附件");
    expect(picture.tags).toHaveLength(plainMarkdown ? 0 : 24);
    expect(picture.tags.every(tag => /^tag(?:0[1-9]|[12][0-9]|30)$/.test(tag))).toBe(true);
    expect(picture.contentMarkdown).toContain("https://example.com/full");
    expect(picture.contentMarkdown).toContain("missing.png");
    if (format === "obsidian") expect(picture.contentMarkdown).toContain("provenance: official-obsidian-cli");
    const { notebooks: folders } = await client.listNotebooks();
    const chain = [];
    let folder = folders.find(item => item.id === picture.notebookId);
    while (folder) { chain.unshift(folder.name); folder = folders.find(item => item.id === folder.parentId); }
    expect(chain).toEqual(format === "obsidian" ? [...(directory ? [] : ["Obsidian Vault"]), "研究", "项目 A"] : ["EdgeEver 导入验收", "研究", "项目 A"]);
    const resources = db.query(`SELECT id,filename FROM resources WHERE is_deleted=0 AND memo_id IN (${imported.map(() => "?").join(",")})`).all(...imported.map(note => note.id));
    expect(resources).toHaveLength(6);
    for (const resource of resources) {
      const blob = await client.getResourceBlob(`/api/v1/resources/${resource.id}/blob`);
      expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array(await readFile(new URL(`assets/${encodeURIComponent(resource.filename)}`, root))));
    }
    await session.close(); db.close();
  });

  test("local paths retain traversal, drive, file-URI and invalid-UTF-8 rejection", async () => {
    const body = ["[outside](%2e%2e/secret.txt)", "[invalid](%FF%20.txt)", "[file](file:///private/secret.txt)", "[drive](C:/private/secret.txt)", "[drive relative](C:secret.txt)"].join("\n\n");
    const session = new NoteImportSession("joplin", [{ path: "note.md", file: new File([body], "note.md") }], new MemoryImportIndex());
    expect(await session.scan()).toMatchObject({ errors: 5 });
    expect((await session.index.page("issue")).filter(issue => issue.code === "outsideRoot")).toHaveLength(5);
    await session.close();
  });
});
