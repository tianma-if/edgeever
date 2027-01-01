import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarClock,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Hash,
  History,
  Link2,
  List,
  ListChecks,
  Loader2,
  Paperclip,
  Plus,
  Sigma,
  SquareCheck,
  Trash2,
  Type,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  CELL_TEXT_LIMIT,
  getTableViewColumns,
  MemoCreateSchema,
  readFileSourceModifiedAt,
  TABLE_ATTACHMENT_LIMIT,
  tableAttachmentUrl,
  tableDisplayRecord,
  type NamedTableView,
  type TableAttachment,
  type TableCellValue,
  type TableDocument,
  type TableField,
  type TableFieldType,
} from "@edgeever/shared";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { DatePicker } from "./ui/date-picker";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";
import { TableSingleSelect } from "./TableOptionPicker";
import { TableMultiSelect } from "./TableMultiSelect";
import {
  buildTableImagePreviewTarget,
  TableImagePreview,
  type TableImagePreviewTarget,
} from "./TableAttachmentCell";
import { resolveSafeTableUrl } from "@/lib/table-url";
import { isDesktopResourceRuntime, toDesktopResourceDownloadUrl, toDesktopResourceUrl } from "@/lib/desktop-resources";
import { formatBytes } from "@/lib/format-bytes";
import {
  formatAttachmentTimestamp,
  loadMissingAttachmentTimestamps,
  resolveAttachmentTimestamp,
} from "@/lib/table-attachment-time";
import type { EdgeEverRepository } from "@/lib/repository";

const FIELD_ICONS: Record<TableFieldType | "formula", typeof Type> = {
  text: Type,
  number: Hash,
  checkbox: SquareCheck,
  date: CalendarDays,
  datetime: CalendarClock,
  select: List,
  multiSelect: ListChecks,
  url: Link2,
  attachment: Paperclip,
  formula: Sigma,
};

const attachmentList = (value: TableCellValue | undefined): TableAttachment[] =>
  Array.isArray(value) ? value.filter((item): item is TableAttachment => typeof item !== "string") : [];

const multiSelectList = (value: TableCellValue | undefined): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

const isImageAttachment = (item: TableAttachment) => item.mimeType.toLowerCase().startsWith("image/");

const downloadAttachment = (href: string, filename: string) => {
  const anchor = window.document.createElement("a");
  anchor.href = toDesktopResourceDownloadUrl(href, filename);
  anchor.download = filename;
  anchor.rel = "noreferrer";
  anchor.click();
};

function DetailTextField({
  field,
  value,
  readOnly,
  isPageField,
  onCommit,
}: {
  field: TableField;
  value: string;
  readOnly: boolean;
  isPageField: boolean;
  onCommit: (next: string) => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(value);
  const [limitError, setLimitError] = useState(false);
  useEffect(() => {
    setDraft(value);
    setLimitError(false);
  }, [value, field.id]);

  const commit = () => {
    if (draft === value) return;
    if (isPageField && !MemoCreateSchema.shape.title.safeParse(draft).success) {
      setLimitError(true);
      return;
    }
    setLimitError(false);
    onCommit(draft);
  };

  if (field.type === "url") {
    const safeUrl = resolveSafeTableUrl(draft);
    return (
      <div className="flex min-w-0 items-center gap-1.5">
        <Input
          type="url"
          value={draft}
          disabled={readOnly}
          placeholder="https://"
          aria-label={field.name}
          className="h-8 flex-1 text-[13px]"
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
            }
          }}
        />
        {safeUrl && (
          <Tooltip>
            <TooltipTrigger asChild>
              <a
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("structuredTable.openUrl", { url: safeUrl })}
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-card text-slate-500 hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15"
              >
                <ExternalLink className="size-3.5" />
              </a>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs break-all">{safeUrl}</TooltipContent>
          </Tooltip>
        )}
      </div>
    );
  }

  if (field.type === "number") {
    return (
      <Input
        type="number"
        step="any"
        value={draft}
        disabled={readOnly}
        aria-label={field.name}
        className="h-8 text-[13px] tabular-nums"
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
        }}
      />
    );
  }

  return (
    <div className="space-y-1">
      <Textarea
        value={draft}
        disabled={readOnly}
        maxLength={CELL_TEXT_LIMIT}
        rows={draft.includes("\n") || draft.length > 60 ? 3 : 1}
        aria-label={field.name}
        className="min-h-8 resize-y border-slate-200 text-[13px] leading-relaxed"
        onChange={(event) => { setDraft(event.target.value); setLimitError(false); }}
        onBlur={commit}
      />
      {limitError && <p className="text-xs text-destructive">{t("structuredTable.pageTitleLimit")}</p>}
    </div>
  );
}

function DetailAttachmentField({
  field: _field,
  items,
  memoId,
  readOnly,
  repository,
  onChange,
  onUploaded,
  onPreviewImage,
}: {
  field: TableField;
  items: TableAttachment[];
  memoId: string;
  readOnly: boolean;
  repository: EdgeEverRepository;
  onChange: (next: TableAttachment[]) => void;
  onUploaded?: (resourceId: string) => void;
  onPreviewImage: (image: TableImagePreviewTarget) => void;
}) {
  const { t, i18n } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, setTimestampVersion] = useState(0);
  const limitReached = items.length >= TABLE_ATTACHMENT_LIMIT;

  useEffect(() => {
    if (items.length === 0) return;
    let active = true;
    void loadMissingAttachmentTimestamps(items, repository).then((changed) => {
      if (active && changed) setTimestampVersion((value) => value + 1);
    });
    return () => { active = false; };
  }, [items, repository]);

  const upload = async (files: FileList | null) => {
    if (!files?.length || readOnly || uploading) return;
    setUploading(true);
    setError(null);
    let working = [...items];
    try {
      for (const file of files) {
        if (working.length >= TABLE_ATTACHMENT_LIMIT) break;
        const { resource } = await repository.uploadMemoResource(memoId, file);
        const sourceModifiedAt = resource.sourceModifiedAt ?? readFileSourceModifiedAt(file);
        const attachment: TableAttachment = {
          resourceId: resource.id,
          filename: resource.filename || file.name,
          mimeType: resource.mimeType || file.type,
          byteSize: resource.byteSize ?? file.size,
          ...(sourceModifiedAt ? { sourceModifiedAt } : {}),
        };
        if (!working.some((item) => item.resourceId === attachment.resourceId)) {
          working = [...working, attachment];
          onUploaded?.(resource.id);
        }
      }
      onChange(working);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : t("structuredTable.saveError"));
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div className="space-y-2">
      {items.length > 0 && (
        <div className="grid gap-1.5">
          {items.map((item) => {
            const href = toDesktopResourceUrl(tableAttachmentUrl(item.resourceId));
            const image = isImageAttachment(item);
            const timestamp = resolveAttachmentTimestamp(item);
            const formattedTime = timestamp ? formatAttachmentTimestamp(timestamp.iso, i18n.language) : "";
            return (
              <div key={item.resourceId} className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50/60 px-2 py-1.5 dark:bg-slate-200/30">
                {image ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onPreviewImage(buildTableImagePreviewTarget(items, item))}
                      aria-label={t("structuredTable.openAttachment", { name: item.filename })}
                      className="size-10 shrink-0 cursor-zoom-in overflow-hidden rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                    >
                      <img src={href} alt="" className="size-full object-cover" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onPreviewImage(buildTableImagePreviewTarget(items, item))}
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
                      <a href={href} target="_blank" rel="noreferrer" className="block truncate text-[13px] text-slate-800 hover:underline">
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
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={t("structuredTable.downloadAttachment", { name: item.filename })}
                      onClick={() => downloadAttachment(href, item.filename)}
                    >
                      <Download className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t("structuredTable.downloadAttachment", { name: item.filename })}</TooltipContent>
                </Tooltip>
                {!readOnly && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={t("structuredTable.removeAttachment", { name: item.filename })}
                        onClick={() => onChange(items.filter((entry) => entry.resourceId !== item.resourceId))}
                      >
                        <X className="size-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{t("structuredTable.removeAttachment", { name: item.filename })}</TooltipContent>
                  </Tooltip>
                )}
              </div>
            );
          })}
          {!isDesktopResourceRuntime() ? (
            <p className="text-[11px] leading-snug text-muted-foreground">
              {t("structuredTable.attachmentWebTimeHint")}
            </p>
          ) : null}
        </div>
      )}
      {!readOnly && (
        <>
          <input
            ref={inputRef}
            type="file"
            multiple
            className="sr-only"
            disabled={uploading || limitReached}
            onChange={(event) => { void upload(event.target.files); }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={uploading || limitReached}
            onClick={() => inputRef.current?.click()}
          >
            {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
            {uploading ? t("structuredTable.uploading") : limitReached ? t("structuredTable.attachmentLimit") : t("structuredTable.addAttachment")}
          </Button>
        </>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

export function TableRecordDetailDialog({
  document,
  view,
  recordId,
  visibleRecordIds,
  readOnly,
  memoId,
  repository,
  recordLimitReached,
  openingRecordId,
  onNavigate,
  onClose,
  onChangeCell,
  onCreateOption,
  onDuplicate,
  onDelete,
  onActivity,
  onOpenPage,
  onAttachmentUploaded,
}: {
  document: TableDocument;
  view: NamedTableView;
  recordId: string;
  visibleRecordIds: readonly string[];
  readOnly: boolean;
  memoId: string;
  repository: EdgeEverRepository;
  recordLimitReached: boolean;
  openingRecordId?: string | null;
  onNavigate: (recordId: string) => void;
  onClose: () => void;
  onChangeCell: (recordId: string, fieldId: string, value: TableCellValue) => void;
  onCreateOption: (fieldId: string, option: string) => void;
  onDuplicate: (recordId: string) => void;
  onDelete: (recordId: string) => void;
  onActivity: (recordId: string) => void;
  onOpenPage?: (recordId: string) => void;
  onAttachmentUploaded?: (resourceId: string) => void;
}) {
  const { t } = useTranslation();
  const [previewImage, setPreviewImage] = useState<TableImagePreviewTarget | null>(null);
  useEffect(() => {
    setPreviewImage(null);
  }, [recordId]);
  const rawRecord = document.records.find((row) => row.id === recordId);
  const displayRecord = useMemo(
    () => (rawRecord ? tableDisplayRecord(document, rawRecord) : null),
    [document, rawRecord],
  );
  const orderedFields = useMemo(() => {
    const byId = new Map(document.fields.map((field) => [field.id, field]));
    const cols = getTableViewColumns(document.fields, view);
    const hiddenIds = new Set(cols.filter((c) => c.hidden).map((c) => c.fieldId));
    return cols
      .map((col) => byId.get(col.fieldId))
      .filter((field): field is TableField => Boolean(field))
      .map((field) => ({ field, hidden: hiddenIds.has(field.id) }));
  }, [document.fields, view]);

  if (!rawRecord || !displayRecord) return null;

  const currentIdx = visibleRecordIds.indexOf(recordId);
  const prevId = currentIdx > 0 ? visibleRecordIds[currentIdx - 1] : null;
  const nextId = currentIdx >= 0 && currentIdx < visibleRecordIds.length - 1 ? visibleRecordIds[currentIdx + 1] : null;
  const pageField = document.fields.find((field) => field.page);
  const titleField = pageField ?? orderedFields.find((entry) => entry.field.type === "text")?.field ?? document.fields[0];
  const headerTitle = titleField
    ? (() => {
      const val = displayRecord.cells[titleField.id];
      if (Array.isArray(val)) return val.map((item) => (typeof item === "string" ? item : item.filename)).join(", ");
      return val === null || val === undefined || val === "" ? t("common.untitledMemo") : String(val);
    })()
    : t("common.untitledMemo");

  return (
    <>
      <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
        <DialogContent
          showCloseButton={false}
          aria-describedby={undefined}
          tabIndex={-1}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus();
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
          className="fixed inset-y-0 right-0 left-auto top-0 flex h-[100dvh] w-full max-w-lg translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-l border-slate-200 bg-card p-0 shadow-lg focus:outline-none sm:rounded-l-lg"
        >
        <div className="edgeever-win-caption-spacer" aria-hidden="true" />
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5 dark:border-slate-200/70">
          <div className="flex min-w-0 items-center gap-1">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="text-slate-500 hover:text-slate-900"
                  disabled={!prevId}
                  aria-label={t("structuredTable.detail.previousRecord")}
                  onClick={() => prevId && onNavigate(prevId)}
                >
                  <ChevronUp className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("structuredTable.detail.previousRecord")}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="text-slate-500 hover:text-slate-900"
                  disabled={!nextId}
                  aria-label={t("structuredTable.detail.nextRecord")}
                  onClick={() => nextId && onNavigate(nextId)}
                >
                  <ChevronDown className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("structuredTable.detail.nextRecord")}</TooltipContent>
            </Tooltip>
            {currentIdx >= 0 && (
              <span className="ml-1 text-xs tabular-nums text-slate-400">
                {currentIdx + 1} / {visibleRecordIds.length}
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {pageField && onOpenPage && !readOnly && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1 px-2 text-xs"
                disabled={Boolean(openingRecordId)}
                onClick={() => onOpenPage(recordId)}
              >
                {openingRecordId === recordId ? <Loader2 className="size-3.5 animate-spin" /> : <FileText className="size-3.5 text-slate-500" />}
                {t("structuredTable.views.openRowNote")}
              </Button>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  className="text-slate-500 hover:text-slate-900"
                  aria-label={t("calculations.activity")}
                  onClick={() => onActivity(recordId)}
                >
                  <History className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("calculations.activity")}</TooltipContent>
            </Tooltip>
            {!readOnly && (
              <>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      className="text-slate-500 hover:text-slate-900"
                      disabled={recordLimitReached}
                      aria-label={t("structuredTable.detail.duplicateRecord")}
                      onClick={() => onDuplicate(recordId)}
                    >
                      <Copy className="size-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t("structuredTable.detail.duplicateRecord")}</TooltipContent>
                </Tooltip>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      className="text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                      aria-label={t("structuredTable.deleteRecord")}
                      onClick={() => { onDelete(recordId); onClose(); }}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t("structuredTable.deleteRecord")}</TooltipContent>
                </Tooltip>
              </>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <Button type="button" variant="ghost" size="icon-xs" className="text-slate-500 hover:text-slate-900" aria-label={t("common.close")} onClick={onClose}>
                  <X className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("common.close")}</TooltipContent>
            </Tooltip>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <DialogTitle className="mb-4 break-words text-base font-semibold text-slate-900">
            {headerTitle}
          </DialogTitle>
          <div className="space-y-3.5">
            {orderedFields.map(({ field, hidden }) => {
              const isFormula = Object.hasOwn(document.computed ?? {}, field.id);
              const Icon = FIELD_ICONS[isFormula ? "formula" : field.type];
              const fieldReadOnly = readOnly || isFormula;
              const rawValue = rawRecord.cells[field.id] ?? null;
              const shownValue = isFormula ? (displayRecord.cells[field.id] ?? null) : rawValue;
              const textValue = shownValue === null || shownValue === undefined ? "" : String(shownValue);

              return (
                <div key={field.id} className="grid gap-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                    <Icon className="size-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                    <span className="truncate">{field.name}</span>
                    {isFormula && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-normal text-slate-500 dark:bg-slate-200/45">
                        {t("calculations.textMode")}
                      </span>
                    )}
                    {hidden && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-normal text-slate-500 dark:bg-slate-200/45">
                        {t("structuredTable.detail.hiddenInView")}
                      </span>
                    )}
                  </div>
                  {isFormula ? (
                    <div className="rounded-md border border-slate-200/80 bg-slate-50/70 px-3 py-1.5 text-[13px] text-slate-800 dark:bg-slate-200/30">
                      {textValue || <span className="text-slate-400">—</span>}
                    </div>
                  ) : field.type === "checkbox" ? (
                    <label className="flex items-center gap-2 py-1 text-[13px] text-slate-800">
                      <Checkbox
                        checked={rawValue === true}
                        disabled={fieldReadOnly}
                        aria-label={field.name}
                        onCheckedChange={(checked) => onChangeCell(recordId, field.id, checked === true)}
                      />
                      <span>{rawValue === true ? t("structuredTable.views.checked") : t("structuredTable.views.unchecked")}</span>
                    </label>
                  ) : field.type === "date" || field.type === "datetime" ? (
                    <DatePicker
                      label={field.name}
                      className="h-8 w-full text-[13px]"
                      value={textValue}
                      withTime={field.type === "datetime"}
                      disabled={fieldReadOnly}
                      onChange={(next) => onChangeCell(recordId, field.id, next)}
                    />
                  ) : field.type === "select" ? (
                    <TableSingleSelect
                      field={field}
                      value={textValue}
                      disabled={fieldReadOnly}
                      chevron="always"
                      className="min-h-8 border-slate-200 bg-card px-2.5 py-1 text-[13px]"
                      onChange={(next) => onChangeCell(recordId, field.id, next)}
                      onCreateOption={!fieldReadOnly ? (option) => onCreateOption(field.id, option) : undefined}
                    />
                  ) : field.type === "multiSelect" ? (
                    <TableMultiSelect
                      field={field}
                      values={multiSelectList(rawValue)}
                      disabled={fieldReadOnly}
                      chevron="always"
                      className="min-h-8 border-slate-200 bg-card px-2.5 py-1"
                      onChange={(next) => onChangeCell(recordId, field.id, next)}
                      onCreateOption={!fieldReadOnly ? (option) => onCreateOption(field.id, option) : undefined}
                    />
                  ) : field.type === "attachment" ? (
                    <DetailAttachmentField
                      field={field}
                      items={attachmentList(rawValue)}
                      memoId={memoId}
                      readOnly={fieldReadOnly}
                      repository={repository}
                      onChange={(next) => onChangeCell(recordId, field.id, next)}
                      onUploaded={onAttachmentUploaded}
                      onPreviewImage={setPreviewImage}
                    />
                  ) : (
                    <DetailTextField
                      field={field}
                      value={textValue}
                      readOnly={fieldReadOnly}
                      isPageField={Boolean(field.page)}
                      onCommit={(next) => onChangeCell(recordId, field.id, next)}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
        </DialogContent>
      </Dialog>
      <TableImagePreview image={previewImage} onClose={() => setPreviewImage(null)} />
    </>
  );
}
