import { afterAll, afterEach, beforeEach, describe, expect, test } from "bun:test";
import { IDBKeyRange, indexedDB } from "fake-indexeddb";
import { restoreTestGlobal } from "./restore-test-global.mjs";

const originalIndexedDB = globalThis.indexedDB;
const originalIDBKeyRange = globalThis.IDBKeyRange;
globalThis.indexedDB = indexedDB;
globalThis.IDBKeyRange = IDBKeyRange;

const { localDb } = await import("./local-db.ts");
const {
  applyMemoMutationToTodoCache,
  clearTodoIndexCache,
  getCachedTodoItems,
  refreshTodoIndex,
  toggleTodoChecked,
} = await import("./todo-index.ts");

const SCOPE = "test-todo-index";

const makeMemo = (overrides = {}) => ({
  id: "memo-1",
  notebookId: "nb-1",
  title: "Sprint Plan",
  excerpt: "Review PR [due:: 2026-12-10 15:00]",
  tags: [],
  isPinned: false,
  isArchived: false,
  isDeleted: false,
  revision: 1,
  createdAt: "2026-12-09T01:00:00.000Z",
  updatedAt: "2026-12-09T01:00:00.000Z",
  deletedAt: null,
  contentJson: {
    type: "doc",
    content: [
      {
        type: "taskList",
        content: [
          {
            type: "taskItem",
            attrs: { checked: false },
            content: [
              {
                type: "paragraph",
                content: [
                  { type: "text", text: "Review PR [due:: 2026-12-10 15:00] [remind:: 2026-12-10 14:45]" },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
  contentMarkdown: "- [ ] Review PR [due:: 2026-12-10 15:00] [remind:: 2026-12-10 14:45]",
  contentText: "Review PR [due:: 2026-12-10 15:00] [remind:: 2026-12-10 14:45]",
  contentHash: "hash-1",
  sourceMemoIds: [],
  mergeSourceCount: 0,
  mergedIntoMemoId: null,
  ...overrides,
});

describe("todo index", () => {
  beforeEach(async () => {
    clearTodoIndexCache(SCOPE);
    await localDb.transaction("rw", [localDb.memos, localDb.syncMeta], async () => {
      await localDb.memos.where("scope").equals(SCOPE).delete();
      await localDb.syncMeta.where("scope").equals(SCOPE).delete();
    });
  });

  afterEach(async () => {
    clearTodoIndexCache(SCOPE);
    await localDb.transaction("rw", [localDb.memos, localDb.syncMeta], async () => {
      await localDb.memos.where("scope").equals(SCOPE).delete();
      await localDb.syncMeta.where("scope").equals(SCOPE).delete();
    });
  });

  afterAll(() => {
    restoreTestGlobal("indexedDB", originalIndexedDB, indexedDB);
    restoreTestGlobal("IDBKeyRange", originalIDBKeyRange, IDBKeyRange);
  });

  test("scans scheduled memos once and reuses revision cache on subsequent refreshes", async () => {
    const memo = makeMemo();
    let getMemoCalls = 0;
    const queries = [];
    const repository = {
      listMemos: async (params) => {
        queries.push(params);
        if (params.q === "due::") {
          return { memos: [memo], totalCount: 0, nextCursor: null };
        }
        return { memos: [], totalCount: 0, nextCursor: null };
      },
      getMemo: async () => {
        getMemoCalls += 1;
        return { memo };
      },
    };

    const first = await refreshTodoIndex(repository, SCOPE);
    expect(first).toHaveLength(1);
    expect(first[0].cleanText).toBe("Review PR");
    expect(first[0].due?.raw).toBe("2026-12-10 15:00");
    expect(first[0].remind?.raw).toBe("2026-12-10 14:45");
    expect(getMemoCalls).toBe(1);
    expect(queries.every((q) => q.includeTotal === false)).toBe(true);

    const second = await refreshTodoIndex(repository, SCOPE);
    expect(second).toHaveLength(1);
    expect(getMemoCalls).toBe(1);
  });

  test("applies repository mutations and toggles task item checked state", async () => {
    const memo = makeMemo();
    applyMemoMutationToTodoCache(SCOPE, { type: "note.created", note: memo });
    expect(getCachedTodoItems(SCOPE)).toHaveLength(1);

    let savedInput = null;
    const repository = {
      getMemo: async () => ({ memo }),
      updateMemo: async (_current, input) => {
        savedInput = input;
        return {
          memo: {
            ...memo,
            revision: 2,
            updatedAt: "2026-12-09T02:00:00.000Z",
            contentJson: input.contentJson,
            contentMarkdown: input.contentMarkdown,
          },
        };
      },
    };

    const item = getCachedTodoItems(SCOPE)[0];
    const updated = await toggleTodoChecked(repository, SCOPE, item);
    expect(updated.revision).toBe(2);
    expect(savedInput.contentMarkdown).toContain("- [x] Review PR");
    expect(getCachedTodoItems(SCOPE)[0].checked).toBe(true);

    applyMemoMutationToTodoCache(SCOPE, { type: "note.deleted", noteId: memo.id });
    expect(getCachedTodoItems(SCOPE)).toHaveLength(0);
  });

  test("reads directly from localDb mirror when initialized without calling remote listMemos", async () => {
    const memo = makeMemo({ id: "memo-local", contentMarkdown: "- [ ] Local task" });
    await localDb.memos.put({ ...memo, scope: SCOPE });

    const repository = {
      listMemos: async () => {
        throw new Error("should not call listMemos when local mirror has data");
      },
      getMemo: async () => {
        throw new Error("should not call getMemo when local mirror has data");
      },
    };

    const items = await refreshTodoIndex(repository, SCOPE);
    expect(items).toHaveLength(1);
    expect(items[0].memoId).toBe("memo-local");
  });

  test("prefers repository.listTodoMemos over stale localDb mirror records (regression for #1033)", async () => {
    const staleMemo = makeMemo({ id: "memo-stale-idb", contentMarkdown: "- [ ] Stale task" });
    await localDb.memos.put({ ...staleMemo, scope: SCOPE });

    const sqliteMemo = makeMemo({
      id: "memo-sqlite",
      contentJson: {
        type: "doc",
        content: [
          {
            type: "taskList",
            content: [
              {
                type: "taskItem",
                attrs: { checked: false },
                content: [{ type: "paragraph", content: [{ type: "text", text: "Unscheduled SQLite task" }] }],
              },
              {
                type: "taskItem",
                attrs: { checked: true },
                content: [{ type: "paragraph", content: [{ type: "text", text: "Completed SQLite task" }] }],
              },
            ],
          },
        ],
      },
      contentMarkdown: "- [ ] Unscheduled SQLite task\n- [x] Completed SQLite task",
    });

    const repository = {
      listMemos: async () => {
        throw new Error("should not fall back to listMemos when listTodoMemos is available");
      },
      getMemo: async () => {
        throw new Error("should not call getMemo when listTodoMemos returns full memo details");
      },
      listTodoMemos: async () => ({ memos: [sqliteMemo] }),
    };

    const items = await refreshTodoIndex(repository, SCOPE);
    expect(items).toHaveLength(2);
    expect(items.map((item) => item.memoId)).toEqual(["memo-sqlite", "memo-sqlite"]);
    expect(items.map((item) => item.cleanText)).toEqual(["Unscheduled SQLite task", "Completed SQLite task"]);
    expect(getCachedTodoItems(SCOPE)).toHaveLength(2);
  });

  test("ignores localDb mirror records when running inside the desktop runtime", async () => {
    const staleMemo = makeMemo({ id: "memo-stale-idb", contentMarkdown: "- [ ] Stale task" });
    await localDb.memos.put({ ...staleMemo, scope: SCOPE });

    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    globalThis.window = { edgeeverDesktop: { isAvailable: true } };
    try {
      const desktopMemo = makeMemo({ id: "memo-desktop", contentMarkdown: "- [ ] Desktop task [due:: 2026-12-10 15:00]" });
      const repository = {
        listMemos: async (params) => (
          params.q === "due::"
            ? { memos: [desktopMemo], totalCount: 0, nextCursor: null }
            : { memos: [], totalCount: 0, nextCursor: null }
        ),
        getMemo: async () => ({ memo: desktopMemo }),
      };

      const items = await refreshTodoIndex(repository, SCOPE);
      expect(items).toHaveLength(1);
      expect(items[0].memoId).toBe("memo-desktop");
    } finally {
      if (originalWindow) {
        Object.defineProperty(globalThis, "window", originalWindow);
      } else {
        delete globalThis.window;
      }
    }
  });
});
