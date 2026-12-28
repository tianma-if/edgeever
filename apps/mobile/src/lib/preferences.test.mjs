import { expect, test } from "bun:test";

// Keep the native module mock out of the other mobile tests' module cache.
test("descendant preference defaults safely when native storage fails", () => {
  const result = Bun.spawnSync([process.execPath, "--eval", `
    import { mock } from "bun:test";
    import { strict as assert } from "node:assert";
    let stored = null;
    let rejects = false;
    mock.module("@react-native-async-storage/async-storage", () => ({ default: {
      getItem: async () => { if (rejects) throw new Error("storage unavailable"); return stored; },
      setItem: async (_key, value) => { stored = value; },
    } }));
    const { readMobileShowDescendantNotes, writeMobileShowDescendantNotes } =
      await import(${JSON.stringify(new URL("./preferences.ts", import.meta.url).href)});
    assert.equal(await readMobileShowDescendantNotes(), true);
    await writeMobileShowDescendantNotes(false);
    assert.equal(await readMobileShowDescendantNotes(), false);
    await writeMobileShowDescendantNotes(true);
    assert.equal(await readMobileShowDescendantNotes(), true);
    rejects = true;
    assert.equal(await readMobileShowDescendantNotes(), true);
  `], { stdout: "pipe", stderr: "pipe" });
  expect({ exitCode: result.exitCode, stderr: result.stderr.toString() }).toEqual({ exitCode: 0, stderr: "" });
});

test("descendant preference keeps the stored value when saving fails", () => {
  const result = Bun.spawnSync([process.execPath, "--eval", `
    import { mock } from "bun:test";
    import { strict as assert } from "node:assert";
    let stored = "false";
    let writesFail = false;
    mock.module("@react-native-async-storage/async-storage", () => ({ default: {
      getItem: async () => stored,
      setItem: async (_key, value) => { if (writesFail) throw new Error("disk full"); stored = value; },
    } }));
    const { readMobileShowDescendantNotes, saveMobileShowDescendantNotes } =
      await import(${JSON.stringify(new URL("./preferences.ts", import.meta.url).href)});
    assert.deepEqual(await saveMobileShowDescendantNotes(true), { value: true, saved: true });
    writesFail = true;
    // The UI must keep showing what the next launch will restore, not the unsaved choice.
    assert.deepEqual(await saveMobileShowDescendantNotes(false), { value: true, saved: false });
    assert.equal(await readMobileShowDescendantNotes(), true);
  `], { stdout: "pipe", stderr: "pipe" });
  expect({ exitCode: result.exitCode, stderr: result.stderr.toString() }).toEqual({ exitCode: 0, stderr: "" });
});

test("startup setting and history stay independent across mobile accounts and instances", () => {
  const result = Bun.spawnSync([process.execPath, "--eval", `
    import { mock } from "bun:test";
    import { strict as assert } from "node:assert";
    const data = new Map();
    mock.module("@react-native-async-storage/async-storage", () => ({ default: {
      getItem: async (key) => data.get(key) ?? null,
      setItem: async (key, value) => { data.set(key, value); },
    } }));
    const { readMobileStartupNotebookState, writeMobileStartupNotebookPreference, rememberMobileNotebook } =
      await import(${JSON.stringify(new URL("./preferences.ts", import.meta.url).href)});
    const scope = "https://sample.example|user-one";
    const preference = { mode: "specific", notebookId: "fixed" };
    await writeMobileStartupNotebookPreference(scope, preference);
    await rememberMobileNotebook(scope, "recent");
    assert.deepEqual(await readMobileStartupNotebookState(scope), { preference, recent: "recent" });
    await rememberMobileNotebook(scope, null);
    assert.deepEqual(await readMobileStartupNotebookState(scope), { preference, recent: null });
    for (const isolated of ["https://sample.example|user-two", "https://other.example|user-one"]) {
      assert.deepEqual(await readMobileStartupNotebookState(isolated), { preference: { mode: "all", notebookId: null }, recent: null });
    }
  `], { stdout: "pipe", stderr: "pipe" });
  expect({ exitCode: result.exitCode, stderr: result.stderr.toString() }).toEqual({ exitCode: 0, stderr: "" });
});

test("tap-body-to-edit preference defaults to false and persists changes", () => {
  const result = Bun.spawnSync([process.execPath, "--eval", `
    import { mock } from "bun:test";
    import { strict as assert } from "node:assert";
    let stored = null;
    let rejects = false;
    mock.module("@react-native-async-storage/async-storage", () => ({ default: {
      getItem: async () => { if (rejects) throw new Error("storage unavailable"); return stored; },
      setItem: async (_key, value) => { stored = value; },
    } }));
    const { readMobileTapBodyToEdit, writeMobileTapBodyToEdit } =
      await import(${JSON.stringify(new URL("./preferences.ts", import.meta.url).href)});
    assert.equal(await readMobileTapBodyToEdit(), false);
    await writeMobileTapBodyToEdit(true);
    assert.equal(await readMobileTapBodyToEdit(), true);
    await writeMobileTapBodyToEdit(false);
    assert.equal(await readMobileTapBodyToEdit(), false);
    rejects = true;
    assert.equal(await readMobileTapBodyToEdit(), false);
  `], { stdout: "pipe", stderr: "pipe" });
  expect({ exitCode: result.exitCode, stderr: result.stderr.toString() }).toEqual({ exitCode: 0, stderr: "" });
});

test("last instance URL preference persists non-empty values and degrades safely on storage failure", () => {
  const result = Bun.spawnSync([process.execPath, "--eval", `
    import { mock } from "bun:test";
    import { strict as assert } from "node:assert";
    const data = new Map();
    let rejects = false;
    mock.module("@react-native-async-storage/async-storage", () => ({ default: {
      getItem: async (key) => { if (rejects) throw new Error("storage unavailable"); return data.get(key) ?? null; },
      setItem: async (key, value) => { if (rejects) throw new Error("disk full"); data.set(key, value); },
    } }));
    const { readMobileLastInstanceUrl, writeMobileLastInstanceUrl } =
      await import(${JSON.stringify(new URL("./preferences.ts", import.meta.url).href)});
    assert.equal(await readMobileLastInstanceUrl(), "");
    await writeMobileLastInstanceUrl("   ");
    assert.equal(await readMobileLastInstanceUrl(), "");
    await writeMobileLastInstanceUrl(" https://notes.example.com ");
    assert.equal(await readMobileLastInstanceUrl(), "https://notes.example.com");
    await writeMobileLastInstanceUrl("https://other.example.com");
    assert.equal(await readMobileLastInstanceUrl(), "https://other.example.com");
    rejects = true;
    await writeMobileLastInstanceUrl("https://ignored.example.com");
    assert.equal(await readMobileLastInstanceUrl(), "");
  `], { stdout: "pipe", stderr: "pipe" });
  expect({ exitCode: result.exitCode, stderr: result.stderr.toString() }).toEqual({ exitCode: 0, stderr: "" });
});

test("clipboard URL detection preference defaults to false, persists changes, and tracks last handled URL", () => {
  const result = Bun.spawnSync([process.execPath, "--eval", `
    import { mock } from "bun:test";
    import { strict as assert } from "node:assert";
    const data = new Map();
    let rejects = false;
    mock.module("@react-native-async-storage/async-storage", () => ({ default: {
      getItem: async (key) => { if (rejects) throw new Error("storage unavailable"); return data.get(key) ?? null; },
      setItem: async (key, value) => { if (rejects) throw new Error("disk full"); data.set(key, value); },
    } }));
    const {
      readMobileClipboardUrlDetectionEnabled,
      writeMobileClipboardUrlDetectionEnabled,
      readMobileLastHandledClipboardUrl,
      writeMobileLastHandledClipboardUrl,
    } = await import(${JSON.stringify(new URL("./preferences.ts", import.meta.url).href)});
    assert.equal(await readMobileClipboardUrlDetectionEnabled(), false);
    await writeMobileClipboardUrlDetectionEnabled(true);
    assert.equal(await readMobileClipboardUrlDetectionEnabled(), true);
    await writeMobileClipboardUrlDetectionEnabled(false);
    assert.equal(await readMobileClipboardUrlDetectionEnabled(), false);
    assert.equal(await readMobileLastHandledClipboardUrl(), null);
    await writeMobileLastHandledClipboardUrl("https://example.com/clip");
    assert.equal(await readMobileLastHandledClipboardUrl(), "https://example.com/clip");
    rejects = true;
    assert.equal(await readMobileClipboardUrlDetectionEnabled(), false);
    assert.equal(await readMobileLastHandledClipboardUrl(), null);
  `], { stdout: "pipe", stderr: "pipe" });
  expect({ exitCode: result.exitCode, stderr: result.stderr.toString() }).toEqual({ exitCode: 0, stderr: "" });
});

test("mobile startup preferences never auto-select seeded demo notebooks in default all-notes mode", async () => {
  const source = await Bun.file(new URL("../screens/workspace/useWorkspacePreferences.ts", import.meta.url)).text();
  expect(source).not.toContain("demo-features");
  expect(source).not.toContain("feature-demos");
  expect(source).not.toContain("nb_demo_features");
});
