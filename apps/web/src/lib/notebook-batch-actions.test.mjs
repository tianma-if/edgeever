import { describe, expect, test } from "bun:test";
import {
  classifyNotebookScope,
  listNotebookScopeMemoSummaries,
  tagNotebookScope,
} from "./notebook-batch-actions.ts";

const notebook = (id, name, parentId = null, extra = {}) => ({
  id,
  parentId,
  name,
  slug: null,
  icon: null,
  color: null,
  textColor: null,
  sortOrder: 0,
  memoCount: 0,
  lastMemoUpdatedAt: null,
  createdAt: "2025-01-01T00:00:00.000Z",
  updatedAt: "2025-01-01T00:00:00.000Z",
  ...extra,
});

const summary = (id, notebookId, title, tags = []) => ({
  id, notebookId, title, excerpt: "Body", tags, isPinned: false, isArchived: false, isDeleted: false,
  revision: 1, createdAt: "2025-01-01T00:00:00.000Z", updatedAt: "2025-01-01T00:00:00.000Z", deletedAt: null,
});

const detail = (memoSummary, contentMarkdown = "Full body") => ({
  ...memoSummary,
  contentJson: { type: "doc", content: [] },
  contentMarkdown,
  contentHash: "a".repeat(64),
  resources: [],
});

const notebooks = [
  notebook("ws_inbox", "等待分类", null, { slug: "inbox" }),
  notebook("nb_projects", "创业项目"),
  notebook("nb_ai", "AI项目", "nb_projects"),
  notebook("nb_tech", "技术"),
];

describe("notebook batch actions", () => {
  test("lists notes from the notebook subtree across paginated repository pages", async () => {
    const calls = [];
    const memo = summary("memo_1", "nb_ai", "AI note");
    const repository = {
      listMemos: async (params) => {
        calls.push(params);
        return { memos: [memo], nextCursor: null };
      },
    };
    const listed = await listNotebookScopeMemoSummaries({ repository, notebooks, notebookId: "nb_projects" });
    expect(listed.map((item) => item.id)).toEqual(["memo_1"]);
    expect(calls[0]).toMatchObject({
      notebookId: "nb_projects",
      notebookIds: ["nb_projects", "nb_ai"],
      offset: 0,
      limit: 200,
    });
    const all = await listNotebookScopeMemoSummaries({ repository, notebooks, notebookId: null });
    expect(all).toHaveLength(1);
    expect(calls[1]).not.toHaveProperty("scope");
    expect(calls[1]).not.toHaveProperty("notebookId");
  });

  test("classifies and moves notes only to non-inbox notebooks", async () => {
    const memos = [
      summary("memo_1", "ws_inbox", "HomeSense review"),
      summary("memo_2", "ws_inbox", "React guide"),
    ];
    const details = new Map(memos.map((item) => [item.id, detail(item)]));
    const moves = [];
    const moved = [];
    const progress = [];
    const repository = {
      listMemos: async () => ({ memos, nextCursor: null }),
      getMemo: async (id) => ({ memo: details.get(id) }),
      moveMemos: async (input) => { moves.push(input); return { ok: true, moved: input.memoIds.length }; },
    };
    let seenCandidates = null;
    const classify = async (input) => {
      seenCandidates = input.notebooks;
      return { notebookId: input.title.includes("HomeSense") ? "nb_ai" : "nb_tech", model: "jev-1.14.0", confidence: 0.9 };
    };
    const result = await classifyNotebookScope({
      repository, notebooks, notebookId: "ws_inbox", classify,
      onProgress: (entry) => progress.push(entry),
      onNoteMoved: (memoId, notebookId) => moved.push([memoId, notebookId]),
    });
    expect(result).toMatchObject({ total: 2, completed: 2, moved: 2, unchanged: 0, failed: 0, cancelled: false });
    expect(seenCandidates.map((item) => item.path)).toEqual(["创业项目", "创业项目 / AI项目", "技术"]);
    expect(moves).toHaveLength(2);
    expect(new Set(moves.map((move) => move.notebookId))).toEqual(new Set(["nb_ai", "nb_tech"]));
    expect(moved).toHaveLength(2);
    expect(progress.at(-1)).toMatchObject({ completed: 2, total: 2 });
  });

  test("adds new smart tags, preserves existing tags and skips unchanged notes", async () => {
    const memos = [
      summary("memo_1", "nb_tech", "React note", ["Frontend"]),
      summary("memo_2", "nb_tech", "Plain note", ["Tech"]),
    ];
    const details = new Map(memos.map((item) => [item.id, detail(item)]));
    const updates = [];
    let tagLoads = 0;
    const repository = {
      listMemos: async () => ({ memos, nextCursor: null }),
      getMemo: async (id) => ({ memo: details.get(id) }),
      listTags: async () => { tagLoads++; return { tags: [{ name: "Frontend", memoCount: 2 }, { name: "React", memoCount: 5 }] }; },
      updateMemo: async (memo, input) => { updates.push({ memo, input }); return { memo: { ...memo, ...input }, queued: true }; },
    };
    const result = await tagNotebookScope({
      repository, notebooks, notebookId: "nb_tech", locale: "en-US",
      suggestTags: async (input) => {
        await input.loadTags();
        return {
          suggestions: input.title.includes("React")
            ? [{ name: "frontend", existing: true }, { name: "React", existing: true }, { name: "Hooks", existing: false }]
            : [{ name: "Tech", existing: true }],
        };
      },
    });
    expect(result).toMatchObject({ total: 2, completed: 2, updated: 1, unchanged: 1, failed: 0, cancelled: false });
    expect(tagLoads).toBe(1);
    expect(updates).toHaveLength(1);
    expect(updates[0].memo.id).toBe("memo_1");
    expect(updates[0].input).toMatchObject({ tags: ["Frontend", "React", "Hooks"], expectedRevision: 1 });
  });
});
