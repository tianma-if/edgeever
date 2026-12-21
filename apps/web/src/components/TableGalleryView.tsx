import { TableMatch } from "./TableMatch";
import { useRef } from "react";
import { FileText, ImageIcon, ImagePlus, Loader2, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  tableAttachmentUrl,
  type TableField,
  type TableGalleryCardSize,
  type TableGalleryCoverFit,
  type TableRecord,
  type TableViewColumn,
  type TableViewLayout,
} from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { TableOption, TableSelect } from "./TableSelect";
import { TableRecordCardFields } from "./TableRecordCardFields";
import { toDesktopResourceUrl } from "@/lib/desktop-resources";
import {
  findFirstCardCoverImage,
  formatCardFieldValue,
  resolveCardSummaryFields,
  resolveCardTitleField,
} from "@/lib/table-card-fields";

const GALLERY_GRID_CLASSES: Record<TableGalleryCardSize, string> = {
  small: "grid-cols-[repeat(auto-fill,minmax(200px,1fr))]",
  medium: "grid-cols-[repeat(auto-fill,minmax(260px,1fr))]",
  large: "grid-cols-[repeat(auto-fill,minmax(340px,1fr))]",
};

const configSelectClass =
  "h-7 min-w-0 rounded-md border border-slate-200 bg-card px-2 text-xs text-slate-800 shadow-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15";

export function TableGalleryView({
  layout,
  fields,
  viewColumns,
  records,
  readOnly,
  onActivity,
  onUpdateLayout,
  onAddCoverField,
  onUploadCover,
  uploadingRecordId,
  onOpenRecord,
  onOpenPage,
  onAddRecord,
  openingRecordId,
}: {
  layout: Extract<TableViewLayout, { type: "gallery" }>;
  fields: TableField[];
  viewColumns?: TableViewColumn[];
  records: TableRecord[];
  readOnly: boolean;
  onActivity: (id: string) => void;
  onUpdateLayout: (next: Extract<TableViewLayout, { type: "gallery" }>) => void;
  onAddCoverField?: () => void;
  onUploadCover?: (recordId: string, file: File) => Promise<void>;
  uploadingRecordId?: string | null;
  onOpenRecord?: (recordId: string) => void;
  onOpenPage?: (recordId: string) => void;
  onAddRecord?: () => void;
  openingRecordId?: string | null;
}) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadTargetRecordIdRef = useRef<string | null>(null);
  const attachmentFields = fields.filter((field) => field.type === "attachment");
  const activeCoverFieldId =
    layout.coverFieldId && attachmentFields.some((field) => field.id === layout.coverFieldId)
      ? layout.coverFieldId
      : "";
  const hasAttachmentField = attachmentFields.length > 0;
  // Always keep a visible cover frame when a cover field is active, OR when the table has
  // no attachment field yet so beginners immediately recognize Gallery as a cover-card wall
  // and can upload a cover image directly onto any card in one click.
  const showCoverFrame = Boolean(activeCoverFieldId) || (!readOnly && !hasAttachmentField && Boolean(onUploadCover));
  const cardSize: TableGalleryCardSize = layout.cardSize ?? "medium";
  const coverFit: TableGalleryCoverFit = layout.coverFit ?? "cover";

  const titleField = resolveCardTitleField(fields, viewColumns);
  const summaryFields = resolveCardSummaryFields(
    fields,
    viewColumns,
    [titleField?.id, activeCoverFieldId || undefined].filter((id): id is string => Boolean(id)),
  );
  const formatLabels = {
    checked: t("structuredTable.views.checked"),
    unchecked: t("structuredTable.views.unchecked"),
    attachmentCount: (count: number) => t("structuredTable.views.attachmentCount", { count }),
  };

  const handleCoverFieldChange = (nextFieldId: string) => {
    const { coverFieldId: _removed, ...rest } = layout;
    onUpdateLayout(nextFieldId ? { ...rest, coverFieldId: nextFieldId } : rest);
  };

  const handleCardSizeChange = (nextSize: string) => {
    const cardSizeValue = (nextSize === "small" || nextSize === "large" ? nextSize : "medium") as TableGalleryCardSize;
    onUpdateLayout({ ...layout, cardSize: cardSizeValue });
  };

  const handleCoverFitChange = (nextFit: string) => {
    const coverFitValue = (nextFit === "contain" ? "contain" : "cover") as TableGalleryCoverFit;
    onUpdateLayout({ ...layout, coverFit: coverFitValue });
  };

  const triggerCoverUpload = (recordId: string) => {
    if (readOnly || !onUploadCover || uploadingRecordId) return;
    uploadTargetRecordIdRef.current = recordId;
    fileInputRef.current?.click();
  };

  const handleFileChange = (files: FileList | null) => {
    const file = files?.[0];
    const targetId = uploadTargetRecordIdRef.current;
    if (fileInputRef.current) fileInputRef.current.value = "";
    uploadTargetRecordIdRef.current = null;
    if (!file || !targetId || !onUploadCover) return;
    void onUploadCover(targetId, file);
  };

  return (
    <div className="flex flex-col">
      {!readOnly && onUploadCover && (
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="sr-only"
          aria-label={t("structuredTable.views.galleryUploadCover")}
          onChange={(event) => handleFileChange(event.target.files)}
        />
      )}
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[var(--workspace-memo-divider)] bg-transparent px-4 py-2">
          <div className="flex items-center gap-1.5">
            <span className="shrink-0 text-xs text-muted-foreground">
              {t("structuredTable.views.galleryCover")}
            </span>
            <TableSelect
              aria-label={t("structuredTable.views.galleryCover")}
              className={`${configSelectClass} w-36`}
              value={activeCoverFieldId}
              onValueChange={handleCoverFieldChange}
            >
              <TableOption value="">{t("structuredTable.views.galleryNoCover")}</TableOption>
              {attachmentFields.map((field) => (
                <TableOption key={field.id} value={field.id}>
                  {field.name}
                </TableOption>
              ))}
            </TableSelect>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="shrink-0 text-xs text-muted-foreground">
              {t("structuredTable.views.galleryCardSize")}
            </span>
            <TableSelect
              aria-label={t("structuredTable.views.galleryCardSize")}
              className={`${configSelectClass} w-28`}
              value={cardSize}
              onValueChange={handleCardSizeChange}
            >
              <TableOption value="small">{t("structuredTable.views.gallerySizeSmall")}</TableOption>
              <TableOption value="medium">{t("structuredTable.views.gallerySizeMedium")}</TableOption>
              <TableOption value="large">{t("structuredTable.views.gallerySizeLarge")}</TableOption>
            </TableSelect>
          </div>
          {activeCoverFieldId && (
            <div className="flex items-center gap-1.5">
              <span className="shrink-0 text-xs text-muted-foreground">
                {t("structuredTable.views.galleryCoverFit")}
              </span>
              <TableSelect
                aria-label={t("structuredTable.views.galleryCoverFit")}
                className={`${configSelectClass} w-28`}
                value={coverFit}
                onValueChange={handleCoverFitChange}
              >
                <TableOption value="cover">{t("structuredTable.views.galleryFitCover")}</TableOption>
                <TableOption value="contain">{t("structuredTable.views.galleryFitContain")}</TableOption>
              </TableSelect>
            </div>
          )}
          {!hasAttachmentField && (
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">
                {t("structuredTable.views.galleryHintNoCover")}
              </span>
              {onAddCoverField && (
                <Button type="button" size="sm" variant="outline" className="h-7 gap-1 px-2.5 text-xs" onClick={onAddCoverField}>
                  <Plus className="size-3.5" aria-hidden="true" />
                  {t("structuredTable.views.galleryAddCoverField")}
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      {(records.length > 0 || (!readOnly && Boolean(onAddRecord))) && (
        <div className={`grid gap-3 p-4 ${GALLERY_GRID_CLASSES[cardSize]}`}>
          {records.map((record) => {
            const rawTitle = titleField
              ? formatCardFieldValue(titleField, record.cells[titleField.id] ?? null, formatLabels)
              : "";
            const name = rawTitle || t("common.untitledMemo");
            const coverImage = activeCoverFieldId
              ? findFirstCardCoverImage(record, activeCoverFieldId, fields)
              : null;
            const canOpenPage = Boolean(titleField?.page && onOpenPage && !readOnly);
            const isOpening = openingRecordId === record.id;
            const isUploading = uploadingRecordId === record.id;

            return (
              <article
                key={record.id}
                onClick={() => onOpenRecord?.(record.id)}
                className={`group flex flex-col overflow-hidden rounded-lg border border-slate-200 bg-card text-card-foreground transition-colors hover:border-slate-300 ${onOpenRecord ? "cursor-pointer" : ""}`}
              >
                {showCoverFrame && (
                  <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-slate-100 bg-slate-50/70 dark:border-slate-200/60 dark:bg-slate-200/20">
                    {coverImage ? (
                      <>
                        <img
                          src={toDesktopResourceUrl(tableAttachmentUrl(coverImage.resourceId))}
                          alt={coverImage.filename}
                          loading="lazy"
                          className={
                            coverFit === "contain"
                              ? "h-full w-full bg-muted/40 object-contain p-1"
                              : "h-full w-full object-cover"
                          }
                        />
                        {!readOnly && onUploadCover && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                disabled={Boolean(uploadingRecordId)}
                                aria-label={t("structuredTable.views.galleryReplaceCover")}
                                onClick={(event) => { event.stopPropagation(); triggerCoverUpload(record.id); }}
                                className="absolute right-2 top-2 inline-flex size-7 items-center justify-center rounded-md border border-border/70 bg-background/85 text-foreground shadow-xs backdrop-blur-xs transition-opacity md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                              >
                                {isUploading ? (
                                  <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
                                ) : (
                                  <ImagePlus aria-hidden="true" className="size-3.5" />
                                )}
                              </button>
                            </TooltipTrigger>
                            <TooltipContent>{t("structuredTable.views.galleryReplaceCover")}</TooltipContent>
                          </Tooltip>
                        )}
                      </>
                    ) : !readOnly && onUploadCover ? (
                      <button
                        type="button"
                        disabled={Boolean(uploadingRecordId)}
                        onClick={(event) => { event.stopPropagation(); triggerCoverUpload(record.id); }}
                        className="flex h-full w-full flex-col items-center justify-center gap-1.5 px-3 text-muted-foreground/75 transition-colors hover:bg-workspace-hover hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-60"
                      >
                        {isUploading ? (
                          <>
                            <Loader2 aria-hidden="true" className="size-5 animate-spin" />
                            <span className="text-xs">{t("structuredTable.views.galleryUploading")}</span>
                          </>
                        ) : (
                          <>
                            <ImagePlus aria-hidden="true" className="size-5 stroke-[1.6]" />
                            <span className="text-xs">
                              {t(activeCoverFieldId ? "structuredTable.views.galleryUploadCover" : "structuredTable.views.galleryAddCoverImage")}
                            </span>
                          </>
                        )}
                      </button>
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-muted-foreground/45">
                        <ImageIcon aria-hidden="true" className="size-7 stroke-[1.5]" />
                      </div>
                    )}
                  </div>
                )}
                <div className="flex flex-1 flex-col gap-2 p-3">
                  <div className="flex items-start justify-between gap-2">
                    {canOpenPage ? (
                      <button
                        type="button"
                        disabled={Boolean(openingRecordId)}
                        onClick={(event) => { event.stopPropagation(); onOpenPage?.(record.id); }}
                        className="flex min-w-0 flex-1 items-start gap-1.5 rounded-sm text-left text-sm font-medium leading-snug text-foreground underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
                      >
                        {isOpening ? (
                          <Loader2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 animate-spin text-muted-foreground" />
                        ) : (
                          <FileText aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                        )}
                        <span className="min-w-0 break-words"><TableMatch text={name} /></span>
                      </button>
                    ) : (
                      <h3 className="min-w-0 flex-1 break-words text-sm font-medium leading-snug"><TableMatch text={name} /></h3>
                    )}
                    <button
                      type="button"
                      className="shrink-0 rounded px-1 py-0.5 text-xs text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={(event) => { event.stopPropagation(); onActivity(record.id); }}
                    >
                      {t("calculations.activity")}
                    </button>
                  </div>
                  {summaryFields.length > 0 && (
                    <TableRecordCardFields variant="card" fields={summaryFields} record={record} />
                  )}
                </div>
              </article>
            );
          })}
          {!readOnly && onAddRecord && (
            <button
              type="button"
              onClick={onAddRecord}
              className="flex min-h-[140px] flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-[var(--workspace-divider)] bg-transparent p-4 text-xs font-medium text-slate-500 transition-colors hover:border-slate-400 hover:bg-workspace-selection/35 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15"
            >
              <Plus className="size-4 stroke-[1.7]" aria-hidden="true" />
              <span>{t("structuredTable.addRecord")}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
