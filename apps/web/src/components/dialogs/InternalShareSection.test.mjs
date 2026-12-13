import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const sectionSource = readFileSync(new URL("./InternalShareSection.tsx", import.meta.url), "utf8");
const memoDialogSource = readFileSync(new URL("./ShareMemoDialog.tsx", import.meta.url), "utf8");
const notebookDialogSource = readFileSync(new URL("./ShareNotebookDialog.tsx", import.meta.url), "utf8");
const assetDialogSource = readFileSync(new URL("./AssetShareDialog.tsx", import.meta.url), "utf8");
const bulkAssetDialogSource = readFileSync(new URL("./BulkAssetShareDialog.tsx", import.meta.url), "utf8");
const assetsPaneSource = readFileSync(new URL("../AssetsPane.tsx", import.meta.url), "utf8");

describe("Internal share UI integration", () => {
  test("ShareMemoDialog only auto-creates public link on the public tab", () => {
    expect(memoDialogSource).toContain('enabled: open && activeTab === "public"');
    expect(memoDialogSource).toContain('activeTab === "public" && shareQuery.isSuccess');
    expect(memoDialogSource).toContain('<InternalShareSection kind="memo" targetId={memoId}');
  });

  test("ShareNotebookDialog includes internal read-only sharing tab", () => {
    expect(notebookDialogSource).toContain('enabled: open && activeTab === "public"');
    expect(notebookDialogSource).toContain('<InternalShareSection kind="notebook" targetId={notebookId}');
  });

  test("AssetShareDialog switches between public links and internal sharing", () => {
    expect(assetDialogSource).toContain('enabled: open && activeTab === "public"');
    expect(assetDialogSource).toContain('<InternalShareSection');
    expect(assetDialogSource).toContain('prefix="/share/asset/"');
    expect(assetDialogSource).toContain('onChange={(slug) => updateMutation.mutate({ slug })}');
  });

  test("bulk sharing delegates to the same single-target dialog", () => {
    expect(bulkAssetDialogSource).toContain("<AssetShareDialog");
    expect(bulkAssetDialogSource).not.toContain("useMutation");
    expect(bulkAssetDialogSource).not.toContain("repository.createAssetShare");
    expect(assetDialogSource).toContain("targets");
    expect(assetDialogSource).not.toContain("createAllMutation");
    expect(assetDialogSource).not.toContain("batchCreateAll");
    expect(assetDialogSource).toContain("onValueChange={setActiveTargetKey}");
    expect(assetDialogSource).toContain('"assets.share.batchCopyAll"');
  });

  test("AssetsPane exposes attachments shared by other users", () => {
    expect(assetsPaneSource).toContain('import { SharedAssetsDialog } from "./dialogs/SharedAssetsDialog"');
    expect(assetsPaneSource).toContain('t("nav.sharedWithMe")');
    expect(assetsPaneSource).toContain("<SharedAssetsDialog open={sharedAssetsOpen} onOpenChange={setSharedAssetsOpen} />");
  });

  test("InternalShareSection displays read-only badge and revoke controls", () => {
    expect(sectionSource).toContain('t("sharing.internalReadOnlyBadge")');
    expect(sectionSource).toContain('t("sharing.internalRevoke")');
    expect(sectionSource).toContain("api.listInternalShareRecipients()");
  });
});
