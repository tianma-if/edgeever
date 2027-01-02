import { describe, expect, test } from "bun:test";
import { parseTableDocument, serializeTableDocument } from "@edgeever/shared/table";
import {
  bookmarkRecordId,
  classifyBookmarkByRule,
  normalizeBookmarkUrl,
} from "./src/bookmark";
import {
  BOOKMARK_TABLE_FIELD_IDS,
  createBookmarkTableSeed,
} from "./src/bookmark-table-schema";
import {
  saveTabToBookmarkTable,
  syncBrowserBookmarksToTable,
} from "./src/bookmark-table-sync";

function createInMemoryChromeStorage() {
  const store = new Map();
  return {
    store,
    storage: {
      local: {
        async get(query) {
          if (typeof query === "string") {
            return store.has(query) ? { [query]: store.get(query) } : {};
          }
          if (query && typeof query === "object") {
            const out = {};
            for (const [k, fallback] of Object.entries(query)) {
              out[k] = store.has(k) ? store.get(k) : fallback;
            }
            return out;
          }
          return Object.fromEntries(store);
        },
        async set(values) {
          for (const [k, v] of Object.entries(values)) {
            store.set(k, structuredClone(v));
          }
        },
      },
    },
  };
}

function createFakeEdgeEverTableBackend() {
  const memos = new Map();
  let nextId = 1;
  let forceConflictOnce = false;
  let aiBalance = 100;
  let operationsBatches = 0;

  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = (init.method || "GET").toUpperCase();
    const body = init.body ? JSON.parse(String(init.body)) : null;

    if (url.pathname === "/api/v1/notebooks" && method === "GET") {
      return Response.json({ notebooks: [{ id: "nb_inbox", name: "Inbox", slug: "inbox" }] });
    }

    if (url.pathname === "/api/v1/memos" && method === "POST") {
      const id = `memo_tbl_${nextId++}`;
      const doc = parseTableDocument(body.contentMarkdown);
      if (!doc) {
        return Response.json({ error: { code: "invalid_table" } }, { status: 400 });
      }
      memos.set(id, {
        id,
        notebookId: body.notebookId,
        title: body.title,
        revision: 1,
        doc,
      });
      return Response.json(
        {
          memo: {
            id,
            notebookId: body.notebookId,
            revision: 1,
            contentMarkdown: body.contentMarkdown,
          },
        },
        { status: 201 },
      );
    }

    const memoMatch = url.pathname.match(/^\/api\/v1\/memos\/([^/]+)$/);
    if (memoMatch && method === "GET") {
      const entry = memos.get(decodeURIComponent(memoMatch[1]));
      if (!entry) return Response.json({ error: { code: "not_found" } }, { status: 404 });
      return Response.json({
        memo: {
          id: entry.id,
          notebookId: entry.notebookId,
          revision: entry.revision,
          contentMarkdown: serializeTableDocument(entry.doc),
        },
      });
    }

    const opsMatch = url.pathname.match(/^\/api\/v1\/memos\/([^/]+)\/table\/operations$/);
    if (opsMatch && method === "POST") {
      operationsBatches += 1;
      const entry = memos.get(decodeURIComponent(opsMatch[1]));
      if (!entry) return Response.json({ error: { code: "not_found" } }, { status: 404 });
      if (body.operations.length > 50) {
        return Response.json({ error: { code: "batch_too_large" } }, { status: 400 });
      }
      if (forceConflictOnce) {
        forceConflictOnce = false;
        entry.revision += 1;
        return Response.json(
          { error: { code: "revision_conflict", message: "Stale revision" } },
          { status: 409 },
        );
      }
      if (body.expectedRevision !== entry.revision) {
        return Response.json(
          { error: { code: "revision_conflict", message: "Stale revision" } },
          { status: 409 },
        );
      }

      for (const op of body.operations) {
        const idx = entry.doc.records.findIndex((r) => r.id === op.recordId);
        if (op.op === "add_record") {
          if (idx >= 0) {
            return Response.json({ error: { code: "duplicate_record" } }, { status: 400 });
          }
          entry.doc.records.push({ id: op.recordId, cells: { ...op.cells } });
        } else if (op.op === "update_record") {
          if (idx < 0) {
            return Response.json({ error: { code: "not_found" } }, { status: 404 });
          }
          entry.doc.records[idx] = {
            id: op.recordId,
            cells: { ...entry.doc.records[idx].cells, ...op.cells },
          };
        } else if (op.op === "remove_record") {
          if (idx < 0) {
            return Response.json({ error: { code: "not_found" } }, { status: 404 });
          }
          entry.doc.records.splice(idx, 1);
        }
      }
      entry.revision += 1;
      return Response.json({
        memo: {
          id: entry.id,
          notebookId: entry.notebookId,
          revision: entry.revision,
        },
      });
    }

    if (url.pathname === "/api/v1/cloud/ai/bookmark-classify" && method === "POST") {
      if (aiBalance <= 0) {
        return Response.json(
          {
            error: {
              code: "ai_credits_exhausted",
              balance: 0,
              upgradeUrl: "https://app.edgeever.app/_cloud/billing?buy=ai_credits",
            },
          },
          { status: 402 },
        );
      }
      const allowed = body.items.slice(0, aiBalance);
      aiBalance -= allowed.length;
      return Response.json({
        ok: true,
        partial: allowed.length < body.items.length,
        creditsCharged: allowed.length,
        wallet: { balance: aiBalance },
        upgradeUrl: "https://app.edgeever.app/_cloud/billing?buy=ai_credits",
        results: allowed.map((it) => ({
          id: it.id,
          categoryKey: "ai",
          summary: `AI 归纳: ${it.title.slice(0, 16)}`,
        })),
      });
    }

    return Response.json({ error: "unhandled_route" }, { status: 404 });
  };

  return {
    memos,
    fetchImpl,
    triggerNextConflict: () => {
      forceConflictOnce = true;
    },
    setAiBalance: (n) => {
      aiBalance = n;
    },
    getOperationsBatches: () => operationsBatches,
  };
}

describe("Bookmark multi-dimensional table schema, rules, and mirror sync", () => {
  test("normalizes URLs deterministically, generates valid record IDs, and builds a valid 3-view TableDocument", async () => {
    const u1 = normalizeBookmarkUrl("HTTPS://GitHub.com/tianma-if/edgeever/?utm_source=x&b=2&a=1#readme");
    const u2 = normalizeBookmarkUrl("https://github.com/tianma-if/edgeever?a=1&b=2&fbclid=123");
    expect(u1).toBe("https://github.com/tianma-if/edgeever?a=1&b=2");
    expect(u2).toBe(u1);
    expect(normalizeBookmarkUrl("https://app.example.com/#/dashboard")).toBe("https://app.example.com/#/dashboard");
    expect(normalizeBookmarkUrl("chrome://bookmarks")).toBeNull();
    expect(normalizeBookmarkUrl("javascript:void(0)")).toBeNull();

    const recId = await bookmarkRecordId(u1);
    expect(recId).toMatch(/^bm_[A-Za-z0-9_-]{28}$/);

    expect(
      classifyBookmarkByRule({
        title: "EdgeEver",
        url: "https://github.com/tianma-if/edgeever",
        folderPath: "书签栏",
      }),
    ).toEqual({
      domain: "github.com",
      kindKey: "repo",
      categoryKey: "dev",
    });

    const seed = createBookmarkTableSeed("zh_CN");
    const parsed = parseTableDocument(seed.contentMarkdown);
    expect(parsed).not.toBeNull();
    expect(parsed.fields).toHaveLength(9);
    expect(parsed.views).toHaveLength(3);
  });

  test("batches >50 bookmarks, preserves popup-saved rows and manual edits, ref-counts duplicates, cascades folder deletes, retries 409 conflicts, and handles 402 AI credit exhaustion", async () => {
    const { storage } = createInMemoryChromeStorage();
    const prevChrome = globalThis.chrome;
    const originalFetch = globalThis.fetch;
    const backend = createFakeEdgeEverTableBackend();
    globalThis.fetch = backend.fetchImpl;
    globalThis.chrome = {
      i18n: { getMessage: (k) => k, getUILanguage: () => "zh-CN" },
      storage,
    };

    try {
      const settings = {
        instanceUrl: "https://app.edgeever.app",
        token: "tok_test",
        notebookId: "nb_inbox",
        defaultCaptureMode: "clip",
      };
      let btSettings = {
        enabled: true,
        tableMemoId: "",
        notebookId: "nb_inbox",
        browserSyncEnabled: true,
        cloudAiEnabled: false,
      };

      // 1. First save one link directly via Popup "存入书签表" (not in browser bookmark bar!)
      const popupSaved = await saveTabToBookmarkTable({
        settings,
        btSettings,
        tab: {
          title: "My Secret Clipper Tool",
          url: "https://tool.example.com/secret",
        },
        locale: "zh_CN",
        fetchImpl: backend.fetchImpl,
      });
      btSettings = { ...btSettings, tableMemoId: popupSaved.tableMemoId };

      // 2. Sync 55 browser bookmarks (including duplicate React bookmark in 2 folders!) -> splits into 2 batches (50 + 5)
      const bulkChildren = Array.from({ length: 53 }, (_, i) => ({
        id: `bm_bulk_${i}`,
        title: `Doc Page ${i}`,
        url: `https://docs.example.org/guide/${i}`,
        dateAdded: 1700000000000 + i * 1000,
      }));
      let currentTree = [
        {
          id: "0",
          title: "",
          children: [
            {
              id: "1",
              title: "书签栏",
              children: [
                {
                  id: "f_fe",
                  title: "前端开发",
                  children: [
                    { id: "bm_react_1", title: "React Official", url: "https://react.dev/", dateAdded: 1700000000000 },
                    { id: "bm_figma", title: "Figma Design", url: "https://www.figma.com/files", dateAdded: 1700000000000 },
                  ],
                },
                {
                  id: "f_fav",
                  title: "常用精选",
                  children: [
                    // Duplicate bookmark to exact same normalized URL!
                    { id: "bm_react_2", title: "React Official", url: "https://react.dev/?utm_source=bar", dateAdded: 1700000005000 },
                  ],
                },
                ...bulkChildren,
              ],
            },
          ],
        },
      ];

      const sync1 = await syncBrowserBookmarksToTable({
        settings,
        btSettings,
        getTree: async () => currentTree,
        fetchImpl: backend.fetchImpl,
        locale: "zh_CN",
      });
      expect(sync1.ok).toBe(true);
      expect(sync1.stats).toEqual({
        totalBrowserBookmarks: 55, // 53 bulk + react (deduped across 2 nodes) + figma
        added: 55,
        updated: 0,
        removed: 0,
        aiClassified: 0,
      });

      const tableEntry = backend.memos.get(btSettings.tableMemoId);
      // 1 popup-saved row + 55 browser bookmark rows = 56 total rows!
      expect(tableEntry.doc.records).toHaveLength(56);

      // Simulate user manually editing React row's category & summary in EdgeEver Table UI
      const reactId = await bookmarkRecordId(normalizeBookmarkUrl("https://react.dev/"));
      const reactRec = tableEntry.doc.records.find((r) => r.id === reactId);
      reactRec.cells[BOOKMARK_TABLE_FIELD_IDS.category] = "AI 与数据";
      reactRec.cells[BOOKMARK_TABLE_FIELD_IDS.summary] = "我手写的深度笔记备注";

      // 3. Delete ONLY ONE of the two duplicate React bookmarks (`bm_react_2`) AND rename `bm_figma`
      //    + inject a 409 revision_conflict to verify automatic retry!
      backend.triggerNextConflict();
      currentTree = [
        {
          id: "0",
          title: "",
          children: [
            {
              id: "1",
              title: "书签栏",
              children: [
                {
                  id: "f_fe",
                  title: "前端开发",
                  children: [
                    { id: "bm_react_1", title: "React 19 Docs", url: "https://react.dev/" },
                    { id: "bm_figma", title: "Figma Workspace", url: "https://www.figma.com/files" },
                  ],
                },
                ...bulkChildren,
              ],
            },
          ],
        },
      ];

      const sync2 = await syncBrowserBookmarksToTable({
        settings,
        btSettings,
        getTree: async () => currentTree,
        fetchImpl: backend.fetchImpl,
        locale: "zh_CN",
      });
      expect(sync2.ok).toBe(true);
      expect(sync2.stats.removed).toBe(0); // React still exists in f_fe, Popup row is protected!
      expect(sync2.stats.updated).toBe(2); // React title/folder + Figma title updated

      const updatedReact = tableEntry.doc.records.find((r) => r.id === reactId);
      expect(updatedReact.cells[BOOKMARK_TABLE_FIELD_IDS.title]).toBe("React 19 Docs");
      // Manual category & summary were 100% preserved!
      expect(updatedReact.cells[BOOKMARK_TABLE_FIELD_IDS.category]).toBe("AI 与数据");
      expect(updatedReact.cells[BOOKMARK_TABLE_FIELD_IDS.summary]).toBe("我手写的深度笔记备注");

      // 4. Delete the entire `f_fe` folder ("前端开发" containing React & Figma) -> cascades mirror removal of both,
      //    while STILL preserving the Popup-saved row (`popupSaved.recordId`)!
      currentTree = [
        {
          id: "0",
          title: "",
          children: [
            {
              id: "1",
              title: "书签栏",
              children: [...bulkChildren],
            },
          ],
        },
      ];
      const sync3 = await syncBrowserBookmarksToTable({
        settings,
        btSettings,
        getTree: async () => currentTree,
        fetchImpl: backend.fetchImpl,
        locale: "zh_CN",
      });
      expect(sync3.ok).toBe(true);
      expect(sync3.stats.removed).toBe(2);
      expect(tableEntry.doc.records).toHaveLength(54); // 53 bulk + 1 protected popup-saved row!
      expect(tableEntry.doc.records.some((r) => r.id === popupSaved.recordId)).toBe(true);

      // 5. Turn ON Cloud AI with only 1 credit left and add 2 new bookmarks:
      //    1st bookmark gets AI-classified, 2nd triggers partial/exhausted warning without breaking bookmark sync!
      backend.setAiBalance(1);
      btSettings = { ...btSettings, cloudAiEnabled: true };
      currentTree[0].children[0].children.push(
        { id: "bm_ai_1", title: "New AI Paper 1", url: "https://arxiv.org/abs/2701.00001" },
        { id: "bm_ai_2", title: "New AI Paper 2", url: "https://arxiv.org/abs/2701.00002" },
      );

      const sync4 = await syncBrowserBookmarksToTable({
        settings,
        btSettings,
        getTree: async () => currentTree,
        fetchImpl: backend.fetchImpl,
        locale: "zh_CN",
      });
      expect(sync4.ok).toBe(true);
      expect(sync4.stats.added).toBe(2);
      expect(sync4.stats.aiClassified).toBe(1);
      expect(tableEntry.doc.records).toHaveLength(56);

      // Next new bookmark at 0 credits records ai_credits_exhausted upgradeUrl while still saving the bookmark row!
      currentTree[0].children[0].children.push({
        id: "bm_ai_3",
        title: "New AI Paper 3",
        url: "https://arxiv.org/abs/2701.00003",
      });
      const sync5 = await syncBrowserBookmarksToTable({
        settings,
        btSettings,
        getTree: async () => currentTree,
        fetchImpl: backend.fetchImpl,
        locale: "zh_CN",
      });
      expect(sync5.ok).toBe(true);
      expect(sync5.stats.added).toBe(1);
      expect(sync5.stats.aiClassified).toBe(0);
      expect(sync5.error?.code).toBe("ai_credits_exhausted");
      expect(sync5.error?.upgradeUrl).toContain("/_cloud/billing?buy=ai_credits");
      expect(tableEntry.doc.records).toHaveLength(57);
    } finally {
      globalThis.chrome = prevChrome;
      globalThis.fetch = originalFetch;
    }
  });
});
