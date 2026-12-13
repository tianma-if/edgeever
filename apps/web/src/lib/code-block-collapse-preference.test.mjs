import { afterEach, describe, expect, test } from "bun:test";
import {
  CODE_BLOCK_COLLAPSE_CHANGED_EVENT,
  CODE_BLOCK_COLLAPSE_STORAGE_KEY,
  readCodeBlockCollapsePreference,
  resolveStoredCodeBlockCollapsePreference,
  writeCodeBlockCollapsePreference,
} from "./code-block-collapse-preference.ts";

const originalWindow = globalThis.window;

afterEach(() => {
  if (originalWindow !== undefined) globalThis.window = originalWindow;
});

const installWindow = () => {
  const values = new Map();
  const events = [];
  globalThis.window = {
    localStorage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, String(value)),
    },
    dispatchEvent: (event) => {
      events.push(event);
      return true;
    },
  };
  return { events, values };
};

describe("code block collapse preference", () => {
  test("defaults to collapsed unless explicitly disabled", () => {
    expect(resolveStoredCodeBlockCollapsePreference(null)).toBe(true);
    expect(resolveStoredCodeBlockCollapsePreference("true")).toBe(true);
    expect(resolveStoredCodeBlockCollapsePreference("false")).toBe(false);
  });

  test("reads the stored choice", () => {
    const { values } = installWindow();
    expect(readCodeBlockCollapsePreference()).toBe(true);

    values.set(CODE_BLOCK_COLLAPSE_STORAGE_KEY, "false");
    expect(readCodeBlockCollapsePreference()).toBe(false);
  });

  test("persists changes and broadcasts them to every editor instance", () => {
    const { events, values } = installWindow();

    writeCodeBlockCollapsePreference(false);
    expect(values.get(CODE_BLOCK_COLLAPSE_STORAGE_KEY)).toBe("false");
    expect(readCodeBlockCollapsePreference()).toBe(false);
    expect(events.at(-1)?.type).toBe(CODE_BLOCK_COLLAPSE_CHANGED_EVENT);
    expect(events.at(-1)?.detail).toBe(false);

    writeCodeBlockCollapsePreference(true);
    expect(values.get(CODE_BLOCK_COLLAPSE_STORAGE_KEY)).toBe("true");
    expect(events.at(-1)?.detail).toBe(true);
  });

  test("keeps the choice for this session when local storage is unavailable", () => {
    const events = [];
    globalThis.window = {
      localStorage: {
        getItem: () => { throw new Error("blocked"); },
        setItem: () => { throw new Error("blocked"); },
      },
      dispatchEvent: (event) => {
        events.push(event);
        return true;
      },
    };

    expect(readCodeBlockCollapsePreference()).toBe(true);
    expect(() => writeCodeBlockCollapsePreference(false)).not.toThrow();
    expect(events.at(-1)?.type).toBe(CODE_BLOCK_COLLAPSE_CHANGED_EVENT);
    expect(events.at(-1)?.detail).toBe(false);
    expect(readCodeBlockCollapsePreference()).toBe(false);
  });
});
