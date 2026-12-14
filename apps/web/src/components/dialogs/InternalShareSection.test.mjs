import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const sectionSource = readFileSync(new URL("./InternalShareSection.tsx", import.meta.url), "utf8");
const memoDialogSource = readFileSync(new URL("./ShareMemoDialog.tsx", import.meta.url), "utf8");
const notebookDialogSource = readFileSync(new URL("./ShareNotebookDialog.tsx", import.meta.url), "utf8");
const assetDialogSource = readFileSync(new URL("./AssetShareDialog.tsx", import.meta.url), "utf8");
const bulkInternalShareSource = readFileSync(new URL("./BulkInternalShareSection.tsx", import.meta.url), "utf8");
const bulkAssetSharePreviewSource = readFileSync(new URL("./BulkAssetSharePreview.tsx", import.meta.url), "utf8");
const bulkAssetDialogSource = readFileSync(new URL("./BulkAssetShareDialog.tsx", import.meta.url), "utf8");
const assetsPaneSource = readFileSync(new URL("../AssetsPane.tsx", import.meta.url), "utf8");
const appSource = readFileSync(new URL("../../app/App.tsx", import.meta.url), "utf8");
const publicAssetShareSource = readFileSync(new URL("../PublicAssetSharePage.tsx", import.meta.url), "utf8");
const viteConfigSource = readFileSync(new URL("../../../vite.config.ts", import.meta.url), "utf8");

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
    expect(assetDialogSource).not.toContain("<InternalShareSection");
    expect(assetDialogSource).toContain("<BulkInternalShareSection");
    expect(assetDialogSource).toContain('prefix="/share/asset/"');
    expect(assetDialogSource).toContain('validation="asset"');
    expect(assetDialogSource).toContain('onChange={(code) => updateMutation.mutate({ code })}');
    expect(assetDialogSource).toContain('type="range"');
    expect(assetDialogSource).toContain("ASSET_SHARE_CODE_DEFAULT_LENGTH");
    expect(assetDialogSource).toContain("codeLength");
  });

  test("single and bulk sharing use the same target overview and public-link creation flow", () => {
    expect(bulkAssetDialogSource).toContain("<AssetShareDialog");
    expect(bulkAssetDialogSource).not.toContain("useMutation");
    expect(bulkAssetDialogSource).not.toContain("repository.createAssetShare");
    expect(assetDialogSource).toContain("targets");
    expect(assetDialogSource).toContain("createAllMutation");
    expect(assetDialogSource).toContain("batchCreateAll");
    expect(assetDialogSource).toContain("batchPending");
    expect(assetDialogSource).toContain("showPublicOverview");
    expect(assetDialogSource).toContain('(isBatch ? batchView === "overview" : sharesQuery.isSuccess && !share)');
    expect(assetDialogSource).toContain('t("assets.selectedCount"');
    expect(assetDialogSource).not.toContain('t("assets.selected",');
    expect(assetDialogSource).toContain('setBatchView("manage")');
    expect(assetDialogSource).toContain('batchView === "overview"');
    expect(assetDialogSource).not.toContain("@/components/ui/select");
    expect(assetDialogSource).toContain('"assets.share.batchCopyAll"');
    expect(assetDialogSource).toContain("<BulkAssetSharePreview");
    expect(assetDialogSource).toContain("showTitle={false}");
    expect(assetDialogSource).toContain("className={`w-full ${SHARE_DIALOG_PRIMARY_BUTTON_CLASS_NAME}`}");
  });

  test("bulk internal sharing grants every selected target to one user per button click", () => {
    expect(assetDialogSource).toContain("<BulkInternalShareSection");
    expect(assetDialogSource).not.toContain("assets.share.batchTargetLabel");
    expect(bulkInternalShareSource).toContain("createResourceInternalShare");
    expect(bulkInternalShareSource).toContain("createFolderInternalShare");
    expect(bulkInternalShareSource).toContain("existingPairs");
    expect(bulkInternalShareSource).toContain("grantMutation.mutate(recipient.id)");
    expect(bulkInternalShareSource).toContain("revokeMutation.mutate(recipient.id)");
    expect(bulkInternalShareSource).toContain("api.revokeResourceInternalShare");
    expect(bulkInternalShareSource).toContain("api.revokeFolderInternalShare");
    expect(bulkInternalShareSource).toContain('t("sharing.internalRevoke")');
    expect(bulkInternalShareSource).toContain('t("sharing.internalAddAction")');
    expect(bulkInternalShareSource).toContain("<BulkAssetSharePreview");
    expect(bulkInternalShareSource).not.toContain("Checkbox");
    expect(bulkInternalShareSource).not.toContain("selectedUserIds");
  });

  test("batch preview expands folders on demand", () => {
    expect(bulkAssetSharePreviewSource).toContain("const [expanded, setExpanded] = useState(false)");
    expect(bulkAssetSharePreviewSource).toContain("enabled: expanded");
    expect(bulkAssetSharePreviewSource).toContain("setExpanded((current) => !current)");
    expect(bulkAssetSharePreviewSource).toContain("max-h-56 overflow-y-auto");
    expect(bulkAssetSharePreviewSource).not.toContain("loadBulkAssetSharePreview");
  });

  test("AssetsPane routes attachments shared by other users to the unified received-asset view", () => {
    expect(assetsPaneSource).not.toContain('import { SharedAssetsDialog } from "./dialogs/SharedAssetsDialog"');
    expect(assetsPaneSource).toContain('t("nav.sharedWithMe")');
    expect(assetsPaneSource).toContain('navigate("/settings?tab=sharing&view=received&type=asset")');
    expect(assetsPaneSource).toContain("const goBack = () =>");
    expect(assetsPaneSource).toContain("breadcrumb[breadcrumb.length - 2]");
    expect(assetsPaneSource).toContain("aria-label={t(\"assets.breadcrumb\")}");
    expect(assetsPaneSource).not.toContain("variant=\"solid\" className=\"h-8 w-8 rounded-md\"");
  });

  test("InternalShareSection displays read-only badge and revoke controls", () => {
    expect(sectionSource).toContain('t("sharing.internalReadOnlyBadge")');
    expect(sectionSource).toContain('t("sharing.internalRevoke")');
    expect(sectionSource).toContain("api.listInternalShareRecipients()");
  });

  test("asset sharing uses public code routes without colliding with note short links", () => {
    expect(appSource).toContain('path="/share/asset/:code"');
    expect(appSource).toContain('path="/share/:token"');
    expect(publicAssetShareSource).toContain('const { code = "" } = useParams()');
    expect(publicAssetShareSource).toContain("location.search");
    expect(publicAssetShareSource).toContain("navigate(`${target.pathname}${target.search}${target.hash}`, { replace: true })");
    expect(viteConfigSource).toContain("isPublicAssetShareApiPath(pathname)");
    expect(publicAssetShareSource).toContain("/files/");
    expect(publicAssetShareSource).toContain("encodeURIComponent(resource.publicCode)");
    expect(publicAssetShareSource).toContain("const downloadResource =");
    expect(publicAssetShareSource).not.toContain("openResource(downloadUrl)");
    expect(viteConfigSource).toContain('"^/share/asset/"');
  });
});
