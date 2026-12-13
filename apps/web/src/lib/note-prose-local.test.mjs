import { describe, expect, test } from "bun:test";
import {
  clearDemoNoteProse,
  DEMO_NOTE_PROSE_STORAGE_KEY,
  EMPTY_ACCOUNT_NOTE_PROSE,
  readDemoNoteProse,
  resolveStoredDemoNoteProse,
  writeDemoNoteProse,
} from "./note-prose-local.ts";

describe("demo note prose local storage", () => {
  test("parses valid stored values and ignores invalid entries", () => {
    expect(resolveStoredDemoNoteProse(null)).toEqual(EMPTY_ACCOUNT_NOTE_PROSE);
    expect(resolveStoredDemoNoteProse("not-json")).toEqual(EMPTY_ACCOUNT_NOTE_PROSE);
    expect(resolveStoredDemoNoteProse(JSON.stringify({
      fontSize: 20,
      lineHeight: 2,
      palette: "violet",
      customCss: "p { color: purple; }",
      customColors: null,
    }))).toEqual({
      fontSize: 20,
      lineHeight: 2,
      palette: "violet",
      customCss: "p { color: purple; }",
      customColors: null,
      codeCollapseStyle: null,
      codeCollapseMinLines: null,
    });
    expect(resolveStoredDemoNoteProse(JSON.stringify({
      fontSize: 999,
      lineHeight: 99,
      palette: "unknown-palette",
      customCss: 123,
      customColors: "bad",
    }))).toEqual(EMPTY_ACCOUNT_NOTE_PROSE);
  });

  test("writes, reads, and clears local demo note prose without network calls", () => {
    const store = new Map();
    const events = [];
    const originalWindow = globalThis.window;
    globalThis.window = {
      localStorage: {
        getItem: (key) => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: (key) => store.delete(key),
      },
      dispatchEvent: (event) => {
        events.push(event);
        return true;
      },
    };
    try {
      clearDemoNoteProse();
      expect(readDemoNoteProse()).toEqual(EMPTY_ACCOUNT_NOTE_PROSE);

      const updated = writeDemoNoteProse({ fontSize: 18, palette: "violet" });
      expect(updated.fontSize).toBe(18);
      expect(updated.palette).toBe("violet");
      expect(store.has(DEMO_NOTE_PROSE_STORAGE_KEY)).toBe(true);
      expect(readDemoNoteProse()).toEqual(updated);

      const patched = writeDemoNoteProse({ lineHeight: 2 });
      expect(patched.fontSize).toBe(18);
      expect(patched.lineHeight).toBe(2);
      expect(patched.palette).toBe("violet");

      clearDemoNoteProse();
      expect(store.has(DEMO_NOTE_PROSE_STORAGE_KEY)).toBe(false);
      expect(readDemoNoteProse()).toEqual(EMPTY_ACCOUNT_NOTE_PROSE);
      expect(events.length).toBeGreaterThanOrEqual(3);
    } finally {
      globalThis.window = originalWindow;
    }
  });
});
