import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  createAssetTextEditorState,
  isAssetTextDocumentDirty,
  setAssetTextEditorMode,
} from "./asset-text-document.ts";

const editorSource = readFileSync(new URL("./AssetTextEditor.tsx", import.meta.url), "utf8");
const assetsPaneSource = readFileSync(new URL("./AssetsPane.tsx", import.meta.url), "utf8");

describe("asset text document", () => {
  test("keeps the complete document when Enter is inserted", () => {
    let state = createAssetTextEditorState({
      text: "first line\nsecond line",
      mode: "edit",
    });
    const savedDocument = state.doc;

    state = state.update({ changes: { from: 10, insert: "\n" } }).state;

    expect(state.doc.toString()).toBe("first line\n\nsecond line");
    expect(isAssetTextDocumentDirty(state, savedDocument)).toBe(true);
  });

  test("preview is read only and switching to edit keeps the document", () => {
    let state = createAssetTextEditorState({ text: "unchanged", mode: "preview" });
    expect(state.readOnly).toBe(true);

    state = setAssetTextEditorMode(state, "edit");

    expect(state.readOnly).toBe(false);
    expect(state.doc.toString()).toBe("unchanged");
  });

  test("normal attachment clicks open preview while the explicit action opens edit", () => {
    expect(assetsPaneSource).toContain('mode: "preview"');
    expect(assetsPaneSource).toContain('mode: "edit"');
  });

  test("the editor does not layer a transparent textarea over highlighted HTML", () => {
    expect(editorSource).not.toContain("dangerouslySetInnerHTML");
    expect(editorSource).not.toContain("defaultValue=\"\"");
    expect(editorSource).toContain("createAssetTextEditorState");
  });
});
