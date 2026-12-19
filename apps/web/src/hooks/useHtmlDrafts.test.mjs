import { describe, expect, test } from "bun:test";
import { HtmlDrafts, deleteHtmlDraftsForMemos, deleteHtmlDraftsForNotebooks } from "./useHtmlDrafts.ts";

const draft = (notebookId, isDeleted = false) => ({
  base: { notebookId, isDeleted, contentMarkdown: "", title: "", tags: [] },
  htmlSource: "<p>x</p>",
  height: 720,
  title: "",
  tagsText: "",
});

describe("HTML draft cleanup helpers", () => {
  test("a late write cannot acknowledge a replacement draft or unlock its save", () => {
    const drafts = new HtmlDrafts();
    const memo = { id: "one", notebookId: "a", revision: 1 };
    drafts.set(memo.id, draft("a"));
    const stale = drafts.beginSave(memo, drafts.get(memo.id));
    drafts.delete(memo.id);
    const replacement = draft("a");
    drafts.set(memo.id, replacement);
    const current = drafts.beginSave(memo, replacement);
    expect(drafts.acceptResult(stale, memo)).toBeUndefined();
    expect(drafts.finishSave(stale, true)).toBe(false);
    drafts.endSave(stale);
    expect(drafts.get(memo.id)).toBe(replacement);
    expect(drafts.isSaving(memo.id)).toBe(true);
    drafts.endSave(current);
  });

  test("moves during writes preserve identity and only acknowledge saved content", () => {
    for (const continued of [false, true]) {
      const drafts = new HtmlDrafts();
      const memo = { id: "one", notebookId: "a", revision: 1 };
      drafts.set(memo.id, draft("a"));
      const write = drafts.beginSave(memo, drafts.get(memo.id));
      if (continued) drafts.set(memo.id, { ...drafts.get(memo.id), htmlSource: "new" });
      drafts.move("b", { memoIds: new Set([memo.id]) });
      expect(drafts.acceptResult(write, memo).notebookId).toBe("b");
      expect(drafts.finishSave(write, true)).toBe(!continued);
      drafts.endSave(write);
      if (continued) expect(drafts.get(memo.id)).toMatchObject({ base: { notebookId: "b" }, htmlSource: "new" });
      else expect(drafts.size).toBe(0);
    }
  });

  test("deleteHtmlDraftsForMemos removes only the given memo ids", () => {
    const drafts = new Map([["m1", draft("nb1")], ["m2", draft("nb1")], ["m3", draft("nb2")]]);
    expect(deleteHtmlDraftsForMemos(drafts, ["m1", "m3", "missing"])).toBe(true);
    expect([...drafts.keys()]).toEqual(["m2"]);
    expect(deleteHtmlDraftsForMemos(drafts, ["missing"])).toBe(false);
    expect(drafts.has("m2")).toBe(true);
  });

  test("deleteHtmlDraftsForNotebooks removes every draft in the deleted notebook tree", () => {
    const drafts = new Map([["m1", draft("nb1")], ["m2", draft("nb2")], ["m3", draft("nb1-child")]]);
    expect(deleteHtmlDraftsForNotebooks(drafts, new Set(["nb1", "nb1-child"]))).toBe(true);
    expect([...drafts.keys()]).toEqual(["m2"]);
    expect(deleteHtmlDraftsForNotebooks(drafts, new Set())).toBe(false);
    expect(drafts.has("m2")).toBe(true);
  });

  test("notebook cleanup matches the draft base notebook rather than the stored memo", () => {
    const drafts = new Map([["m1", draft("nb1")], ["m2", draft("nb2", true)]]);
    expect(deleteHtmlDraftsForNotebooks(drafts, new Set(["nb2"]))).toBe(true);
    expect([...drafts.keys()]).toEqual(["m1"]);
  });
});
