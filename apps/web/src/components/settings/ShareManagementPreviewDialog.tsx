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
  NotebookText,
  Paperclip,
  Search,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useMemo, useState, type ClipboardEvent, type MouseEvent } from "react";
import type {
  ResolvedNoteProse,
  ShareManagementAssetType,
  ShareManagementRecord,
  ShareManagementSearchHit,
} from "@edgeever/shared";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AssetMarkdownPreview } from "@/components/AssetMarkdownPreview";
import { PdfViewer } from "@/components/pdf/PdfViewer";
import { api } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import {
  SHARE_KIND_LABEL,
  SHARE_PERMISSION_LABEL,
  displayPersonName,
  formatBytes,
  formatShareDate,
} from "./share-management-utils";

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
  if (mime.startsWith("text/") || /\.(?:md|txt|csv|json|xml|html?)$/.test(name)) return "text";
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
  onDownload: (record: ShareManagementRecord) => Promise<void>;
  onTransfer: (record: ShareManagementRecord) => Promise<void>;
  onFeedback: (message: string, tone?: "success" | "error") => void;
}) => {
  const [notebookNoteId, setNotebookNoteId] = useState<string | null>(null);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [folderSearch, setFolderSearch] = useState("");
  const [previewResource, setPreviewResource] = useState<{
    id: string;
    filename: string;
    mimeType: string | null;
    byteSize: number | null;
  } | null>(null);
  const [exporting, setExporting] = useState<"download" | "transfer" | null>(null);

  useEffect(() => {
    setNotebookNoteId(null);
    setFolderId(record?.folderId ?? null);
    setFolderSearch("");
    setPreviewResource(initialSearchHit ? {
      id: initialSearchHit.resourceId,
      filename: initialSearchHit.title,
      mimeType: initialSearchHit.mimeType,
      byteSize: initialSearchHit.byteSize,
    } : null);
  }, [record?.id, record?.folderId, initialSearchHit?.id]);

  const previewQuery = useQuery({
    queryKey: ["share-management-preview", direction, record?.kind, record?.contentId],
    queryFn: () => api.getShareManagementPreview(direction, record!.kind, record!.contentId),
    enabled: open && Boolean(record),
    retry: false,
    refetchOnMount: "always",
  });
  const preview = previewQuery.data?.preview ?? null;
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
    queryKey: ["share-management-asset-blob", direction, record?.kind, record?.contentId, previewResource?.id ?? record?.resourceId],
    queryFn: () => api.readShareManagementAsset(direction, record!.kind, record!.contentId, previewResource?.id ?? record!.resourceId!),
    enabled: open && record?.kind === "asset" && Boolean(previewResource?.id ?? (record.assetType !== "folder" ? record.resourceId : null)),
    retry: false,
  });
  const activeAssetType = previewResource
    ? assetTypeFromMime(previewResource.mimeType, previewResource.filename)
    : record?.assetType ?? null;
  const assetUrl = useObjectUrl(assetBlobQuery.data);
  const textContent = useMemo(() => {
    if (!assetBlobQuery.data || activeAssetType !== "text") return "";
    return assetBlobQuery.data.text();
  }, [activeAssetType, assetBlobQuery.data]);
  const [resolvedText, setResolvedText] = useState("");
  useEffect(() => {
    let active = true;
    void Promise.resolve(textContent).then((value) => {
      if (active) setResolvedText(value);
    });
    return () => { active = false; };
  }, [textContent]);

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

  if (!record) return null;
  const asset = preview?.kind === "asset" ? preview : null;
  const note = preview?.kind === "note" ? preview : null;
  const notebook = preview?.kind === "notebook" ? preview : null;
  const selectedNote = notebookNoteQuery.data ?? null;
  const activeAssetTitle = previewResource?.filename || asset?.title || record.title;
  const activeAssetMimeType = previewResource?.mimeType ?? asset?.mimeType ?? record.mimeType;
  const activeAssetByteSize = previewResource?.byteSize ?? asset?.byteSize ?? record.byteSize;
  const folderPages = folderQuery.data?.pages ?? [];
  const folderItems = folderPages[0];
  const visibleFolders = (folderItems?.folders ?? []).filter((folder) => folder.name.toLocaleLowerCase().includes(folderSearch.trim().toLocaleLowerCase()));
  const visibleResources = folderPages.flatMap((page) => page.resources);
  const breadcrumb = folderItems?.breadcrumb ?? [];

  const blockCopy = (event: ClipboardEvent | MouseEvent) => {
    if (readOnly) event.preventDefault();
  };
  const download = async () => {
    setExporting("download");
    try {
      await onDownload(record);
    } finally {
      setExporting(null);
    }
  };
  const transfer = async () => {
    setExporting("transfer");
    try {
      await onTransfer(record);
    } finally {
      setExporting(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="esm-dialog flex max-h-[92dvh] w-[calc(100%-2rem)] max-w-[980px] flex-col overflow-hidden p-0" aria-describedby={undefined}>
        <DialogHeader className="shrink-0 border-b border-slate-100 px-5 py-4 text-left">
          <DialogTitle className="truncate text-base font-semibold text-slate-900">{record.title}</DialogTitle>
          <DialogDescription className="truncate text-xs leading-5 text-slate-500">
            {direction === "incoming" ? `分享人 ${displayPersonName(record.owner)} · ` : ""}
            {SHARE_KIND_LABEL[record.kind]} · {SHARE_PERMISSION_LABEL[record.permission]} · 有效期 {formatShareDate(record.expiresAt)}
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-4 py-2 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5" />
              {readOnly ? "仅查看，已禁用复制与导出" : record.status === "expired" ? "分享已过期" : "只读预览"}
            </span>
            <span className="inline-flex items-center gap-1.5"><Eye className="h-3.5 w-3.5" />预览模式不会修改源内容</span>
          </div>
          <div
            className={cn("min-h-0 flex-1 overflow-auto bg-white", readOnly && "select-none")}
            onCopy={blockCopy}
            onCut={blockCopy}
            onContextMenu={blockCopy}
            onDragStart={blockCopy}
            onKeyDown={(event) => {
              if (readOnly && (event.ctrlKey || event.metaKey) && ["c", "x", "a", "p", "s"].includes(event.key.toLowerCase())) {
                event.preventDefault();
              }
            }}
          >
            {previewResource ? (
              <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-slate-100 bg-white/95 px-4 py-2 backdrop-blur">
                <button type="button" className="esm-button" onClick={() => {
                  setPreviewResource(null);
                  setFolderSearch("");
                }}><ArrowLeft className="esm-icon esm-icon-xs" />返回文件夹</button>
                <span className="min-w-0 truncate text-xs text-slate-500">{previewResource.filename || previewResource.id}</span>
              </div>
            ) : null}
            {previewQuery.isPending ? (
              <div className="flex h-full min-h-72 items-center justify-center gap-2 text-sm text-slate-500"><LoaderCircle className="h-5 w-5 animate-spin" />正在加载预览</div>
            ) : previewQuery.isError ? (
              <div className="flex h-full min-h-72 items-center justify-center px-6 text-center text-sm text-rose-600">无法加载预览，请检查分享状态后重试。</div>
            ) : note ? (
              <AssetMarkdownPreview key={note.id} markdown={note.contentMarkdown} noteProse={noteProse} onRenderError={() => onFeedback("预览渲染失败", "error")} />
            ) : notebook ? (
              selectedNote ? (
                <div className="flex h-full min-h-0 flex-col">
                  <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 px-4 py-2">
                    <button type="button" className="esm-button" onClick={() => setNotebookNoteId(null)}><ArrowLeft className="esm-icon esm-icon-xs" />返回目录</button>
                    <span className="truncate text-xs text-slate-500">{notebook.title} / {selectedNote.title || "无标题笔记"}</span>
                  </div>
                  <div className="min-h-0 flex-1 overflow-auto">
                    <AssetMarkdownPreview markdown={selectedNote.contentMarkdown} noteProse={noteProse} onRenderError={() => onFeedback("预览渲染失败", "error")} />
                  </div>
                </div>
              ) : (
                <div className="mx-auto w-full max-w-3xl p-4 sm:p-6">
                  <div className="mb-3 flex items-center gap-2 text-xs text-slate-500"><NotebookText className="h-4 w-4" />{notebook.notes.length} 篇笔记</div>
                  <div className="overflow-hidden rounded-lg border border-slate-200">
                    {notebook.notes.map((item) => (
                      <button key={item.id} type="button" className="flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3 text-left last:border-b-0 hover:bg-slate-50" onClick={() => setNotebookNoteId(item.id)}>
                        <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                        <span className="min-w-0 flex-1"><strong className="block truncate text-xs font-medium text-slate-800">{item.title}</strong><span className="block truncate text-[10px] text-slate-500">{item.notebookName} · 最近更新：{formatShareDate(item.updatedAt)}</span></span>
                        <ChevronRight className="h-4 w-4 text-slate-400" />
                      </button>
                    ))}
                  </div>
                </div>
              )
            ) : activeAssetType === "folder" ? (
              <div className="flex min-h-full flex-col">
                <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
                  <button type="button" className="esm-button" disabled={!breadcrumb.length} onClick={() => {
                    const index = breadcrumb.findIndex((item) => item.id === folderId);
                    if (index > 0) {
                      setFolderSearch("");
                      setFolderId(breadcrumb[index - 1]?.id ?? record.folderId);
                    }
                  }}><ArrowLeft className="esm-icon esm-icon-xs" />返回</button>
                  <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden text-xs text-slate-600">
                    <Folder className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                    {breadcrumb.map((item, index) => (
                      <span key={item.id} className="inline-flex min-w-0 items-center gap-1">
                        {index > 0 ? <span className="text-slate-300">/</span> : null}
                        <button type="button" className={cn("truncate hover:text-slate-900", item.id === folderId && "font-medium text-slate-900")} onClick={() => {
                          setFolderSearch("");
                          setFolderId(item.id);
                        }}>{item.name}</button>
                      </span>
                    ))}
                  </div>
                  <label className="esm-search-field w-56">
                    <Search className="esm-icon esm-icon-xs" />
                    <input value={folderSearch} placeholder="在当前文件夹内搜索" onChange={(event) => setFolderSearch(event.target.value)} />
                  </label>
                </div>
                <div className="flex-1 p-4">
                  {folderQuery.isPending ? (
                    <div className="flex h-40 items-center justify-center"><LoaderCircle className="h-5 w-5 animate-spin text-slate-400" /></div>
                  ) : (
                    <div className="overflow-hidden rounded-lg border border-slate-200">
                      {visibleFolders.map((folder) => (
                        <button key={folder.id} type="button" className="flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3 text-left hover:bg-slate-50" onClick={() => {
                          setFolderSearch("");
                          setFolderId(folder.id);
                        }}>
                          <Folder className="h-4 w-4 text-amber-600" />
                          <span className="min-w-0 flex-1 truncate text-xs text-slate-800">{folder.name}</span>
                          <ChevronRight className="h-4 w-4 text-slate-400" />
                        </button>
                      ))}
                      {visibleResources.map((resource) => (
                        <button key={resource.id} type="button" className="flex w-full items-center gap-3 border-b border-slate-100 px-4 py-3 text-left last:border-b-0 hover:bg-slate-50" onClick={() => {
                          setFolderSearch("");
                          setPreviewResource({
                            id: resource.id,
                            filename: resource.filename || resource.id,
                            mimeType: resource.mimeType,
                            byteSize: resource.byteSize,
                          });
                        }}>
                          <AssetTypeIcon assetType={resource.mimeType?.startsWith("image/") ? "image" : resource.mimeType === "application/pdf" ? "pdf" : "file"} />
                          <span className="min-w-0 flex-1"><strong className="block truncate text-xs font-medium text-slate-800">{resource.filename}</strong><span className="block text-[10px] text-slate-500">{formatBytes(resource.byteSize)}</span></span>
                          <Eye className="h-4 w-4 text-slate-400" />
                        </button>
                      ))}
                      {visibleFolders.length === 0 && visibleResources.length === 0 ? <div className="px-4 py-12 text-center text-xs text-slate-500">当前文件夹为空</div> : null}
                    </div>
                  )}
                  {visibleFolders.length > 0 || visibleResources.length > 0 ? (
                    <div className="esm-folder-preview-pagination">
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
              </div>
            ) : activeAssetType === "image" ? (
              <div className="flex min-h-full items-center justify-center bg-slate-950/95 p-6">
                {assetUrl ? <img src={assetUrl} alt={activeAssetTitle} className="max-h-[70dvh] max-w-full object-contain" draggable={false} /> : <LoaderCircle className="h-6 w-6 animate-spin text-white/70" />}
              </div>
            ) : activeAssetType === "pdf" ? (
              <div className="h-[70dvh] min-h-[480px] p-4">
                {assetUrl ? <PdfViewer url={assetUrl} label={activeAssetTitle} filename={activeAssetTitle} byteSize={activeAssetByteSize ?? 0} fullscreen allowDownload={!readOnly} /> : <div className="flex h-full items-center justify-center"><LoaderCircle className="h-5 w-5 animate-spin text-slate-400" /></div>}
              </div>
            ) : activeAssetType === "text" ? (
              <div className="mx-auto w-full max-w-4xl p-5">
                <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-6 text-slate-700">{resolvedText}</pre>
              </div>
            ) : activeAssetType === "audio" ? (
              <div className="flex min-h-full flex-col items-center justify-center gap-4 p-6"><FileAudio className="h-12 w-12 text-slate-400" /><strong className="text-sm text-slate-800">{activeAssetTitle}</strong>{assetUrl ? <audio src={assetUrl} controls controlsList="nodownload" className="w-full max-w-xl" /> : null}</div>
            ) : activeAssetType === "video" ? (
              <div className="flex min-h-full items-center justify-center bg-black p-4">{assetUrl ? <video src={assetUrl} controls controlsList="nodownload" className="max-h-[70dvh] max-w-full" /> : null}</div>
            ) : (
              <div className="flex min-h-full flex-col items-center justify-center gap-3 p-8 text-center">
                <Paperclip className="h-10 w-10 text-slate-300" />
                <strong className="text-sm text-slate-800">{activeAssetTitle}</strong>
                <span className="text-xs text-slate-500">{activeAssetMimeType || "文件"} · {formatBytes(activeAssetByteSize)}</span>
                <span className="max-w-md text-xs leading-5 text-slate-500">此文件暂不支持在线预览。</span>
              </div>
            )}
          </div>
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-5 py-3">
          <div className="flex items-center gap-2">
            <button type="button" className="esm-button" onClick={() => onOpenChange(false)}>关闭</button>
            {note && !readOnly ? (
              <button type="button" className="esm-button" onClick={() => void copyTextToClipboard(note.contentMarkdown).then((ok) => onFeedback(ok ? "笔记内容已复制" : "浏览器未允许剪贴板访问", ok ? "success" : "error"))}>
                <Copy className="esm-icon esm-icon-xs" />复制内容
              </button>
            ) : null}
          </div>
          {direction === "incoming" ? (
            <div className="flex items-center gap-2">
              <button type="button" className="esm-button" disabled={!canExport || exporting !== null} onClick={() => void download()}>
                {exporting === "download" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Download className="esm-icon esm-icon-xs" />}下载
              </button>
              <button type="button" className="esm-button primary" disabled={!canExport || exporting !== null} onClick={() => void transfer()}>
                {exporting === "transfer" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Paperclip className="esm-icon esm-icon-xs" />}转存
              </button>
            </div>
          ) : null}
        </footer>
      </DialogContent>
    </Dialog>
  );
};
