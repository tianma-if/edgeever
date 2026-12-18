import { afterAll, describe, expect, test } from "bun:test";

let lastRequest = null;
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");

// Must be installed before importing modules that read `window` at load time.
globalThis.window = {
  location: { hostname: "notes.example.com", origin: "https://notes.example.com" },
  dispatchEvent: () => true,
  edgeeverDesktop: {
    isAvailable: true,
    listStagedResources: async () => [],
    listStagedResourceAliases: async (memoId) => memoId === "memo_alias"
      ? [{ id: "stage_exact", memoId, resourceId: "res_exact" }]
      : [],
    sidecarRequest: async (method, params) => {
      lastRequest = { method, params };
      if (method === "memo.get") {
        const filename = params.memoId === "memo_wechat" ? "微信图片_202609231723_1.jpg" : "screenshot.webp";
        return {
          memo: {
            id: params.memoId,
            contentJson: {
              type: "doc",
              content: [{
                type: "image",
                attrs: { alt: filename, src: "edgeever-staged://stage_dead" },
              }],
            },
            contentMarkdown: `![${filename}](edgeever-staged://stage_dead)\n\n`,
          },
        };
      }
      if (method === "resource.list") {
        return {
          resources: [{
            id: "res_shot",
            memoId: "memo_shot",
            kind: "image",
            filename: "screenshot.webp",
            url: "/api/v1/resources/res_shot/blob",
          }, {
            id: "res_wechat",
            memoId: "memo_wechat",
            kind: "image",
            filename: "微信图片_202609231723_1.webp",
            url: "/api/v1/resources/res_wechat/blob",
          }],
          summary: { totalCount: 2, totalBytes: 2, imageCount: 2, attachmentCount: 0 },
        };
      }
      if (method === "memo.update" || method === "memo.updateGuarded") {
        return { memo: { ...params, id: params.memoId, contentHash: "next-hash" } };
      }
      return { memos: [], totalCount: 0, nextCursor: null };
    },
  },
};

afterAll(() => {
  if (originalWindow) {
    Object.defineProperty(globalThis, "window", originalWindow);
  } else {
    delete globalThis.window;
  }
});

const { createDesktopRepository } = await import("./desktop-repository.ts");

describe("desktop repository notebook filters", () => {
  test("uses the notebook subtree without also restricting results to the parent", async () => {
    await createDesktopRepository().listMemos({
      notebookId: "parent",
      notebookIds: ["parent", "child"],
    });

    expect(lastRequest).toEqual({
      method: "memo.list",
      params: {
        notebookId: null,
        notebookIds: ["parent", "child"],
      },
    });
  });

  test("forwards the selected tag to the sidecar list query", async () => {
    await createDesktopRepository().listMemos({ tag: "AI-RSS" });

    expect(lastRequest).toEqual({
      method: "memo.list",
      params: {
        notebookId: null,
        tag: "AI-RSS",
      },
    });
  });

  test("attaches a Chinese-segmented searchPlan when listing memos with a query", async () => {
    await createDesktopRepository().listMemos({ q: "谷歌密码" });

    expect(lastRequest).toEqual({
      method: "memo.list",
      params: {
        notebookId: null,
        q: "谷歌密码",
        searchPlan: {
          strictTokens: ["密码", "谷歌"],
          relaxedGroups: [["密码"], ["谷歌"]],
          coverageTerms: ["密码", "谷歌"],
        },
      },
    });
  });
});

describe("desktop repository memo saves", () => {
  test("serializes rich content to Markdown before sending it to the sidecar", async () => {
    await createDesktopRepository().updateMemo(
      { id: "memo-1", revision: 2, contentHash: "base-hash" },
      {
        title: "Rich note",
        contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "富文本正文" }] }] },
        tags: [],
      },
    );

    expect(lastRequest.method).toBe("memo.update");
    expect(lastRequest.params.contentMarkdown).toContain("富文本正文");
    expect(lastRequest.params.allowDestructiveOverwrite).toBeUndefined();
  });

  test("forwards allowDestructiveOverwrite only when explicitly enabled", async () => {
    await createDesktopRepository().updateMemo(
      { id: "memo-html", revision: 1, contentHash: "base-hash" },
      {
        title: "HTML",
        contentJson: { type: "doc", content: [] },
        contentMarkdown: "<!-- edgeever-html-v1:abc -->",
        tags: [],
        allowDestructiveOverwrite: true,
      },
    );

    expect(lastRequest.method).toBe("memo.update");
    expect(lastRequest.params.allowDestructiveOverwrite).toBe(true);
  });

  test("rewrites a dead staged screenshot URL before saving the memo", async () => {
    await createDesktopRepository().updateMemo(
      { id: "memo_shot", revision: 1, contentHash: "base-hash" },
      {
        title: "截图",
        contentJson: {
          type: "doc",
          content: [{
            type: "image",
            attrs: { alt: "screenshot.webp", src: "edgeever-staged://stage_dead" },
          }],
        },
        contentMarkdown: "![screenshot.webp](edgeever-staged://stage_dead)\n\n",
        tags: [],
      },
    );

    expect(lastRequest.method).toBe("memo.update");
    expect(lastRequest.params.contentMarkdown).toContain("/api/v1/resources/res_shot/blob");
    expect(lastRequest.params.contentMarkdown).not.toContain("edgeever-staged://");
    expect(lastRequest.params.contentJson.content[0].attrs.src).toBe("/api/v1/resources/res_shot/blob");
  });

  test("uses the durable ID mapping when a stale editor saves an image", async () => {
    await createDesktopRepository().updateMemo(
      { id: "memo_alias", revision: 2, contentHash: "base-hash" },
      {
        title: "Image",
        contentJson: { type: "doc", content: [{ type: "image", attrs: {
          alt: "unrelated-original-name.jpg", src: "edgeever-staged://stage_exact",
        } }] },
        contentMarkdown: "![unrelated-original-name.jpg](edgeever-staged://stage_exact)",
        tags: [],
      },
    );
    expect(lastRequest.params.contentJson.content[0].attrs.src).toBe("/api/v1/resources/res_exact/blob");
    expect(lastRequest.params.contentMarkdown).toContain("/api/v1/resources/res_exact/blob");
  });

  test("refuses to save a deleted temporary image with no durable mapping", async () => {
    lastRequest = null;
    await expect(createDesktopRepository().updateMemo(
      { id: "memo_unknown", revision: 2, contentHash: "base-hash" },
      {
        title: "Image",
        contentJson: { type: "doc", content: [{ type: "image", attrs: {
          alt: "missing.jpg", src: "edgeever-staged://stage_missing",
        } }] },
        contentMarkdown: "![missing.jpg](edgeever-staged://stage_missing)",
        tags: [],
      },
    )).rejects.toThrow("missing staged resource");
    expect(lastRequest?.method).not.toBe("memo.update");
  });
});

describe("desktop repository memo reads", () => {
  test("rewrites a dead staged screenshot URL when opening the memo", async () => {
    const result = await createDesktopRepository().getMemo("memo_shot");
    expect(result.memo.contentMarkdown).toContain("edgeever-resource://resource/res_shot");
    expect(result.memo.contentMarkdown).not.toContain("edgeever-staged://");
    expect(result.memo.contentJson.content[0].attrs.src).toBe("edgeever-resource://resource/res_shot");
  });

  test("recovers an imported WeChat image after jpg compression changed its extension", async () => {
    const result = await createDesktopRepository().getMemo("memo_wechat");
    expect(result.memo.contentJson.content[0].attrs.src).toBe("edgeever-resource://resource/res_wechat");
    expect(result.memo.contentMarkdown).toContain("edgeever-resource://resource/res_wechat");
  });
});

describe("guarded desktop plugin saves", () => {
  test("uses a dedicated RPC so older sidecars cannot silently ignore the snapshot guard", async () => {
    const memo = { id: "guarded", revision: 2, contentHash: "base", title: "Title", tags: ["keep"], contentMarkdown: "Original", contentJson: { type: "doc", content: [] } };
    await createDesktopRepository().updateMemo(memo, { title: "Title", contentMarkdown: "Edited", contentJson: memo.contentJson, tags: memo.tags }, { guardLocalSnapshot: true });
    expect(lastRequest.method).toBe("memo.updateGuarded");
    expect(lastRequest.params.expectedLocalSnapshot).toMatchObject({ revision: 2, contentHash: "base", contentMarkdown: "Original", title: "Title", tags: ["keep"] });
  });

  test("reports conflicts and refuses unsupported old hosts without an unguarded fallback", async () => {
    const request = window.edgeeverDesktop.sidecarRequest;
    const memo = { id: "guarded", revision: 2, contentHash: "base", title: "Title", tags: [], contentMarkdown: "Original", contentJson: { type: "doc", content: [] } };
    try {
      for (const [message, code] of [["NOTE_CONFLICT: Changed locally", "NOTE_CONFLICT"], ["Unknown sidecar method: memo.updateGuarded", "HOST_UPGRADE_REQUIRED"]]) {
        const calls = [];
        window.edgeeverDesktop.sidecarRequest = async method => { calls.push(method); throw new Error(message); };
        await expect(createDesktopRepository().updateMemo(memo, { title: "Title", contentJson: memo.contentJson, tags: [] }, { guardLocalSnapshot: true })).rejects.toMatchObject({ code });
        expect(calls).toEqual(["memo.updateGuarded"]);
      }
    } finally { window.edgeeverDesktop.sidecarRequest = request; }
  });
});

describe("desktop note duplication", () => {
  const withDuplicateHarness = async (outboxItems, run) => {
    // Paused, the real synchronization returns at once. Replacing the module
    // instead would leak into other test files run in the same process.
    const { pauseDesktopSyncForImport } = await import("./desktop-sync.ts");
    const resumeSync = await pauseDesktopSyncForImport();
    const { api } = await import("./api.ts");
    const request = window.edgeeverDesktop.sidecarRequest;
    const duplicate = api.duplicateMemo;
    const onLine = Object.getOwnPropertyDescriptor(globalThis.navigator, "onLine");
    Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: true });
    const calls = [];
    const apiCalls = [];
    api.duplicateMemo = async (memoId, input) => {
      apiCalls.push({ memoId, input });
      return { memo: { id: "memo_copy", title: input.title, contentMarkdown: "Copy", contentJson: { type: "doc", content: [] } } };
    };
    window.edgeeverDesktop.sidecarRequest = async (method, params) => {
      calls.push({ method, params });
      // Like the sidecar (crates/desktop-sidecar/src/sync.rs): the list holds
      // pending, error and conflict items in queue order, at most 200 of them.
      if (method === "sync.outbox.list") {
        const listed = outboxItems.filter((item) => ["pending", "error", "conflict"].includes(item.status ?? "pending"));
        return { items: listed.slice(0, Math.min(Math.max(params.limit ?? 50, 1), 200)) };
      }
      if (method === "sync.status") {
        const count = (status) => outboxItems.filter((item) => (item.status ?? "pending") === status).length;
        return { pending: count("pending"), syncing: count("syncing"), conflict: count("conflict"), error: count("error"), cursor: 0, syncIdentity: null, lastSyncedAt: null };
      }
      if (method === "memo.get") return { memo: { id: params.memoId, title: "Plan (copy)", contentMarkdown: "Copy", contentJson: { type: "doc", content: [] } } };
      return {};
    };
    try {
      await run({ calls, apiCalls });
    } finally {
      resumeSync();
      window.edgeeverDesktop.sidecarRequest = request;
      api.duplicateMemo = duplicate;
      if (onLine) Object.defineProperty(globalThis.navigator, "onLine", onLine);
      else delete globalThis.navigator.onLine;
    }
  };

  test("checks the outbox, copies on the server and stores the copy in the sidecar", async () => {
    await withDuplicateHarness([], async ({ calls, apiCalls }) => {
      const result = await createDesktopRepository().duplicateMemo("memo_plan", { title: "Plan (copy)" });

      expect(apiCalls).toEqual([{ memoId: "memo_plan", input: { title: "Plan (copy)" } }]);
      expect(calls.map((call) => call.method)).toEqual(["sync.status", "sync.outbox.list", "sync.apply", "memo.get"]);
      expect(calls[2].params.changes[0]).toMatchObject({ entityType: "memo", operation: "upsert", entityId: "memo_copy" });
      expect(result.memo).toMatchObject({ id: "memo_copy", title: "Plan (copy)" });
    });
  });

  const conflicts = (count) => Array.from({ length: count }, (_, index) => ({
    id: index + 1, kind: "memo.update", entityId: `memo_other_${index}`, status: "conflict",
  }));

  test("refuses when the note's conflict lies beyond the 200 items the sidecar lists", async () => {
    const outbox = [...conflicts(200), { id: 201, kind: "memo.update", entityId: "memo_plan", status: "conflict" }];
    await withDuplicateHarness(outbox, async ({ apiCalls }) => {
      await expect(createDesktopRepository().duplicateMemo("memo_plan", { title: "Plan (copy)" }))
        .rejects.toThrow("memo_duplicate_pending_changes");
      expect(apiCalls).toEqual([]);
    });
  });

  test("copies when every outstanding item was listed and none belongs to the note", async () => {
    await withDuplicateHarness(conflicts(150), async ({ apiCalls }) => {
      await createDesktopRepository().duplicateMemo("memo_plan", { title: "Plan (copy)" });
      expect(apiCalls).toHaveLength(1);
    });
  });

  test("refuses while another synchronization is still sending changes", async () => {
    await withDuplicateHarness([{ id: 1, kind: "memo.update", entityId: "memo_other", status: "syncing" }], async ({ apiCalls }) => {
      await expect(createDesktopRepository().duplicateMemo("memo_plan", { title: "Plan (copy)" }))
        .rejects.toThrow("memo_duplicate_pending_changes");
      expect(apiCalls).toEqual([]);
    });
  });

  test("refuses while the note still has unsynchronized changes", async () => {
    await withDuplicateHarness([{ id: 1, kind: "memo.update", entityId: "memo_plan" }], async ({ apiCalls }) => {
      await expect(createDesktopRepository().duplicateMemo("memo_plan", { title: "Plan (copy)" }))
        .rejects.toThrow("memo_duplicate_pending_changes");
      expect(apiCalls).toEqual([]);
    });
  });
});


describe("desktop Markdown note creation", () => {
  test("parses imported Markdown before sending it to the sidecar", async () => {
    const markdown = "### 项目经历\n\n**项目亮点：**\n\n* 使用 `Next.js`\n* [文档](https://example.com)";
    await createDesktopRepository().createMemo({ notebookId: "nb", title: "简历", contentMarkdown: markdown, tags: [] });
    expect(lastRequest.method).toBe("memo.create");
    expect(lastRequest.params.contentMarkdown).toBe(markdown);
    const nodes = lastRequest.params.contentJson.content;
    expect(nodes[0]).toMatchObject({ type: "heading", attrs: { level: 3 } });
    expect(nodes[1].content[0].marks).toContainEqual({ type: "bold" });
    expect(nodes[2].type).toBe("bulletList");
    expect(lastRequest.params.contentText).not.toContain("###");
    expect(lastRequest.params.contentText).not.toContain("**");
  });

  test("preserves an explicitly supplied rich document", async () => {
    const contentJson = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "**literal**" }] }] };
    await createDesktopRepository().createMemo({ notebookId: "nb", title: "Rich", contentJson, contentMarkdown: "different", tags: [] });
    expect(lastRequest.params.contentJson).toEqual(contentJson);
    expect(lastRequest.params.contentText).toBe("**literal**");
  });
});

const { cancelPendingDesktopImportMemo } = await import("./desktop-repository.ts");

// Routes sidecar RPCs to `handlers` and records every call and dispatched event.
const withSidecar = async (handlers, run, { online = true, bridge = {} } = {}) => {
  const { api } = await import("./api.ts");
  const desktop = window.edgeeverDesktop;
  const original = { ...desktop };
  const dispatchEvent = window.dispatchEvent;
  const onLine = Object.getOwnPropertyDescriptor(globalThis.navigator, "onLine");
  Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: online });
  const calls = [];
  const events = [];
  const apiOriginals = {};
  const stubApi = (overrides) => {
    for (const [key, value] of Object.entries(overrides)) {
      if (!(key in apiOriginals)) apiOriginals[key] = api[key];
      api[key] = value;
    }
  };
  window.dispatchEvent = (event) => { events.push(event.type); return true; };
  Object.assign(desktop, bridge, {
    sidecarRequest: async (method, params) => {
      calls.push({ method, params });
      const handler = handlers[method];
      if (!handler) throw new Error(`Unexpected sidecar method: ${method}`);
      return handler(params);
    },
  });
  try {
    await run({ calls, events, stubApi });
  } finally {
    for (const key of Object.keys(desktop)) if (!(key in original)) delete desktop[key];
    Object.assign(desktop, original);
    Object.assign(api, apiOriginals);
    window.dispatchEvent = dispatchEvent;
    if (onLine) Object.defineProperty(globalThis.navigator, "onLine", onLine);
    else delete globalThis.navigator.onLine;
  }
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const emptySummary = { totalCount: 0, totalBytes: 0, imageCount: 0, attachmentCount: 0 };
const desktopResource = (id, overrides = {}) => ({
  id, memoId: "memo-1", kind: "attachment", filename: `${id}.txt`, byteSize: 3, url: `/api/v1/resources/${id}/blob`, ...overrides,
});
const desktopTemplate = (id, overrides = {}) => ({
  id, name: id, description: null, title: `${id} title`, contentJson: { type: "doc", content: [] }, contentMarkdown: "**Body**", tags: ["t"],
  createdAt: "2026-01-01", updatedAt: "2026-01-01", ...overrides,
});

describe("desktop repository bridge", () => {
  test("rejects every request when the desktop bridge is unavailable", async () => {
    window.edgeeverDesktop.isAvailable = false;
    try {
      await expect(createDesktopRepository().listNotebooks()).rejects.toThrow("EdgeEver desktop bridge is unavailable");
    } finally {
      window.edgeeverDesktop.isAvailable = true;
    }
  });

  test("announces queue changes after every local mutation", async () => {
    const ok = () => ({ ok: true });
    const handlers = Object.fromEntries([
      "notebook.create", "notebook.update", "notebook.delete", "notebook.trash", "notebook.restore", "template.create", "template.update", "template.delete",
      "tag.rename", "tag.delete", "memo.moveBatch", "memo.deleteBatch", "memo.emptyTrash", "memo.pinBatch", "memo.delete",
    ].map((method) => [method, ok]));
    handlers["memo.restore"] = () => ({ memo: { id: "memo-1" } });
    await withSidecar(handlers, async ({ calls, events }) => {
      const repository = createDesktopRepository();
      await repository.createNotebook({ name: "A" });
      await repository.updateNotebook("nb-1", { name: "B" });
      await repository.deleteNotebook("nb-1");
      await repository.trashNotebook("nb-1");
      await repository.restoreNotebook("nb-1");
      await repository.createTemplate({ name: "T" });
      await repository.updateTemplate("tpl-1", { name: "U" });
      await repository.deleteTemplate("tpl-1");
      await repository.renameTag("a", "b");
      await repository.deleteTag("b");
      await repository.moveMemos({ memoIds: ["m"], notebookId: "nb-2" });
      await repository.deleteMemos({ memoIds: ["m"] });
      await repository.emptyTrash();
      await repository.pinMemos({ memoIds: ["m"], isPinned: true });
      await repository.deleteMemo("memo-1");
      expect(await repository.restoreMemo("memo-1")).toEqual({ memo: { id: "memo-1" }, queued: true });
      expect(events).toHaveLength(16);
      expect(new Set(events)).toEqual(new Set(["edgeever:sync-queue-changed"]));
      expect(calls.find((call) => call.method === "notebook.update").params).toEqual({ notebookId: "nb-1", name: "B" });
      expect(calls.find((call) => call.method === "notebook.trash").params).toEqual({ notebookId: "nb-1" });
      expect(calls.find((call) => call.method === "template.update").params).toEqual({ templateId: "tpl-1", name: "U" });
      expect(calls.find((call) => call.method === "memo.delete").params).toEqual({ memoId: "memo-1", permanent: false });
    });
  });

  test("cancels a pending import by permanently deleting its queued create", async () => {
    await withSidecar({ "memo.delete": () => ({ ok: true }) }, async ({ calls, events }) => {
      expect(await cancelPendingDesktopImportMemo("memo-import")).toEqual({ ok: true });
      expect(calls).toEqual([{ method: "memo.delete", params: { memoId: "memo-import", permanent: true, cancelPendingCreate: true } }]);
      expect(events).toEqual(["edgeever:sync-queue-changed"]);
    });
  });
});

describe("desktop repository templates", () => {
  test("returns cached templates and refreshes the cache in the background", async () => {
    const cached = [];
    await withSidecar({
      "template.list": () => ({ templates: [desktopTemplate("tpl-local")] }),
      "template.cache": ({ template }) => { cached.push(template.id); return { ok: true }; },
    }, async ({ stubApi }) => {
      stubApi({ listTemplates: async () => ({ templates: [desktopTemplate("tpl-remote")] }) });
      expect((await createDesktopRepository().listTemplates()).templates.map((template) => template.id)).toEqual(["tpl-local"]);
      await settle();
      expect(cached).toEqual(["tpl-remote"]);
    });
  });

  test("keeps cached templates when the background refresh fails", async () => {
    await withSidecar({ "template.list": () => ({ templates: [desktopTemplate("tpl-local")] }) }, async ({ stubApi }) => {
      stubApi({ listTemplates: async () => { throw new Error("network down"); } });
      expect((await createDesktopRepository().listTemplates()).templates).toHaveLength(1);
      await settle();
    });
  });

  test("returns the empty cache offline without contacting the server", async () => {
    await withSidecar({ "template.list": () => ({ templates: [] }) }, async ({ stubApi }) => {
      stubApi({ listTemplates: async () => { throw new Error("must not call the server"); } });
      expect(await createDesktopRepository().listTemplates()).toEqual({ templates: [] });
    }, { online: false });
  });

  test("fills an empty cache from the server when online", async () => {
    const cached = [];
    await withSidecar({
      "template.list": () => ({ templates: [] }),
      "template.cache": ({ template }) => { cached.push(template.id); return { ok: true }; },
    }, async ({ stubApi }) => {
      stubApi({ listTemplates: async () => ({ templates: [desktopTemplate("tpl-a"), desktopTemplate("tpl-b")] }) });
      expect((await createDesktopRepository().listTemplates()).templates.map((template) => template.id)).toEqual(["tpl-a", "tpl-b"]);
      expect(cached).toEqual(["tpl-a", "tpl-b"]);
    });
  });

  test("creates a note from a cached template and rejects an unknown template", async () => {
    await withSidecar({
      "template.list": () => ({ templates: [desktopTemplate("tpl-1")] }),
      "memo.create": (params) => ({ memo: { id: "memo-new", ...params } }),
    }, async ({ calls, stubApi }) => {
      stubApi({ listTemplates: async () => ({ templates: [] }) });
      const repository = createDesktopRepository();
      const { memo } = await repository.useTemplate("tpl-1", "nb-1");
      expect(memo).toMatchObject({ notebookId: "nb-1", title: "tpl-1 title", contentMarkdown: "**Body**", tags: ["t"], contentText: "Body" });
      await expect(repository.useTemplate("tpl-missing", "nb-1")).rejects.toThrow("Template not found: tpl-missing");
      expect(calls.filter((call) => call.method === "memo.create")).toHaveLength(1);
    });
  });

  test("renders template title placeholders when creating a memo from a cached desktop template", async () => {
    await withSidecar({
      "template.list": () => ({
        templates: [{
          ...desktopTemplate("tpl-vars"),
          name: "每日反思",
          title: "{{date:YYYY/MM/DD}} {{title}} {{unknown}}",
        }],
      }),
      "memo.create": (params) => ({ memo: { id: "memo-vars", ...params } }),
    }, async ({ stubApi }) => {
      stubApi({ listTemplates: async () => ({ templates: [] }) });
      const { memo } = await createDesktopRepository().useTemplate("tpl-vars", "nb-1", "zh-CN", "Asia/Shanghai");
      expect(memo.title).toMatch(/^\d{4}\/\d{2}\/\d{2} 每日反思 \{\{unknown\}\}$/);
    });
  });
});

describe("desktop repository resources", () => {
  test("caches uploaded resources in the sidecar and serves them through the desktop protocol", async () => {
    await withSidecar({ "resource.cache": () => ({ ok: true }) }, async ({ calls, stubApi }) => {
      stubApi({ uploadMemoResource: async () => ({ resource: desktopResource("res-up") }) });
      const { resource } = await createDesktopRepository().uploadMemoResource("memo-1", new File(["abc"], "a.txt"));
      expect(resource.url).toBe("edgeever-resource://resource/res-up");
      expect(calls).toEqual([{ method: "resource.cache", params: { resource: desktopResource("res-up") } }]);
    });
  });

  test("reads resource bytes from the escaped blob endpoint", async () => {
    await withSidecar({}, async ({ stubApi }) => {
      const urls = [];
      stubApi({ getResourceResponse: async (url, init) => { urls.push([url, init]); return new Response("bytes"); } });
      expect(await (await createDesktopRepository().readResource("res/1")).text()).toBe("bytes");
      expect(urls).toEqual([["/api/v1/resources/res%2F1/blob", { cache: "no-store" }]]);
    });
  });

  test("prefers the native desktop resource cache when available and falls back on error", async () => {
    await withSidecar({}, async ({ stubApi }) => {
      const previousRead = window.edgeeverDesktop.readResource;
      const requested = [];
      let apiHits = 0;
      stubApi({
        getResourceResponse: async () => {
          apiHits += 1;
          return new Response("remote-bytes", { headers: { "content-type": "application/json" } });
        },
      });
      try {
        window.edgeeverDesktop.readResource = async (id) => {
          requested.push(id);
          return {
            type: "application/vnd.excalidraw+json",
            bytes: new TextEncoder().encode('{"type":"excalidraw"}'),
          };
        };
        const cachedBlob = await createDesktopRepository().readResource("res_wb_1");
        expect(cachedBlob.type).toBe("application/vnd.excalidraw+json");
        expect(await cachedBlob.text()).toBe('{"type":"excalidraw"}');
        expect(requested).toEqual(["res_wb_1"]);
        expect(apiHits).toBe(0);

        window.edgeeverDesktop.readResource = async () => {
          throw new Error("cache unavailable");
        };
        expect(await (await createDesktopRepository().readResource("res_wb_2")).text()).toBe("remote-bytes");
        expect(apiHits).toBe(1);
      } finally {
        window.edgeeverDesktop.readResource = previousRead;
      }
    });
  });

  test("replaces the cached resource after updating its contents", async () => {
    await withSidecar({ "resource.delete": () => ({ ok: true }), "resource.cache": () => ({ ok: true }) }, async ({ calls, stubApi }) => {
      stubApi({ updateResourceContent: async (id) => ({ resource: desktopResource(id, { byteSize: 9 }) }) });
      const { resource } = await createDesktopRepository().updateResource("res-1", new File(["x"], "a.txt"), "hash");
      expect(resource.url).toBe("edgeever-resource://resource/res-1");
      expect(calls.map((call) => call.method)).toEqual(["resource.delete", "resource.cache"]);
    });
  });

  test("does not touch the sidecar cache when the server update fails", async () => {
    await withSidecar({}, async ({ calls, stubApi }) => {
      stubApi({ updateResourceContent: async () => { throw new Error("hash mismatch"); } });
      await expect(createDesktopRepository().updateResource("res-1", new File(["x"], "a.txt"), "stale")).rejects.toThrow("hash mismatch");
      expect(calls).toEqual([]);
    });
  });

  test("lists cached resources with staged uploads first and summed totals", async () => {
    let refreshes = 0;
    await withSidecar({
      "resource.list": () => ({ resources: [desktopResource("res-1"), desktopResource("res-abs", { url: "https://cdn.example.com/res-abs" })], summary: { totalCount: 2, totalBytes: 6, imageCount: 0, attachmentCount: 2 } }),
      "resource.cache": () => ({ ok: true }),
    }, async ({ stubApi }) => {
      stubApi({ listResources: async () => { refreshes += 1; return { resources: [desktopResource("res-1")], summary: emptySummary }; } });
      const result = await createDesktopRepository().listResources();
      expect(result.resources.map((resource) => resource.url)).toEqual([
        "edgeever-staged://stage-1",
        "edgeever-resource://resource/res-1",
        "https://cdn.example.com/res-abs",
      ]);
      expect(result.summary).toEqual({ totalCount: 3, totalBytes: 16, imageCount: 1, attachmentCount: 2 });
      await settle();
      expect(refreshes).toBe(1);
    }, { bridge: { apiBaseUrl: "https://notes.example.com/", listStagedResources: async () => [{ id: "stage-1", memoId: "memo-1", name: "shot.png", type: "image/png", size: 10 }] } });
  });

  test("persists the full server summary across cached loads and emits a refresh event", async () => {
    const storageMap = new Map();
    const previousStorage = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        getItem: (key) => storageMap.get(key) ?? null,
        setItem: (key, value) => { storageMap.set(key, value); },
        removeItem: (key) => { storageMap.delete(key); },
      },
    });
    const serverSummary = { totalCount: 18967, totalBytes: 6028160339, imageCount: 18112, attachmentCount: 855 };
    const refreshedDetails = [];
    try {
      await withSidecar({
        "resource.list": () => ({
          resources: [desktopResource("res-1")],
          summary: { totalCount: 500, totalBytes: 476000000, imageCount: 442, attachmentCount: 58 },
        }),
        "resource.cache": () => ({ ok: true }),
      }, async ({ stubApi }) => {
        const previousDispatch = window.dispatchEvent;
        window.dispatchEvent = (event) => {
          if (event.type === "edgeever:resources-refreshed") refreshedDetails.push(event.detail);
          return previousDispatch(event);
        };
        stubApi({
          listResources: async () => ({
            resources: [desktopResource("res-remote")],
            summary: serverSummary,
          }),
        });
        const repo = createDesktopRepository();
        const first = await repo.listResources();
        // Before the first remote refresh completes, only the local + staged summary is known.
        expect(first.summary).toEqual({ totalCount: 501, totalBytes: 476000010, imageCount: 443, attachmentCount: 58 });
        await settle();
        expect(refreshedDetails).toHaveLength(1);
        expect(refreshedDetails[0].summary).toEqual({
          totalCount: 18968,
          totalBytes: 6028160349,
          imageCount: 18113,
          attachmentCount: 855,
        });
        expect(refreshedDetails[0].resources.map((resource) => resource.url)).toEqual([
          "edgeever-staged://stage-1",
          "edgeever-resource://resource/res-remote",
        ]);

        // Subsequent opens reuse the persisted server summary immediately instead of reverting to local 500.
        const second = await repo.listResources();
        expect(second.summary).toEqual({
          totalCount: 18968,
          totalBytes: 6028160349,
          imageCount: 18113,
          attachmentCount: 855,
        });
        await settle();
      }, {
        bridge: {
          apiBaseUrl: "https://notes.example.com/",
          listStagedResources: async () => [{ id: "stage-1", memoId: "memo-1", name: "shot.png", type: "image/png", size: 10 }],
        },
      });
    } finally {
      if (previousStorage) Object.defineProperty(window, "localStorage", previousStorage);
      else delete window.localStorage;
    }
  });

  test("returns the empty cache offline and fills it from the server online", async () => {
    await withSidecar({ "resource.list": () => ({ resources: [], summary: emptySummary }) }, async ({ stubApi }) => {
      stubApi({ listResources: async () => { throw new Error("must not call the server"); } });
      expect(await createDesktopRepository().listResources()).toEqual({ resources: [], summary: emptySummary });
    }, { online: false });

    const cached = [];
    await withSidecar({
      "resource.list": () => ({ resources: [], summary: emptySummary }),
      "resource.cache": ({ resource }) => { cached.push(resource.id); return { ok: true }; },
    }, async ({ stubApi }) => {
      stubApi({ listResources: async () => ({ resources: [desktopResource("res-2")], summary: { ...emptySummary, totalCount: 1 } }) });
      const result = await createDesktopRepository().listResources();
      expect(result.resources.map((resource) => resource.url)).toEqual(["edgeever-resource://resource/res-2"]);
      expect(cached).toEqual(["res-2"]);
    });
  });

  test("surfaces a server failure on an empty cache unless staged uploads can still be shown", async () => {
    await withSidecar({ "resource.list": () => ({ resources: [], summary: emptySummary }) }, async ({ stubApi }) => {
      stubApi({ listResources: async () => { throw new Error("network down"); } });
      await expect(createDesktopRepository().listResources()).rejects.toThrow("network down");
    });
  });

  test("renames and deletes resources on the server before updating the sidecar cache", async () => {
    await withSidecar({ "resource.cache": () => ({ ok: true }), "resource.delete": () => ({ ok: true }) }, async ({ calls, stubApi }) => {
      stubApi({
        renameResource: async (id, filename) => ({ resource: desktopResource(id, { filename }) }),
        deleteResource: async () => ({ ok: true }),
      });
      const repository = createDesktopRepository();
      const renamed = await repository.renameResource("res-1", "new.txt");
      expect(renamed.resource).toMatchObject({ filename: "new.txt", url: "edgeever-resource://resource/res-1" });
      expect(await repository.deleteResource("res-1")).toEqual({ ok: true });
      expect(calls.map((call) => call.method)).toEqual(["resource.cache", "resource.delete"]);
    });
  });

  test("keeps the sidecar cache when the server delete fails", async () => {
    await withSidecar({}, async ({ calls, stubApi }) => {
      stubApi({ deleteResource: async () => { throw new Error("forbidden"); } });
      await expect(createDesktopRepository().deleteResource("res-1")).rejects.toThrow("forbidden");
      expect(calls).toEqual([]);
    });
  });
});

describe("desktop repository notes", () => {
  test("lists tags from the sidecar", async () => {
    await withSidecar({ "tag.list": () => ({ tags: [{ name: "a", memoCount: 1, updatedAt: null }] }) }, async () => {
      expect((await createDesktopRepository().listTags()).tags[0].name).toBe("a");
    });
  });

  test("stores a gallery for an offline merge and opens it with desktop resource URLs", async () => {
    const sources = ["a", "b"].map((id) => {
      const src = `/api/v1/resources/res_${id}/blob`;
      return {
        id, revision: 1, contentHash: `hash-${id}`, contentMarkdown: `![${id}](${src})`,
        contentJson: { type: "doc", content: [{ type: "image", attrs: { src, alt: id } }] },
      };
    });
    let stored;
    await withSidecar({
      "memo.get": ({ memoId }) => ({ memo: sources.find((memo) => memo.id === memoId) ?? stored }),
      "memo.merge": ({ preparedContent }) => {
        const { sources: snapshots, ...body } = preparedContent;
        expect(snapshots).toEqual(sources.map(({ id, revision, contentHash }) => ({ id, revision, contentHash })));
        expect(body.contentMarkdown).not.toContain("edgeever:merge-divider");
        expect(body.contentJson.content[0].content.map((image) => image.attrs.src))
          .toEqual(["/api/v1/resources/res_a/blob", "/api/v1/resources/res_b/blob"]);
        stored = { id: "memo-merged", mergeSourceCount: 2, ...body };
        return { memo: stored };
      },
    }, async ({ events }) => {
      const repository = createDesktopRepository();
      const merged = await repository.mergeMemos({ memoIds: ["a", "b"] });
      const reopened = await repository.getMemo(merged.memo.id);
      for (const { memo } of [merged, reopened]) {
        expect(memo.contentJson.content.map((node) => node.type)).toEqual(["edgeeverImageGallery"]);
        expect(memo.contentJson.content[0].content.map((image) => image.attrs.src))
          .toEqual(["edgeever-resource://resource/res_a", "edgeever-resource://resource/res_b"]);
      }
      expect(events).toEqual(["edgeever:sync-queue-changed"]);
    }, { online: false });
  });

  test("refuses to prepare an HTML note for desktop merge and never calls memo.merge", async () => {
    const { createHtmlDocument, serializeHtmlDocument } = await import("@edgeever/shared");
    const htmlMarkdown = serializeHtmlDocument(createHtmlDocument("<!doctype html><h1>Interactive source</h1><script>run()</script>", 800));
    const sources = [
      { id: "html", revision: 2, contentHash: "hash-html", contentMarkdown: htmlMarkdown, contentJson: { type: "doc", content: [] } },
      { id: "prose", revision: 1, contentHash: "hash-prose", contentMarkdown: "plain body", contentJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "plain body" }] }] } },
    ];
    let mergeCalls = 0;
    await withSidecar({
      "memo.get": ({ memoId }) => ({ memo: sources.find((memo) => memo.id === memoId) }),
      "memo.merge": () => {
        mergeCalls += 1;
        return { memo: { id: "memo-merged" } };
      },
    }, async () => {
      await expect(createDesktopRepository().mergeMemos({ memoIds: ["html", "prose"] }))
        .rejects.toThrow("HTML notes cannot be merged");
    });
    expect(mergeCalls).toBe(0);
  });

  test("reopens an older pending merge with both images and its divider", async () => {
    const imageLines = ["first", "second"].map((id) => `![${id}.webp](/api/v1/resources/res_${id}/blob)`);
    const stored = {
      id: "memo_local_merged",
      mergeSourceCount: 2,
      contentMarkdown: imageLines.join("\n\n<!-- edgeever:merge-divider -->\n\n---\n\n"),
      contentJson: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: imageLines[0] }] },
          { type: "edgeeverMergeDivider" },
          { type: "paragraph", content: [{ type: "text", text: imageLines[1] }] },
        ],
      },
    };
    await withSidecar({ "memo.get": () => ({ memo: stored }) }, async () => {
      const { memo } = await createDesktopRepository().getMemo(stored.id);
      expect(memo.contentJson.content.map((node) => node.type)).toEqual(["image", "edgeeverMergeDivider", "image"]);
      expect(memo.contentJson.content.filter((node) => node.type === "image").map((node) => node.attrs.src))
        .toEqual(["edgeever-resource://resource/res_first", "edgeever-resource://resource/res_second"]);
    }, { online: false });

    // A real rich document with different Markdown must keep its image attributes.
    const rich = {
      ...stored,
      contentJson: {
        type: "doc",
        content: [
          { type: "image", attrs: { src: "/api/v1/resources/res_first/blob", width: 35 } },
          ...stored.contentJson.content.slice(1),
        ],
      },
    };
    await withSidecar({ "memo.get": () => ({ memo: rich }) }, async () => {
      const { memo } = await createDesktopRepository().getMemo(rich.id);
      expect(memo.contentJson.content[0].attrs).toEqual({ src: "edgeever-resource://resource/res_first", width: 35 });
      expect(memo.contentJson.content[2]).toEqual(rich.contentJson.content[2]);
    });
  });

  for (const version of [3, 4]) test(`keeps board automation outputs in the offline desktop update and its replayable row delta (v${version})`, async () => {
    const { serializeTableDocument, parseTableDocument, updateTableCell, markdownToDoc } = await import("@edgeever/shared");
    const { queuedTableMutation, tableSyncBase } = await import("./table-sync");
    const tracking = version === 4 ? { trackHistory: true } : {};
    const table = {
      schemaVersion: version,
      ...(version === 4 && { historyRef: 1, history: { events: [], deleted: [] } }),
      fields: [
        { id: "status", name: "Status", type: "select", options: ["Open", "Done"], ...tracking },
        { id: "stamp", name: "Finished", type: "datetime", ...tracking },
        { id: "summary", name: "Summary", type: "text" },
      ],
      views: [{ id: "board", name: "Board", match: "all", filters: [], sorts: [], layout: { type: "board", fieldId: "status" } }],
      records: [{ id: "task", cells: { status: "Open", stamp: "", summary: "" } }],
      computed: { summary: { field: "status" } },
      rules: [{ trigger: { field: "status" }, condition: true, actions: [{ field: "stamp", value: { triggerTime: true } }] }],
    };
    const memo = { id: "board-note", title: "Board", revision: 2, contentHash: "base", tags: [],
      sharedTableRevision: 1, contentMarkdown: serializeTableDocument(table), contentJson: markdownToDoc("Board") };
    const edited = updateTableCell(table, "task", "status", "Done");
    const input = { ...memo, contentMarkdown: serializeTableDocument(edited), tableBase: tableSyncBase(memo) };
    await withSidecar({ "memo.update": () => ({ memo: input }) }, async ({ calls }) => {
      await createDesktopRepository().updateMemo(memo, input);
      const draft = calls.find(call => call.method === "memo.update").params;
      expect(draft.tableBase).toEqual(input.tableBase);
      const stored = parseTableDocument(draft.contentMarkdown);
      expect(stored.rules).toEqual(table.rules);
      expect(stored.computed).toEqual(table.computed);
      expect(stored.records[0].cells.stamp).toMatch(/T.*Z$/);
      const delta = await queuedTableMutation(draft, "first");
      expect(delta.tableSchemaVersion).toBe(version);
      if (version === 4) {
        expect(delta.history).toEqual(edited.history);
        expect(delta.history.events.map(event => event.source).sort()).toEqual(["automation", "user"]);
        expect(new Set(delta.history.events.map(event => event.operationId)).size).toBe(1);
      }
      expect(delta.puts).toEqual(edited.records);
      expect((await queuedTableMutation(draft, "reconnected")).mutationId).toBe(delta.mutationId);
    }, { online: false });
  });

  test("refuses to duplicate a note offline", async () => {
    await withSidecar({}, async ({ calls }) => {
      await expect(createDesktopRepository().duplicateMemo("memo-1")).rejects.toThrow("memo_duplicate_offline");
      expect(calls).toEqual([]);
    }, { online: false });
  });

  test("passes the guarded-save error through when it is neither a conflict nor an old host", async () => {
    const memo = { id: "guarded", revision: 2, contentHash: "base", title: "Title", tags: [], contentMarkdown: "Original", contentJson: { type: "doc", content: [] } };
    await withSidecar({ "memo.updateGuarded": () => { throw "disk full"; } }, async () => {
      const error = await createDesktopRepository().updateMemo(memo, { title: "Title", contentJson: memo.contentJson, tags: [] }, { guardLocalSnapshot: true }).catch((caught) => caught);
      expect(error).toBe("disk full");
    });
  });

  test("adopts the cloud copy by acknowledging the update conflict and discarding other conflicts of the note", async () => {
    await withSidecar({
      "sync.outbox.list": () => ({ items: [
        { id: 1, kind: "memo.update", entityId: "memo-1", status: "conflict", version: 3 },
        { id: 2, kind: "memo.delete", entityId: "memo-1", status: "conflict", version: 1 },
        { id: 3, kind: "memo.update", entityId: "memo-1", status: "pending", version: 4 },
        { id: 4, kind: "memo.update", entityId: "memo-other", status: "conflict", version: 1 },
      ] }),
      "sync.outbox.ack": () => ({ ok: true }),
      "sync.outbox.discard": () => ({ ok: true }),
    }, async ({ calls, events, stubApi }) => {
      const cloud = { id: "memo-1", title: "Cloud", contentJson: { type: "doc", content: [] }, contentMarkdown: "Cloud" };
      stubApi({ getMemo: async () => ({ memo: cloud }) });
      const { memo } = await createDesktopRepository().adoptCloudMemo("memo-1");
      expect(memo.title).toBe("Cloud");
      expect(calls.map((call) => call.method)).toEqual(["sync.outbox.list", "sync.outbox.ack", "sync.outbox.discard"]);
      expect(calls[0].params.entityId).toBe("memo-1");
      expect(calls[1].params).toEqual({ id: 1, version: 3, adoptCloud: true, expectedRowPage: null, remoteMemo: cloud });
      expect(calls[2].params).toEqual({ id: 2 });
      expect(events).toEqual(["edgeever:sync-queue-changed"]);
    });
  });

  test("returns cached revisions offline and caches server revisions online", async () => {
    const local = { revisions: [{ id: "rev-local" }] };
    await withSidecar({ "memo.revisions": () => local }, async ({ stubApi }) => {
      stubApi({ listMemoRevisions: async () => { throw new Error("must not call the server"); } });
      expect(await createDesktopRepository().listMemoRevisions("memo-1")).toBe(local);
    }, { online: false });

    const cached = [];
    await withSidecar({
      "memo.revisions": () => local,
      "memo.revision.cache": ({ revision }) => { cached.push(revision.id); return { ok: true }; },
    }, async ({ stubApi }) => {
      stubApi({ listMemoRevisions: async () => ({ revisions: [{ id: "rev-remote" }] }) });
      expect((await createDesktopRepository().listMemoRevisions("memo-1")).revisions).toEqual([{ id: "rev-remote" }]);
      expect(cached).toEqual(["rev-remote"]);
    });
  });

  test("falls back to cached revisions on a server failure and reports it when none are cached", async () => {
    const local = { revisions: [{ id: "rev-local" }] };
    let revisions = local;
    await withSidecar({ "memo.revisions": () => revisions }, async ({ stubApi }) => {
      stubApi({ listMemoRevisions: async () => { throw new Error("network down"); } });
      const repository = createDesktopRepository();
      expect(await repository.listMemoRevisions("memo-1")).toBe(local);
      revisions = { revisions: [] };
      await expect(repository.listMemoRevisions("memo-1")).rejects.toThrow("network down");
    });
  });

  test("restores a revision in the sidecar and shows it through the desktop protocol", async () => {
    await withSidecar({
      "memo.restoreRevision": () => ({ memo: { id: "memo-1", contentJson: { type: "doc", content: [] }, contentMarkdown: "![x](/api/v1/resources/res-9/blob)" } }),
    }, async ({ calls, events }) => {
      const { memo } = await createDesktopRepository().restoreMemoRevision("memo-1", "rev-1");
      expect(memo.contentMarkdown).toBe("![x](edgeever-resource://resource/res-9)");
      expect(calls[0].params).toEqual({ memoId: "memo-1", revisionId: "rev-1" });
      expect(events).toEqual(["edgeever:sync-queue-changed"]);
    });
  });

  test("reports a no-op sync because the desktop host synchronizes on its own", async () => {
    expect(await createDesktopRepository().sync()).toEqual({ bootstrapped: false, changed: 0 });
  });

  test("lists todo memos via the sidecar fast path and falls back cleanly on older sidecars", async () => {
    const fastMemo = {
      id: "memo-todo-1",
      notebookId: "nb-1",
      title: "Todo",
      contentJson: { type: "doc", content: [{ type: "taskList", content: [{ type: "taskItem", attrs: { checked: false } }] }] },
      contentMarkdown: "- [ ] Task",
      isDeleted: false,
      revision: 1,
      updatedAt: "2026-12-11T00:00:00Z",
    };
    await withSidecar({
      "memo.listTodoMemos": () => ({ memos: [fastMemo] }),
    }, async ({ calls }) => {
      const result = await createDesktopRepository().listTodoMemos();
      expect(result.memos).toEqual([fastMemo]);
      expect(calls).toEqual([{ method: "memo.listTodoMemos", params: {} }]);
    });

    await withSidecar({
      "memo.listTodoMemos": () => {
        throw new Error("Unknown sidecar method: memo.listTodoMemos");
      },
      "memo.list": () => ({ memos: [{ id: "memo-legacy-1" }], totalCount: 1, nextCursor: null }),
      "memo.get": ({ memoId }) => ({ memo: { ...fastMemo, id: memoId } }),
    }, async ({ calls }) => {
      const result = await createDesktopRepository().listTodoMemos();
      expect(result.memos.map((m) => m.id)).toEqual(["memo-legacy-1"]);
      expect(calls.map((c) => c.method)).toEqual(["memo.listTodoMemos", "memo.list", "memo.get"]);
    });
  });
});
