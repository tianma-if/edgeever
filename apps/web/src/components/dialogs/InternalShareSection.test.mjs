import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const sectionSource = readFileSync(new URL("./InternalShareSection.tsx", import.meta.url), "utf8");
const internalShareSettingsSource = readFileSync(new URL("./InternalShareSettings.tsx", import.meta.url), "utf8");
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
  test("ShareMemoDialog creates a public link only after explicit action and keeps query retry separate", () => {
    expect(memoDialogSource).toContain('enabled: open && activeTab === "public"');
    expect(memoDialogSource).not.toContain("autoCreateMemoRef");
    expect(memoDialogSource).not.toContain("shouldAutoCreate");
    expect(memoDialogSource).toContain('onClick={() => createMutation.mutate()}');
    expect(memoDialogSource).toContain('onClick={() => void shareQuery.refetch()}');
    expect(memoDialogSource).toContain('t("sharing.create")');
    expect(memoDialogSource).toContain('<InternalShareSection kind="memo" targetId={memoId}');
  });

  test("ShareNotebookDialog includes internal sharing tab", () => {
    expect(notebookDialogSource).toContain('enabled: open && activeTab === "public"');
    expect(notebookDialogSource).toContain('<InternalShareSection kind="notebook" targetId={notebookId}');
  });

  test("AssetShareDialog uses the shared public-address and internal-sharing controls", () => {
    expect(assetDialogSource).toContain('enabled: open && activeTab === "public"');
    expect(assetDialogSource).not.toContain("<InternalShareSection");
    expect(assetDialogSource).toContain("<BulkInternalShareSection");
    expect(assetDialogSource).toContain('prefix="/share/asset/"');
    expect(assetDialogSource).toContain("<ShareAddressLengthControl");
    expect(assetDialogSource).toContain("<ShareSlugControls");
    expect(assetDialogSource).toContain('onChange={(code) => updateMutation.mutate({ code })}');
    expect(assetDialogSource).not.toContain('validation="asset"');
    expect(assetDialogSource).not.toContain('type="range"');
    expect(assetDialogSource).toContain("ASSET_SHARE_CODE_DEFAULT_LENGTH");
    expect(assetDialogSource).toContain("codeLength");
    expect(assetDialogSource).toContain("trackViews");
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

  test("shared internal sharing uses dedicated grant and revoke batch endpoints", () => {
    expect(assetDialogSource).toContain("<BulkInternalShareSection");
    expect(assetDialogSource).not.toContain("assets.share.batchTargetLabel");
    expect(bulkInternalShareSource).toContain("<InternalShareTargetsPanel");
    expect(bulkInternalShareSource).toContain("<BulkAssetSharePreview");
    expect(sectionSource).toContain("export const InternalShareTargetsPanel");
    expect(sectionSource).toContain("listTargetShares");
    expect(sectionSource).toContain("api.grantInternalShares");
    expect(sectionSource).toContain("api.revokeInternalShares");
    expect(sectionSource).not.toContain("api.batchInternalShares");
    expect(sectionSource).toContain("targets: input.targets.map(toBatchTarget)");
    expect(sectionSource).toContain("Promise.all");
    expect(sectionSource).toContain("partiallyShared");
    expect(sectionSource).toContain("missingTargets");
    expect(sectionSource).toContain('mode: "add"');
    expect(sectionSource).toContain('mode: "update"');
    expect(sectionSource).toContain("startEditing");
    expect(sectionSource).toContain("editingUserId === null ? (");
    expect(sectionSource).toContain('variant="solid"');
    expect(sectionSource).toContain('t("sharing.internalNewRecipientTitle")');
    expect(sectionSource).not.toContain("createResourceInternalShare");
    expect(sectionSource).not.toContain("createFolderInternalShare");
    expect(sectionSource).not.toContain("createMemoInternalShare");
    expect(sectionSource).not.toContain("createNotebookInternalShare");
    expect(sectionSource).not.toContain("existingPairs");
    expect(sectionSource).toContain("<InternalShareSettingsFields");
    expect(internalShareSettingsSource).toContain("sharing.internalPermissionRead");
    expect(internalShareSettingsSource).toContain("sharing.internalPermissionDownload");
    expect(internalShareSettingsSource).toContain("sharing.internalPermissionReadHint");
    expect(internalShareSettingsSource).toContain("sharing.internalPermissionDownloadHint");
    expect(sectionSource).toContain('const actionLabel = partiallyShared');
    expect(sectionSource).toContain('t("sharing.internalRevoke")');
    expect(sectionSource).toContain('t("sharing.internalCompleteAction")');
    expect(sectionSource).toContain('t("sharing.internalAddAction")');
    expect(sectionSource).not.toContain("Trash2");
    expect(sectionSource).not.toContain("Checkbox");
    expect(sectionSource).not.toContain("selectedUserIds");
  });

  test("existing internal shares expose tracking, location, expiry, and view summaries", () => {
    expect(sectionSource).toContain("ShareDialogViewStats");
    expect(sectionSource).toContain('t("sharing.internalTrackingMixed")');
    expect(sectionSource).toContain("trackViews");
    expect(sectionSource).toContain("showLocation");
    expect(internalShareSettingsSource).toContain("<EyeOff");
    expect(internalShareSettingsSource).toContain("<MapPinOff");
    expect(sectionSource).toContain("expiryInvalid={expiryInvalid}");
  });

  test("batch preview expands folders on demand", () => {
    expect(bulkAssetSharePreviewSource).toContain("const [expanded, setExpanded] = useState(false)");
    expect(bulkAssetSharePreviewSource).toContain("enabled: expanded");
    expect(bulkAssetSharePreviewSource).toContain("setExpanded((current) => !current)");
    expect(bulkAssetSharePreviewSource).toContain("max-h-56 overflow-y-auto");
    expect(bulkAssetSharePreviewSource).not.toContain("loadBulkAssetSharePreview");
  });

  test("AssetsPane opens shared attachments in a floating dialog using the unified asset list", () => {
    expect(assetsPaneSource).toContain('t("nav.sharedWithMe")');
    expect(assetsPaneSource).toContain('import("./settings/ShareManagementCard")');
    expect(assetsPaneSource).toContain("const [sharedAssetsOpen, setSharedAssetsOpen] = useState(false)");
    expect(assetsPaneSource).toContain("<ShareManagementCard userId={userId} noteProse={noteProse} assetListOnly onWorkspaceChanged={refreshWorkspaceAfterChange} />");
    expect(assetsPaneSource).toContain("const goBack = () =>");
    expect(assetsPaneSource).toContain("breadcrumb[breadcrumb.length - 2]");
    expect(assetsPaneSource).toContain("aria-label={t(\"assets.breadcrumb\")}");
    expect(assetsPaneSource).not.toContain("variant=\"solid\" className=\"h-8 w-8 rounded-md\"");
  });

  test("InternalShareSection exposes permission selection and unified share/cancel actions", () => {
    expect(internalShareSettingsSource).toContain("sharing.internalPermissionRead");
    expect(internalShareSettingsSource).toContain("sharing.internalPermissionDownload");
    expect(sectionSource).toContain('t("sharing.internalRevoke")');
    expect(sectionSource).toContain('t("sharing.internalAddAction")');
    expect(sectionSource).toContain("UserMinus");
    expect(sectionSource).toContain("api.listInternalShareRecipients()");
  });

  test("asset sharing uses public code routes without colliding with note short links", () => {
    expect(appSource).toContain('path="/share/asset/:code"');
    expect(appSource).toContain('path="/share/note/:token/raw"');
    expect(appSource).toContain('path="/share/note/:token"');
    expect(appSource).toContain('path="/share/notebook/:token/:memoId?"');
    expect(appSource).toContain('path="/share/:token/raw"');
    expect(appSource).toContain('path="/share/:token"');
    expect(memoDialogSource).toContain("prefix={PUBLIC_NOTE_SHARE_PREFIX}");
    expect(publicAssetShareSource).toContain('const { code = "" } = useParams()');
    expect(publicAssetShareSource).toContain("location.search");
    expect(publicAssetShareSource).toContain("window.location.replace(`${target.pathname}${target.search}${target.hash}`)");
    expect(viteConfigSource).toContain("isPublicAssetShareApiPath(pathname)");
    expect(publicAssetShareSource).toContain("/files/");
    expect(publicAssetShareSource).toContain("encodeURIComponent(resource.publicCode)");
    expect(publicAssetShareSource).toContain("const downloadResource =");
    expect(publicAssetShareSource).not.toContain("openResource(downloadUrl)");
    expect(viteConfigSource).toContain('"^/share/asset/"');
  });
});
