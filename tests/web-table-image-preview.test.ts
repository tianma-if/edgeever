import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const readSource = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("table image attachment actions", () => {
  test("previews an image in a lightbox modal from its thumbnail and keeps copy and download on hover", () => {
    const source = readSource("../apps/web/src/components/TableAttachmentCell.tsx");
    const viewerSource = readSource("../apps/web/src/components/editor/ImageViewer.tsx");
    expect(source).toContain("const isImageAttachment = (item: TableAttachment) => item.mimeType.toLowerCase().startsWith(\"image/\");");
    expect(source).toContain("ImageViewer");
    expect(source).toContain("TableImagePreview");
    expect(source).toContain("buildTableImagePreviewTarget");
    expect(source).toContain("data-attachment-dialog-trigger");
    expect(source).toContain("cursor-zoom-in");
    expect(source).toContain('t("structuredTable.openAttachment"');
    expect(source).toContain('t("structuredTable.viewAllAttachments"');
    expect(source).toContain("group-hover/attachment:flex group-focus-within/attachment:flex");
    expect(source).toContain("copyImageUrlToClipboard");
    expect(source).toContain('t("structuredTable.copyImage")');
    expect(source).toContain('t("structuredTable.downloadAttachment"');
    expect(source).not.toContain("openInNewWindow");
    expect(viewerSource).toContain("slides?: readonly ImageViewerSlide[]");
    expect(viewerSource).toContain("hasMultiple");
  });

  test("previews image attachments in a lightbox modal from the record detail drawer without dismissing the drawer", () => {
    const source = readSource("../apps/web/src/components/TableRecordDetailDialog.tsx");
    expect(source).toContain("TableImagePreview");
    expect(source).toContain("onPreviewImage");
    expect(source).toContain("onPointerDownOutside");
    expect(source).toContain("onEscapeKeyDown");
  });

  test("names the image actions in every locale", () => {
    for (const locale of ["zh-CN", "zh-TW", "en-US", "ja"]) {
      const source = readSource(`../packages/shared/src/i18n/structured-table/${locale}.ts`);
      expect(source).toContain("openAttachment:");
      expect(source).toContain("copyImage:");
      expect(source).toContain("imageCopied:");
      expect(source).toContain("downloadAttachment:");
    }
    for (const locale of ["zh-CN", "zh-TW", "en-US"]) {
      const source = readSource(`../packages/shared/src/i18n/structured-table/${locale}.ts`);
      expect(source).toContain("viewAllAttachments:");
    }
  });
});

test("shared dialogs fade and scale around a fixed center", () => {
  const source = readSource("../apps/web/src/components/ui/dialog.tsx");
  for (const effect of ["fade-in-0", "fade-out-0", "zoom-in-95", "zoom-out-95"]) {
    expect(source).toContain(effect);
  }
  expect(source).not.toMatch(/slide-(in-from|out-to)-(left|top)-1\/2/);
});
