import { describe, expect, test } from "bun:test";
import {
  RENDERER_RECOVERY_STORAGE_KEY,
  clearRendererRecoveryRequired,
  getCurrentRecoveryRoutePath,
  isNonEditorRoutePath,
  isRendererRecoveryRequired,
  markRendererRecoveryRequired,
  shouldMarkRendererRecoveryForError,
} from "./renderer-recovery.ts";

const createStorage = () => {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
};

describe("renderer recovery marker", () => {
  test("persists recovery until the user leaves safe mode", () => {
    const storage = createStorage();

    expect(isRendererRecoveryRequired(storage)).toBe(false);
    markRendererRecoveryRequired(storage);
    expect(storage.getItem(RENDERER_RECOVERY_STORAGE_KEY)).toBe("1");
    expect(isRendererRecoveryRequired(storage)).toBe(true);

    clearRendererRecoveryRequired(storage);
    expect(isRendererRecoveryRequired(storage)).toBe(false);
  });

  test("never throws when browser storage is unavailable", () => {
    const unavailableStorage = {
      getItem() { throw new Error("blocked"); },
      setItem() { throw new Error("blocked"); },
      removeItem() { throw new Error("blocked"); },
    };

    expect(isRendererRecoveryRequired(unavailableStorage)).toBe(false);
    expect(() => markRendererRecoveryRequired(unavailableStorage)).not.toThrow();
    expect(() => clearRendererRecoveryRequired(unavailableStorage)).not.toThrow();
  });

  test("extracts route path from BrowserRouter pathname or HashRouter hash", () => {
    expect(getCurrentRecoveryRoutePath({ pathname: "/settings", hash: "" })).toBe("/settings");
    expect(getCurrentRecoveryRoutePath({ pathname: "/", hash: "#/settings?tab=general" })).toBe("/settings");
    expect(getCurrentRecoveryRoutePath({ pathname: "/notes/abc", hash: "#heading-1" })).toBe("/notes/abc");
    expect(getCurrentRecoveryRoutePath(null)).toBe("/");
  });

  test("identifies non-editor tool and public routes", () => {
    expect(isNonEditorRoutePath("/settings")).toBe(true);
    expect(isNonEditorRoutePath("/plugins/my-plugin")).toBe(true);
    expect(isNonEditorRoutePath("/assets")).toBe(true);
    expect(isNonEditorRoutePath("/tags")).toBe(true);
    expect(isNonEditorRoutePath("/templates")).toBe(true);
    expect(isNonEditorRoutePath("/ai-prompts")).toBe(true);
    expect(isNonEditorRoutePath("/execution-center")).toBe(true);
    expect(isNonEditorRoutePath("/notebooks/nb-1/site")).toBe(true);
    expect(isNonEditorRoutePath("/share/token")).toBe(true);
    expect(isNonEditorRoutePath("/")).toBe(false);
    expect(isNonEditorRoutePath("/notes/memo-1")).toBe(false);
  });

  test("skips safe startup recovery for chunk load failures and non-editor routes", () => {
    const chunkError = new TypeError("Failed to fetch dynamically imported module: https://app.edgeever.app/assets/SettingsPane-abc.js");
    const renderError = new Error("Cannot read properties of undefined");

    expect(shouldMarkRendererRecoveryForError(chunkError, "/")).toBe(false);
    expect(shouldMarkRendererRecoveryForError(chunkError, "/notes/memo-1")).toBe(false);
    expect(shouldMarkRendererRecoveryForError(renderError, "/settings")).toBe(false);
    expect(shouldMarkRendererRecoveryForError(renderError, "/plugins")).toBe(false);
    expect(shouldMarkRendererRecoveryForError(renderError, "/")).toBe(true);
    expect(shouldMarkRendererRecoveryForError(renderError, "/notes/memo-1")).toBe(true);
  });
});
