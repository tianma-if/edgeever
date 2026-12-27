import { afterEach, describe, expect, test } from "bun:test";
import {
  defaultMathShortcuts,
  inspectMathShortcuts,
  mathShortcutPreview,
  readMathShortcuts,
  saveMathShortcuts,
} from "./math-shortcuts.ts";

const originalWindow = globalThis.window;
afterEach(() => {
  if (originalWindow === undefined) delete globalThis.window;
  else globalThis.window = originalWindow;
});

describe("visual formula shortcuts", () => {
  test("accepts literal substitutions, square root slots and suffixes", () => {
    const { valid, entries, rows } = inspectMathShortcuts(defaultMathShortcuts());
    expect(valid).toBe(true);
    expect(entries).toEqual({ "@a": "\\alpha", "@b": "\\beta", sq: "\\sqrt{#?}", sr: "^{2}" });
    expect(rows.every((row) => row.preview.includes("katex"))).toBe(true);
  });

  test("excludes conflicting rules from the preview and rejects invalid drafts", () => {
    const draft = [...defaultMathShortcuts(), { trigger: "@a", latex: "\\gamma" }];
    const { entries, valid } = inspectMathShortcuts(draft);
    expect(valid).toBe(false);
    expect(entries["@a"]).toBeUndefined();
    expect(entries.sq).toBe("\\sqrt{#?}");
    for (const trigger of ["__proto__", "constructor", "", "a b", "(.*)"]) {
      expect(inspectMathShortcuts([{ trigger, latex: "x" }]).valid).toBe(false);
    }
    for (const latex of ["", "\\sqrt{", "\\href{https://example.com}{x}", "\\htmlClass{a}{b}"]) {
      expect(mathShortcutPreview(latex)).toBeNull();
    }
  });

  test("persists custom rules while disabled and falls back safely for corrupt storage", () => {
    let stored = null;
    globalThis.window = { localStorage: {
      getItem: () => stored,
      setItem: (_, value) => { stored = value; },
    } };
    expect(readMathShortcuts().enabled).toBe(false);
    const rules = [{ trigger: "@g", latex: "\\gamma" }];
    for (const enabled of [true, false]) {
      expect(saveMathShortcuts({ enabled, rules })).toBe(true);
      expect(readMathShortcuts()).toEqual({ enabled, rules });
    }
    for (const value of ["{", '{"enabled":true,"rules":[null]}', '{"enabled":true,"rules":[{"trigger":2}]}']) {
      stored = value;
      expect(readMathShortcuts()).toEqual({ enabled: false, rules: defaultMathShortcuts() });
    }
  });
});
