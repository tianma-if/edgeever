import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const sectionSource = readFileSync(new URL("./ShareManagementSection.tsx", import.meta.url), "utf8");
const cardSource = readFileSync(new URL("./ShareManagementCard.tsx", import.meta.url), "utf8");
const previewSource = readFileSync(new URL("./ShareManagementPreviewDialog.tsx", import.meta.url), "utf8");
const detailDialogSource = readFileSync(new URL("./ShareManagementDetailDialog.tsx", import.meta.url), "utf8");
const internalShareSettingsSource = readFileSync(new URL("../dialogs/InternalShareSettings.tsx", import.meta.url), "utf8");
const shareManagementCss = readFileSync(new URL("./share-management.css", import.meta.url), "utf8");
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

describe("share management pagination and view reporting", () => {
  test("loads each section page from the server with filters and sorting", () => {
    expect(sectionSource).toContain("useInfiniteQuery");
    expect(sectionSource).toContain("api.getShareManagementSection(direction, kind");
    expect(sectionSource).toContain("getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined");
    expect(sectionSource).toContain("setDebouncedSearch");
    expect(sectionSource).not.toContain("const filtered = useMemo");
    expect(sectionSource).toContain("sortBy,");
    expect(sectionSource).toContain("sortDir,");
    expect(sectionSource).toContain("sharedFrom: sharedFrom || undefined");
    expect(sectionSource).toContain("sharedTo: sharedTo || undefined");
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
    expect(sectionSource).toContain('query.isFetchNextPageError ? <span className="esm-footer-error">加载更多失败</span>');
    expect(sectionSource).toContain("query.refetch()");
    expect(cardSource).toContain("api.getShareManagementCounts()");
    expect(cardSource).not.toContain("api.getShareManagement()");
  });

  test("shows public-link password states and keeps metadata and folder action on separate lines", () => {
    expect(sectionSource).toContain("密码状态：未启用");
    expect(sectionSource).toContain("密码状态：已启用");
    expect(sectionSource).toContain('const metadataText = metadata.join(" · ")');
    expect(sectionSource).toContain('<Tip content={metadataText}>');
    expect(sectionSource).toContain('className="esm-content-meta-item esm-content-meta-summary"');
    expect(sectionSource).toContain('className="esm-content-meta-action-row"');
    expect(sectionSource).toContain('<span className="esm-truncate">{metadataText}</span>');
    expect(shareManagementCss).toContain("flex-wrap: nowrap;");
    expect(shareManagementCss).toContain(".esm-content-meta-item > .esm-truncate");
    expect(shareManagementCss).toContain(".esm-content-meta-action-row { display: flex; max-width: 100%; align-items: center; margin-top: 3px; }");
  });

  test("keeps public link rows full-width with unified hover actions", () => {
    expect(detailDialogSource).toContain("const LinkRow = (");
    expect(detailDialogSource).toContain('label="当前链接"');
    expect(detailDialogSource).toContain('label="原始文本链接"');
    expect(detailDialogSource).toContain("esm-manage-link-field");
    expect(detailDialogSource).toContain("esm-manage-link-action");
    expect(detailDialogSource).toContain("复制链接");
    expect(detailDialogSource).toContain("打开链接");
    expect(shareManagementCss).toContain("text-overflow: ellipsis; white-space: nowrap;");
    expect(shareManagementCss).toContain("grid-template-columns: auto minmax(0, 1fr)");
    expect(shareManagementCss).toContain(".esm-manage-link-field:focus-within");
    expect(shareManagementCss).toContain("@media (hover: hover) and (pointer: fine) and (min-width: 721px)");
    expect(shareManagementCss).toContain(".esm-manage-link-field:hover .esm-manage-link-actions");
    expect(shareManagementCss).toContain(".esm-manage-link-field:focus-within .esm-manage-link-actions");
    expect(shareManagementCss).toContain(".esm-manage-link-action-label { display: none; }");
  });

  test("keeps management dialog controls readable and unclipped across themes and narrow screens", () => {
    expect(shareManagementCss).toContain("background: var(--esm-panel);");
    expect(shareManagementCss).toContain("--slate-800-rgb: 54 60 68;");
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
    expect(previewSource).toContain('aria-label={previewExpanded ? "恢复预览窗口" : "放大预览窗口"}');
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
    expect(previewSource).toContain('<ButtonTooltip title={previewExpanded ? "恢复预览窗口" : "放大预览窗口"}>');
    expect(previewSource).toContain('<ButtonTooltip title="关闭预览">');
    expect(previewSource).toContain('aria-label="关闭预览"');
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
    expect(detailDialogSource).toContain("接收人数：{recipientIds.length} 位");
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
    expect(previewSource).toContain("Boolean(note || selectedNote || activeMarkdownPreview)");
    expect(previewSource).toContain("<WideContentToggle");
    expect(previewSource).toContain("wideContent={applyWideContent}");
    expect(previewSource).toContain('className={cn("esm-preview-document", applyWideContent && "is-wide")}');
    expect(previewSource).toContain('className={cn("esm-preview-text", applyWideContent && "is-wide")}');
    expect(assetTextPreviewSource).toContain("wideContent={wideContent}");
    expect(shareManagementCss).toContain(".esm-preview-document.is-wide, .esm-preview-text.is-wide { width: 100%; max-width: none; }");
    expect(shareManagementCss).toContain(".esm-preview-document.is-wide .edgeever-editor > div, .esm-preview-text.is-wide .asset-markdown-preview > div { max-width: none; }");
    expect(shareManagementCss).toContain(".esm-preview-header-actions .esm-wide-toggle");
  });
});
