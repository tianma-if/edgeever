import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  decodeEditableText,
  normalizeEditableTextNewlines,
  prepareEditableTextSave,
} from "../lib/editable-text-resource.ts";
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
const assetItemActionsSource = readSource("./AssetItemActions.tsx");
const assetRenameDialogSource = readSource("./AssetRenameDialog.tsx");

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
    expect(openHandler).toContain("setTextEditorMode(\"preview\")");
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
    expect(editorSource).toContain("prepareEditableTextSave(value, document)");
    expect(editorSource).toContain("document, filename, repository, resource.id");
  });

  test("opens text previews read-only and exposes an explicit edit mode", () => {
    expect(assetsPaneSource).toContain("handleResourceEdit(resource)");
    expect(assetsPaneSource).toContain("initialMode={textEditorMode}");
    expect(editorSource).toContain('initialMode = "preview"');
    expect(editorSource).toContain('readOnly={mode !== "edit"}');
    expect(editorSource).toContain('editable={mode === "edit"}');
    expect(editorSource).toContain("normalizeEditableTextNewlines");
    expect(editorSource).toContain("prepareEditableTextSave(value, document)");
  });

  test("preserves CRLF, CR, and UTF-8 BOM when validating saves", () => {
    const encoder = new TextEncoder();
    const cases = [
      {
        bytes: encoder.encode("first\r\nsecond\r\n"),
        filename: "crlf.ini",
        lineEnding: "crlf",
        hasBom: false,
        edited: "first\nsecond\nthird\n",
        expected: encoder.encode("first\r\nsecond\r\nthird\r\n"),
      },
      {
        bytes: encoder.encode("first\rsecond\r"),
        filename: "cr.txt",
        lineEnding: "cr",
        hasBom: false,
        edited: "first\nsecond\nthird\n",
        expected: encoder.encode("first\rsecond\rthird\r"),
      },
      {
        bytes: Uint8Array.from([0xef, 0xbb, 0xbf, ...encoder.encode("first\nsecond\n")]),
        filename: "bom.txt",
        lineEnding: "lf",
        hasBom: true,
        edited: "first\nsecond\nthird\n",
        expected: Uint8Array.from([0xef, 0xbb, 0xbf, ...encoder.encode("first\nsecond\nthird\n")]),
      },
    ];

    for (const item of cases) {
      const document = decodeEditableText(item.bytes, item.filename, "text/plain");
      expect(document.lineEnding).toBe(item.lineEnding);
      expect(document.hasBom).toBe(item.hasBom);
      const editorValue = normalizeEditableTextNewlines(document.text);
      expect(editorValue).not.toContain("\r");
      expect(prepareEditableTextSave(editorValue, document)).toEqual({ ok: true, bytes: item.bytes });
      expect(prepareEditableTextSave(item.edited, document)).toEqual({ ok: true, bytes: item.expected });
    }

    expect(prepareEditableTextSave("broken\uD800", { lineEnding: "lf", hasBom: false })).toEqual({
      ok: false,
      code: "invalid",
    });
  });

  test("provides single-file downloads with visible error feedback", () => {
    expect(assetsPaneSource).toContain("downloadAssetFile(repository, resource)");
    expect(assetItemActionsSource).toContain("assets.downloadAria");
    expect(assetsPaneSource).toContain("assets.downloadFailed");
  });

  test("renames attachments and downloads selected attachments as an archive", () => {
    expect(assetsPaneSource).toContain("repository.renameResource(resourceId, filename)");
    expect(assetsPaneSource).toContain("downloadAssetSelection(repository, selectedResources)");
    expect(assetItemActionsSource).toContain("assets.renameAria");
    expect(assetsPaneSource).toContain("assets.downloadArchiveFailed");
    expect(assetsPaneSource).toContain("<AssetRenameDialog");
    expect(assetsPaneSource).toContain("summarizeResources(resources)");
    expect(assetItemActionsSource).toContain("<TextCursorInput");
    expect(assetItemActionsSource).toContain("<PencilLine");
    expect(assetItemActionsSource).not.toContain("<Pencil className");
    expect(assetRenameDialogSource).toContain('type="button" variant="outline"');
    expect(assetRenameDialogSource).toContain("flex-col-reverse");
  });

  test("keeps attachment selection actions on one row on narrow screens", () => {
    expect(assetsPaneSource).toContain("max-w-4xl flex-nowrap items-center justify-between");
    expect(assetsPaneSource).not.toContain("rounded-lg bg-slate-100/70");
    expect(assetsPaneSource).not.toContain("max-w-4xl flex-wrap items-center justify-between");
    expect(assetsPaneSource).toContain("flex max-w-sm min-w-0 flex-1 items-center gap-2");
    expect(assetsPaneSource).toContain('className="h-9 min-w-12 grow');
    expect(assetsPaneSource).toContain("assets.downloadShort");
    expect(assetsPaneSource).toContain('className="lg:hidden"');
    expect(assetsPaneSource).toContain('className="hidden lg:inline"');
    expect(assetsPaneSource).toContain('aria-label={t("common.cancel")}');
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

  test("ships matching attachment action labels in every translated locale", () => {
    const keys = Object.keys(enUS.assets).sort();
    for (const catalog of [zhCN, zhTW, es, de, fr, ja, pl, ru]) {
      expect(Object.keys(catalog.assets).sort()).toEqual(keys);
      expect(catalog.assets.selectedCount).toContain("{{count}}");
      expect(catalog.assets.downloadSelected).not.toContain("{{count}}");
      expect(catalog.assets.deleteSelected).not.toContain("{{count}}");
      expect(catalog.assets.downloadShort.length).toBeGreaterThan(0);
      expect(catalog.assets.renameTitle.length).toBeGreaterThan(0);
      expect(catalog.assets.renameDescription.length).toBeGreaterThan(0);
    }
  });
});
