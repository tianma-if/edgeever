import { describe, expect, test } from "bun:test";
import {
  computeMarkdownContentDigest,
  getDesktopMarkdownAssociation,
  normalizeDesktopMarkdownPath,
  remapDesktopMarkdownAssociationMemoId,
  setDesktopMarkdownAssociation,
} from "./desktop-markdown-associations.ts";
import {
  applyDesktopMarkdownConflictAction,
  resolveDesktopMarkdownOpen,
} from "./desktop-markdown-open.ts";

const createMemoryStorage = () => {
  const store = new Map();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, String(value));
    },
  };
};

const createMemo = (overrides = {}) => ({
  id: "memo-1",
  notebookId: "nb-1",
  userId: "user-1",
  title: "Daily Note",
  contentMarkdown: "Hello",
  contentJson: { type: "doc", content: [] },
  contentText: "Hello",
  contentHash: "hash-1",
  revision: 1,
  isPinned: false,
  isDeleted: false,
  deletedAt: null,
  createdAt: "2026-12-21T00:00:00.000Z",
  updatedAt: "2026-12-21T00:00:00.000Z",
  tags: [],
  resources: [],
  ...overrides,
});

describe("desktop markdown path associations", () => {
  test("normalizes Windows paths case-insensitively and preserves POSIX path case", () => {
    expect(normalizeDesktopMarkdownPath("C:/Notes/Daily.MD")).toBe("c:\\notes\\daily.md");
    expect(normalizeDesktopMarkdownPath("C:\\Notes\\Daily.md")).toBe("c:\\notes\\daily.md");
    expect(normalizeDesktopMarkdownPath("/Users/alice/Notes/Daily.md/")).toBe("/Users/alice/Notes/Daily.md");
    expect(normalizeDesktopMarkdownPath("/Users/alice/Notes/daily.md")).toBe("/Users/alice/Notes/daily.md");
  });

  test("remaps temporary memo IDs to remote memo IDs within the same scope", () => {
    const storage = createMemoryStorage();
    setDesktopMarkdownAssociation("scope-a", "/Users/alice/note.md", {
      memoId: "local-temp-1",
      contentHash: "h1",
    }, storage);
    setDesktopMarkdownAssociation("scope-b", "/Users/alice/note.md", {
      memoId: "local-temp-1",
      contentHash: "h1",
    }, storage);

    expect(remapDesktopMarkdownAssociationMemoId("scope-a", "local-temp-1", "remote-1", storage)).toBe(true);
    expect(getDesktopMarkdownAssociation("scope-a", "/Users/alice/note.md", storage)?.memoId).toBe("remote-1");
    expect(getDesktopMarkdownAssociation("scope-b", "/Users/alice/note.md", storage)?.memoId).toBe("local-temp-1");
  });
});

describe("resolveDesktopMarkdownOpen", () => {
  test("strips UTF-8 BOM and parses Frontmatter on first open, then opens existing note when unchanged", async () => {
    const storage = createMemoryStorage();
    const memos = new Map();
    const opened = [];
    let counter = 0;

    const deps = {
      scope: "user-1@https://example.com",
      storage,
      getMemo: async (memoId) => memos.get(memoId) ?? null,
      resolveNotebookId: async () => "nb-inbox",
      createMemo: async (input) => {
        counter += 1;
        const memo = createMemo({
          id: `memo-${counter}`,
          notebookId: input.notebookId,
          title: input.title,
          contentMarkdown: input.contentMarkdown,
          tags: input.tags,
        });
        memos.set(memo.id, memo);
        return memo;
      },
      updateMemo: async (memo, input) => {
        const updated = { ...memo, ...input };
        memos.set(updated.id, updated);
        return updated;
      },
      openExistingMemo: (memo) => {
        opened.push(memo.id);
      },
    };

    const raw = "\uFEFF---\ntitle: Frontmatter Title\ntags:\n  - work\n---\n\nBody text";
    const first = await resolveDesktopMarkdownOpen({
      name: "fallback.md",
      content: raw,
      filePath: "/Users/alice/fallback.md",
    }, deps);

    expect(first.action).toBe("created");
    expect(first.action === "created" && first.memo.title).toBe("Frontmatter Title");
    expect(first.action === "created" && first.memo.tags).toEqual(["work"]);
    expect(first.action === "created" && first.memo.contentMarkdown.startsWith("---\n")).toBe(true);
    expect(counter).toBe(1);

    // Re-opening the same unchanged file opens the existing note without creating another
    const second = await resolveDesktopMarkdownOpen({
      name: "fallback.md",
      content: raw,
      filePath: "/Users/alice/fallback.md",
    }, deps);

    expect(second.action).toBe("opened-existing");
    expect(opened).toEqual(["memo-1"]);
    expect(counter).toBe(1);

    // Re-opening under a different account/instance scope creates its own note
    const otherScope = await resolveDesktopMarkdownOpen({
      name: "fallback.md",
      content: raw,
      filePath: "/Users/alice/fallback.md",
    }, { ...deps, scope: "user-2@https://example.com" });
    expect(otherScope.action).toBe("created");
    expect(counter).toBe(2);
  });

  test("creates a new note when the previously linked note was trashed or deleted", async () => {
    const storage = createMemoryStorage();
    const memos = new Map();
    let counter = 0;

    const deps = {
      scope: "scope-1",
      storage,
      getMemo: async (memoId) => memos.get(memoId) ?? null,
      resolveNotebookId: async () => "nb-inbox",
      createMemo: async (input) => {
        counter += 1;
        const memo = createMemo({ id: `memo-${counter}`, ...input });
        memos.set(memo.id, memo);
        return memo;
      },
      updateMemo: async (memo) => memo,
      openExistingMemo: () => {},
    };

    const first = await resolveDesktopMarkdownOpen({
      name: "doc.md",
      content: "# Hello",
      filePath: "/tmp/doc.md",
    }, deps);
    expect(first.action).toBe("created");

    memos.set("memo-1", createMemo({ id: "memo-1", isDeleted: true }));

    const second = await resolveDesktopMarkdownOpen({
      name: "doc.md",
      content: "# Hello",
      filePath: "/tmp/doc.md",
    }, deps);
    expect(second.action).toBe("created");
    expect(counter).toBe(2);
    expect(getDesktopMarkdownAssociation("scope-1", "/tmp/doc.md", storage)?.memoId).toBe("memo-2");
  });

  test("returns a conflict when local file content changed and handles all 3 resolution choices", async () => {
    const storage = createMemoryStorage();
    const memos = new Map();
    const opened = [];
    let counter = 0;

    const deps = {
      scope: "scope-1",
      storage,
      getMemo: async (memoId) => memos.get(memoId) ?? null,
      resolveNotebookId: async () => "nb-inbox",
      createMemo: async (input) => {
        counter += 1;
        const memo = createMemo({ id: `memo-${counter}`, ...input });
        memos.set(memo.id, memo);
        return memo;
      },
      updateMemo: async (memo, input) => {
        const updated = { ...memo, ...input };
        memos.set(updated.id, updated);
        return updated;
      },
      openExistingMemo: (memo) => {
        opened.push(memo.id);
      },
    };

    await resolveDesktopMarkdownOpen({
      name: "meeting.md",
      content: "Initial content",
      filePath: "/tmp/meeting.md",
    }, deps);

    const changed = await resolveDesktopMarkdownOpen({
      name: "meeting.md",
      content: "Updated local content",
      filePath: "/tmp/meeting.md",
    }, deps);
    expect(changed.action).toBe("conflict");
    if (changed.action !== "conflict") throw new Error("Expected conflict");

    // 1. Open existing keeps previous contentHash so subsequent opens still flag the diff
    await applyDesktopMarkdownConflictAction(changed.conflict, "open-existing", deps);
    expect(opened).toEqual(["memo-1"]);
    expect(memos.get("memo-1").contentMarkdown).toBe("Initial content");
    expect(getDesktopMarkdownAssociation("scope-1", "/tmp/meeting.md", storage)?.contentHash)
      .toBe(computeMarkdownContentDigest("Initial content"));

    // 2. Update existing updates the note and records the new digest
    await applyDesktopMarkdownConflictAction(changed.conflict, "update-existing", deps);
    expect(memos.get("memo-1").contentMarkdown).toBe("Updated local content");
    expect(getDesktopMarkdownAssociation("scope-1", "/tmp/meeting.md", storage)?.contentHash)
      .toBe(computeMarkdownContentDigest("Updated local content"));
    expect(opened).toEqual(["memo-1", "memo-1"]);

    // 3. Save as new creates a second note and rebinds the path association
    const secondChanged = await resolveDesktopMarkdownOpen({
      name: "meeting.md",
      content: "Third local revision",
      filePath: "/tmp/meeting.md",
    }, deps);
    expect(secondChanged.action).toBe("conflict");
    if (secondChanged.action !== "conflict") throw new Error("Expected conflict");

    const created = await applyDesktopMarkdownConflictAction(secondChanged.conflict, "save-as-new", deps);
    expect(created?.id).toBe("memo-2");
    expect(memos.get("memo-1").contentMarkdown).toBe("Updated local content");
    expect(memos.get("memo-2").contentMarkdown).toBe("Third local revision");
    expect(getDesktopMarkdownAssociation("scope-1", "/tmp/meeting.md", storage)?.memoId).toBe("memo-2");
  });
});
