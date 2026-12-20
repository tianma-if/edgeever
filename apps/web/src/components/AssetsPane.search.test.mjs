import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const assetsPaneSource = [
  readFileSync(new URL("./AssetsPane.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("./AssetsPaneParts.tsx", import.meta.url), "utf8"),
].join("\n");

describe("attachment search result interactions", () => {
  test("previews a file hit directly instead of jumping to its folder first", () => {
    expect(assetsPaneSource).toContain("mutationFn: (resourceId: string) => repository.getResource(resourceId)");
    expect(assetsPaneSource).toContain("openResource(item, [item])");
    expect(assetsPaneSource).not.toContain("pendingOpen");
    expect(assetsPaneSource).not.toContain("MAX_PENDING_OPEN_PAGES");
  });

  test("expands folder hits inline and loads their direct children", () => {
    expect(assetsPaneSource).toContain("const AssetSearchFolderRow");
    expect(assetsPaneSource).toContain('queryKey: ["asset-search-folder-children", folder.id]');
    expect(assetsPaneSource).toContain("repository.listResourceFolderItems(folder.id");
    expect(assetsPaneSource).toContain("onPrimary={() => setExpanded((value) => !value)}");
    expect(assetsPaneSource).toContain("<FolderOpen className=\"h-8 w-8 shrink-0 text-amber-500\"");
    expect(assetsPaneSource).not.toContain("expanded !== undefined ?");
  });

  test("keeps directory navigation on the separate right arrow action", () => {
    expect(assetsPaneSource).toContain("enterFolderLabel={t(\"assets.searchHitEnterFileFolderAria\"");
    expect(assetsPaneSource).toContain("enterFolderLabel={t(\"assets.searchHitEnterFolderAria\"");
    expect(assetsPaneSource).toContain("onEnterFolder={hit.folderId ? () => openSearchFolder(hit.folderId) : undefined}");
    expect(assetsPaneSource).toContain("onEnterFolder={() => onOpenFolder(folder.id)}");
  });

  test("scopes image and PDF navigation to the resources opened by the preview", () => {
    expect(assetsPaneSource).toContain("const [lightboxResources, setLightboxResources]");
    expect(assetsPaneSource).toContain("const [pdfPreviewResources, setPdfPreviewResources]");
    expect(assetsPaneSource).toContain("setLightboxResources(images)");
    expect(assetsPaneSource).toContain("setPdfPreviewResources(previewScope.filter");
  });
});
