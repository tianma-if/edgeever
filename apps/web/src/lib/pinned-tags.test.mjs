import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  applyTagChangeToPins,
  changesTagCounts,
  movePinnedTag,
  parsePinnedTags,
  pinnedTagsStorageKey,
  readPinnedTags,
  togglePinnedTag,
  writePinnedTags,
} from "./pinned-tags.ts";

const originalWindow = globalThis.window;
let values;
let blocked;

beforeEach(() => {
  values = new Map();
  blocked = false;
  globalThis.window = {
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => {
        if (blocked) throw new Error("blocked");
        values.set(key, value);
      },
    },
    dispatchEvent: () => true,
  };
});

afterEach(() => {
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
});

describe("pinned tags", () => {
  test("recounts tags when notes change them, but not on ordinary autosaves", () => {
    expect(changesTagCounts({ type: "note.created", note: {} })).toBe(true);
    expect(changesTagCounts({ type: "note.deleted", noteId: "a" })).toBe(true);
    expect(changesTagCounts({ type: "note.adopted", note: {} })).toBe(true);
    expect(changesTagCounts({ type: "note.updated", note: {} })).toBe(true);
    expect(changesTagCounts({ type: "note.updated", note: {}, tagsUnchanged: false })).toBe(true);
    expect(changesTagCounts({ type: "note.updated", note: {}, tagsUnchanged: true })).toBe(false);
    expect(changesTagCounts({ type: "resource.created", resource: {} })).toBe(false);
  });

  test("ignores malformed stored values and duplicates", () => {
    expect(parsePinnedTags(null)).toEqual([]);
    expect(parsePinnedTags("{broken")).toEqual([]);
    expect(parsePinnedTags('{"a":1}')).toEqual([]);
    expect(parsePinnedTags('["css", 3, "", "css", "snippet"]')).toEqual(["css", "snippet"]);
  });

  test("toggles a pin and keeps pin order", () => {
    expect(togglePinnedTag(["css"], "snippet")).toEqual(["css", "snippet"]);
    expect(togglePinnedTag(["css", "snippet"], "css")).toEqual(["snippet"]);
  });

  test("moves a pin before or after another", () => {
    const pins = ["a", "b", "c"];
    expect(movePinnedTag(pins, "c", "a", "before")).toEqual(["c", "a", "b"]);
    expect(movePinnedTag(pins, "a", "b", "after")).toEqual(["b", "a", "c"]);
    expect(movePinnedTag(pins, "a", "c", "after")).toEqual(["b", "c", "a"]);
    expect(movePinnedTag(pins, "a", "a", "after")).toBe(pins);
    expect(movePinnedTag(pins, "gone", "a", "before")).toBe(pins);
  });

  test("keeps pins separate per account", () => {
    writePinnedTags("user-a", ["css"]);
    expect(readPinnedTags("user-a")).toEqual(["css"]);
    expect(readPinnedTags("user-b")).toEqual([]);
    expect(values.has(pinnedTagsStorageKey("user-a"))).toBe(true);
  });

  test("keeps pins for the session when storage rejects writes", () => {
    blocked = true;
    writePinnedTags("blocked", ["css"]);
    expect(readPinnedTags("blocked")).toEqual(["css"]);
    blocked = false;
    writePinnedTags("blocked", []);
    expect(readPinnedTags("blocked")).toEqual([]);
  });

  test("follows tag renames, merges and deletions", () => {
    expect(applyTagChangeToPins(["a", "b"], { previousName: "a", name: "c" })).toEqual(["c", "b"]);
    expect(applyTagChangeToPins(["a", "b"], { previousName: "a", name: "b" })).toEqual(["b"]);
    expect(applyTagChangeToPins(["a", "b"], { previousName: "a", deleted: true })).toEqual(["b"]);
    const pins = ["a"];
    expect(applyTagChangeToPins(pins, { previousName: "x", deleted: true })).toBe(pins);
  });
});
