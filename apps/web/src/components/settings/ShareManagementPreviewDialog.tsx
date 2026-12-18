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
import { api, ApiRequestError } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import {
  blockRestrictedPreviewAction,
  isEditablePreviewControl,
  isRestrictedPreviewShortcut,
} from "@/lib/preview-action-guard";
import { cn } from "@/lib/utils";
import {
  SHARE_KIND_LABEL,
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
    setFolderId(initialSearchHit?.folderId ?? record?.folderId ?? null);
    setFolderSearch("");
    setPreviewResource(initialSearchHit ? {
      id: initialSearchHit.resourceId,
      filename: initialSearchHit.title,
      mimeType: initialSearchHit.mimeType,
      byteSize: initialSearchHit.byteSize,
    } : null);
  }, [record?.id, record?.folderId, initialSearchHit?.id, initialSearchHit?.folderId]);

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
    ? sharePreviewErrorMessage(assetBlobQuery.error)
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
  // Expiry only binds recipients; sharers always preview their own content in full.
  const previewLocked = readOnly;
  const isFolderBrowser = !previewResource && activeAssetType === "folder";
  const previewSubtitle = previewResource
    ? `来自：${record.title}`
    : selectedNote
      ? `来自：${notebook?.title || record.title}`
      : direction === "incoming"
        ? `分享人：${displayPersonName(record.owner) || "-"} · ${record.method === "public" ? "公开链接" : "站内共享"}`
        : `${record.method === "public" ? "公开链接" : "站内共享"} · ${SHARE_KIND_LABEL[record.kind]}`;
  const downloadLabel = isFolderBrowser || record.kind === "notebook"
    ? "下载 ZIP"
    : record.kind === "note"
      ? "下载 Markdown"
      : "下载";
  const copyMarkdown = !previewResource
    ? selectedNote?.contentMarkdown ?? (record.kind === "note" ? note?.contentMarkdown : null)
    : null;
  const showCopy = direction === "incoming" && Boolean(copyMarkdown);
  const canCopy = showCopy
    && record.status === "valid"
    && record.canCopy
    && !previewLocked;
  const previewStatusText = record.status === "expired"
    ? "分享已过期"
    : readOnly
      ? "仅查看"
      : "预览模式";
  const previewRestriction = readOnly
    ? "复制、下载与转存不可用"
    : direction === "incoming" && !record.canCopy
      ? "已禁用复制"
      : null;
  const copyContent = () => {
    if (!canCopy) return;
    void copyTextToClipboard(copyMarkdown ?? "").then((ok) => {
      onFeedback(ok ? "笔记内容已复制" : "浏览器未允许剪贴板访问", ok ? "success" : "error");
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
              <ButtonTooltip title="复制内容">
                <button
                  type="button"
                  className="esm-button icon-only subtle"
                  aria-label="复制内容"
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
            <ButtonTooltip title={previewExpanded ? "恢复预览窗口" : "放大预览窗口"}>
              <button
                type="button"
                className="esm-button icon-only subtle"
                aria-label={previewExpanded ? "恢复预览窗口" : "放大预览窗口"}
                aria-pressed={previewExpanded}
                onClick={() => setPreviewExpanded((expanded) => !expanded)}
              >
                {previewExpanded ? <Minimize2 className="esm-icon" /> : <Maximize2 className="esm-icon" />}
              </button>
            </ButtonTooltip>
            <ButtonTooltip title="关闭预览">
              <DialogClose className="esm-button icon-only subtle" aria-label="关闭预览">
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
              <div className="esm-preview-state"><LoaderCircle className="esm-icon esm-spin" />正在加载预览</div>
            ) : previewQuery.isError ? (
              <div className="esm-preview-state error">
                {previewQuery.error instanceof ApiRequestError && previewQuery.error.status === 410
                  ? "该分享已过期，无法预览。"
                  : "无法加载预览，请检查分享状态后重试。"}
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
                  onRenderError={() => onFeedback("预览渲染失败", "error")}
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
                    onRenderError={() => onFeedback("预览渲染失败", "error")}
                  />
                </div>
              ) : (
                <div className="esm-preview-notebook">
                  <div className="esm-preview-notebook-header"><NotebookText className="esm-icon esm-icon-xs" />{notebook.notes.length} 篇笔记 · {notebook.title}</div>
                  <div>
                    {notebook.notes.map((item) => (
                      <button key={item.id} type="button" className="esm-preview-notebook-row" onClick={() => setNotebookNoteId(item.id)}>
                        <FileText className="esm-icon esm-icon-xs" />
                        <span>
                          {item.title || "无标题笔记"}
                          {item.notebookName ? ` · ${item.notebookName}` : ""}
                          {" "}· 最近更新：{formatShareDate(item.updatedAt)}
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
                    <button type="button" className="esm-preview-folder-back" disabled={!breadcrumb.length} onClick={() => {
                      const index = breadcrumb.findIndex((item) => item.id === folderId);
                      if (index > 0) {
                        setFolderSearch("");
                        setFolderId(breadcrumb[index - 1]?.id ?? record.folderId);
                      }
                    }}><ArrowLeft className="esm-icon esm-icon-xs" />返回</button>
                    <div className="esm-preview-breadcrumb">
                      <Folder className="esm-icon esm-icon-xs esm-preview-folder-icon" />
                      {breadcrumb.map((item, index) => (
                        <span key={item.id} className="inline-flex min-w-0 items-center gap-1">
                          {index > 0 ? <span className="text-slate-300">/</span> : null}
                          <button type="button" aria-current={item.id === folderId ? "page" : undefined} onClick={() => {
                            setFolderSearch("");
                            setFolderId(item.id);
                          }}>{item.name}</button>
                        </span>
                      ))}
                    </div>
                  </div>
                  <label className="esm-preview-folder-search">
                    <Search className="esm-icon esm-icon-xs" />
                    <input value={folderSearch} placeholder="在当前文件夹内搜索" onChange={(event) => setFolderSearch(event.target.value)} />
                  </label>
                </div>
                <div className="esm-preview-folder-list">
                  {folderQuery.isPending ? (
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
                      {visibleFolders.length === 0 && visibleResources.length === 0 ? <div className="esm-preview-folder-empty">当前文件夹为空</div> : null}
                    </>
                  )}
                </div>
                {visibleFolders.length > 0 || visibleResources.length > 0 ? (
                  <div className="esm-preview-folder-pagination">
                    <span>已显示 {visibleResources.length} 个文件</span>
                    {folderQuery.hasNextPage ? (
                      <button
                        type="button"
                        className="esm-button"
                        disabled={folderQuery.isFetchingNextPage}
                        onClick={() => void folderQuery.fetchNextPage()}
                      >
                        {folderQuery.isFetchingNextPage ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : null}
                        加载更多
                      </button>
                    ) : <span>已全部加载</span>}
                  </div>
                ) : null}
              </div>
            ) : activeAssetType === "image" ? (
              <div className="esm-preview-image">
                {assetUrl ? (
                  <button
                    type="button"
                    className="esm-preview-image-trigger"
                    aria-label={`放大预览 ${activeAssetTitle}`}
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
                    label={`${activeAssetTitle} 音频播放器`}
                    unavailableMessage="音频无法播放"
                  />
                ) : <LoaderCircle className="h-6 w-6 animate-spin text-slate-400" />}
              </div>
            ) : activeAssetType === "video" ? (
              <div className="esm-preview-video">
                {assetUrl ? (
                  <VideoAttachmentPlayer
                    src={assetUrl}
                    label={`${activeAssetTitle} 视频播放器`}
                    unavailableMessage="视频无法播放"
                  />
                ) : <LoaderCircle className="h-6 w-6 animate-spin text-slate-300" />}
              </div>
            ) : (
              <div className="esm-preview-file">
                <span className="esm-preview-file-icon"><Paperclip className="esm-icon" /></span>
                <strong>{activeAssetTitle}</strong>
                <span>{activeAssetMimeType || "文件"} · {formatBytes(activeAssetByteSize)}</span>
                <span>{previewLocked ? "此文件暂不支持在线预览。" : "此文件暂不支持在线预览，可下载后查看。"}</span>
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
                  }}><ArrowLeft className="esm-icon esm-icon-xs" />返回目录</button>
                ) : (
                  <button type="button" className="esm-button" onClick={() => setNotebookNoteId(null)}><ArrowLeft className="esm-icon esm-icon-xs" />返回目录</button>
                )}
              </div>
            ) : null}
            {direction === "incoming" ? (
              <div className="esm-preview-primary-actions">
                <button type="button" className="esm-button" disabled={!canExport || exporting !== null} onClick={() => void download()}>
                  {exporting === "download" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Download className="esm-icon esm-icon-xs" />}{downloadLabel}
                </button>
                <button type="button" className="esm-button primary" disabled={!canExport || exporting !== null} onClick={() => void transfer()}>
                  {exporting === "transfer" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Paperclip className="esm-icon esm-icon-xs" />}转存
                </button>
              </div>
            ) : null}
          </footer>
        ) : null}
        {imagePreviewOpen && assetUrl && activeAssetType === "image" ? (
          <Suspense fallback={null}>
            <ImageViewer
              alt={activeAssetTitle}
              closeLabel="关闭图片预览"
              locked={previewLocked}
              open
              src={assetUrl}
              viewerLabel="图片预览"
              zoomInLabel="放大图片"
              zoomOutLabel="缩小图片"
              onClose={() => setImagePreviewOpen(false)}
            />
          </Suspense>
        ) : null}
      </DialogContent>
    </Dialog>
  );
};
