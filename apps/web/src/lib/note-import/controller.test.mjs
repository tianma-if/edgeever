import { expect, test } from "bun:test";
import { NoteImportController } from "./controller";
import { api } from "../api";

test("closing, reopening, switching sources or starting another drop invalidates directory reads", () => {
  const controller = new NoteImportController(null, "http://import.test", () => "Owner", async () => {});
  try {
    controller.open("markdown", "first");
    const first = controller.beginDrop();
    expect(first()).toBe(true);
    controller.dismiss();
    controller.open("markdown", "second");
    expect(first()).toBe(false);
    const second = controller.beginDrop();
    controller.setFormat("obsidian");
    controller.setFormat("markdown");
    expect(second()).toBe(false);
    const interrupted = controller.beginDrop();
    const latest = controller.beginDrop();
    expect(interrupted()).toBe(false);
    expect(latest()).toBe(true);
  } finally { controller.dispose(); }
});

test("Markdown confirmation waits for a resolved notebook and destination lookup can be retried", async () => {
  const listNotebooks = api.listNotebooks;
  const controller = new NoteImportController(null, "http://import.test", () => "Owner", async () => {});
  try {
    api.listNotebooks = async () => { throw new Error("Unavailable"); };
    controller.update({ open: true, format: "markdown", phase: "ready", parentId: "destination", keepMarkdownRoot: true, summary: { notes: 1, errors: 0 } });
    await controller.refreshDestinations();
    let resets = 0;
    controller.reader = {
      reset: async () => { resets++; throw new Error("Unexpected import"); },
      index: { page: async () => [], count: async () => 0 },
      abort() {}, async close() {},
    };
    controller.run();
    await controller.work;
    expect(resets).toBe(0);
    expect(controller.getSnapshot()).toMatchObject({ phase: "ready", destinationStatus: "error" });
    api.listNotebooks = async () => ({ notebooks: [{ id: "destination", name: "Destination" }] });
    await controller.refreshDestinations();
    expect(controller.getSnapshot()).toMatchObject({ destinationStatus: "ready", destinations: [{ id: "destination" }] });
    controller.run();
    await controller.work;
    expect(resets).toBe(1);
  } finally {
    api.listNotebooks = listNotebooks;
    controller.dispose();
  }
});

test("standalone attachments default on and changing the option rescans while preserving destination", async () => {
  await import("fake-indexeddb/auto");
  const previousWorker = globalThis.Worker;
  const scans = [];
  class ScanWorker {
    postMessage(message) {
      if (message.method === "abort") return;
      if (message.method === "scan") scans.push(message.args);
      queueMicrotask(() => this.onmessage({ data: {
        requestId: message.requestId,
        result: message.method === "scan" ? { notes: message.args.options.includeUnreferencedAttachments ? 2 : 1, notebooks: 1, resources: 1, errors: 0, warnings: 0 } : undefined,
      } }));
    }
    terminate() {}
  }
  globalThis.Worker = ScanWorker;
  const controller = new NoteImportController(null, "http://import.test", () => "Owner", async () => {});
  try {
    expect(controller.getSnapshot().includeUnreferencedAttachments).toBe(true);
    controller.setFormat("obsidian");
    controller.select([{ path: "note.md", file: new File(["body"], "note.md") }]);
    await controller.work;
    expect(controller.getSnapshot()).toMatchObject({ phase: "ready", summary: { notes: 2 } });
    controller.setParent("destination");
    controller.setIncludeUnreferencedAttachments(false);
    expect(controller.getSnapshot()).toMatchObject({ phase: "scanning", parentId: "destination" });
    controller.setIncludeUnreferencedAttachments(true);
    expect(controller.getSnapshot().includeUnreferencedAttachments).toBe(false);
    await controller.work;
    expect(controller.getSnapshot()).toMatchObject({ phase: "ready", parentId: "destination", summary: { notes: 1 } });
    expect(scans.map(scan => scan.options.includeUnreferencedAttachments)).toEqual([true, false]);
    controller.update({ phase: "running" });
    controller.setIncludeUnreferencedAttachments(true);
    expect(controller.getSnapshot().includeUnreferencedAttachments).toBe(false);
  } finally {
    controller.dispose();
    await controller.work;
    await controller.reader?.close();
    globalThis.Worker = previousWorker;
  }
});

test("Evernote attachment recovery defaults on, rescans with the destination and resets for new tasks", async () => {
  const previousWorker = globalThis.Worker;
  const scans = [];
  class ScanWorker {
    postMessage(message) {
      if (message.method === "abort") return;
      if (message.method === "scan") scans.push(message.args);
      queueMicrotask(() => this.onmessage({ data: {
        requestId: message.requestId,
        result: message.method === "scan" ? { notes: 1, notebooks: 1, resources: 0, errors: message.args.options.skipInvalidEvernoteAttachments ? 0 : 1, warnings: 0 } : undefined,
      } }));
    }
    terminate() {}
  }
  globalThis.Worker = ScanWorker;
  const controller = new NoteImportController(null, "http://import.test", () => "Owner", async () => {});
  try {
    expect(controller.getSnapshot().skipInvalidEvernoteAttachments).toBe(true);
    controller.select([{ path: "note.enex", file: new File(["export"], "note.enex") }]);
    await controller.work;
    expect(controller.getSnapshot()).toMatchObject({ phase: "ready", summary: { errors: 0 } });
    controller.setParent("destination");
    controller.setSkipInvalidEvernoteAttachments(false);
    expect(controller.getSnapshot()).toMatchObject({ phase: "scanning", parentId: "destination" });
    controller.setSkipInvalidEvernoteAttachments(true);
    expect(controller.getSnapshot().skipInvalidEvernoteAttachments).toBe(false);
    await controller.work;
    expect(controller.getSnapshot()).toMatchObject({ phase: "ready", parentId: "destination", summary: { errors: 1 } });
    expect(scans.map(scan => scan.options.skipInvalidEvernoteAttachments)).toEqual([true, false]);
    controller.update({ phase: "running" });
    controller.setSkipInvalidEvernoteAttachments(true);
    expect(controller.getSnapshot().skipInvalidEvernoteAttachments).toBe(false);
    controller.update({ phase: "finished" });
    await controller.restart();
    expect(controller.getSnapshot().skipInvalidEvernoteAttachments).toBe(true);
    controller.setSkipInvalidEvernoteAttachments(false);
    controller.dismiss();
    expect(controller.getSnapshot().skipInvalidEvernoteAttachments).toBe(true);
  } finally {
    controller.dispose();
    await controller.work;
    await controller.reader?.close();
    globalThis.Worker = previousWorker;
  }
});

test("viewing a finished result preserves task mappings until explicit dismissal", async () => {
  await import("fake-indexeddb/auto");
  const { BrowserImportIndex } = await import("./browser-index");
  const { BrowserImportReader } = await import("./browser-reader");
  const previousWorker = globalThis.Worker;
  class IdleWorker {
    postMessage(message) {
      if (message.method !== "abort") queueMicrotask(() => this.onmessage({ data: { requestId: message.requestId } }));
    }
    terminate() {}
  }
  globalThis.Worker = IdleWorker;
  const id = crypto.randomUUID(), index = new BrowserImportIndex(id);
  const reader = new BrowserImportReader(id, "obsidian", index, () => {});
  const result = { key: "note-0", path: "note.md", memo: { id: "memo-id", notebookId: "folder-id" }, urls: {}, complete: false, error: "incomplete" };
  const controller = new NoteImportController(null, "http://import.test", () => "Owner", async () => {});
  try {
    await index.put("result", result.key, result);
    await index.put("folderResult", "folder:Folder", { id: "folder-id" });
    controller.reader = reader;
    controller.update({ phase: "finished", open: true, summary: { id, notes: 1, errors: 0 }, results: [result], resultCount: 1 });
    controller.hide();
    expect(controller.getSnapshot()).toMatchObject({ phase: "finished", open: false, results: [result], resultCount: 1 });
    controller.open();
    expect(controller.getSnapshot()).toMatchObject({ phase: "finished", open: true });
    expect(controller.reader).toBe(reader);
    expect(await index.get("result", result.key)).toEqual(result);
    expect(await index.get("folderResult", "folder:Folder")).toEqual({ id: "folder-id" });
    controller.dismiss();
    await reader.close();
    expect(controller.getSnapshot()).toMatchObject({ phase: "idle", results: [] });
    expect(await index.count("result")).toBe(0);
  } finally {
    controller.dispose();
    await reader.close();
    globalThis.Worker = previousWorker;
  }
});

for (const [kind, field] of [["notebook", "folders"], ["issue", "issues"], ["result", "results"]]) {
  test(`concurrent ${kind} pages are appended only once`, async () => {
    const controller = new NoteImportController(null, "http://import.test", () => "Owner", async () => {});
    const resolves = [];
    controller.reader = { index: { page: () => new Promise(done => resolves.push(done)) }, abort() {}, async close() {} };
    const first = controller.more(kind), second = controller.more(kind);
    resolves[1]([{ key: "page-item" }]); await second;
    resolves[0]([{ key: "page-item" }]); await first;
    expect(controller.getSnapshot()[field]).toEqual([{ key: "page-item" }]);
    controller.dispose();
  });

  test(`late ${kind} pages cannot repopulate a dismissed task`, async () => {
    const controller = new NoteImportController(null, "http://import.test", () => "Owner", async () => {});
    let resolve;
    const page = new Promise(done => { resolve = done; });
    controller.reader = { index: { page: () => page }, abort() {}, async close() {} };
    controller.update({ open: true, phase: "ready" });
    const pending = controller.more(kind);
    controller.dismiss();
    resolve([{ key: "old-task" }]);
    await pending;
    expect(controller.getSnapshot()[field]).toEqual([]);
    expect(controller.getSnapshot().phase).toBe("idle");
    controller.dispose();
  });
}

test("a dismissed scan cannot publish its delayed preflight pages", async () => {
  await import("fake-indexeddb/auto");
  const { BrowserImportIndex } = await import("./browser-index");
  const previousWorker = globalThis.Worker, previousPage = BrowserImportIndex.prototype.page;
  let started, resolve;
  const reading = new Promise(done => { started = done; });
  const page = new Promise(done => { resolve = done; });
  class ScanWorker {
    postMessage(message) {
      if (message.method === "abort") return;
      queueMicrotask(() => this.onmessage({ data: { requestId: message.requestId, result: message.method === "scan" ? { notes: 1, notebooks: 1, resources: 0, errors: 0, warnings: 0 } : undefined } }));
    }
    terminate() {}
  }
  globalThis.Worker = ScanWorker;
  BrowserImportIndex.prototype.page = function (kind) { if (kind === "notebook") { started(); return page; } return Promise.resolve([]); };
  const controller = new NoteImportController(null, "http://import.test", () => "Owner", async () => {});
  try {
    controller.select([{ path: "note.md", file: new File(["body"], "note.md") }]);
    await reading;
    const reader = controller.reader;
    controller.dismiss();
    resolve([{ key: "old-folder", name: "Old", parentKey: null }]);
    await controller.work;
    await reader.close();
    expect(controller.getSnapshot()).toMatchObject({ phase: "idle", open: false, folders: [], issues: [] });
  } finally {
    controller.dispose();
    BrowserImportIndex.prototype.page = previousPage;
    globalThis.Worker = previousWorker;
  }
});

for (const stage of ["initialization", "preview"]) test(`scan cancellation during ${stage} cannot publish late results`, async () => {
  await import("fake-indexeddb/auto");
  const { BrowserImportIndex } = await import("./browser-index");
  const previousWorker = globalThis.Worker, previousPage = BrowserImportIndex.prototype.page;
  const calls = [], terminated = [];
  let started, resolve, first = true;
  const reading = new Promise(done => { started = done; });
  const page = new Promise(done => { resolve = done; });
  class ScanWorker {
    number = calls.length;
    postMessage(message) {
      calls.push(message.method);
      if (message.method === "abort") return;
      queueMicrotask(() => this.onmessage({ data: { requestId: message.requestId, result: message.method === "scan" ? { notes: 1, notebooks: 1, resources: 0, errors: 0, warnings: 0 } : undefined } }));
    }
    terminate() { terminated.push(this.number); }
  }
  globalThis.Worker = ScanWorker;
  BrowserImportIndex.prototype.page = function (kind) {
    if (kind !== "notebook") return Promise.resolve([]);
    if (stage === "preview" && first) { first = false; started(); return page; }
    return Promise.resolve([{ key: "new-folder", name: "New", parentKey: null }]);
  };
  const controller = new NoteImportController(null, "http://import.test", () => "Owner", async () => {});
  const files = [{ path: "note.md", file: new File(["body"], "note.md") }];
  try {
    controller.update({ open: true });
    controller.select(files);
    if (stage === "preview") await reading;
    const oldReader = controller.reader;
    controller.cancel();
    const cleanup = controller.work;
    expect(controller.getSnapshot()).toMatchObject({ phase: "idle", open: true });
    if (stage === "initialization") {
      await cleanup;
      expect(calls).not.toContain("scan");
    } else {
      controller.select(files);
      resolve([{ key: "old-folder", name: "Old", parentKey: null }]);
      await Promise.all([cleanup, controller.work]);
      expect(controller.getSnapshot()).toMatchObject({ phase: "ready", folders: [{ key: "new-folder" }] });
      expect(controller.reader).not.toBe(oldReader);
      expect(terminated).toHaveLength(1);
    }
  } finally {
    resolve([]);
    controller.dispose();
    await controller.work;
    await controller.reader?.close();
    globalThis.Worker = previousWorker;
    BrowserImportIndex.prototype.page = previousPage;
  }
});

test("open(format) preselects the source format only while idle", () => {
  const controller = new NoteImportController(null, "http://import.test", () => "Owner", async () => {});
  try {
    expect(controller.getSnapshot().format).toBe("evernote");
    controller.open("notion");
    expect(controller.getSnapshot()).toMatchObject({ open: true, format: "notion" });
    controller.update({ open: false, phase: "running" });
    controller.open("obsidian");
    expect(controller.getSnapshot()).toMatchObject({ open: true, format: "notion", phase: "running" });
  } finally {
    controller.dispose();
  }
});

test("dismissal while restarting a finished import keeps the dialog closed", async () => {
  const controller = new NoteImportController(null, "http://import.test", () => "Owner", async () => {});
  try {
    controller.update({ phase: "finished", open: true, format: "yuque" });
    const restarting = controller.restart();
    controller.dismiss();
    await restarting;
    expect(controller.getSnapshot()).toMatchObject({ open: false, phase: "idle" });
  } finally { controller.dispose(); }
});

test("mixed Markdown file selection accepts supported sources and rejects the entire batch on an unsupported item", () => {
  const controller = new NoteImportController(null, "http://import.test", () => "Owner", async () => {});
  const entries = names => names.map(name => ({ path: name, file: new File(["Example"], name) }));
  try {
    controller.update({ open: true, format: "markdown", phase: "idle" });
    controller.select(entries(["notes.md", "binary.exe"]), "target");
    expect(controller.getSnapshot()).toMatchObject({ phase: "idle", error: "chooseSingleMarkdownSource" });
    controller.select(entries(["notes.md", "other.markdown", "a.canvas", "b.base", "c.txt", "x.HTML", "y.htm"]), "target");
    expect(controller.getSnapshot()).toMatchObject({ phase: "scanning", parentId: "target", error: undefined });
    expect(controller.files.every(entry => entry.expandArchive === false)).toBe(true);
  } finally { controller.dispose(); }
});

test("dropping external files on a notebook previews that destination without replacing an active task", () => {
  const controller = new NoteImportController(null, "http://import.test", () => "Owner", async () => {});
  const batch = ["a.md", "b.canvas", "c.base"].map(name => new File(["example"], name));
  try {
    controller.openMarkdown("target", batch);
    expect(controller.getSnapshot()).toMatchObject({ phase: "scanning", format: "markdown", parentId: "target" });
    expect(controller.files.map(entry => entry.file)).toEqual(batch);
    for (const phase of ["scanning", "ready", "running", "finished"]) {
      controller.update({ phase, open: false });
      controller.openMarkdown("other", [new File(["x"], "other.md")]);
      expect(controller.getSnapshot()).toMatchObject({ phase, open: true, parentId: "target" });
      expect(controller.files.map(entry => entry.file)).toEqual(batch);
    }
  } finally { controller.dispose(); }
});
