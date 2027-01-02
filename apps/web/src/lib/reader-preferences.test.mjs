import { afterEach, describe, expect, test } from "bun:test";
import {
  DEFAULT_READER_PREFERENCES,
  readReaderPreferences,
  readingProgress,
  writeReaderPreferences,
} from "./reader-preferences";

describe("reader preferences", () => {
  const originalWindow = globalThis.window;
  afterEach(() => {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  });

  test("persists only reader settings and falls back independently for invalid fields", () => {
    const storage = new Map();
    globalThis.window = { localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    } };
    expect(readReaderPreferences()).toEqual(DEFAULT_READER_PREFERENCES);
    const settings = { paper: "warm", font: "serif", width: "wide", spacing: "relaxed", fontSize: 22 };
    writeReaderPreferences(settings);
    expect(readReaderPreferences()).toEqual(settings);
    expect(storage.size).toBe(1);
    const [key] = storage.keys();
    storage.set(key, JSON.stringify({ ...settings, width: "constructor", fontSize: 99 }));
    expect(readReaderPreferences()).toEqual({ ...settings, width: "standard", fontSize: 18 });
    storage.set(key, JSON.stringify({ paper: "url(invalid)", font: {}, spacing: "big" }));
    expect(readReaderPreferences()).toEqual(DEFAULT_READER_PREFERENCES);
    storage.set(key, "{");
    expect(readReaderPreferences()).toEqual(DEFAULT_READER_PREFERENCES);
  });

  test("remains usable when browser storage is disabled", () => {
    globalThis.window = { get localStorage() { throw new Error("blocked"); } };
    expect(readReaderPreferences()).toEqual(DEFAULT_READER_PREFERENCES);
    expect(() => writeReaderPreferences(DEFAULT_READER_PREFERENCES)).not.toThrow();
  });
});

test("reader progress ignores a short page and clamps overscroll", () => {
  const progress = (scrollTop, scrollHeight = 900) => readingProgress({ scrollTop, scrollHeight, clientHeight: 600 });
  expect(progress(0, 500)).toBeNull();
  expect(progress(0, 600)).toBeNull();
  expect(progress(-10)).toBe(0);
  expect(progress(100)).toBe(33);
  expect(progress(300)).toBe(100);
  expect(progress(320)).toBe(100);
  expect(progress(12, 100600)).toBe(1);
  expect(progress(99980, 100600)).toBe(99);
  expect(progress(99999.5, 100600)).toBe(100);
});
