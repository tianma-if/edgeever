import { describe, expect, test } from "bun:test";
import { Schema } from "@tiptap/pm/model";
import {
  compileNoteSearchRegex,
  expandSearchReplacement,
  formatNoteSearchMatchLabel,
  getNextSearchMatchIndex,
  getSearchNavigationIdentity,
  getSearchMatchesFromDocument,
  shouldDiscardPluginNoteSearchRequest,
  shouldResetNoteSearchForMemoChange,
} from "./note-search.ts";

const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { content: "text*", group: "block" },
    text: { group: "inline" },
  },
});

const documentWithParagraphs = (...paragraphs) => schema.node(
  "doc",
  null,
  paragraphs.map((text) => schema.node("paragraph", null, text ? schema.text(text) : undefined)),
);

describe("note search", () => {
  test("finds case-insensitive document positions", () => {
    const matches = getSearchMatchesFromDocument(
      documentWithParagraphs("Alpha beta ALPHA"),
      "alpha",
    );

    expect(matches).toEqual([
      { from: 1, to: 6 },
      { from: 12, to: 17 },
    ]);
  });

  test("matches literal backslashes and preserves query whitespace", () => {
    const doc = documentWithParagraphs("a\\b  c");
    expect(getSearchMatchesFromDocument(doc, "\\")).toEqual([{ from: 2, to: 3 }]);
    expect(getSearchMatchesFromDocument(doc, "  ")).toEqual([{ from: 4, to: 6 }]);
    expect(getSearchMatchesFromDocument(doc, " c")).toEqual([{ from: 5, to: 7 }]);
  });

  test("does not match across block boundaries", () => {
    const doc = documentWithParagraphs("beta", "alpha");
    expect(getSearchMatchesFromDocument(doc, "betaalpha")).toEqual([]);
    expect(getSearchMatchesFromDocument(doc, "alpha")).toEqual([{ from: 7, to: 12 }]);
  });

  test("returns non-overlapping matches", () => {
    expect(getSearchMatchesFromDocument(documentWithParagraphs("aaaa"), "aa")).toEqual([
      { from: 1, to: 3 },
      { from: 3, to: 5 },
    ]);
  });

  test("wraps navigation and formats the result label", () => {
    expect(getNextSearchMatchIndex(2, 1, 3)).toBe(0);
    expect(getNextSearchMatchIndex(0, -1, 3)).toBe(2);
    expect(getNextSearchMatchIndex(4, 1, 0)).toBe(0);
    expect(formatNoteSearchMatchLabel("alpha", 1, 3)).toBe("2/3");
    expect(formatNoteSearchMatchLabel("alpha", 0, 0)).toBe("0/0");
    expect(formatNoteSearchMatchLabel("  ", 0, 3)).toBe("1/3");
    expect(formatNoteSearchMatchLabel("", 0, 0)).toBe("0/0");
  });

  test("resets in-note search when switching notes, including leftover plugin jumps", () => {
    expect(shouldResetNoteSearchForMemoChange("note-a", "note-b")).toBe(true);
    expect(shouldResetNoteSearchForMemoChange("note-a", "note-a")).toBe(false);
    expect(shouldResetNoteSearchForMemoChange(null, "note-b")).toBe(true);
    expect(shouldResetNoteSearchForMemoChange(null, null)).toBe(false);
    // Desktop create keeps the editor instance key while the local id remaps.
    expect(shouldResetNoteSearchForMemoChange("memo_local_1", "memo_local_1")).toBe(false);
    expect(shouldDiscardPluginNoteSearchRequest(
      { noteId: "note-a" },
      "note-b",
    )).toBe(true);
    expect(shouldDiscardPluginNoteSearchRequest(
      { noteId: "note-a" },
      "note-a",
    )).toBe(false);
    expect(shouldDiscardPluginNoteSearchRequest(null, "note-b")).toBe(false);
    expect(shouldDiscardPluginNoteSearchRequest({ noteId: "note-a" }, null)).toBe(true);
  });

  test("does not treat document edits as a new search navigation request", () => {
    const identityBeforeEdit = getSearchNavigationIdentity("memo-1", "note", "alpha");
    const matchesBeforeEdit = getSearchMatchesFromDocument(
      documentWithParagraphs("alpha before"),
      "alpha",
    );
    const identityAfterEdit = getSearchNavigationIdentity("memo-1", "note", "alpha");
    const matchesAfterEdit = getSearchMatchesFromDocument(
      documentWithParagraphs("changed text", "alpha after"),
      "alpha",
    );

    expect(matchesAfterEdit).not.toEqual(matchesBeforeEdit);
    expect(identityAfterEdit).toBe(identityBeforeEdit);
    expect(getSearchNavigationIdentity("memo-1", "note", "beta")).not.toBe(identityBeforeEdit);
  });

  test("supports regular expression matching, capture groups, and safe invalid/zero-length guards", () => {
    const doc = documentWithParagraphs("item-12 and item-34", "next-56");
    const matches = getSearchMatchesFromDocument(doc, String.raw`(\w+)-(\d+)`, { regex: true });
    expect(matches.map(({ from, to, matchText }) => ({ from, to, matchText }))).toEqual([
      { from: 1, to: 8, matchText: "item-12" },
      { from: 13, to: 20, matchText: "item-34" },
      { from: 22, to: 29, matchText: "next-56" },
    ]);
    expect(matches.map((match) => expandSearchReplacement(match, "$2:$1:$&"))).toEqual([
      "12:item:item-12",
      "34:item:item-34",
      "56:next:next-56",
    ]);

    expect(compileNoteSearchRegex("[unclosed").regex).toBeNull();
    expect(getSearchMatchesFromDocument(doc, "[unclosed", { regex: true })).toEqual([]);
    expect(getSearchMatchesFromDocument(doc, "a*", { regex: true })).toEqual([
      { from: 9, to: 10, matchText: "a", captures: [], groups: undefined },
    ]);
    expect(getSearchMatchesFromDocument(doc, ".*", { regex: true }).map((m) => m.matchText)).toEqual([
      "item-12 and item-34",
      "next-56",
    ]);
  });
});
