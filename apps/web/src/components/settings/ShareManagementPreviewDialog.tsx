import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FileAudio,
  FileText,
  FileVideo,
  Folder,
  Image as ImageIcon,
  LoaderCircle,
  Maximize2,
  Minimize2,
  NotebookText,
  Paperclip,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { lazy, Suspense, useEffect, useRef, useState, type ClipboardEvent, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import {
  isEditableTextResource,
  parseDiagramDocument,
  parseInfographicDocument,
  resolveCodeLanguage,
  type ResolvedNoteProse,
  type ShareManagementAssetType,
  type ShareManagementRecord,
  type ShareManagementSearchHit,
} from "@edgeever/shared";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ButtonTooltip } from "@/components/ui/button-tooltip";
import { canRenderAssetMarkdown, isMarkdownAssetLanguage } from "@/components/asset-text-document";
import { AssetMarkdownPreview } from "@/components/AssetMarkdownPreview";
import { AssetTextPreview } from "@/components/AssetTextPreview";
import { WideContentToggle } from "@/components/WideContentToggle";
import { AudioAttachmentPlayer } from "@/components/attachments/AudioAttachmentPlayer";
import { VideoAttachmentPlayer } from "@/components/attachments/VideoAttachmentPlayer";
import { PdfViewer } from "@/components/pdf/PdfViewer";
import { api } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import {
  blockRestrictedPreviewAction,
  isEditablePreviewControl,
  isRestrictedPreviewShortcut,
} from "@/lib/preview-action-guard";
import { cn } from "@/lib/utils";
import {
  ASSET_TYPE_LABEL,
  SHARE_KIND_LABEL,
  SHARE_METHOD_LABEL,
  displayPersonName,
  formatBytes,
  formatShareDate,
  sharePreviewErrorMessage,
} from "./share-management-utils";

const ImageViewer = lazy(() => import("@/components/editor/ImageViewer").then((module) => ({
  default: module.ImageViewer,
})));

const AssetTypeIcon = ({ assetType }: { assetType: string | null }) => {
  if (assetType === "folder") return <Folder className="h-4 w-4 text-amber-600" />;
  if (assetType === "image") return <ImageIcon className="h-4 w-4" />;
  if (assetType === "audio") return <FileAudio className="h-4 w-4" />;
  if (assetType === "video") return <FileVideo className="h-4 w-4" />;
  if (assetType === "pdf" || assetType === "text") return <FileText className="h-4 w-4" />;
  return <Paperclip className="h-4 w-4" />;
};

const useObjectUrl = (blob: Blob | null | undefined) => {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!blob) {
      setUrl("");
      return;
    }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
};

const assetTypeFromMime = (mimeType: string | null | undefined, filename?: string | null): ShareManagementAssetType => {
  const mime = mimeType?.toLowerCase() ?? "";
  const name = filename?.toLowerCase() ?? "";
  if (mime.startsWith("image/")) return "image";
  if (mime === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (isEditableTextResource(mimeType, filename)) return "text";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  return "file";
};

export const ShareManagementPreviewDialog = ({
  record,
  direction,
  open,
  initialSearchHit,
  noteProse,
  onOpenChange,
  onDownload,
  onTransfer,
  onFeedback,
}: {
  record: ShareManagementRecord | null;
  direction: "outgoing" | "incoming";
  open: boolean;
  initialSearchHit?: ShareManagementSearchHit | null;
  noteProse: ResolvedNoteProse;
  onOpenChange: (open: boolean) => void;
  onDownload: (record: ShareManagementRecord, resource?: { id: string; filename: string } | null) => Promise<void>;
  onTransfer: (record: ShareManagementRecord, resource?: { id: string; filename: string } | null) => Promise<void>;
  onFeedback: (message: string, tone?: "success" | "error") => void;
}) => {
  const { t } = useTranslation();
  const dialogContentRef = useRef<HTMLDivElement | null>(null);
  const [notebookNoteId, setNotebookNoteId] = useState<string | null>(null);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [folderSearch, setFolderSearch] = useState("");
  const [previewResource, setPreviewResource] = useState<{
    id: string;
    filename: string;
    mimeType: string | null;
    byteSize: number | null;
  } | null>(null);
  const [imagePreviewOpen, setImagePreviewOpen] = useState(false);
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [wideContent, setWideContent] = useState(false);
  const [exporting, setExporting] = useState<"download" | "transfer" | null>(null);

  useEffect(() => {
    setNotebookNoteId(null);
    setImagePreviewOpen(false);
    setPreviewExpanded(false);
    setWideContent(false);
    const hit = initialSearchHit ?? null;
    // Folder hits open the matched folder itself; file hits open their containing folder.
    const hitFolderId = hit?.targetType === "folder" ? hit.id : hit?.folderId ?? null;
    setFolderId(hitFolderId ?? record?.folderId ?? null);
    setFolderSearch("");
    setPreviewResource(hit?.targetType === "resource" && hit.resourceId ? {
      id: hit.resourceId,
      filename: hit.title,
      mimeType: hit.mimeType,
      byteSize: hit.byteSize,
    } : null);
  }, [record?.id, record?.folderId, initialSearchHit?.id, initialSearchHit?.folderId, initialSearchHit?.targetType]);

  // The same content can be shared publicly and internally at once, so every read must name the
  // exact record instead of letting the server pick the newest share for the content id.
  const recordScope = record ? { method: record.method, shareId: record.shareId } : {};

  const previewQuery = useQuery({
    queryKey: ["share-management-preview", direction, record?.kind, record?.contentId, record?.method, record?.shareId],
    queryFn: () => api.getShareManagementPreview(direction, record!.kind, record!.contentId, recordScope),
    enabled: open && Boolean(record),
    retry: false,
    refetchOnMount: "always",
  });
  const preview = previewQuery.data?.preview ?? null;
  const asset = preview?.kind === "asset" ? preview : null;
  const readOnly = direction === "incoming" && (!record?.canDownload || record?.status === "expired");
  const canExport = direction === "incoming" && record?.status === "valid" && record.canDownload;

  const notebookNoteQuery = useQuery({
    queryKey: ["share-management-notebook-note", direction, notebookNoteId],
    queryFn: async () => {
      if (direction === "incoming") return (await api.getSharedWithMeMemo(notebookNoteId!)).memo;
      return (await api.getMemo(notebookNoteId!)).memo;
    },
    enabled: open && Boolean(notebookNoteId),
    retry: false,
  });

  const assetBlobQuery = useQuery({
    queryKey: ["share-management-asset-blob", direction, record?.kind, record?.contentId, record?.method, record?.shareId, previewResource?.id ?? record?.resourceId],
    queryFn: () => api.readShareManagementAsset(direction, record!.kind, record!.contentId, previewResource?.id ?? record!.resourceId!, recordScope),
    enabled: open && record?.kind === "asset" && Boolean(previewResource?.id ?? (record.assetType !== "folder" ? record.resourceId : null)),
    retry: false,
  });
  const activeAssetType = previewResource
    ? assetTypeFromMime(previewResource.mimeType, previewResource.filename)
    : record?.assetType === "folder" || asset?.assetType === "folder"
      ? "folder"
      : record?.kind === "asset"
        ? assetTypeFromMime(asset?.mimeType ?? record.mimeType, asset?.title ?? record.title)
        : record?.assetType ?? null;
  const assetUrl = useObjectUrl(assetBlobQuery.data);
  const assetPreviewError = assetBlobQuery.isError
    ? sharePreviewErrorMessage(assetBlobQuery.error, t)
    : null;
  const [resolvedText, setResolvedText] = useState<string | null>(null);
  useEffect(() => {
    if (!assetBlobQuery.data || activeAssetType !== "text") {
      setResolvedText(null);
      return;
    }
    let active = true;
    setResolvedText(null);
    void assetBlobQuery.data.text().then((value) => {
      if (active) setResolvedText(value);
    });
    return () => { active = false; };
  }, [activeAssetType, assetBlobQuery.data]);

  const folderQuery = useInfiniteQuery({
    queryKey: ["share-management-folder-items", direction, folderId, record?.shareId, folderSearch.trim()],
    queryFn: async ({ pageParam }) => {
      const query = folderSearch.trim() || undefined;
      if (direction === "incoming") {
        return api.listSharedWithMeAssetFolderItems(folderId!, { limit: 40, query, cursor: pageParam });
      }
      return api.listResourceFolderItems(folderId!, { limit: 40, query, cursor: pageParam });
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    enabled: open && record?.kind === "asset" && record.assetType === "folder" && Boolean(folderId),
    retry: false,
  });

  const folderSearchTerm = folderSearch.trim();
  // Searching covers the whole subtree of the previewed folder, so hits replace
  // the plain listing while a term is active.
  const folderHitsQuery = useQuery({
    queryKey: ["share-management-folder-hits", direction, folderId, record?.shareId, folderSearchTerm],
    queryFn: () => direction === "incoming"
      ? api.listSharedWithMeAssetFolderSearchHits(folderId!, { query: folderSearchTerm, limit: 50 })
      : api.listAssetFolderSearchHits(folderId!, { query: folderSearchTerm, limit: 50 }),
    enabled: open && record?.kind === "asset" && record.assetType === "folder" && Boolean(folderId) && folderSearchTerm.length > 0,
    retry: false,
  });
  const folderHits = folderSearchTerm ? folderHitsQuery.data?.hits ?? [] : [];

  const incomingViewKey = direction === "incoming" && record
    ? `${record.kind}:${record.shareId}:${record.contentId}`
    : "";
  const incomingViewReady = Boolean(incomingViewKey)
    && record?.trackViews === true
    && record?.status === "valid"
    && record.canPreview
    && previewQuery.isSuccess
    && (record.kind !== "asset"
      || (record.assetType === "folder" ? folderQuery.isSuccess : assetBlobQuery.isSuccess));
  const reportedViewRef = useRef<string | null>(null);
  useEffect(() => {
    if (!open) {
      reportedViewRef.current = null;
      return;
    }
    if (!incomingViewReady || !incomingViewKey || !record) return;
    if (reportedViewRef.current === incomingViewKey) return;
    reportedViewRef.current = incomingViewKey;
    void api.recordSharedWithMeView({
      kind: record.kind,
      shareId: record.shareId,
    }).catch(() => {
      if (reportedViewRef.current === incomingViewKey) reportedViewRef.current = null;
    });
  }, [incomingViewKey, incomingViewReady, open, record]);

  if (!record) return null;
  const note = preview?.kind === "note" ? preview : null;
  const notebook = preview?.kind === "notebook" ? preview : null;
  const selectedNote = notebookNoteQuery.data ?? null;
  const activeAssetTitle = previewResource?.filename || asset?.title || record.title;
  const activeAssetMimeType = previewResource?.mimeType ?? asset?.mimeType ?? record.mimeType;
  const activeAssetByteSize = previewResource?.byteSize ?? asset?.byteSize ?? record.byteSize;
  const activeTextLanguage = activeAssetType === "text"
    ? resolveCodeLanguage(activeAssetTitle, activeAssetMimeType)
    : null;
  const activeTextByteSize = activeAssetByteSize ?? assetBlobQuery.data?.size ?? null;
  const activeMarkdownPreview = resolvedText !== null
    && activeTextLanguage !== null
    && isMarkdownAssetLanguage(activeTextLanguage)
    && canRenderAssetMarkdown(activeTextLanguage, activeTextByteSize ?? 0);
  const noteSupportsWideContent = (markdown: string | null | undefined) => (
    Boolean(markdown)
    && !parseDiagramDocument(markdown)
    && !parseInfographicDocument(markdown)
  );
  const wideContentAvailable = !previewQuery.isPending
    && !previewQuery.isError
    && Boolean(
      activeMarkdownPreview
      || (note && noteSupportsWideContent(note.contentMarkdown))
      || (selectedNote && noteSupportsWideContent(selectedNote.contentMarkdown)),
    );
  const applyWideContent = wideContent && wideContentAvailable;
  const folderPages = folderQuery.data?.pages ?? [];
  const folderItems = folderPages[0];
  const visibleFolders = (folderItems?.folders ?? []).filter((folder) => folder.name.toLocaleLowerCase().includes(folderSearch.trim().toLocaleLowerCase()));
  const visibleResources = folderPages.flatMap((page) => page.resources);
  const breadcrumb = folderItems?.breadcrumb ?? [];
  // Previews stay inside the shared folder: ancestors above the share root are display-only.
  const shareRootIndex = breadcrumb.findIndex((item) => item.id === record.folderId);
  const navigableBreadcrumb = shareRootIndex >= 0 ? breadcrumb.slice(shareRootIndex) : [];
  const currentFolderIndex = navigableBreadcrumb.findIndex((item) => item.id === folderId);
  const canGoUp = currentFolderIndex > 0;
  // Expiry only binds recipients; sharers always preview their own content in full.
  const previewLocked = readOnly;
  const isFolderBrowser = !previewResource && activeAssetType === "folder";
  const previewSubtitle = previewResource
    ? t("shareManagement.preview.from", { title: record.title })
    : selectedNote
      ? t("shareManagement.preview.from", { title: notebook?.title || record.title })
      : direction === "incoming"
        ? t("shareManagement.preview.ownerLine", {
            name: displayPersonName(record.owner) || "-",
            method: t(record.method === "public" ? SHARE_METHOD_LABEL.public : SHARE_METHOD_LABEL.internal),
          })
        : t("shareManagement.preview.methodKindLine", {
            method: t(record.method === "public" ? SHARE_METHOD_LABEL.public : SHARE_METHOD_LABEL.internal),
            kind: t(SHARE_KIND_LABEL[record.kind]),
          });
  const downloadLabel = isFolderBrowser || record.kind === "notebook"
    ? t("shareManagement.actions.downloadZip")
    : record.kind === "note"
      ? t("shareManagement.actions.downloadMarkdown")
      : t("shareManagement.actions.download");
  const copyMarkdown = !previewResource
    ? selectedNote?.contentMarkdown ?? (record.kind === "note" ? note?.contentMarkdown : null)
    : null;
  const showCopy = direction === "incoming" && Boolean(copyMarkdown);
  const canCopy = showCopy
    && record.status === "valid"
    && record.canCopy
    && !previewLocked;
  const previewStatusText = record.status === "expired"
    ? t("shareManagement.preview.expired")
    : readOnly
      ? t("shareManagement.preview.readOnly")
      : t("shareManagement.preview.previewMode");
  const previewRestriction = readOnly
    ? t("shareManagement.preview.actionsUnavailable")
    : direction === "incoming" && !record.canCopy
      ? t("shareManagement.preview.copyDisabled")
      : null;
  const copyContent = () => {
    if (!canCopy) return;
    void copyTextToClipboard(copyMarkdown ?? "").then((ok) => {
      onFeedback(ok ? t("shareManagement.preview.noteCopied") : t("shareManagement.clipboardBlocked"), ok ? "success" : "error");
    });
  };

  const blockCopy = (event: ClipboardEvent | MouseEvent) => {
    if (!previewLocked || isEditablePreviewControl(event.target)) return;
    blockRestrictedPreviewAction(event);
  };
  const download = async () => {
    setExporting("download");
    try {
      await onDownload(record, previewResource);
    } finally {
      setExporting(null);
    }
  };
  const transfer = async () => {
    setExporting("transfer");
    try {
      await onTransfer(record, previewResource);
    } finally {
      setExporting(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        ref={dialogContentRef}
        className={cn("esm-dialog esm-preview-dialog", previewExpanded && "is-expanded")}
        showCloseButton={false}
        aria-describedby={undefined}
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          dialogContentRef.current?.focus({ preventScroll: true });
        }}
      >
        <DialogHeader className="esm-dialog-header">
          <div className="esm-dialog-heading">
            <DialogTitle className="esm-dialog-title">{record.title}</DialogTitle>
            <DialogDescription className="esm-dialog-subtitle">
              <ShieldCheck className="esm-icon esm-icon-xs esm-preview-status-icon" />
              {previewStatusText}
              <span className="esm-preview-separator" aria-hidden="true"> · </span>
              {previewSubtitle}
              {previewRestriction ? (
                <>
                  <span className="esm-preview-separator" aria-hidden="true"> · </span>
                  <span className="esm-preview-restriction">{previewRestriction}</span>
                </>
              ) : null}
            </DialogDescription>
          </div>
          <div className="esm-preview-header-actions">
            {showCopy ? (
              <ButtonTooltip title={t("shareManagement.preview.copyContent")}>
                <button
                  type="button"
                  className="esm-button icon-only subtle"
                  aria-label={t("shareManagement.preview.copyContent")}
                  disabled={!canCopy}
                  onClick={() => copyContent()}
                >
                  <Copy className="esm-icon" aria-hidden="true" />
                </button>
              </ButtonTooltip>
            ) : null}
            {wideContentAvailable ? (
              <WideContentToggle
                wideContent={applyWideContent}
                onToggle={() => setWideContent((current) => !current)}
                className="esm-wide-toggle"
              />
            ) : null}
            <ButtonTooltip title={previewExpanded ? t("shareManagement.preview.restoreWindow") : t("shareManagement.preview.expandWindow")}>
              <button
                type="button"
                className="esm-button icon-only subtle"
                aria-label={previewExpanded ? t("shareManagement.preview.restoreWindow") : t("shareManagement.preview.expandWindow")}
                aria-pressed={previewExpanded}
                onClick={() => setPreviewExpanded((expanded) => !expanded)}
              >
                {previewExpanded ? <Minimize2 className="esm-icon" /> : <Maximize2 className="esm-icon" />}
              </button>
            </ButtonTooltip>
            <ButtonTooltip title={t("shareManagement.preview.close")}>
              <DialogClose className="esm-button icon-only subtle" aria-label={t("shareManagement.preview.close")}>
                <X className="esm-icon" />
              </DialogClose>
            </ButtonTooltip>
          </div>
        </DialogHeader>
        <div
          className={cn("esm-preview-body", previewLocked && "readonly")}
          onCopyCapture={blockCopy}
          onCutCapture={blockCopy}
          onContextMenuCapture={blockCopy}
          onDragStartCapture={blockCopy}
          onKeyDownCapture={(event) => {
            if (!previewLocked || isEditablePreviewControl(event.target) || !isRestrictedPreviewShortcut(event)) return;
            blockRestrictedPreviewAction(event);
          }}
        >
            {previewQuery.isPending ? (
              <div className="esm-preview-state"><LoaderCircle className="esm-icon esm-spin" />{t("shareManagement.preview.loading")}</div>
            ) : previewQuery.isError ? (
              <div className="esm-preview-state error">
                {sharePreviewErrorMessage(previewQuery.error, t)}
              </div>
            ) : assetPreviewError ? (
              <div className="esm-preview-state error">{assetPreviewError}</div>
            ) : note ? (
              <div className={cn("esm-preview-document", applyWideContent && "is-wide")}>
                <AssetMarkdownPreview
                  key={note.id}
                  markdown={note.contentMarkdown}
                  contentJson={note.contentJson}
                  noteProse={noteProse}
                  attachmentDownloads={!previewLocked}
                  allowCopy={!previewLocked}
                  allowImagePreview
                  linkPolicy="share"
                  wideContent={applyWideContent}
                  diagramControls
                  tableScrollHint
                  onRenderError={() => onFeedback(t("shareManagement.preview.renderFailed"), "error")}
                />
              </div>
            ) : notebook ? (
              selectedNote ? (
                <div className={cn("esm-preview-document", applyWideContent && "is-wide")}>
                  <AssetMarkdownPreview
                    key={selectedNote.id}
                    markdown={selectedNote.contentMarkdown}
                    contentJson={selectedNote.contentJson}
                    noteProse={noteProse}
                    attachmentDownloads={!previewLocked}
                    allowCopy={!previewLocked}
                    allowImagePreview
                    linkPolicy="share"
                    wideContent={applyWideContent}
                    diagramControls
                    tableScrollHint
                    onRenderError={() => onFeedback(t("shareManagement.preview.renderFailed"), "error")}
                  />
                </div>
              ) : (
                <div className="esm-preview-notebook">
                  <div className="esm-preview-notebook-header"><NotebookText className="esm-icon esm-icon-xs" />{t("shareManagement.preview.noteCountLine", { count: notebook.notes.length, title: notebook.title })}</div>
                  <div>
                    {notebook.notes.map((item) => (
                      <button key={item.id} type="button" className="esm-preview-notebook-row" onClick={() => setNotebookNoteId(item.id)}>
                        <FileText className="esm-icon esm-icon-xs" />
                        <span>
                          {item.title || t("shareManagement.preview.untitledNote")}
                          {item.notebookName ? ` · ${item.notebookName}` : ""}
                          {" "}· {t("shareManagement.preview.lastUpdated", { date: formatShareDate(item.updatedAt, t) })}
                        </span>
                        <ChevronRight className="esm-icon esm-icon-xs" />
                      </button>
                    ))}
                  </div>
                </div>
              )
            ) : activeAssetType === "folder" ? (
              <div className="esm-preview-folder">
                <div className="esm-preview-folder-toolbar">
                  <div className="esm-preview-folder-nav">
                    <button type="button" className="esm-preview-folder-back" disabled={!canGoUp} onClick={() => {
                      if (!canGoUp) return;
                      setFolderSearch("");
                      setFolderId(navigableBreadcrumb[currentFolderIndex - 1].id);
                    }}><ArrowLeft className="esm-icon esm-icon-xs" />{t("shareManagement.preview.back")}</button>
                    <div className="esm-preview-breadcrumb">
                      <Folder className="esm-icon esm-icon-xs esm-preview-folder-icon" />
                      {breadcrumb.map((item, index) => (
                        <span key={item.id} className="inline-flex min-w-0 items-center gap-1">
                          {index > 0 ? <span className="text-slate-300">/</span> : null}
                          {index >= shareRootIndex && shareRootIndex >= 0 ? (
                            <button type="button" aria-current={item.id === folderId ? "page" : undefined} onClick={() => {
                              setFolderSearch("");
                              setFolderId(item.id);
                            }}>{item.name}</button>
                          ) : (
                            <span className="esm-preview-breadcrumb-ancestor">{item.name}</span>
                          )}
                        </span>
                      ))}
                    </div>
                  </div>
                  <label className="esm-preview-folder-search">
                    <Search className="esm-icon esm-icon-xs" />
                    <input value={folderSearch} placeholder={t("shareManagement.preview.searchInFolder")} onChange={(event) => setFolderSearch(event.target.value)} />
                  </label>
                </div>
                <div className="esm-preview-folder-list">
                  {folderSearchTerm ? (
                    folderHitsQuery.isPending ? (
                      <div className="flex h-40 items-center justify-center"><LoaderCircle className="h-5 w-5 animate-spin text-slate-400" /></div>
                    ) : folderHitsQuery.isError ? (
                      <div className="esm-preview-folder-empty">{sharePreviewErrorMessage(folderHitsQuery.error, t)}</div>
                    ) : folderHits.length === 0 ? (
                      <div className="esm-preview-folder-empty">{t("shareManagement.preview.folderSearchEmpty")}</div>
                    ) : (
                      <>
                        {folderHits.map((hit) => (
                          <button
                            key={`${hit.targetType}:${hit.id}`}
                            type="button"
                            className="esm-preview-folder-row"
                            aria-label={t(hit.targetType === "folder"
                              ? "shareManagement.section.openFolderHitAria"
                              : "shareManagement.section.previewFolderHitAria", { path: hit.relativePath })}
                            onClick={() => {
                              setFolderSearch("");
                              if (hit.targetType === "folder") {
                                setFolderId(hit.id);
                                return;
                              }
                              if (!hit.resourceId) return;
                              if (hit.folderId) setFolderId(hit.folderId);
                              setPreviewResource({
                                id: hit.resourceId,
                                filename: hit.title,
                                mimeType: hit.mimeType,
                                byteSize: hit.byteSize,
                              });
                            }}
                          >
                            {hit.targetType === "folder"
                              ? <Folder className="esm-icon esm-icon-xs esm-preview-folder-icon" />
                              : <AssetTypeIcon assetType={hit.assetType} />}
                            <span className="esm-preview-folder-name">{hit.title}</span>
                            {hit.folderPath ? <span className="esm-preview-folder-meta">{hit.folderPath}</span> : null}
                            {hit.targetType === "folder"
                              ? <ChevronRight className="esm-icon esm-icon-xs" />
                              : <Eye className="esm-icon esm-icon-xs" />}
                          </button>
                        ))}
                      </>
                    )
                  ) : folderQuery.isPending ? (
                    <div className="flex h-40 items-center justify-center"><LoaderCircle className="h-5 w-5 animate-spin text-slate-400" /></div>
                  ) : (
                    <>
                      {visibleFolders.map((folder) => (
                        <button key={folder.id} type="button" className="esm-preview-folder-row" onClick={() => {
                          setFolderSearch("");
                          setFolderId(folder.id);
                        }}>
                          <Folder className="esm-icon esm-icon-xs esm-preview-folder-icon" />
                          <span className="esm-preview-folder-name">{folder.name}</span>
                          <ChevronRight className="esm-icon esm-icon-xs" />
                        </button>
                      ))}
                      {visibleResources.map((resource) => (
                        <button key={resource.id} type="button" className="esm-preview-folder-row" onClick={() => {
                          setFolderSearch("");
                          setPreviewResource({
                            id: resource.id,
                            filename: resource.filename || resource.id,
                            mimeType: resource.mimeType,
                            byteSize: resource.byteSize,
                          });
                        }}>
                          <AssetTypeIcon assetType={assetTypeFromMime(resource.mimeType, resource.filename)} />
                          <span className="esm-preview-folder-name">{resource.filename}</span>
                          <span className="esm-preview-folder-meta">{formatBytes(resource.byteSize)}</span>
                          <Eye className="esm-icon esm-icon-xs" />
                        </button>
                      ))}
                      {visibleFolders.length === 0 && visibleResources.length === 0 ? <div className="esm-preview-folder-empty">{t("shareManagement.preview.folderEmpty")}</div> : null}
                    </>
                  )}
                </div>
                {!folderSearchTerm && (visibleFolders.length > 0 || visibleResources.length > 0) ? (
                  <div className="esm-preview-folder-pagination">
                    <span>{t("shareManagement.preview.showingFiles", { count: visibleResources.length })}</span>
                    {folderQuery.hasNextPage ? (
                      <button
                        type="button"
                        className="esm-button"
                        disabled={folderQuery.isFetchingNextPage}
                        onClick={() => void folderQuery.fetchNextPage()}
                      >
                        {folderQuery.isFetchingNextPage ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : null}
                        {t("sharing.loadMore")}
                      </button>
                    ) : <span>{t("shareManagement.preview.allLoaded")}</span>}
                  </div>
                ) : null}
              </div>
            ) : activeAssetType === "image" ? (
              <div className="esm-preview-image">
                {assetUrl ? (
                  <button
                    type="button"
                    className="esm-preview-image-trigger"
                    aria-label={t("shareManagement.preview.zoomInAria", { title: activeAssetTitle })}
                    onClick={() => setImagePreviewOpen(true)}
                  >
                    <img src={assetUrl} alt={activeAssetTitle} draggable={false} />
                  </button>
                ) : <LoaderCircle className="h-6 w-6 animate-spin text-slate-400" />}
              </div>
            ) : activeAssetType === "pdf" ? (
              <div className="esm-preview-pdf">
                {assetUrl ? <PdfViewer url={assetUrl} label={activeAssetTitle} filename={activeAssetTitle} byteSize={activeAssetByteSize ?? 0} contained allowDownload={!previewLocked} /> : <div className="flex h-full items-center justify-center"><LoaderCircle className="h-5 w-5 animate-spin text-slate-400" /></div>}
              </div>
            ) : activeAssetType === "text" ? (
              <div className={cn("esm-preview-text", applyWideContent && "is-wide")}>
                {resolvedText === null ? (
                  <div className="flex h-full items-center justify-center"><LoaderCircle className="h-5 w-5 animate-spin text-slate-400" /></div>
                ) : (
                  <AssetTextPreview
                    text={resolvedText}
                    filename={activeAssetTitle}
                    language={activeTextLanguage}
                    byteSize={activeTextByteSize}
                    noteProse={noteProse}
                    attachmentDownloads={!previewLocked}
                    allowCopy={!previewLocked}
                    allowImagePreview
                    wideContent={applyWideContent}
                    diagramControls
                    tableScrollHint
                  />
                )}
              </div>
            ) : activeAssetType === "audio" ? (
              <div className="esm-preview-media">
                <FileAudio className="esm-icon" />
                <strong>{activeAssetTitle}</strong>
                {assetUrl ? (
                  <AudioAttachmentPlayer
                    src={assetUrl}
                    label={t("shareManagement.preview.audioPlayerLabel", { title: activeAssetTitle })}
                    unavailableMessage={t("shareManagement.preview.audioUnavailable")}
                  />
                ) : <LoaderCircle className="h-6 w-6 animate-spin text-slate-400" />}
              </div>
            ) : activeAssetType === "video" ? (
              <div className="esm-preview-video">
                {assetUrl ? (
                  <VideoAttachmentPlayer
                    src={assetUrl}
                    label={t("shareManagement.preview.videoPlayerLabel", { title: activeAssetTitle })}
                    unavailableMessage={t("shareManagement.preview.videoUnavailable")}
                  />
                ) : <LoaderCircle className="h-6 w-6 animate-spin text-slate-300" />}
              </div>
            ) : (
              <div className="esm-preview-file">
                <span className="esm-preview-file-icon"><Paperclip className="esm-icon" /></span>
                <strong>{activeAssetTitle}</strong>
                <span>{activeAssetMimeType || t(ASSET_TYPE_LABEL.file)} · {formatBytes(activeAssetByteSize)}</span>
                <span>{previewLocked ? t("shareManagement.preview.unsupportedPreview") : t("shareManagement.preview.unsupportedPreviewDownload")}</span>
              </div>
            )}
          </div>
        {previewResource || selectedNote || direction === "incoming" ? (
          <footer className="esm-dialog-footer esm-preview-footer">
            {previewResource || selectedNote ? (
              <div className="esm-preview-secondary-actions">
                {previewResource ? (
                  <button type="button" className="esm-button" onClick={() => {
                    setPreviewResource(null);
                    setFolderSearch("");
                  }}><ArrowLeft className="esm-icon esm-icon-xs" />{t("shareManagement.preview.backToFolder")}</button>
                ) : (
                  <button type="button" className="esm-button" onClick={() => setNotebookNoteId(null)}><ArrowLeft className="esm-icon esm-icon-xs" />{t("shareManagement.preview.backToFolder")}</button>
                )}
              </div>
            ) : null}
            {direction === "incoming" ? (
              <div className="esm-preview-primary-actions">
                <button type="button" className="esm-button" disabled={!canExport || exporting !== null} onClick={() => void download()}>
                  {exporting === "download" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Download className="esm-icon esm-icon-xs" />}{downloadLabel}
                </button>
                <button type="button" className="esm-button primary" disabled={!canExport || exporting !== null} onClick={() => void transfer()}>
                  {exporting === "transfer" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Paperclip className="esm-icon esm-icon-xs" />}{t("shareManagement.actions.transfer")}
                </button>
              </div>
            ) : null}
          </footer>
        ) : null}
        {imagePreviewOpen && assetUrl && activeAssetType === "image" ? (
          <Suspense fallback={null}>
            <ImageViewer
              alt={activeAssetTitle}
              closeLabel={t("shareManagement.preview.closeImage")}
              locked={previewLocked}
              open
              src={assetUrl}
              viewerLabel={t("shareManagement.preview.imageViewer")}
              zoomInLabel={t("shareManagement.preview.zoomIn")}
              zoomOutLabel={t("shareManagement.preview.zoomOut")}
              onClose={() => setImagePreviewOpen(false)}
            />
          </Suspense>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};
