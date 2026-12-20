import { TableMatch } from "./TableMatch";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Check, Copy, Download, Paperclip, Plus, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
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
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { copyImageUrlToClipboard } from "@/lib/clipboard";
import { toDesktopResourceDownloadUrl, toDesktopResourceUrl } from "@/lib/desktop-resources";
import type { EdgeEverRepository } from "@/lib/repository";

export type AttachmentUploadState = "uploading" | { error: string };

export type TableImagePreviewTarget = {
  src: string;
  alt: string;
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

const isImageAttachment = (item: TableAttachment) => item.mimeType.toLowerCase().startsWith("image/");

const downloadTableAttachment = (href: string, filename: string) => {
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
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const copyTimer = useRef<number | null>(null);
  const uploading = uploadState === "uploading";
  const uploadError = typeof uploadState === "object" ? uploadState.error : null;
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<TableImagePreviewTarget | null>(null);
  const items = attachmentItems(record.cells[field.id] ?? null);
  const limitReached = items.length >= TABLE_ATTACHMENT_LIMIT;

  useEffect(() => () => {
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
  }, []);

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

  const uploadFiles = async (files: FileList | null) => {
    if (!files?.length || readOnly || uploading) return;
    onUploadState("uploading");
    try {
      for (const file of files) {
        const { resource } = await repository.uploadMemoResource(memoId, file);
        const added = onAdd({
          resourceId: resource.id,
          filename: resource.filename || file.name,
          mimeType: resource.mimeType || file.type,
          byteSize: resource.byteSize ?? file.size,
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

  return (
    <div className="grid-attachments flex min-w-0 flex-col gap-1 px-2">
      {items.map((item) => {
        const href = toDesktopResourceUrl(tableAttachmentUrl(item.resourceId));
        const image = isImageAttachment(item);
        const openLabel = t("structuredTable.openAttachment", { name: item.filename });
        const copied = copiedId === item.resourceId;
        return (
          <div key={item.resourceId} className="group/attachment flex items-center gap-1">
            {image ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setPreviewImage({ src: href, alt: item.filename })}
                    className="h-8 w-8 shrink-0 cursor-zoom-in overflow-hidden rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                    aria-label={openLabel}
                  >
                    <img src={href} alt="" className="h-full w-full object-cover" />
                  </button>
                </TooltipTrigger>
                <TooltipContent>{openLabel}</TooltipContent>
              </Tooltip>
            ) : (
              <>
                <Paperclip className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                <a href={href} className="min-w-0 flex-1 truncate text-[13px] text-slate-800 underline-offset-2 hover:underline" target="_blank" rel="noreferrer"><TableMatch text={item.filename} /></a>
              </>
            )}
            <div className="hidden items-center gap-1 group-hover/attachment:flex group-focus-within/attachment:flex">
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
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              aria-label={t("structuredTable.removeAttachment", { name: item.filename })}
              disabled={readOnly}
              onClick={() => onRemove(item.resourceId)}
            >
              <X className="h-3.5 w-3.5" />
            </Button>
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
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={`h-8 justify-start px-0 text-xs font-normal text-slate-400 hover:bg-transparent hover:text-slate-700 ${
          quietEmpty && items.length > 0 && !uploading
            ? "transition-opacity md:opacity-0 md:group-hover/cell:opacity-100 md:group-focus-within/cell:opacity-100 focus-visible:opacity-100"
            : ""
        }`}
        disabled={readOnly || uploading || limitReached}
        aria-label={limitReached ? t("structuredTable.attachmentLimit") : t("structuredTable.addAttachment")}
        onClick={() => inputRef.current?.click()}
      >
        {quietEmpty && items.length === 0 && !uploading && !limitReached ? (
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
            {uploading ? t("structuredTable.uploading") : limitReached ? t("structuredTable.attachmentLimit") : t("structuredTable.addAttachment")}
          </>
        )}
      </Button>
      {uploadError ? <p className="text-xs text-rose-600">{uploadError}</p> : null}
      {copyError ? <p className="text-xs text-rose-600" role="alert">{copyError}</p> : null}
      <TableImagePreview image={previewImage} onClose={() => setPreviewImage(null)} />
    </div>
  );
};
