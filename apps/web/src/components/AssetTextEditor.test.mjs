import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { enUS } from "../../../../packages/shared/src/i18n/en-US";
import { zhCN } from "../../../../packages/shared/src/i18n/zh-CN";
import { zhTW } from "../../../../packages/shared/src/i18n/zh-TW";
import { es } from "../../../../packages/shared/src/i18n/es";
import { de } from "../../../../packages/shared/src/i18n/de";
import { fr } from "../../../../packages/shared/src/i18n/fr";
import { ja } from "../../../../packages/shared/src/i18n/ja";
import { pl } from "../../../../packages/shared/src/i18n/pl";
import { ru } from "../../../../packages/shared/src/i18n/ru";

const readSource = (relativePath) => readFileSync(new URL(relativePath, import.meta.url), "utf8");
const assetsPaneSource = readSource("./AssetsPane.tsx");
const editorSource = readSource("./AssetTextEditor.tsx");

describe("asset text editor integration", () => {
  test("opens text resources in the editor without changing image and PDF routing", () => {
    const openHandlerStart = assetsPaneSource.indexOf("const handleResourceOpen =");
    const openHandlerEnd = assetsPaneSource.indexOf("const showAdjacentPdf =", openHandlerStart);
    const openHandler = openHandlerStart >= 0 && openHandlerEnd > openHandlerStart
      ? assetsPaneSource.slice(openHandlerStart, openHandlerEnd)
      : "";
    expect(openHandler).not.toBe("");
    expect(openHandler.indexOf('resource.kind === "image"')).toBeLessThan(openHandler.indexOf("isPdfAttachment"));
    expect(openHandler.indexOf("isPdfAttachment")).toBeLessThan(openHandler.indexOf("isEditableTextResource"));
    expect(openHandler).toContain("setTextEditorResource(resource)");
    expect(openHandler).toContain('window.open(resource.url, "_blank", "noopener,noreferrer")');
    expect(assetsPaneSource).toContain("textEditorResource");
    expect(assetsPaneSource).toContain("summarizeResources(resources)");
  });

  test("saves only valid UTF-8 text with hash-based conflict protection", () => {
    expect(editorSource).toContain("decodeEditableText(bytes, resource.filename, resource.mimeType)");
    expect(editorSource).toContain("sha256Hex(bytes)");
    expect(editorSource).toContain("new File([bytes], filename, { type: resource.mimeType || \"text/plain\" })");
    expect(editorSource).toContain("document.sourceHash");
    expect(editorSource).toContain("value !== savedValue");
    expect(editorSource).toContain("MAX_EDITABLE_TEXT_BYTES");
    expect(editorSource).toContain("document, filename, repository, resource.id");
  });

  test("guards unsaved changes across browser and in-app navigation", () => {
    expect(editorSource).toContain("beforeunload");
    expect(editorSource).toContain("useBrowserBackLayer(true, requestClose)");
    expect(editorSource).toContain("dirtyRef.current");
    expect(editorSource).toContain("<AppConfirmDialog");
    expect(editorSource).toContain('event.key.toLowerCase() === "s"');
  });

  test("ships matching labels for the primary locales", () => {
    expect(zhCN.assets.editText).toContain("编辑文本文件");
    expect(zhTW.assets.editText).toContain("編輯文字檔案");
    expect(enUS.assets.editText).toContain("Edit text file");
    expect(zhCN.assets.editor.binary).toContain("UTF-8");
    expect(zhTW.assets.editor.closeTitle).toContain("放棄");
    expect(enUS.assets.editor.discardAndClose).toBe("Discard and close");
  });

  test("ships the complete editor catalog in every translated locale", () => {
    const keys = Object.keys(enUS.assets.editor).sort();
    for (const catalog of [es, de, fr, ja, pl, ru]) {
      expect(catalog.assets.editText).toContain("{{filename}}");
      expect(Object.keys(catalog.assets.editor).sort()).toEqual(keys);
    }
  });
});
