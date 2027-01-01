import { TableMatch } from "./TableMatch";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Check, Copy, Download, Loader2, Paperclip, Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  readFileSourceModifiedAt,
  TABLE_ATTACHMENT_LIMIT,
  TABLE_MAX_FIELD_WIDTH,
  TABLE_MIN_FIELD_WIDTH,
  tableAttachmentUrl,
  type TableAttachment,
  type TableCellValue,
  type TableField,
  type TableRecord,
} from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { copyImageUrlToClipboard } from "@/lib/clipboard";
import { isDesktopResourceRuntime, toDesktopResourceDownloadUrl, toDesktopResourceUrl } from "@/lib/desktop-resources";
import { formatBytes } from "@/lib/format-bytes";
import {
  formatAttachmentTimestamp,
  loadMissingAttachmentTimestamps,
  resolveAttachmentTimestamp,
} from "@/lib/table-attachment-time";
import { buildTableAttachmentsZipBlob, downloadTableAttachmentsZip } from "@/lib/table-attachment-zip";
import type { EdgeEverRepository } from "@/lib/repository";

export type AttachmentUploadState = "uploading" | { error: string };

export type TableImagePreviewTarget = {
  src: string;
  alt: string;
  slides?: readonly { src: string; alt?: string }[];
  initialIndex?: number;
};

const ImageViewer = lazy(() =>
  import("@/components/editor/ImageViewer").then((module) => ({ default: module.ImageViewer })),
);

export function TableImagePreview({
  image,
  onClose,
}: {
  image: TableImagePreviewTarget | null;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  if (!image) return null;
  return (
    <div
      className="contents"
      onClick={(event) => event.stopPropagation()}
      onContextMenu={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <Suspense fallback={null}>
        <ImageViewer
          open
          src={image.src}
          alt={image.alt}
          slides={image.slides}
          initialIndex={image.initialIndex}
          closeLabel={t("editor.closeImagePreview")}
          viewerLabel={t("editor.imageViewer")}
          zoomInLabel={t("editor.imageZoomIn")}
          zoomOutLabel={t("editor.imageZoomOut")}
          onClose={onClose}
        />
      </Suspense>
    </div>
  );
}

export const attachmentItems = (value: TableCellValue): TableAttachment[] =>
  Array.isArray(value) ? value.filter((item): item is TableAttachment => typeof item !== "string") : [];

export const clampColumnWidth = (width: number) =>
  Math.max(TABLE_MIN_FIELD_WIDTH, Math.min(TABLE_MAX_FIELD_WIDTH, Math.round(width)));

export function ColumnResizeHandle({ name, width, preview, commit }: {
  name: string;
  width: number;
  preview: (width: number | null) => void;
  commit: (width: number) => void;
}) {
  const { t } = useTranslation();
  const drag = useRef<{ pointerId: number; x: number; width: number } | null>(null);
  const draggedWidth = (clientX: number) => {
    const start = drag.current!;
    return clampColumnWidth(start.width + clientX - start.x);
  };
  return <span role="separator" tabIndex={0} aria-orientation="vertical"
    aria-label={t("structuredTable.resizeColumn", { name })}
    aria-valuemin={TABLE_MIN_FIELD_WIDTH} aria-valuemax={TABLE_MAX_FIELD_WIDTH} aria-valuenow={width}
    className="absolute inset-y-0 -right-2 z-10 w-4 cursor-col-resize touch-none select-none focus-visible:outline-none after:pointer-events-none after:absolute after:inset-y-0 after:left-1/2 after:w-[2px] after:-translate-x-1/2 after:bg-slate-400 after:opacity-0 hover:after:opacity-100 active:after:opacity-100 focus-visible:after:opacity-100 group-data-[reordering]/headers:invisible dark:after:bg-slate-500"
    onPointerDown={event => {
      if (event.button !== 0 || !event.isPrimary) return;
      drag.current = { pointerId: event.pointerId, x: event.clientX, width };
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={event => {
      if (drag.current?.pointerId === event.pointerId) preview(draggedWidth(event.clientX));
    }}
    onPointerUp={event => {
      if (drag.current?.pointerId !== event.pointerId) return;
      const next = draggedWidth(event.clientX);
      if (next !== drag.current.width) commit(next);
      drag.current = null;
      preview(null);
    }}
    onLostPointerCapture={() => {
      if (drag.current) {
        drag.current = null;
        preview(null);
      }
    }}
    onKeyDown={event => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      commit(clampColumnWidth(width + (event.key === "ArrowRight" ? 8 : -8)));
    }} />;
}

export const isImageAttachment = (item: TableAttachment) => item.mimeType.toLowerCase().startsWith("image/");

export const buildTableImagePreviewTarget = (
  items: readonly TableAttachment[],
  target: TableAttachment,
): TableImagePreviewTarget => {
  const imageSlides = items
    .filter(isImageAttachment)
    .map((entry) => ({
      resourceId: entry.resourceId,
      src: toDesktopResourceUrl(tableAttachmentUrl(entry.resourceId)),
      alt: entry.filename,
    }));
  const initialIndex = Math.max(
    0,
    imageSlides.findIndex((slide) => slide.resourceId === target.resourceId),
  );
  const targetHref = toDesktopResourceUrl(tableAttachmentUrl(target.resourceId));
  return {
    src: targetHref,
    alt: target.filename,
    slides: imageSlides.map(({ src, alt }) => ({ src, alt })),
    initialIndex,
  };
};

export const downloadTableAttachment = (href: string, filename: string) => {
  const anchor = document.createElement("a");
  anchor.href = toDesktopResourceDownloadUrl(href, filename);
  anchor.download = filename;
  anchor.rel = "noreferrer";
  anchor.click();
};

export const AttachmentCell = ({
  field,
  record,
  memoId,
  readOnly,
  quietEmpty = false,
  repository,
  onAdd,
  onRemove,
  onUploaded,
  uploadState,
  onUploadState,
}: {
  field: TableField;
  record: TableRecord;
  memoId: string;
  readOnly: boolean;
  quietEmpty?: boolean;
  repository: EdgeEverRepository;
  onAdd: (attachment: TableAttachment) => boolean;
  onRemove: (resourceId: string) => void;
  onUploaded: (resourceId: string) => void;
  uploadState: AttachmentUploadState | undefined;
  onUploadState: (state: AttachmentUploadState | undefined) => void;
}) => {
  const { t, i18n } = useTranslation();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const copyTimer = useRef<number | null>(null);
  const uploading = uploadState === "uploading";
  const uploadError = typeof uploadState === "object" ? uploadState.error : null;
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [downloadingAll, setDownloadingAll] = useState(false);
  const [downloadAllError, setDownloadAllError] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<TableImagePreviewTarget | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [, setTimestampVersion] = useState(0);
  const items = attachmentItems(record.cells[field.id] ?? null);
  const limitReached = items.length >= TABLE_ATTACHMENT_LIMIT;

  useEffect(() => () => {
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
  }, []);

  useEffect(() => {
    if (items.length === 0 && dialogOpen && !uploading && !uploadError) {
      setDialogOpen(false);
    }
  }, [dialogOpen, items.length, uploadError, uploading]);

  useEffect(() => {
    if (!dialogOpen || items.length === 0) return;
    let active = true;
    void loadMissingAttachmentTimestamps(items, repository).then((changed) => {
      if (active && changed) setTimestampVersion((value) => value + 1);
    });
    return () => { active = false; };
  }, [dialogOpen, items, repository]);

  const copyImage = async (href: string, resourceId: string) => {
    setCopyError(null);
    const copied = await copyImageUrlToClipboard(href);
    if (!copied) {
      setCopiedId(null);
      setCopyError(t("structuredTable.copyImageFailed"));
      return;
    }
    setCopiedId(resourceId);
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => {
      setCopiedId((current) => current === resourceId ? null : current);
    }, 2000);
  };

  const openImagePreview = (item: TableAttachment) => {
    setPreviewImage(buildTableImagePreviewTarget(items, item));
  };

  const readAttachmentBlob = async (item: TableAttachment): Promise<Blob> => {
    if (!item.resourceId.startsWith("staged_") && repository.readResource) {
      return repository.readResource(item.resourceId);
    }
    const response = await fetch(toDesktopResourceUrl(tableAttachmentUrl(item.resourceId)), { cache: "no-store" });
    if (!response.ok) throw new Error(response.statusText || t("structuredTable.downloadAllAttachmentsFailed"));
    return response.blob();
  };

  const handleDownloadAll = async () => {
    if (items.length === 0 || downloadingAll) return;
    setDownloadingAll(true);
    setDownloadAllError(null);
    try {
      await loadMissingAttachmentTimestamps(items, repository);
      const blob = await buildTableAttachmentsZipBlob({
        items,
        readBlob: readAttachmentBlob,
      });
      downloadTableAttachmentsZip(blob, field.name);
    } catch (error) {
      setDownloadAllError(
        error instanceof Error && error.message ? error.message : t("structuredTable.downloadAllAttachmentsFailed"),
      );
    } finally {
      setDownloadingAll(false);
    }
  };

  const uploadFiles = async (files: FileList | null) => {
    if (!files?.length || readOnly || uploading) return;
    onUploadState("uploading");
    try {
      for (const file of files) {
        const { resource } = await repository.uploadMemoResource(memoId, file);
        const sourceModifiedAt = resource.sourceModifiedAt ?? readFileSourceModifiedAt(file);
        const added = onAdd({
          resourceId: resource.id,
          filename: resource.filename || file.name,
          mimeType: resource.mimeType || file.type,
          byteSize: resource.byteSize ?? file.size,
          ...(sourceModifiedAt ? { sourceModifiedAt } : {}),
        });
        if (!added) {
          void repository.deleteResource(resource.id).catch(() => undefined);
          break;
        }
        onUploaded(resource.id);
      }
      onUploadState(undefined);
    } catch (error) {
      onUploadState({ error: error instanceof Error ? error.message : t("structuredTable.saveError") });
    } finally {
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const renderAttachmentActions = (
    item: TableAttachment,
    href: string,
    image: boolean,
    alwaysVisible: boolean,
  ) => {
    const copied = copiedId === item.resourceId;
    return (
      <>
        <div className={alwaysVisible ? "flex items-center gap-1" : "hidden items-center gap-1 group-hover/attachment:flex group-focus-within/attachment:flex"}>
          {image ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  aria-label={copied ? t("structuredTable.imageCopied") : t("structuredTable.copyImage")}
                  onClick={() => { void copyImage(href, item.resourceId); }}
                >
                  {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{copied ? t("structuredTable.imageCopied") : t("structuredTable.copyImage")}</TooltipContent>
            </Tooltip>
          ) : null}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label={t("structuredTable.downloadAttachment", { name: item.filename })}
                onClick={() => downloadTableAttachment(href, item.filename)}
              >
                <Download className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("structuredTable.downloadAttachment", { name: item.filename })}</TooltipContent>
          </Tooltip>
        </div>
        {!readOnly && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                aria-label={t("structuredTable.removeAttachment", { name: item.filename })}
                onClick={() => onRemove(item.resourceId)}
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("structuredTable.removeAttachment", { name: item.filename })}</TooltipContent>
          </Tooltip>
        )}
      </>
    );
  };

  const viewAllLabel = t("structuredTable.viewAllAttachments", { count: items.length });
  const addButtonLabel = uploading
    ? t("structuredTable.uploading")
    : limitReached
      ? t("structuredTable.attachmentLimit")
      : t("structuredTable.addAttachment");
  return (
    <div className="grid-attachments -mx-2 flex min-w-0 items-start">
      <div className="attachment-list flex min-w-0 flex-1 flex-col gap-1 px-2">
        {items.map((item) => {
          const href = toDesktopResourceUrl(tableAttachmentUrl(item.resourceId));
          const image = isImageAttachment(item);
          const openLabel = t("structuredTable.openAttachment", { name: item.filename });
          return (
            <div key={item.resourceId} className="attachment-row group/attachment flex min-h-8 items-center gap-1">
              {image ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => openImagePreview(item)}
                      className="h-8 w-8 shrink-0 cursor-zoom-in overflow-hidden rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                      aria-label={openLabel}
                    >
                      <img src={href} alt="" className="h-full w-full object-cover" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>{openLabel}</TooltipContent>
                </Tooltip>
              ) : (
                <div className="attachment-file flex min-w-0 items-center gap-1">
                  <Paperclip className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                  <a href={href} className="min-w-0 truncate text-[13px] text-slate-800 underline-offset-2 hover:underline" target="_blank" rel="noreferrer"><TableMatch text={item.filename} /></a>
                </div>
              )}
              <div className="attachment-actions ml-auto flex items-center gap-1">
                {renderAttachmentActions(item, href, image, false)}
              </div>
            </div>
          );
        })}
        <input
          ref={inputRef}
          type="file"
          multiple
          className="sr-only"
          aria-label={t("structuredTable.addAttachment")}
          disabled={readOnly || uploading || limitReached}
          onChange={(event) => { void uploadFiles(event.target.files); }}
        />
        {items.length === 0 ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 justify-start px-0 text-xs font-normal text-slate-400 hover:bg-transparent hover:text-slate-700"
            disabled={readOnly || uploading || limitReached}
            aria-label={addButtonLabel}
            onClick={() => inputRef.current?.click()}
          >
            {quietEmpty && !uploading && !limitReached ? (
              <>
                <span
                  aria-hidden="true"
                  className="text-[13px] text-slate-300 dark:text-slate-400/40 md:group-hover/cell:hidden md:group-focus-within/cell:hidden"
                >
                  —
                </span>
                <span className="inline-flex items-center gap-1 md:hidden md:group-hover/cell:inline-flex md:group-focus-within/cell:inline-flex">
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("structuredTable.addAttachment")}
                </span>
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="truncate">{addButtonLabel}</span>
              </>
            )}
          </Button>
        ) : null}
        {uploadError ? <p className="text-xs text-rose-600">{uploadError}</p> : null}
        {copyError ? <p className="text-xs text-rose-600" role="alert">{copyError}</p> : null}
      </div>
      {(items.length > 1 || (items.length > 0 && !readOnly)) ? (
        <div
          data-attachment-fixed-actions=""
          className="mt-1 mr-2 ml-1 flex shrink-0 items-center gap-1"
        >
          {items.length > 0 && !readOnly ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  data-attachment-add-trigger=""
                  className="h-6 w-6 text-muted-foreground hover:text-foreground"
                  disabled={uploading || limitReached}
                  aria-label={addButtonLabel}
                  onClick={() => inputRef.current?.click()}
                >
                  {uploading ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Plus className="size-3.5" aria-hidden="true" />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{addButtonLabel}</TooltipContent>
            </Tooltip>
          ) : null}
          {items.length > 1 ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="soft"
                  size="sm"
                  data-attachment-dialog-trigger=""
                  className="h-6 shrink-0 gap-0 px-1.5 text-[11px] font-medium tabular-nums text-muted-foreground hover:text-foreground"
                  aria-label={viewAllLabel}
                  onClick={() => setDialogOpen(true)}
                >
                  +{items.length - 1}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{viewAllLabel}</TooltipContent>
            </Tooltip>
          ) : null}
        </div>
      ) : null}
      <Dialog open={dialogOpen} onOpenChange={(open) => {
        setDialogOpen(open);
        if (!open) setDownloadAllError(null);
      }}>
        <DialogContent
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            titleRef.current?.focus();
          }}
          onPointerDownOutside={(event) => {
            if (previewImage) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (previewImage) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => {
            if (previewImage) {
              event.preventDefault();
              setPreviewImage(null);
            }
          }}
          className="max-w-lg gap-3 p-5"
        >
          <DialogHeader className="pr-8">
            <DialogTitle ref={titleRef} tabIndex={-1} className="flex items-center gap-2 text-sm outline-none">
              <span className="truncate">{field.name}</span>
              <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">
                {t("structuredTable.views.attachmentCount", { count: items.length })}
              </span>
            </DialogTitle>
          </DialogHeader>
          <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
            {items.map((item) => {
              const href = toDesktopResourceUrl(tableAttachmentUrl(item.resourceId));
              const image = isImageAttachment(item);
              const openLabel = t("structuredTable.openAttachment", { name: item.filename });
              const timestamp = resolveAttachmentTimestamp(item);
              const formattedTime = timestamp ? formatAttachmentTimestamp(timestamp.iso, i18n.language) : "";
              return (
                <div
                  key={item.resourceId}
                  className="flex items-center gap-2.5 rounded-md border border-slate-200 bg-slate-50/60 px-2.5 py-2 dark:border-slate-200/70 dark:bg-slate-200/30"
                >
                  {image ? (
                    <>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            onClick={() => openImagePreview(item)}
                            aria-label={openLabel}
                            className="size-10 shrink-0 cursor-zoom-in overflow-hidden rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                          >
                            <img src={href} alt="" className="size-full object-cover" />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>{openLabel}</TooltipContent>
                      </Tooltip>
                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => openImagePreview(item)}
                          className="block w-full cursor-zoom-in truncate text-left text-[13px] text-slate-800 hover:underline focus-visible:outline-none focus-visible:underline"
                        >
                          {item.filename}
                        </button>
                        {formattedTime ? (
                          <div className="truncate text-[11px] tabular-nums text-muted-foreground">
                            {t(timestamp?.kind === "original" ? "structuredTable.attachmentOriginalTime" : "structuredTable.attachmentUploadedTime", { time: formattedTime })}
                          </div>
                        ) : null}
                      </div>
                    </>
                  ) : (
                    <>
                      <Paperclip className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <a
                          href={href}
                          target="_blank"
                          rel="noreferrer"
                          className="block truncate text-[13px] text-slate-800 hover:underline"
                        >
                          {item.filename}
                        </a>
                        {formattedTime ? (
                          <div className="truncate text-[11px] tabular-nums text-muted-foreground">
                            {t(timestamp?.kind === "original" ? "structuredTable.attachmentOriginalTime" : "structuredTable.attachmentUploadedTime", { time: formattedTime })}
                          </div>
                        ) : null}
                      </div>
                    </>
                  )}
                  {item.byteSize ? (
                    <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                      {formatBytes(item.byteSize)}
                    </span>
                  ) : null}
                  {renderAttachmentActions(item, href, image, true)}
                </div>
              );
            })}
          </div>
          {!isDesktopResourceRuntime() && items.length > 0 ? (
            <p className="text-[11px] leading-snug text-muted-foreground">
              {t("structuredTable.attachmentWebTimeHint")}
            </p>
          ) : null}
          {uploadError ? <p className="text-xs text-rose-600">{uploadError}</p> : null}
          {copyError ? <p className="text-xs text-rose-600" role="alert">{copyError}</p> : null}
          {downloadAllError ? <p className="text-xs text-rose-600" role="alert">{downloadAllError}</p> : null}
          {items.length > 0 && (
            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                {!readOnly && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={uploading || limitReached}
                    onClick={() => inputRef.current?.click()}
                  >
                    <Plus className="size-3.5" aria-hidden="true" />
                    {uploading ? t("structuredTable.uploading") : limitReached ? t("structuredTable.attachmentLimit") : t("structuredTable.addAttachment")}
                  </Button>
                )}
                {items.length > 1 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={downloadingAll}
                    onClick={() => { void handleDownloadAll(); }}
                  >
                    {downloadingAll ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Download className="size-3.5" aria-hidden="true" />}
                    {downloadingAll ? t("structuredTable.downloadingAllAttachments") : t("structuredTable.downloadAllAttachments")}
                  </Button>
                )}
              </div>
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {items.length}/{TABLE_ATTACHMENT_LIMIT}
              </span>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <TableImagePreview image={previewImage} onClose={() => setPreviewImage(null)} />
    </div>
  );
};
