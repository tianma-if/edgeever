import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { clearReaderMemory, readReaderMemory, writeReaderMemory } from "./reader-memory";

const key = { scope: "local|me", memoId: "memo:1", contentHash: "v1" };
const position = { progress: 0.4, anchor: { pos: 25, offset: 0.3 } };
const highlights = [{ from: 18, to: 22 }];
const empty = { position: null, highlights: [] };

describe("local reader memory", () => {
  const originalWindow = globalThis.window;
  const storage = new Map();
  beforeEach(() => {
    storage.clear();
    globalThis.window = { localStorage: {
      getItem: (name) => storage.get(name) ?? null,
      setItem: (name, value) => storage.set(name, value),
      removeItem: (name) => storage.delete(name),
    } };
  });
  afterEach(() => {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  });

  test("keeps only coordinates, scoped by account, note and snapshot, and skips drafts", () => {
    writeReaderMemory(null, { position, highlights });
    expect(storage.size).toBe(0);
    expect(readReaderMemory(null)).toEqual(empty);
    writeReaderMemory(key, {
      position: { ...position, anchor: { ...position.anchor, text: "private" } },
      highlights: [{ ...highlights[0], quote: "private" }],
    });
    expect([...storage.values()][0]).not.toContain("private");
    expect(readReaderMemory(key)).toEqual({ position, highlights });
    expect(readReaderMemory({ ...key, memoId: "memo:2" })).toEqual(empty);
    expect(readReaderMemory({ ...key, contentHash: "v2" })).toEqual(empty);
    const other = { ...key, scope: "local|other" };
    expect(readReaderMemory(other)).toEqual(empty);
    writeReaderMemory(other, { position });
    clearReaderMemory(key.scope);
    expect(readReaderMemory(key)).toEqual(empty);
    expect(readReaderMemory(other).position).toEqual(position);
  });

  test("merges separate window updates and finishing a note preserves highlights", () => {
    writeReaderMemory(key, { position });
    const [name] = storage.keys();
    const entries = JSON.parse(storage.get(name));
    entries[0].highlights = highlights;
    storage.set(name, JSON.stringify(entries));
    writeReaderMemory(key, { position: null });
    expect(readReaderMemory(key)).toEqual({ position: null, highlights });
    writeReaderMemory(key, { highlights: [] });
    expect(storage.size).toBe(0);
  });

  test("discards malformed ranges and falls back to the fraction if the anchor is corrupt", () => {
    writeReaderMemory(key, { position });
    const [name] = storage.keys();
    const entries = JSON.parse(storage.get(name));
    entries[0].position.anchor.pos = -5;
    entries[0].highlights = [null, { from: 4, to: 3 }, { from: 2.5, to: 9 }, ...highlights];
    storage.set(name, JSON.stringify([null, ...entries]));
    expect(readReaderMemory(key)).toEqual({ position: { progress: 0.4, anchor: null }, highlights });
    storage.set(name, "{");
    expect(readReaderMemory(key)).toEqual(empty);
    writeReaderMemory(key, { position: { progress: Infinity, anchor: null } });
    expect(readReaderMemory(key)).toEqual(empty);
  });

  test("limits local history and ranges", () => {
    const many = Array.from({ length: 140 }, (_, from) => ({ from, to: from + 1 }));
    for (let i = 0; i < 70; i++) writeReaderMemory({ ...key, memoId: String(i) }, { position });
    writeReaderMemory(key, { highlights: many });
    expect(JSON.parse([...storage.values()][0])).toHaveLength(64);
    expect(readReaderMemory(key).highlights).toEqual(many.slice(-128));
    expect(readReaderMemory({ ...key, memoId: "0" })).toEqual(empty);
  });

  test("keeps the latest patch in memory when local storage runs out of space or is blocked", () => {
    writeReaderMemory(key, { highlights });
    window.localStorage.setItem = () => { throw new Error("quota"); };
    writeReaderMemory(key, { position });
    expect(readReaderMemory(key)).toEqual({ position, highlights });
    globalThis.window = { get localStorage() { throw new Error("blocked"); } };
    clearReaderMemory(key.scope);
    expect(readReaderMemory(key)).toEqual(empty);
    writeReaderMemory(key, { position });
    expect(readReaderMemory(key).position).toEqual(position);
    globalThis.window = { localStorage: { removeItem: (name) => storage.delete(name) } };
    clearReaderMemory(key.scope);
  });
});
