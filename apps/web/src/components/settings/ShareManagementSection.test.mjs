import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  refreshWorkspaceInBackground,
  sharePreviewErrorMessage,
  shareTransferErrorMessage,
} from "./share-management-utils";

const sectionSource = [
  readFileSync(new URL("./ShareManagementSection.tsx", import.meta.url), "utf8"),
  readFileSync(new URL("./ShareManagementRecordParts.tsx", import.meta.url), "utf8"),
].join("\n");
const cardSource = readFileSync(new URL("./ShareManagementCard.tsx", import.meta.url), "utf8");
const settingsPaneSource = readFileSync(new URL("../SettingsPane.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const assetsPaneSource = readFileSync(new URL("../AssetsPane.tsx", import.meta.url), "utf8");
const workspaceAppSource = readFileSync(new URL("../WorkspaceApp.tsx", import.meta.url), "utf8");
const workspaceRightPaneSource = readFileSync(new URL("../workspace/WorkspaceRightPane.tsx", import.meta.url), "utf8");
const previewSource = readFileSync(new URL("./ShareManagementPreviewDialog.tsx", import.meta.url), "utf8");
const detailDialogSource = readFileSync(new URL("./ShareManagementDetailDialog.tsx", import.meta.url), "utf8");
const internalShareSettingsSource = readFileSync(new URL("../dialogs/InternalShareSettings.tsx", import.meta.url), "utf8");
const shareManagementCss = readFileSync(new URL("../../styles/share-management.css", import.meta.url), "utf8");
const hookSource = readFileSync(new URL("../../hooks/useRecordPublicShareView.ts", import.meta.url), "utf8");
const publicNoteSource = readFileSync(new URL("../PublicSharePage.tsx", import.meta.url), "utf8");
const publicNotebookSource = readFileSync(new URL("../PublicNotebookSharePage.tsx", import.meta.url), "utf8");
const publicAssetSource = readFileSync(new URL("../PublicAssetSharePage.tsx", import.meta.url), "utf8");
const assetTextPreviewSource = readFileSync(new URL("../AssetTextPreview.tsx", import.meta.url), "utf8");
const lightboxSource = readFileSync(new URL("../AssetLightbox.tsx", import.meta.url), "utf8");
const fileAttachmentSource = readFileSync(new URL("../editor/FileAttachment.tsx", import.meta.url), "utf8");
const pdfViewerSource = readFileSync(new URL("../pdf/PdfViewer.tsx", import.meta.url), "utf8");
const mermaidSource = readFileSync(new URL("../MermaidCodeBlock.tsx", import.meta.url), "utf8");
const notebookSiteCodeSource = readFileSync(new URL("../NotebookSiteCodeBlock.tsx", import.meta.url), "utf8");
const transcriptSource = readFileSync(new URL("../editor/AttachmentTranscriptInline.tsx", import.meta.url), "utf8");
const readOnlyNoteSource = readFileSync(new URL("../ReadOnlyNoteBody.tsx", import.meta.url), "utf8");
const imageViewerSource = readFileSync(new URL("../editor/ImageViewer.tsx", import.meta.url), "utf8");
const mermaidViewerSource = readFileSync(new URL("../MermaidViewer.tsx", import.meta.url), "utf8");
const docxAttachmentSource = readFileSync(new URL("../attachments/DocxAttachmentPreview.tsx", import.meta.url), "utf8");
const docxPreviewHtmlSource = readFileSync(new URL("../attachments/docx-preview-html.ts", import.meta.url), "utf8");
const previewActionGuardSource = readFileSync(new URL("../../lib/preview-action-guard.ts", import.meta.url), "utf8");
const zhShareManagementSource = readFileSync(
  new URL("../../../../../packages/shared/src/i18n/share-management/zh-CN.ts", import.meta.url),
  "utf8",
);

describe("share management pagination and view reporting", () => {
  test("loads each section page from the server with filters and sorting", () => {
    expect(sectionSource).toContain("useInfiniteQuery");
    expect(sectionSource).toContain("api.getShareManagementSection(direction, kind");
    expect(sectionSource).toContain("getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined");
    expect(cardSource).toContain("setFiltersByDirection");
    expect(cardSource).toContain("debouncedSearch: normalized");
    expect(sectionSource).toContain("filters.debouncedSearch");
    expect(sectionSource).not.toContain("const filtered = useMemo");
    expect(sectionSource).toContain("sortBy,");
    expect(sectionSource).toContain("sortDir,");
    expect(sectionSource).toContain("filters.sharedFrom || undefined");
    expect(sectionSource).toContain("filters.sharedTo || undefined");
  });

  test("scopes the merged record search by kind and keeps filter actions beside the fields", () => {
    expect(cardSource).toContain('<option value="">{t("shareManagement.card.allTypes")}</option>');
    expect(cardSource).toContain('aria-label={t("shareManagement.card.searchType")}');
    expect(cardSource).toContain('patchFilters({ kind: event.target.value as ShareManagementFilters["kind"] })');
    expect(cardSource).toContain('<ChevronDown className="esm-record-scope-chevron esm-icon esm-icon-xs" aria-hidden="true" />');
    expect(cardSource).toContain("? [activeFilters.kind]");
    expect(cardSource).toContain("activeFilters.search.trim() || activeFilters.kind || activeFilterCount > 0");
    expect(cardSource).toContain('className="esm-record-search-group"');
    expect(shareManagementCss).toContain(".esm-record-search-group { display: flex;");
    expect(shareManagementCss).toContain(".esm-record-filter-panel { display: flex; flex-wrap: wrap; align-items: flex-end;");
    expect(shareManagementCss).toContain(".esm-record-filter-grid { display: grid; flex: 1 1 420px;");
    expect(shareManagementCss).toContain(".esm-record-filter-actions { display: flex; flex: none; justify-content: flex-end; margin-left: auto; }");
    expect(shareManagementCss).toContain(".esm-record-scope { position: relative;");
    expect(shareManagementCss).toContain(".esm-record-search-group .esm-record-scope .esm-compact-select { width: auto; min-width: 0; padding: 0 30px 0 10px; -webkit-appearance: none; appearance: none;");
    expect(shareManagementCss).toContain(".esm-record-scope .esm-record-scope-chevron { position: absolute; top: 50%; right: 8px;");
  });

  test("keeps the clear filters control compact beside the toolbar on narrow screens", () => {
    expect(cardSource).toContain('className="esm-text-link esm-clear-filters"');
    expect(cardSource).toContain('aria-label={t("shareManagement.card.clearFilters")}');
    expect(cardSource).toContain("<TooltipContent>{t(\"shareManagement.card.clearFilters\")}</TooltipContent>");
    expect(shareManagementCss).toContain(".esm-record-toolbar .esm-clear-filters { width: 30px; min-width: 30px; height: 30px;");
    expect(shareManagementCss).toContain(".esm-record-toolbar .esm-clear-filters .esm-clear-filters-label { display: none; }");
    expect(shareManagementCss).not.toContain(".esm-record-toolbar .esm-text-link { margin-left: auto; }");
    expect(shareManagementCss).toContain(".esm-record-search-group { width: auto; min-width: 0; flex: 1 1 0; }");
    expect(shareManagementCss).toContain(".esm-record-search-group .esm-record-search { min-width: 0; }");
  });

  test("normalizes the card sort select and multi-select height on touch devices", () => {
    expect(sectionSource).toContain('<ChevronDown className="esm-card-sort-chevron esm-icon esm-icon-xs" aria-hidden="true" />');
    expect(shareManagementCss).toContain(".esm-card-sort { position: relative;");
    expect(shareManagementCss).toContain(".esm-card-sort .esm-compact-select { -webkit-appearance: none; appearance: none;");
    expect(shareManagementCss).toContain(".esm-card-sort .esm-compact-select, .esm-block-tools .esm-selection-toggle { height: 44px; min-height: 44px; }");
  });

  test("shows the clear filters control only for filters added in the panel", () => {
    expect(cardSource).toContain("const panelFiltersActive = activeFilterCount > 0;");
    expect(cardSource).toContain("{panelFiltersActive ? (");
    expect(cardSource).not.toContain("{filtersActive ? (");
  });

  test("keeps the folder hit chevron beside its label instead of under the card toggle", () => {
    expect(sectionSource).toContain('className="esm-content-search-hit esm-content-search-summary"');
    expect(shareManagementCss).toContain(".esm-content-search-hit > .esm-content-search-chevron { color: rgb(var(--slate-400-rgb)); }");
    expect(shareManagementCss).not.toContain(".esm-content-search-hit > .esm-content-search-chevron { margin-left: auto;");
  });

  test("aligns folder navigation with the transfer action column", () => {
    expect(sectionSource).toContain('label={t("shareManagement.section.openFolderHitAria", { path: hit.relativePath })}');
    expect(sectionSource).toContain("onClick={() => onPreview(hit)}");
    expect(sectionSource).toContain('<ChevronRight className="esm-icon esm-icon-xs" />');
    expect(sectionSource).not.toContain('<ChevronRight className="esm-search-hit-preview esm-icon esm-icon-xs"');
  });

  test("keeps folder previews inside the shared folder and lists matched folders", () => {
    expect(previewSource).toContain("const shareRootIndex = breadcrumb.findIndex((item) => item.id === record.folderId);");
    expect(previewSource).toContain("const navigableBreadcrumb = shareRootIndex >= 0 ? breadcrumb.slice(shareRootIndex) : [];");
    expect(previewSource).toContain("const canGoUp = currentFolderIndex > 0;");
    expect(previewSource).toContain("disabled={!canGoUp}");
    expect(previewSource).not.toContain("disabled={!breadcrumb.length}");
    expect(previewSource).toContain('className="esm-preview-breadcrumb-ancestor"');
    expect(previewSource).toContain('hit?.targetType === "folder" ? hit.id : hit?.folderId ?? null');
    expect(sectionSource).toContain('shareManagement.section.openFolderHitAria');
    expect(sectionSource).toContain('const isFolder = hit.targetType === "folder";');
    expect(sectionSource).toContain('key={record.id + ":" + hit.id}');
    expect(sectionSource).toContain("const key = `${hit.targetType}:${hit.id}`;");
  });

  test("keeps tab counts synchronized from refreshed section totals", () => {
    expect(cardSource).toContain("queryClient.getQueryCache().subscribe");
    expect(cardSource).toContain("const filtersActive = queryKey.slice(4, 10).some(Boolean);");
    expect(cardSource).toContain("queryClient.setQueryData<ShareManagementCounts>(countsKey");
  });

  test("makes sortable column headers and exposes load more with retry states", () => {
    expect(sectionSource).toContain("const SortableHeader = (");
    expect(sectionSource).toContain('column="title"');
    expect(sectionSource).toContain('column="viewCount"');
    expect(sectionSource).toContain('column="createdAt"');
    expect(sectionSource).toContain("query.fetchNextPage()");
    expect(sectionSource).toContain('<span className="esm-footer-error">{t("shareManagement.section.loadMoreFailed")}</span>');
    expect(sectionSource).toContain("query.refetch()");
    expect(cardSource).toContain("api.getShareManagementCounts()");
    expect(cardSource).not.toContain("api.getShareManagement()");
  });

  test("shows public-link password states and keeps metadata and folder action on separate lines", () => {
    expect(sectionSource).toContain('t("shareManagement.section.passwordDisabledTip")');
    expect(sectionSource).toContain('t("shareManagement.section.passwordEnabledTip")');
    expect(sectionSource).toContain('const metadataText = metadata.join(" · ")');
    expect(sectionSource).toContain('<Tip content={metadataText}>');
    expect(sectionSource).toContain('className="esm-content-meta-item esm-content-meta-summary"');
    expect(sectionSource).toContain('className="esm-content-meta-action-row"');
    expect(sectionSource).toContain('<span className="esm-truncate">{metadataText}</span>');
    expect(shareManagementCss).toContain("flex-wrap: nowrap;");
    expect(shareManagementCss).toContain(".esm-content-meta-item > .esm-truncate");
    expect(shareManagementCss).toContain(".esm-content-meta-action-row { display: flex; max-width: 100%; align-items: center; margin-top: 3px; }");
  });

  test("keeps public link rows compact with always-visible copy and open actions", () => {
    expect(detailDialogSource).toContain("const LinkRow = (");
    expect(detailDialogSource).toContain('label={t("sharing.currentLinkLabel")}');
    expect(detailDialogSource).toContain('const rawLabel = record.kind === "note" ? t("sharing.rawTextLinkLabel") : t("sharing.rawFileLinkLabel");');
    expect(detailDialogSource).toContain('const rawOpenLabel = record.kind === "note" ? t("sharing.openRawText") : t("sharing.openRawFile");');
    expect(detailDialogSource).toContain("{rawUrl ? (");
    expect(detailDialogSource).toContain("esm-manage-link-field");
    expect(detailDialogSource).toContain("esm-manage-link-actions");
    expect(detailDialogSource).toContain("esm-manage-link-action");
    expect(shareManagementCss).toContain("text-overflow: ellipsis; white-space: nowrap; user-select: text;");
    expect(shareManagementCss).toContain(".esm-manage-link-actions { display: flex;");
    expect(shareManagementCss).toContain(".esm-manage-link-action { display: inline-flex;");
    expect(shareManagementCss).not.toContain("@media (hover: hover) and (pointer: fine) and (min-width: 721px)");
    expect(shareManagementCss).toContain(".esm-manage-link-action { width: 44px; height: 44px; }");
  });

  test("confirms revoke actions in share creation and management surfaces", () => {
    expect(sectionSource).toContain("<ShareRevokeConfirmDialog");
    expect(sectionSource).toContain("revokeConfirm.request([record])");
    expect(sectionSource).toContain("revokeConfirm.request(selectedRecords)");
    expect(detailDialogSource).toContain("<ShareRevokeConfirmDialog");
    expect(detailDialogSource).toContain("revokeConfirm.request");
  });

  test("keeps bulk selection controls in the header row across wide and narrow layouts", () => {
    const headerStart = sectionSource.indexOf('<header className="esm-block-header">');
    const headerEnd = sectionSource.indexOf("</header>", headerStart);
    const headerSource = sectionSource.slice(headerStart, headerEnd);

    expect(headerSource).toContain('className="esm-bulk-tools"');
    expect(headerSource).toContain('className="esm-bulk-summary"');
    expect(headerSource).toContain('className="esm-bulk-actions"');
    expect(sectionSource).not.toContain('className="esm-bulk-bar"');
    expect(sectionSource).toContain("const BulkActionButton = (");
    expect(sectionSource).toContain('className={cn("esm-button", tone, busy && "is-busy")}');
    expect(sectionSource).toContain("aria-label={label}");
    expect(sectionSource).toContain('label={t("shareManagement.actions.download")}');
    expect(sectionSource).toContain('className="esm-bulk-action-label"');
    expect(sectionSource).toContain('className="esm-bulk-count-trigger"');
    expect(shareManagementCss).toContain(".esm-share-block.is-selecting .esm-block-header { flex-wrap: nowrap; }");
    expect(shareManagementCss).toContain(".esm-share-block.is-selecting .esm-card-sort { display: none; }");
    expect(shareManagementCss).toContain(".esm-share-block.is-incoming .esm-bulk-action-label { display: block; font-size: 11px; line-height: 1; }");
    expect(shareManagementCss).toContain(".esm-share-block.is-incoming .esm-bulk-actions .esm-button { width: 44px; gap: 0; padding: 0; }");
    expect(shareManagementCss).toContain(".esm-share-block.is-incoming .esm-bulk-actions .esm-button > .esm-icon:not(.esm-spin) { display: none; }");
    expect(shareManagementCss).toContain(".esm-share-block.is-incoming .esm-bulk-actions .esm-button.is-busy .esm-bulk-action-label { display: none; }");
    expect(shareManagementCss).toContain(".esm-bulk-actions .esm-button.primary { border-color: var(--border-strong); background: hsl(var(--card)); color: rgb(var(--slate-900-rgb)); }");
    expect(shareManagementCss).toContain(".esm-bulk-actions .esm-button:disabled { border-color: hsl(var(--border)); background: hsl(var(--card)); color: rgb(var(--slate-400-rgb)); }");
    expect(shareManagementCss).toContain(".esm-share-block.is-selecting .esm-block-tools { gap: 0; padding: 4px;");
    expect(shareManagementCss).toContain(".esm-bulk-actions .esm-button, .esm-share-block.is-selecting .esm-selection-toggle { position: relative; height: 44px; border: 0; border-radius: 0; background: hsl(var(--card));");
    expect(shareManagementCss).toContain(".esm-bulk-actions .esm-button:first-child { border-radius: 8px 0 0 8px; }");
    expect(shareManagementCss).toContain(".esm-bulk-actions .esm-button + .esm-button::before, .esm-share-block.is-selecting .esm-selection-toggle::before { position: absolute; top: 8px; bottom: 8px; left: 0; width: 1px; background: hsl(var(--border) / .7);");
    expect(shareManagementCss).toContain(".esm-share-block.is-selecting .esm-selection-toggle { border-radius: 0 8px 8px 0; }");
    expect(shareManagementCss).toContain(".esm-bulk-actions .esm-button.primary { border: 0; background: hsl(var(--card)); color: rgb(var(--slate-900-rgb)); }");
    expect(shareManagementCss).toContain(".esm-bulk-actions .esm-button.danger { border: 0; background: hsl(var(--card)); color: rgb(var(--rose-700-rgb)); }");
    expect(shareManagementCss).toContain(".esm-bulk-actions .esm-button:disabled { border: 0; background: hsl(var(--card)); color: rgb(var(--slate-300-rgb)); }");
    expect(shareManagementCss).not.toContain(".esm-bulk-actions .esm-button.primary + .esm-button");
  });

  test("integrates mobile bulk checkboxes into each card instead of adding a selection row", () => {
    expect(sectionSource).toContain('selectedIds.has(record.id) && "is-bulk-selected"');
    expect(shareManagementCss).toContain(".esm-share-table td.esm-select-column { position: absolute; top: 0; right: 0; width: 44px; height: 44px;");
    expect(shareManagementCss).not.toContain("content: '选择';");
    expect(shareManagementCss).toContain(".esm-share-block.is-selecting .esm-card-toggle { display: none; }");
    expect(shareManagementCss).toContain(".esm-share-block.is-selecting .esm-checkbox:checked");
    expect(shareManagementCss).toContain(".esm-share-table tbody tr.is-bulk-selected");
  });

  test("shows record actions only for selected cards and keeps permission explanations out of the action panel", () => {
    expect(sectionSource).toContain("CardActions actions={actions}");
    expect(sectionSource).not.toContain("getCardActionNote");
    expect(sectionSource).not.toContain("esm-card-action-note");
    expect(shareManagementCss).not.toContain(".esm-card-action-note");
    expect(sectionSource).toContain("aria-expanded={cardSelected}");
    expect(shareManagementCss).toContain(".esm-share-table tbody tr.is-card-selected .esm-card-action-panel { display: block; }");
    expect(shareManagementCss).toContain(".esm-share-block.is-selecting .esm-card-action-panel { display: none; }");
  });

  test("keeps a disabled copy slot for internal shares so outgoing rows stay aligned", () => {
    expect(sectionSource).toContain('id: "copy"');
    expect(sectionSource).toContain('t("shareManagement.actions.copyLink")');
    expect(sectionSource).toContain('t("shareManagement.section.noPublicLink")');
    expect(sectionSource).toContain('disabled: record.method !== "public"');
    expect(sectionSource).toContain("actions.push({");
  });

  test("keeps one share management tree mounted across desktop and mobile layouts", () => {
    expect(settingsPaneSource).toContain('{activeTab === "sharing" ? (');
    expect(settingsPaneSource).toContain(
      "<ShareManagementCard userId={user?.id ?? null} noteProse={noteProse} onWorkspaceChanged={refreshWorkspaceAfterChange} />",
    );
    expect(settingsPaneSource).not.toContain('case "sharing":\n        return <ShareManagementCard');
  });

  test("refreshes the workspace asynchronously after a successful transfer", async () => {
    const calls = [];
    refreshWorkspaceInBackground(async () => {
      calls.push("workspace");
      throw new Error("sync unavailable");
    });

    expect(calls).toEqual([]);
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual(["workspace"]);

    expect(cardSource).toContain("onWorkspaceChanged?: () => void | Promise<void>;");
    expect(cardSource).toContain("refreshWorkspaceInBackground(onWorkspaceChanged);");
    expect(cardSource).toContain("await refresh().catch(() => undefined);");
    expect(settingsPaneSource).toContain("onWorkspaceChanged={refreshWorkspaceAfterChange}");
    expect(assetsPaneSource).toContain(
      "<ShareManagementCard userId={userId} noteProse={noteProse} assetListOnly onWorkspaceChanged={refreshWorkspaceAfterChange} />",
    );
    expect(workspaceAppSource).toContain('const refreshWorkspaceAfterChange = useCallback(async () => { await runtime.refreshWorkspaceFromServer("manual"); },');
    expect(workspaceRightPaneSource.match(/refreshWorkspaceAfterChange={refreshWorkspaceAfterChange}/g)).toHaveLength(2);
  });

  test("uses record deletion permission independently from download and transfer permission", () => {
    expect(sectionSource).toContain("incoming && record.canDeleteRecord");
    expect(sectionSource).toContain("if (record.canDeleteRecord)");
    expect(sectionSource).toContain('label: t("shareManagement.actions.deleteRecord")');
  });

  test("keeps management dialog controls readable and unclipped across themes and narrow screens", () => {
    expect(shareManagementCss).toContain("background: hsl(var(--card));");
    // The stylesheet reads the shared theme instead of carrying its own token copy.
    expect(shareManagementCss).not.toContain("--esm-");
    expect(shareManagementCss).not.toContain("--slate-800-rgb:");
    expect(shareManagementCss).toContain(".esm-manage-sync-row { flex-wrap: wrap; align-items: stretch; }");
    expect(shareManagementCss).toContain(".esm-manage-sync-actions { width: 100%; }");
  });

  test("records received views only after content is shown", () => {
    expect(previewSource).toContain("api.recordSharedWithMeView");
    expect(previewSource).toContain("incomingViewReady");
    expect(previewSource).toContain("incomingViewKey");
    expect(previewSource).toContain("reportedViewRef.current === incomingViewKey");
  });

  test("lets every share preview expand and restore the preview dialog", () => {
    expect(previewSource).toContain("const [previewExpanded, setPreviewExpanded] = useState(false)");
    expect(previewSource).toContain("setPreviewExpanded(false)");
    expect(previewSource).toContain('previewExpanded && "is-expanded"');
    expect(previewSource).toContain('aria-label={previewExpanded ? t("shareManagement.preview.restoreWindow") : t("shareManagement.preview.expandWindow")}');
    expect(previewSource).toContain("aria-pressed={previewExpanded}");
    expect(previewSource).toContain("<Maximize2");
    expect(previewSource).toContain("<Minimize2");
    expect(shareManagementCss).toContain(".esm-preview-header-actions");
    expect(shareManagementCss).toContain(".esm-dialog.esm-preview-dialog.is-expanded");
    expect(shareManagementCss).toContain("width: calc(100vw - 24px)");
    expect(shareManagementCss).toContain("height: calc(100dvh - 24px)");
  });
  test("expands rendered Markdown attachments with the preview dialog", () => {
    expect(shareManagementCss).toContain(".esm-preview-dialog.is-expanded .esm-preview-text .asset-markdown-preview > div { max-width: none; }");
  });
  test("keeps PDF previews scrollable inside the share preview dialog", () => {
    expect(previewSource).toContain("contained allowDownload={!previewLocked}");
    expect(previewSource).not.toContain("fullscreen allowDownload={!previewLocked}");
    expect(pdfViewerSource).toContain("contained?: boolean");
    expect(pdfViewerSource).toContain("const isFullscreen = !isContained && (fullscreen || internalFullscreen)");
    expect(pdfViewerSource).toContain("isFullscreen || isContained ? \"min-h-0 flex-1\"");
    expect(shareManagementCss).toContain(".esm-preview-pdf { display: flex;");
    expect(shareManagementCss).toContain(".esm-preview-pdf > .edgeever-pdf-viewer { min-width: 0; min-height: 0; flex: 1 1 0; }");
  });
  test("keeps preview header tooltips consistent after user interaction", () => {
    expect(previewSource).toContain("const dialogContentRef = useRef<HTMLDivElement | null>(null)");
    expect(previewSource).toContain("onOpenAutoFocus={(event) => {");
    expect(previewSource).toContain("dialogContentRef.current?.focus({ preventScroll: true })");
    expect(previewSource).toContain('<ButtonTooltip title={previewExpanded ? t("shareManagement.preview.restoreWindow") : t("shareManagement.preview.expandWindow")}>');
    expect(previewSource).toContain('<ButtonTooltip title={t("shareManagement.preview.close")}>');
    expect(previewSource).toContain('aria-label={t("shareManagement.preview.close")}');
  });
  test("reports public note, notebook, and attachment views only when tracking is enabled", () => {
    expect(hookSource).toContain("api.recordPublicShareView");
    expect(hookSource).toContain("reportedRef.current === key");
    expect(publicNoteSource).toContain('useRecordPublicShareView("note", token, Boolean(share?.trackViews))');
    expect(publicNotebookSource).toContain('useRecordPublicShareView("notebook", token, Boolean(share?.trackViews))');
    expect(publicAssetSource).toContain('useRecordPublicShareView("asset", code, Boolean(share?.share?.trackViews))');
  });

  test("shows explicit hidden-location and untracked states with matching icons", () => {
    expect(sectionSource).toContain('t("sharing.locationHidden")');
    expect(sectionSource).toContain('t("sharing.viewsCountUntracked")');
    expect(sectionSource).toContain('t("sharing.viewsTimeUntracked")');
    expect(sectionSource).toContain("<EyeOff");
    expect(detailDialogSource).toContain('t("sharing.locationHidden")');
    expect(detailDialogSource).not.toContain('label="访问统计"');
    expect(detailDialogSource).not.toContain("访问范围");
    expect(detailDialogSource).toContain('t("shareManagement.detail.recipientCount", { count: recipientIds.length })');
    expect(detailDialogSource).toContain("<InternalShareSettingsFields");
    expect(internalShareSettingsSource).toContain("<MapPinOff");
  });
  test("share previews reuse shared read-only note, text, media, and image viewers", () => {
    expect(previewSource).toContain("<AssetMarkdownPreview");
    expect(previewSource).toContain("contentJson={note.contentJson}");
    expect(previewSource).toContain("contentJson={selectedNote.contentJson}");
    expect(previewSource).toContain("<AssetTextPreview");
    expect(previewSource).toContain("<ImageViewer");
    expect(previewSource).not.toContain("<AssetLightbox");
    expect(previewSource).toContain("<AudioAttachmentPlayer");
    expect(previewSource).toContain("<VideoAttachmentPlayer");
    expect(previewSource).toContain("attachmentDownloads={!previewLocked}");
    expect(previewSource).toContain("allowCopy={!previewLocked}");
    expect(previewSource).toContain("allowImagePreview");
    expect(readOnlyNoteSource).toContain("locked={!allowCopy || !attachmentDownloads}");
    expect(readOnlyNoteSource).toContain('import { ThemeBlock } from "./ThemeBlock"');
    expect(readOnlyNoteSource).not.toContain("ReadOnlyThemeBlock");
    expect(imageViewerSource).toContain("<AssetLightbox");
    expect(imageViewerSource).toContain("locked={locked}");
    expect(mermaidViewerSource).toContain("<AssetLightbox");
    expect(mermaidViewerSource).toContain("locked={!attachmentPolicy.allowCopy || !attachmentPolicy.allowDownload}");
    expect(previewSource).toContain("allowDownload={!previewLocked}");
    expect(previewSource).not.toContain("AssetTextEditor");
  });

  test("read-only share previews lock copying, downloads, and embedded attachment actions", () => {
    expect(previewSource).toContain("onCopyCapture={blockCopy}");
    expect(previewSource).toContain("onCutCapture={blockCopy}");
    expect(previewSource).toContain("onContextMenuCapture={blockCopy}");
    expect(previewSource).toContain("onDragStartCapture={blockCopy}");
    expect(previewSource).toContain("record.canCopy");
    expect(previewSource).toContain("disabled={!canCopy}");
    expect(previewSource).toContain("disabled={!canExport || exporting !== null}");
    expect(fileAttachmentSource).toContain("attachmentPolicy.allowDownload");
    expect(pdfViewerSource).toContain("const restrictActions = !allowDownload");
    expect(lightboxSource).toContain("locked?: boolean");
    expect(lightboxSource).toContain("onContextMenuCapture: blockRestrictedPreviewAction");
    expect(assetTextPreviewSource).toContain("onCopyCapture={allowCopy ? undefined : blockCopy}");
    expect(assetTextPreviewSource).toContain("blockShortcut");
    expect(assetTextPreviewSource).toContain("isEditablePreviewControl");
    expect(previewSource).toContain("isEditablePreviewControl");
    expect(previewSource).toContain("blockRestrictedPreviewAction");
    expect(pdfViewerSource).toContain("isEditablePreviewControl");
    expect(pdfViewerSource).toContain("blockRestrictedPreviewAction");
    expect(docxAttachmentSource).toContain("AttachmentActionPolicyContext");
    expect(docxAttachmentSource).toContain("buildDocxPreviewHtml(styles.innerHTML, body.innerHTML, locked)");
    expect(docxPreviewHtmlSource).toContain("user-select:none!important");
    expect(previewActionGuardSource).toContain("!control.disabled && !control.readOnly");
    expect(mermaidSource).toContain("attachmentPolicy.allowCopy ?");
    expect(notebookSiteCodeSource).toContain("attachmentPolicy.allowCopy ?");
    expect(transcriptSource).toContain("attachmentPolicy.allowCopy ?");
  });

  test("cancels selected outgoing shares in batches and updates local caches", () => {
    expect(cardSource).toContain("const CANCEL_SHARE_BATCH_SIZE = 100");
    expect(cardSource).toContain("api.cancelShareManagementBatch(batch)");
    expect(cardSource).not.toContain("api.cancelShareManagement(");
    expect(cardSource).toContain(
      "queryClient.setQueriesData<InfiniteData<ShareManagementSectionData, string | null>>",
    );
    expect(cardSource).toContain("queryClient.setQueryData<ShareManagementCounts>");
  });

  test("supports widening Markdown content in public, attachment, and share-management previews", () => {
    expect(publicNoteSource).toContain("<WideContentToggle");
    expect(publicNoteSource).not.toContain('title={t("sharing.wideContent")}');
    expect(previewSource).toContain("const [wideContent, setWideContent] = useState(false)");
    expect(previewSource).toContain("isMarkdownAssetLanguage(activeTextLanguage)");
    expect(previewSource).toContain("const noteSupportsWideContent =");
    expect(previewSource).toContain("parseDiagramDocument(markdown)");
    expect(previewSource).toContain("parseInfographicDocument(markdown)");
    expect(previewSource).toContain("const wideContentAvailable =");
    expect(previewSource).toContain("<WideContentToggle");
    expect(previewSource).toContain("onToggle={() => setWideContent((current) => !current)}");
    expect(previewSource).toContain('className="esm-wide-toggle"');
    expect(previewSource).toContain("wideContent={applyWideContent}");
    expect(previewSource).toContain('className={cn("esm-preview-document", applyWideContent && "is-wide")}');
    expect(previewSource).toContain('className={cn("esm-preview-text", applyWideContent && "is-wide")}');
    expect(assetTextPreviewSource).toContain("wideContent={wideContent}");
    expect(shareManagementCss).toContain(".esm-preview-document.is-wide, .esm-preview-text.is-wide { width: 100%; max-width: none; }");
    expect(shareManagementCss).toContain(".esm-preview-document.is-wide .edgeever-editor > div, .esm-preview-text.is-wide .asset-markdown-preview > div { max-width: none; }");
    expect(shareManagementCss).toContain(".esm-preview-dialog.is-expanded .esm-wide-toggle { display: none; }");
  });

  test("reports storage and expiry transfer failures accurately", () => {
    const translateKey = (key) => key;
    expect(shareTransferErrorMessage({ code: "shared_resource_missing" }, translateKey)).toBe("shareManagement.errors.sharedResourceMissing");
    expect(shareTransferErrorMessage({ code: "share_expired" }, translateKey)).toBe("shareManagement.errors.transferShareExpired");
    expect(shareTransferErrorMessage(new Error("network"), translateKey)).toBe("shareManagement.errors.transferFailed");
    expect(sharePreviewErrorMessage({ code: "shared_resource_missing" }, translateKey)).toBe("shareManagement.errors.sharedResourceMissing");
    expect(sharePreviewErrorMessage({ code: "share_expired" }, translateKey)).toBe("shareManagement.errors.previewExpired");
    expect(zhShareManagementSource).toContain('sharedResourceMissing: "共享文件已被删除"');
    expect(zhShareManagementSource).toContain('transferShareExpired: "分享已过期，无法转存"');
    expect(zhShareManagementSource).toContain('transferFailed: "转存失败，请稍后重试"');
    expect(zhShareManagementSource).toContain('previewExpired: "该分享已过期，无法预览。"');
    expect(previewSource).toContain("assetBlobQuery.isError");
    expect(previewSource).toContain("sharePreviewErrorMessage(assetBlobQuery.error, t)");
    expect(cardSource).toContain('feedback(shareTransferErrorMessage(error, t), "error")');
    expect(cardSource).not.toContain("转存失败，请检查分享权限与有效期");
  });
});
