import { TableMatch } from "./TableMatch";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ExternalLink, FileText, Pencil } from "lucide-react";
import type { TableAttachment, TableCellValue, TableField, TableRecord } from "@edgeever/shared";
import { DatePicker } from "./ui/date-picker";
import { TableSingleSelect } from "./TableOptionPicker";
import { TableMultiSelect } from "./TableMultiSelect";
import { TableCellPopover } from "@/components/TableCellPopover";
import { AttachmentCell, type AttachmentUploadState } from "@/components/TableAttachmentCell";
import { IconTooltip } from "@/components/editor/EditorPaneChrome";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { canInspectTableCellReadOnly, isExpandableTableEditField } from "@/lib/table-cell-popover";
import { resolveSafeTableUrl } from "@/lib/table-url";
import type { EdgeEverRepository } from "@/lib/repository";
import { displayTableCell, TABLE_CONTROL_CLASS_NAME, TABLE_FIELD_ICONS } from "./TableFieldEditor";

export type EditingCell = { recordId: string; fieldId: string };

const multiSelectItems = (value: TableCellValue): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

export function handleTableCellTab(event: React.KeyboardEvent<HTMLTableCellElement>) {
  if (event.key !== "Tab" || event.nativeEvent.isComposing || event.keyCode === 229) return;
  if (!(event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement)) return;
  if (!event.target.closest(".grid-inline-editor, [data-table-cell-editor], [role=dialog]")) return;
  const cell = event.currentTarget;
  const cells = cell.closest("table")?.querySelectorAll<HTMLTableCellElement>("td.grid-data-cell");
  if (!cells) return;
  const step = event.shiftKey ? -1 : 1;
  for (let i = Array.prototype.indexOf.call(cells, cell) + step; cells[i]; i += step) {
    const trigger = cells[i].querySelector<HTMLButtonElement>("button.grid-hit:enabled");
    if (!trigger) continue;
    event.preventDefault();
    trigger.focus();
    if (trigger.hasAttribute("data-edit-cell")) trigger.click();
    return;
  }
}

export const TableRecordCell = ({
  field,
  record,
  active,
  inspecting,
  readOnly,
  reserveTrailingDetailSlot,
  onEdit,
  onInspect,
  memoId,
  repository,
  onCommit,
  onDraft,
  onChange,
  onCreateOption,
  onAdd,
  onRemove,
  onUploaded,
  uploadState,
  onUploadState,
}: {
  field: TableField;
  record: TableRecord;
  active: boolean;
  inspecting: boolean;
  readOnly: boolean;
  reserveTrailingDetailSlot?: boolean;
  onEdit: (cell: EditingCell | null) => void;
  onInspect: (cell: EditingCell | null) => void;
  memoId: string;
  repository: EdgeEverRepository;
  onCommit: (value: string) => void;
  onDraft: (value: string) => void;
  onChange: (value: TableCellValue) => void;
  onCreateOption?: (option: string) => void;
  onAdd: (attachment: TableAttachment) => boolean;
  onRemove: (resourceId: string) => void;
  onUploaded: (resourceId: string) => void;
  uploadState: AttachmentUploadState | undefined;
  onUploadState: (state: AttachmentUploadState | undefined) => void;
}) => {
  const { t } = useTranslation();
  const value = record.cells[field.id] ?? null;
  const text = displayTableCell(field, value);
  const [draft, setDraft] = useState(text);
  useEffect(() => { if (active) setDraft(text); }, [active, text]);
  const FieldIcon = TABLE_FIELD_ICONS[field.type];
  const canInspectReadOnly = readOnly && canInspectTableCellReadOnly(field, text);
  if (field.type === "datetime" || field.type === "date") {
    return (
      <DatePicker
        renderValue={value => <TableMatch text={value} />}
        quietEmpty
        className="grid-hit h-8 w-full border-transparent bg-transparent text-[13px] text-slate-700 shadow-none hover:bg-transparent"
        label={field.name}
        value={text}
        withTime={field.type === "datetime"}
        disabled={readOnly}
        onChange={onChange}
      />
    );
  }
  if (field.type === "select") {
    return (
      <TableSingleSelect
        field={field}
        value={text}
        disabled={readOnly}
        chevron="hover"
        className="grid-hit h-8 w-full border-transparent bg-transparent px-2 text-[13px] text-slate-800 shadow-none hover:bg-transparent focus-visible:ring-2 focus-visible:ring-slate-900/15"
        onChange={onChange}
        onCreateOption={!readOnly ? onCreateOption : undefined}
      />
    );
  }
  if (field.type === "multiSelect") {
    return (
      <TableMultiSelect
        field={field}
        values={multiSelectItems(value)}
        disabled={readOnly}
        chevron="hover"
        className="grid-hit"
        onChange={onChange}
        onCreateOption={!readOnly ? onCreateOption : undefined}
      />
    );
  }
  if (field.type === "attachment") {
    return (
      <AttachmentCell
        field={field}
        record={record}
        memoId={memoId}
        readOnly={readOnly}
        quietEmpty
        repository={repository}
        onAdd={onAdd}
        onRemove={onRemove}
        onUploaded={onUploaded}
        uploadState={uploadState}
        onUploadState={onUploadState}
      />
    );
  }
  if (field.type === "checkbox") {
    return (
      <Checkbox
        className="grid-hit"
        checked={value === true}
        disabled={readOnly}
        aria-label={field.name}
        onCheckedChange={(checked) => onChange(checked === true)}
      />
    );
  }
  if (inspecting && canInspectReadOnly) {
    return (
      <TableCellPopover
        field={field}
        icon={FieldIcon}
        mode="view"
        value={text}
        onClose={() => onInspect(null)}
      >
        <div
          aria-hidden="true"
          className="grid-text-button flex h-8 w-full min-w-0 items-center rounded-md bg-slate-50/80 px-2 text-[13px] text-slate-800 ring-1 ring-inset ring-slate-300 dark:bg-slate-200/35"
        >
          <span className="grid-cell-text truncate"><TableMatch text={text} /></span>
        </div>
      </TableCellPopover>
    );
  }
  if (!active) {
    const safeUrl = field.type === "url" ? resolveSafeTableUrl(text) : null;
    if (safeUrl) {
      return (
        <div className={`grid-text-button group/url-cell flex h-8 w-full min-w-0 items-center gap-1 px-2 ${reserveTrailingDetailSlot ? "group-hover/row:pr-8 group-focus-within/row:pr-8" : ""}`}>
          <Tooltip>
            <TooltipTrigger asChild>
              <a
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="relative z-[1] inline-flex min-w-0 items-center gap-1 rounded-sm text-[13px] text-foreground underline decoration-foreground/40 underline-offset-2 hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                aria-label={t("structuredTable.openUrl", { url: safeUrl })}
              >
                <span className="grid-cell-text truncate"><TableMatch text={text} /></span>
                <ExternalLink className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" />
              </a>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs break-all">{t("structuredTable.openUrl", { url: safeUrl })}</TooltipContent>
          </Tooltip>
          {!readOnly ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="grid-hit ml-auto h-7 w-7 shrink-0 text-slate-400 opacity-70 transition-opacity hover:text-slate-800 md:opacity-0 md:group-hover/url-cell:opacity-100 md:group-focus-within/url-cell:opacity-100 focus-visible:opacity-100"
                  aria-label={t("structuredTable.editUrl", { name: field.name })}
                  onClick={() => onEdit({ recordId: record.id, fieldId: field.id })}
                >
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{t("structuredTable.editUrlTooltip")}</TooltipContent>
            </Tooltip>
          ) : null}
        </div>
      );
    }
    return (
      <Button
        variant="ghost"
        size="sm"
        type="button"
        data-edit-cell={readOnly ? undefined : ""}
        className="grid-hit grid-text-button block h-8 w-full min-w-0 truncate rounded-md px-2 text-left text-[13px] font-normal text-slate-800 hover:bg-transparent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15 disabled:hover:bg-transparent"
        disabled={readOnly && !canInspectReadOnly}
        onClick={() => {
          if (readOnly) {
            if (canInspectReadOnly) onInspect({ recordId: record.id, fieldId: field.id });
            return;
          }
          onEdit({ recordId: record.id, fieldId: field.id });
        }}
      >
        <span className="grid-cell-text">{text ? <TableMatch text={text} /> : <span className="text-slate-300 dark:text-slate-400/40">—</span>}</span>
      </Button>
    );
  }
  if (isExpandableTableEditField(field)) {
    return (
      <TableCellPopover
        field={field}
        icon={FieldIcon}
        mode="edit"
        value={draft}
        onChange={(next) => {
          setDraft(next);
          onDraft(next);
        }}
        onCommit={onCommit}
        onClose={() => onEdit(null)}
      >
        <div
          aria-hidden="true"
          className="grid-text-button flex h-8 w-full min-w-0 items-center rounded-md bg-slate-50/80 px-2 text-[13px] text-slate-800 ring-1 ring-inset ring-slate-300 dark:bg-slate-200/35"
        >
          <span className="grid-cell-text truncate">{text ? <TableMatch text={text} /> : "—"}</span>
        </div>
      </TableCellPopover>
    );
  }
  return (
    <Input
      autoFocus
      className={`${TABLE_CONTROL_CLASS_NAME} grid-inline-editor w-full min-w-0 text-[13px]`}
      type={field.type === "number" ? "number" : field.type === "url" ? "url" : "text"}
      value={draft}
      aria-label={field.name}
      onChange={(event) => {
        setDraft(event.target.value);
        onDraft(event.target.value);
      }}
      onBlur={() => onCommit(draft)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Enter") {
          event.preventDefault();
          onCommit(draft);
        }
        if (event.key === "Escape") onEdit(null);
      }}
    />
  );
};

export function TablePageTitleCell({
  field,
  record,
  isFirstColumn,
  opening,
  onOpenPage,
  onStartEditTitle,
}: {
  field: TableField;
  record: TableRecord;
  isFirstColumn: boolean;
  opening: string | null;
  onOpenPage: (recordId: string) => void;
  onStartEditTitle: (cell: EditingCell, initialValue: string) => void;
}) {
  const { t } = useTranslation();
  const label = displayTableCell(field, record.cells[field.id] ?? null);
  return (
    <div className={`group/page flex items-center gap-1 ${isFirstColumn ? "group-hover/row:pr-7 group-focus-within/row:pr-7" : ""}`}>
      <button
        type="button"
        disabled={!!opening}
        onClick={() => onOpenPage(record.id)}
        data-row-page-link=""
        className="grid-hit grid-text-button flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 text-left text-[13px] text-slate-800 focus-visible:ring-2 focus-visible:ring-slate-900/15"
      >
        <FileText aria-hidden="true" className="size-3.5 shrink-0 text-slate-300 transition-colors group-hover/page:text-slate-600 dark:text-slate-400/45 dark:group-hover/page:text-slate-700" />
        <span className="grid-cell-text truncate font-medium decoration-slate-300 underline-offset-4 group-hover/page:underline">
          {opening === record.id ? "…" : label.trim() ? <TableMatch text={label.trim()} /> : t("common.untitledMemo")}
        </span>
      </button>
      <IconTooltip label={t("structuredTable.editPageTitle")}>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="relative z-[1] size-7 shrink-0 text-slate-400 hover:text-slate-800 md:opacity-0 md:group-hover/page:opacity-100 md:focus-visible:opacity-100"
          aria-label={t("structuredTable.editPageTitle")}
          onClick={() => onStartEditTitle({ recordId: record.id, fieldId: field.id }, label)}
        >
          <Pencil className="size-3.5" />
        </Button>
      </IconTooltip>
    </div>
  );
}
