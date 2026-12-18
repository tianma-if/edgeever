import "../styles/table-row-height.css";
import { type ColumnAction } from "./TableColumnMenu";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { TableSelect, TableOption } from "./TableSelect";
import { TableMultiSelect } from "./TableMultiSelect";
import { SelectOptionBadge } from "./SelectOptionBadge";
import { SelectOptionsEditor, appendSelectOptionsFromText } from "./SelectOptionsEditor";
import { DatePicker } from "./ui/date-picker";
import { tableSyncBase } from "@/lib/table-sync";
import { liveQuery } from "dexie";
import { localDb } from "@/lib/local-db";
import { advanceStructuredMemoSyncBase, retainNewerStructuredMemoSyncBase } from "@/lib/structured-memo-sync";
import { MEMO_SYNC_ACKNOWLEDGED_EVENT, SYNC_QUEUE_CHANGED_EVENT } from "@/lib/sync-events";
import { AI_ASSISTANT_LAUNCHER_POSITION } from "@/lib/ai-assistant-launcher";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Sigma, CalendarClock, CalendarDays, ChevronLeft, ExternalLink, FileText, Hash, Link2, List, ListChecks, Paperclip, Pencil, Plus, Redo2, RefreshCw, Sparkles, SquareCheck, Trash2, Type, Undo2, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  addTableField,
  addTableRecord,
  tableFormFields,
  applyTableView,
  buildTableDocumentMarkdown,
  createTableId,
  defaultTableHistoryTracking,
  duplicateTableRecord,
  filterTableRecordsBySearch,
  insertTableRecordAt,
  introducedTableCapabilities,
  isSelectLikeFieldType,
  markdownToDoc,
  MemoCreateSchema,
  parseTableDocument,
  removeTableField,
  removeTableRecord,
  reorderTableRecord,
  formulaUsesToday,
  getTablePageField,
  getTableViews,
  getTableViewColumns,
  type TableViewColumn,
  type TableViewGroup,
  type TableSummaryType,
  saveTableViews,
  setTablePageField,
  listTableAttachmentResourceIds,
  TABLE_ATTACHMENT_LIMIT,
  TABLE_FIELD_LIMIT, FIELD_NAME_LIMIT,
  TABLE_ENGINE_SCHEMA_VERSION,
  TABLE_FIELD_TYPES,
  TABLE_OPTION_LIMIT,
  TABLE_RECORD_LIMIT,
  isTableViewExtendedLayoutType,
  tableViewLayoutRequiredFieldIds,
  updateTableCell,
  updateTableField,
  type MemoDetail,
  type Notebook,
  type TableAttachment,
  type TableCellValue,
  type TableDocument,
  type TableField,
  type TableFieldType,
  type TableRecord,
  type TableSelectColor,
  type TableViewExtendedLayoutType,
  type TableViewLayout,
} from "@edgeever/shared";
import { AiSidebar, readAiSidebarOpen, writeAiSidebarOpen } from "@/components/ai-sidebar/AiSidebar";
import { AiSidebarErrorBoundary } from "@/components/ai-sidebar/AiSidebarErrorBoundary";
import { IconTooltip } from "@/components/editor/EditorPaneChrome";
import { MEMO_EDITOR_TOP_ROW_CLASS_NAME } from "@/components/MemoEditorChromeDensity";
import { MemoEditorTopRowLeading } from "@/components/MemoEditorTopRowLeading";
import { MemoTitleInput } from "@/components/MemoTitleInput";
import { TableCellPopover } from "@/components/TableCellPopover";
import { TableFormDialog } from "@/components/dialogs/TableFormDialog";
import { TableColumnOrder, type MoveColumn } from "./TableColumnOrder";
import { TableViewControls } from "@/components/TableViewControls";
import { TableLayout } from "@/components/TableLayout";
import { TableGalleryView } from "@/components/TableGalleryView";
import { TableListView } from "@/components/TableListView";
import { TableChartView } from "@/components/TableChartView";
import { TableGridView } from "@/components/TableGridView";
import { TableGhostRow } from "@/components/TableGhostRow";
import { useTableGhostRow } from "@/components/useTableGhostRow";
import { useTableSelectionMode } from "@/components/useTableSelectionMode";
import { TableBatchBar } from "@/components/TableBatchBar";
import { TableAutomationButton } from "@/components/TableAutomationButton";
import { TableHeaderMoreMenu } from "@/components/TableHeaderMoreMenu";
import { TableRecordDetailDialog } from "@/components/TableRecordDetailDialog";
import { AttachmentCell, attachmentItems, clampColumnWidth, ColumnResizeHandle, type AttachmentUploadState } from "@/components/TableAttachmentCell";
import { TableHistoryDialog } from "./TableHistoryDialog";
import { InlineFormula, TableCalculations } from "@/components/TableCalculations";
import { checkCalculationTypes, clearTableFieldCells, calculationFields, tableDisplayRecord, parseTableDocumentJson } from "@edgeever/shared";
import { EMPTY_TABLE_UNDO_STATE, pushTableUndo, stepTableRedo, stepTableUndo, type TableUndoState } from "@/lib/table-undo";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, ApiRequestError, getConfiguredDesktopApiBaseUrl } from "@/lib/api";
import { acknowledgeTableUploads } from "@/lib/table-upload-lifecycle";
import { EDITOR_LOCAL_SAVE_DELAY_MS, formatShortcutBinding, getNotebookMoveOptions, type ShortcutSettings } from "@/lib/app-helpers";
import { createLocalEditSession } from "@/components/editor/editor-pane-helpers";
import { isLocalMemoId } from "@/lib/local-mirror";
import { canInspectTableCellReadOnly, isExpandableTableEditField } from "@/lib/table-cell-popover";
import { buildViewFilterSeedCells, GHOST_ROW_RECORD_ID } from "@/lib/table-ghost-row";
import { resolveSafeTableUrl } from "@/lib/table-url";
import type { EdgeEverRepository } from "@/lib/repository";

type TableEditorPaneProps = {
  memo: MemoDetail;
  notebooks: Notebook[];
  repository: EdgeEverRepository;
  readOnly: boolean;
  onBackToList: () => void;
  onOpenPage?: (tableId: string, recordId: string) => Promise<void>;
  onSaved: (memo: MemoDetail, syncPages?: boolean) => Promise<void>;
  requestedViewId?: string | null;
  onSelectViewId?: (viewId: string | null, options?: { userInitiated?: boolean }) => void;
  aiAssistantOpenToken: number;
  shortcutSettings: ShortcutSettings;
  companionAvailable: boolean;
  beforeCompanionApply?: () => Promise<void>;
  onCompanionNotesChanged?: () => Promise<void>;
  onOpenCompanionNote?: (id: string, notebookId: string) => void;
};

type EditingCell = { recordId: string; fieldId: string };
const attachmentUploadKey = (recordId: string, fieldId: string) => JSON.stringify([recordId, fieldId]);

const controlClassName = "h-8 rounded-md border border-slate-200 bg-card px-2 text-xs text-slate-800 outline-none focus-visible:border-slate-400 focus-visible:ring-2 focus-visible:ring-slate-900/15 disabled:cursor-not-allowed disabled:opacity-50";

type TableDraft = { title: string; document: TableDocument };

const markdownCache = new WeakMap<TableDocument, ReturnType<typeof buildTableDocumentMarkdown>>();
const markdownFor = (document: TableDocument) => {
  const cached = markdownCache.get(document);
  if (cached) return cached;
  const rendered = buildTableDocumentMarkdown(document);
  markdownCache.set(document, rendered);
  return rendered;
};
const isSameDraft = (left: TableDraft | null, right: TableDraft) =>
  left?.title === right.title && (left.document === right.document
    || markdownFor(left.document).markdown === markdownFor(right.document).markdown);

const TABLE_FIELD_WIDTH = 160;

const viewSelectionKey = (id: string) => `edgeever.table-view.v1:${id}`;
const readTableViewSelection = (id: string) => {
  try { return window.localStorage.getItem(viewSelectionKey(id)); } catch { return null; }
};

const FIELD_ICONS = { text: Type, number: Hash, checkbox: SquareCheck, date: CalendarDays, datetime: CalendarClock, select: List, multiSelect: ListChecks, url: Link2, attachment: Paperclip, formula: Sigma };

const displayCell = (field: TableField, value: TableCellValue) => {
  if (field.type === "checkbox") return value === true ? "true" : "false";
  if (Array.isArray(value)) return value.map((item) => typeof item === "string" ? item : item.filename).join(", ");
  if (value === null || value === undefined || value === "") return "";
  return String(value);
};

function fitColumn(field: TableField, rows: TableRecord[]) {
  const ctx = window.document.createElement("canvas").getContext("2d");
  if (!ctx) return TABLE_FIELD_WIDTH;
  ctx.font = "14px " + getComputedStyle(window.document.body).fontFamily;
  let width = ctx.measureText(field.name).width + 64;
  for (const row of rows) {
    for (const line of displayCell(field, row.cells[field.id] ?? null).split("\n")) {
      width = Math.max(width, ctx.measureText(line).width + (field.type === "text" ? 44 : 80));
      if (width >= 600) return 600;
    }
  }
  return clampColumnWidth(Math.ceil(Math.min(width, 600)));
}

type FieldEditorProps = {
  document: TableDocument;
  field?: TableField;
  readOnly: boolean;
  commit: (next: TableDocument, formula?: boolean) => Promise<boolean>;
};

function FieldHeader({ document, field, readOnly, commit, iconOnly }: FieldEditorProps & { iconOnly?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [tooltipOpen, setTooltipOpen] = useState(false);
  const computed = !!field && Object.hasOwn(document.computed ?? {}, field.id);
  const Icon = !field ? Plus : FIELD_ICONS[computed ? "formula" : field.type];
  const full = !field && document.fields.length >= TABLE_FIELD_LIMIT;
  const title = field ? t("structuredTable.editField", { name: field.name }) :
    t(full ? "structuredTable.fieldLimit" : "structuredTable.addField");
  const trigger = iconOnly ? (
    <Tooltip open={!open && tooltipOpen} onOpenChange={setTooltipOpen}>
      <TooltipTrigger asChild>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            type="button"
            aria-label={title}
            disabled={readOnly || full}
            className="text-slate-400 hover:bg-workspace-selection/55 hover:text-slate-800"
          >
            <Icon className="size-3.5 shrink-0" aria-hidden="true" />
          </Button>
        </PopoverTrigger>
      </TooltipTrigger>
      <TooltipContent>{title}</TooltipContent>
    </Tooltip>
  ) : (
    <PopoverTrigger asChild>
      <Button variant={field ? "ghost" : "outline"} size="sm" type="button" aria-label={title} disabled={readOnly || full}
        className={field ? "flex h-7 w-full min-w-0 justify-start gap-1.5 rounded-md px-2 text-xs font-medium text-slate-600 hover:bg-workspace-selection/55 hover:text-slate-900" : undefined}>
        <Icon className="size-3.5 shrink-0 text-slate-400/75" aria-hidden="true" />
        <span className="truncate">{field?.name ?? title}</span>
      </Button>
    </PopoverTrigger>
  );
  return <Popover open={open} onOpenChange={setOpen}>
    {trigger}
    <PopoverContent align={field ? "start" : "end"} aria-label={title} className="w-72 max-w-[calc(100vw-1rem)] space-y-2 rounded-lg border-slate-200 bg-card p-3 shadow-md">
      {open && <FieldEditor document={document} field={field} commit={commit} close={() => setOpen(false)} />}
    </PopoverContent>
  </Popover>;
}

function FieldEditor({ document, field, commit, close }: Omit<FieldEditorProps, "readOnly"> & { close: () => void }) {
  const { t } = useTranslation();
  const computed = !!field && Object.hasOwn(document.computed ?? {}, field.id);
  const [name, setName] = useState(field?.name ?? "");
  const [optionList, setOptionList] = useState<string[]>(() => field?.options ? [...field.options] : []);
  const [optionColors, setOptionColors] = useState<Record<string, TableSelectColor>>(() => ({ ...field?.optionColors }));
  const [optionDraft, setOptionDraft] = useState("");
  const [type, setType] = useState<TableFieldType | "formula">(computed ? "formula" : field?.type ?? "text");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const bound = !!field && (getTableViews(document).some(view => tableViewLayoutRequiredFieldIds(view.layout).includes(field.id))
    || calculationFields(document).has(field.id));
  const currentPageField = getTablePageField(document);
  const otherPageField = currentPageField && currentPageField.id !== field?.id ? currentPageField : null;
  const save = async (build: () => TableDocument, keepOpen = false) => {
    setBusy(true);
    setError("");
    try { if (await commit(build()) && !keepOpen) close(); }
    catch (failure) { setError(String(failure)); }
    finally { setBusy(false); }
  };
  const apply = () => {
    if (type === "formula") return;
    const nextName = name.trim() || (field ? "" : t("structuredTable.newField", { index: document.fields.length + 1 }));
    if (!nextName || document.fields.some(f => f.id !== field?.id && f.name.toLocaleLowerCase() === nextName.toLocaleLowerCase())) {
      setError(t("calculations.uniqueName"));
      return;
    }
    const selectLike = isSelectLikeFieldType(type);
    const finalOptions = selectLike ? appendSelectOptionsFromText(optionList, optionDraft) : undefined;
    const patch = {
      name: nextName,
      type,
      ...(selectLike ? { options: finalOptions, optionColors } : {}),
    };
    if (field && computed) {
      const formulas = { ...document.computed };
      delete formulas[field.id];
      const base: TableDocument = { ...document, computed: formulas };
      try {
        if ((type === "attachment" || type === "multiSelect") && calculationFields(base).has(field.id)) {
          throw new Error(t("calculations.usedByCalculation"));
        }
        const next = clearTableFieldCells(updateTableField(base, field.id, patch), field.id);
        checkCalculationTypes(next.fields.filter(item => item.type !== "attachment" && item.type !== "multiSelect"), next.computed ?? {}, next.rules ?? []);
        if (!window.confirm(t("calculations.confirmRemoveFormula"))) return;
        void save(() => next);
      } catch (failure) {
        setError(String(failure));
      }
      return;
    }
    void save(() => field ? updateTableField(document, field.id, patch) : addTableField(document, { id: createTableId("fld"), ...patch }));
  };
  return <>
    <label className="block space-y-1 text-xs text-muted-foreground">
      <span>{t("structuredTable.fieldName")}</span>
      <Input aria-label={t("structuredTable.fieldName")} value={name} placeholder={t("structuredTable.fieldName")}
        onChange={event => { setName(event.target.value); setError(""); }} />
    </label>
    <label className="block space-y-1 text-xs text-muted-foreground">
      <span>{t("structuredTable.fieldType")}</span>
      <TableSelect className={`${controlClassName} w-full`} aria-label={t("structuredTable.fieldType")}
        value={type} disabled={bound && !computed} onValueChange={value => { setType(value as typeof type); setError(""); }}>
        {[...TABLE_FIELD_TYPES, "formula" as const].map(item => {
          const Icon = FIELD_ICONS[item];
          const label = item === "formula" ? t("calculations.textMode")
            : item === "datetime" ? t("calculations.datetime") : t("structuredTable.types." + item);
          return <TableOption key={item} value={item} disabled={item === "formula" && Boolean(field?.page)}>
            <span className="flex items-center gap-2">
              <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              {label}
            </span>
          </TableOption>;
        })}
      </TableSelect>
    </label>
    {field?.page && <p className="text-xs text-muted-foreground">{t("calculations.pageCannotBeFormula")}</p>}
    {type !== "formula" && isSelectLikeFieldType(type) && (
      <SelectOptionsEditor
        options={optionList}
        optionColors={optionColors}
        draft={optionDraft}
        onDraftChange={setOptionDraft}
        onChange={(nextOptions, nextColors) => {
          setOptionList(nextOptions);
          setOptionColors(nextColors);
        }}
      />
    )}
    {type === "formula" ? <InlineFormula document={document} formulaId={field?.id ?? ""} name={name}
      close={close} commit={next => commit(next, true)} /> :
      <div className="flex justify-end"><Button size="sm" disabled={busy} onClick={apply}>{t("structuredTable.views.apply")}</Button></div>}
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {field && field.type === "text" && type === "text" && !computed && (
      <div className="space-y-1 border-t pt-2">
        <label className={`flex h-8 items-center justify-between gap-2 rounded-md px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 ${busy ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}>
          <span className="flex min-w-0 items-center gap-1.5">
            <FileText className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{t("structuredTable.pageEntry")}</span>
          </span>
          <Switch
            size="sm"
            checked={Boolean(field.page)}
            disabled={busy}
            aria-label={t("structuredTable.pageEntry")}
            onCheckedChange={(checked) => void save(() => setTablePageField(document, checked ? field.id : null), true)}
          />
        </label>
        {otherPageField && (
          <p className="px-2.5 text-[11px] leading-snug text-muted-foreground">
            {t("structuredTable.pageEntrySwitchHint", { name: otherPageField.name })}
          </p>
        )}
      </div>
    )}
    {field && <div className="border-t pt-1">
      <Button variant="ghost" size="sm" className="w-full justify-start" disabled={busy || bound || document.fields.length <= 1}
        onClick={() => void save(() => removeTableField(document, field.id))}>
        <Trash2 className="size-4" />{t("structuredTable.deleteField")}
      </Button>
    </div>}
  </>;
}

const multiSelectItems = (value: TableCellValue): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];

function handleCellTab(event: React.KeyboardEvent<HTMLTableCellElement>) {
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

const RecordCell = ({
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
  const text = displayCell(field, value);
  const [draft, setDraft] = useState(text);
  useEffect(() => { if (active) setDraft(text); }, [active, text]);
  const FieldIcon = FIELD_ICONS[field.type];
  const canInspectReadOnly = readOnly && canInspectTableCellReadOnly(field, text);
  if (field.type === "datetime" || field.type === "date") {
    return <DatePicker quietEmpty className="grid-hit h-8 w-full border-transparent bg-transparent text-[13px] text-slate-700 shadow-none hover:bg-transparent" label={field.name}
      value={text} withTime={field.type === "datetime"} disabled={readOnly} onChange={onChange} />;
  }
  if (field.type === "select") {
    const options = field.options ?? [];
    return <TableSelect className="grid-hit h-8 w-full border-transparent bg-transparent px-2 text-[13px] text-slate-800 shadow-none hover:bg-transparent focus:ring-0 focus-visible:ring-2 focus-visible:ring-slate-900/15 [&>svg]:opacity-0 group-hover/cell:[&>svg]:opacity-50 group-focus-within/cell:[&>svg]:opacity-50 data-[state=open]:[&>svg]:opacity-60" aria-label={field.name}
      disabled={readOnly} value={text} onValueChange={onChange}>
      <TableOption value=""><span className="text-slate-300 dark:text-slate-400/40">—</span></TableOption>
      {text && !options.includes(text) && (
        <TableOption value={text}><SelectOptionBadge value={text} field={field} /></TableOption>
      )}
      {options.map(option => (
        <TableOption key={option} value={option}><SelectOptionBadge value={option} field={field} /></TableOption>
      ))}
    </TableSelect>;
  }
  if (field.type === "multiSelect") {
    return (
      <TableMultiSelect
        field={field}
        values={multiSelectItems(value)}
        disabled={readOnly}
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
          <span className="grid-cell-text truncate">{text}</span>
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
                <span className="grid-cell-text truncate">{text}</span>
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
      <Button variant="ghost" size="sm"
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
        <span className="grid-cell-text">{text || <span className="text-slate-300 dark:text-slate-400/40">—</span>}</span>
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
          <span className="grid-cell-text truncate">{text || "—"}</span>
        </div>
      </TableCellPopover>
    );
  }
  return (
    <Input
      autoFocus
      className={`${controlClassName} grid-inline-editor w-full min-w-0 text-[13px]`}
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

export const TableEditorPane = ({
  memo,
  notebooks,
  repository,
  readOnly: locked,
  onBackToList,
  onOpenPage,
  onSaved,
  requestedViewId,
  onSelectViewId,
  aiAssistantOpenToken,
  shortcutSettings,
  companionAvailable,
  beforeCompanionApply,
  onCompanionNotesChanged,
  onOpenCompanionNote,
}: TableEditorPaneProps) => {
  const { t } = useTranslation();
  const [webConflict, setWebConflict] = useState<TableDocument | null>(null);
  const desktop = !!window.edgeeverDesktop?.isAvailable;
  const desktopConflict = useQuery({
    queryKey: ["desktop-table-conflict", memo.id],
    enabled: desktop && !locked,
    queryFn: async () => {
      const { getDesktopSyncIssues } = await import("@/lib/desktop-sync");
      const { items } = await getDesktopSyncIssues();
      const item = items.find(entry => entry.entityId === memo.id && entry.kind === "memo.update" && entry.status === "conflict");
      if (!item) return null;
      const { contentMarkdown } = item.payload;
      const draft = typeof contentMarkdown === "string" ? parseTableDocument(contentMarkdown) : null;
      if (!draft) throw new Error(t("structuredTable.unreadable"));
      return draft;
    },
  });
  const conflict = desktop ? desktopConflict.data : webConflict;
  const refreshConflict = desktopConflict.refetch;
  const [adopting, setAdopting] = useState(false);
  useEffect(() => {
    if (locked) return;
    if (desktop) {
      const refresh = () => { void refreshConflict(); };
      window.addEventListener("edgeever:sync-completed", refresh);
      window.addEventListener(SYNC_QUEUE_CHANGED_EVENT, refresh);
      return () => {
        window.removeEventListener("edgeever:sync-completed", refresh);
        window.removeEventListener(SYNC_QUEUE_CHANGED_EVENT, refresh);
      };
    }
    const subscription = liveQuery(() => localDb.syncQueue.get(`memo.update:${memo.id}`)).subscribe(item => {
      setWebConflict(item?.status === "conflict" && item.kind === "memo.update" && "contentMarkdown" in item.payload
        && typeof item.payload.contentMarkdown === "string" ? parseTableDocument(item.payload.contentMarkdown) : null);
    });
    return () => subscription.unsubscribe();
  }, [desktop, locked, memo.id, refreshConflict]);
  const readOnly = locked || !!conflict || adopting || (desktop && (desktopConflict.isPending || desktopConflict.isError));
  const parsed = useMemo(() => conflict ?? parseTableDocument(memo.contentMarkdown), [conflict, memo.contentMarkdown]);
  const [title, setTitle] = useState(memo.title ?? "");
  const [document, setDocument] = useState<TableDocument | null>(parsed);
  const [selectedViewId, setSelectedViewId] = useState<string | null>(() => requestedViewId ?? readTableViewSelection(memo.id));
  const [editing, setEditing] = useState<EditingCell | null>(null);
  const [inspecting, setInspecting] = useState<EditingCell | null>(null);
  const draftRef = useRef("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [activityRow, setActivityRow] = useState<string | null>(null);
  const [detailRecordId, setDetailRecordId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [uploadingCoverRecordId, setUploadingCoverRecordId] = useState<string | null>(null);
  const desktopRemote = desktop && Boolean(getConfiguredDesktopApiBaseUrl());
  const capability = useQuery({
    queryKey: ["table-activity-version", memo.id, desktopRemote ? "remote" : "web"],
    queryFn: async () => (await api.getInstanceHealth()).tableSchemaVersion ?? 0,
    enabled: !readOnly && !!document && document.schemaVersion < TABLE_ENGINE_SCHEMA_VERSION && (!desktop || desktopRemote),
    staleTime: 300000, retry: false,
  });
  const activityVersion = desktop && !desktopRemote ? TABLE_ENGINE_SCHEMA_VERSION : (capability.data ?? 0);
  const withActivity = (table: TableDocument, enable = false): TableDocument => {
    if (table.schemaVersion !== TABLE_ENGINE_SCHEMA_VERSION && (!enable || activityVersion < TABLE_ENGINE_SCHEMA_VERSION)) return table;
    if (table.historyRef !== undefined && !table.history) throw new Error(t("calculations.activityMissing"));
    return defaultTableHistoryTracking(table);
  };
  const [undoState, setUndoState] = useState<TableUndoState>(EMPTY_TABLE_UNDO_STATE);
  const [saveFailed, setSaveFailed] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [automationOpen, setAutomationOpen] = useState(false);
  const [addFieldOpen, setAddFieldOpen] = useState(false);
  const [aiAssistantOpen, setAiAssistantOpenState] = useState(readAiSidebarOpen);
  const setAiSidebarOpen = useCallback((open: boolean) => {
    setAiAssistantOpenState(open);
    writeAiSidebarOpen(open);
  }, []);
  const handledAiAssistantOpenTokenRef = useRef(aiAssistantOpenToken);
  const notebookOptions = useMemo(() => getNotebookMoveOptions(notebooks), [notebooks]);
  const [refreshing, setRefreshing] = useState(false);
  const refreshingRef = useRef(false);
  const formQuery = useQuery({
    queryKey: ["table-form", memo.id],
    queryFn: () => api.getTableForm(memo.id),
    enabled: !readOnly && !isLocalMemoId(memo.id),
    retry: false,
    refetchOnWindowFocus: false,
  });
  const formAccepting = formQuery.data?.form?.enabled === true;
  const memoRef = useRef(memo);
  const supersededMemoRef = useRef<MemoDetail | null>(null);
  const acknowledgedMemoRef = useRef<MemoDetail | null>(null);
  const titleRef = useRef(title);
  const documentRef = useRef(document);
  const editingRef = useRef(editing);
  const commitGhostTextRef = useRef<(field: TableField, value: string) => void>(() => undefined);
  const pendingUploadIdsRef = useRef(new Set<string>());
  const [attachmentUploads, setAttachmentUploads] = useState<Map<string, AttachmentUploadState>>(() => new Map());
  const savingRef = useRef(false);
  const pendingSave = useRef<Promise<boolean> | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const openingRef = useRef(false);
  const savedDraftRef = useRef<TableDraft | null>(parsed ? { title: memo.title ?? "", document: parsed } : null);
  const saveRef = useRef<() => void>(() => undefined);
  titleRef.current = title;
  documentRef.current = document;
  editingRef.current = editing;

  useEffect(() => {
    const acknowledge = (event: Event) => {
      const receipt = (event as CustomEvent<MemoDetail>).detail;
      const advanced = advanceStructuredMemoSyncBase(memoRef.current, receipt);
      if (advanced === memoRef.current) return;
      acknowledgedMemoRef.current = receipt;
      memoRef.current = advanced;
    };
    window.addEventListener(MEMO_SYNC_ACKNOWLEDGED_EVENT, acknowledge);
    return () => window.removeEventListener(MEMO_SYNC_ACKNOWLEDGED_EVENT, acknowledge);
  }, []);

  useEffect(() => {
    // Keep the displayed table and its save base in sync after AI/server edits.
    // An active local edit must retain its original revision for conflict checks.
    if (
      !parsed
      || dirty
      || saving
      || editing
      || memo.revision < memoRef.current.revision
      || (!conflict && memo.revision === memoRef.current.revision
        && (memo === supersededMemoRef.current || memo.updatedAt < memoRef.current.updatedAt))
    ) return;
    const next = { title: memo.title ?? "", document: parsed };
    memoRef.current = memo;
    if (isSameDraft(savedDraftRef.current, next)) return;
    setTitle(next.title);
    titleRef.current = next.title;
    setDocument(parsed);
    setUndoState(EMPTY_TABLE_UNDO_STATE);
    setEditError(null);
    documentRef.current = parsed;
    savedDraftRef.current = next;
    setSaveError(null);
    setSaveFailed(false);
  }, [conflict, dirty, editing, memo, parsed, saving]);

  useEffect(() => {
    if (handledAiAssistantOpenTokenRef.current === aiAssistantOpenToken) return;
    handledAiAssistantOpenTokenRef.current = aiAssistantOpenToken;
    if (readOnly || formOpen || automationOpen || addFieldOpen) return;
    setAiSidebarOpen(true);
    if (dirty) saveRef.current();
  }, [addFieldOpen, aiAssistantOpenToken, automationOpen, dirty, formOpen, readOnly, setAiSidebarOpen]);

  useEffect(() => {
    setInspecting(null);
    setDetailRecordId(null);
    setAutomationOpen(false);
    setAddFieldOpen(false);
    setSearchQuery("");
  }, [memo.id, readOnly]);

  const changeDocument = (next: TableDocument, preserveUndo = false) => {
    if (!preserveUndo) setUndoState(EMPTY_TABLE_UNDO_STATE);
    setEditError(null);
    setDocument(next);
    documentRef.current = next;
    setDirty(next !== savedDraftRef.current?.document || titleRef.current !== savedDraftRef.current?.title);
    setSaveFailed(false);
  };

  const editRecord = (apply: (current: TableDocument) => TableDocument) => {
    const current = documentRef.current;
    if (!current) return false;
    try {
      const prepared = withActivity(current);
      const next = apply(prepared);
      if (next === prepared || next === current) return false;
      const snapshot = next.schemaVersion !== current.schemaVersion ? prepared : current;
      setUndoState((state) => pushTableUndo(state, snapshot));
      changeDocument(next, true);
      return true;
    } catch (error) {
      setEditError(String(error));
      return false;
    }
  };

  const handleUndo = useCallback(() => {
    const current = documentRef.current;
    if (!current || readOnly || editingRef.current) return;
    const stepped = stepTableUndo(undoState, current);
    if (!stepped) return;
    setUndoState(stepped.nextState);
    changeDocument(stepped.nextDocument, true);
  }, [readOnly, undoState]);

  const handleRedo = useCallback(() => {
    const current = documentRef.current;
    if (!current || readOnly || editingRef.current) return;
    const stepped = stepTableRedo(undoState, current);
    if (!stepped) return;
    setUndoState(stepped.nextState);
    changeDocument(stepped.nextDocument, true);
  }, [readOnly, undoState]);

  useEffect(() => {
    if (readOnly) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        if (undoState.past.length === 0) return;
        event.preventDefault();
        handleUndo();
      } else if ((key === "z" && event.shiftKey) || key === "y") {
        if (undoState.future.length === 0) return;
        event.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleRedo, handleUndo, readOnly, undoState.future.length, undoState.past.length]);

  const commitEditing = (value: string) => {
    const current = documentRef.current;
    const cell = editingRef.current;
    if (!current || !cell) return;
    if (cell.recordId === GHOST_ROW_RECORD_ID) {
      const target = current.fields.find((item) => item.id === cell.fieldId);
      if (target) {
        commitGhostTextRef.current(target, value);
      } else {
        editingRef.current = null;
        draftRef.current = "";
        setEditing(null);
      }
      return;
    }
    const pageField = getTablePageField(current);
    if (pageField && pageField.id === cell.fieldId && !MemoCreateSchema.shape.title.safeParse(value).success) {
      setSaveError(t("structuredTable.pageTitleLimit"));
      return;
    }
    const targetField = current.fields.find((item) => item.id === cell.fieldId);
    const targetRecord = current.records.find((item) => item.id === cell.recordId);
    const currentText = targetField && targetRecord ? displayCell(targetField, targetRecord.cells[cell.fieldId] ?? null) : null;
    setSaveError(null);
    if (currentText !== null && value === currentText) {
      setEditing(null);
      editingRef.current = null;
      return;
    }
    editRecord(table => updateTableCell(table, cell.recordId, cell.fieldId, value));
    setEditing(null);
    editingRef.current = null;
  };

  const acknowledgeUploads = (saved: TableDocument) => {
    const pending = pendingUploadIdsRef.current;
    if (!pending.size) return;
    const savedIds = listTableAttachmentResourceIds(saved);
    const current = documentRef.current;
    const currentIds = current && current !== saved ? listTableAttachmentResourceIds(current) : savedIds;
    for (const id of acknowledgeTableUploads(pending, savedIds, currentIds)) {
      void repository.deleteResource(id).catch(() => undefined);
    }
  };

  const saveDraft = async () => {
    const currentMemo = memoRef.current;
    const currentDocument = documentRef.current;
    if (!currentDocument || readOnly || savingRef.current) return false;
    if (editingRef.current) commitEditing(draftRef.current);
    if (editingRef.current) return false;
    const nextDocument = documentRef.current;
    if (!nextDocument) return false;
    const next = { title: titleRef.current, document: nextDocument };
    if (isSameDraft(savedDraftRef.current, next)) {
      acknowledgeUploads(nextDocument);
      setDirty(false);
      return true;
    }
    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    setSaveFailed(false);
    try {
      const { fallback, markdown } = markdownFor(nextDocument);
      const acknowledged = acknowledgedMemoRef.current;
      const base = acknowledged?.id === currentMemo.id && acknowledged.revision === currentMemo.revision
        && acknowledged.contentHash === currentMemo.contentHash ? acknowledged : currentMemo;
      const result = await repository.updateMemo(currentMemo, {
        expectedRevision: currentMemo.revision,
        expectedContentHash: currentMemo.contentHash,
        editSessionId: createLocalEditSession(currentMemo).id,
        title: next.title,
        contentJson: markdownToDoc(fallback),
        contentMarkdown: markdown,
        tags: currentMemo.tags,
        tableBase: tableSyncBase(base),
      });
      if (result.memo !== currentMemo) supersededMemoRef.current = currentMemo;
      memoRef.current = retainNewerStructuredMemoSyncBase(result.memo, memoRef.current);
      savedDraftRef.current = next;
      acknowledgeUploads(nextDocument);
      const hasNewChanges = titleRef.current !== next.title || documentRef.current !== next.document;
      setDirty(hasNewChanges);
      if (!hasNewChanges) await onSaved(result.memo, Boolean(getTablePageField(nextDocument) || getTablePageField(parsed)));
      return true;
    } catch (error) {
      setSaveFailed(true);
      setSaveError(error instanceof Error ? error.message : t("structuredTable.saveError"));
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  const save = () => {
    if (savingRef.current && pendingSave.current) return pendingSave.current;
    const request = saveDraft();
    pendingSave.current = request;
    return request;
  };
  saveRef.current = () => { void save(); };

  const openPage = async (recordId: string) => {
    if (readOnly || !onOpenPage || openingRef.current) return;
    openingRef.current = true;
    setOpening(recordId);
    setSaveError(null);
    try {
      if (savingRef.current) await pendingSave.current;
      if (await save()) await onOpenPage(memo.id, recordId);
    } catch (error) {
      const code = error instanceof ApiRequestError ? error.code : null;
      setSaveError(code === "row_page_trashed" ? t("structuredTable.pageTrashed")
        : code === "row_page_offline" ? t("structuredTable.pageOffline")
        : code === "row_page_pending" ? t("structuredTable.unsaved")
        : error instanceof ApiRequestError && (error.status === 401 || error.status === 403) ? t("noteLinkPicker.cardForbidden")
        : error instanceof ApiRequestError && error.status >= 500 ? t("login.instanceServerError")
        : code === "row_page_title_invalid" ? t("structuredTable.pageTitleLimit") : t("workspaceDialogs.openMemoFailed"));
    } finally {
      setOpening(null);
      openingRef.current = false;
    }
  };

  useEffect(() => {
    if (readOnly || !dirty || saving || saveFailed || editing) return;
    const timer = window.setTimeout(() => saveRef.current(), EDITOR_LOCAL_SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [dirty, editing, readOnly, saveFailed, saving]);

  const views = useMemo(() => document ? getTableViews(document) : [], [document]);
  const activeView = views.find((view) => view.id === selectedViewId) ?? views[0];
  const [weekRevision, refreshWeek] = useState(0);
  const relativeWeek = activeView?.filters.some((filter) => filter.operator === "thisWeek") ?? false;
  useEffect(() => {
    if (!relativeWeek) return;
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (7 - (now.getDay() + 6) % 7));
    const timer = window.setTimeout(() => refreshWeek((value) => value + 1), next.getTime() - now.getTime());
    return () => window.clearTimeout(timer);
  }, [weekRevision, relativeWeek]);
  const [dayRevision, refreshDay] = useState(0);
  const usesToday = useMemo(
    () => Object.values(document?.computed ?? {}).some(formulaUsesToday),
    [document?.computed],
  );
  useEffect(() => {
    if (!usesToday) return;
    const now = new Date();
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const timer = window.setTimeout(() => refreshDay((value) => value + 1), Math.max(1000, nextMidnight.getTime() - now.getTime()));
    return () => window.clearTimeout(timer);
  }, [dayRevision, usesToday]);
  const visibleRecords = useMemo(() => {
    if (!document || !activeView) return [];
    const records = document.computed ? document.records.map(row => tableDisplayRecord(document, row)) : document.records;
    const viewed = applyTableView(document, records, activeView);
    return searchQuery.trim() ? filterTableRecordsBySearch(document.fields, viewed, searchQuery) : viewed;
  }, [activeView, dayRevision, document, searchQuery, weekRevision]);
  const previousRequestedViewIdRef = useRef<string | null | undefined>(requestedViewId);
  useEffect(() => {
    if (views.length === 0) return;
    const defaultViewId = views[0].id;
    if (previousRequestedViewIdRef.current !== requestedViewId) {
      previousRequestedViewIdRef.current = requestedViewId;
      const nextId = requestedViewId && views.some((view) => view.id === requestedViewId)
        ? requestedViewId
        : defaultViewId;
      setSelectedViewId(nextId);
      try { window.localStorage.setItem(viewSelectionKey(memo.id), nextId); } catch { /* device preference only */ }
      const canonical = nextId !== defaultViewId ? nextId : null;
      if ((requestedViewId ?? null) !== canonical) {
        onSelectViewId?.(canonical, { userInitiated: false });
      }
      return;
    }
    const resolved = activeView?.id ?? defaultViewId;
    const canonical = resolved !== defaultViewId ? resolved : null;
    if ((requestedViewId ?? null) !== canonical) {
      onSelectViewId?.(canonical, { userInitiated: false });
    }
  }, [activeView?.id, memo.id, onSelectViewId, requestedViewId, views]);

  const selectView = (id: string) => {
    setSelectedViewId(id);
    try { window.localStorage.setItem(viewSelectionKey(memo.id), id); } catch { /* device preference only */ }
    const defaultViewId = views[0]?.id ?? null;
    const canonical = defaultViewId && id !== defaultViewId ? id : null;
    previousRequestedViewIdRef.current = canonical;
    onSelectViewId?.(canonical, { userInitiated: true });
  };
  const commitDefinition = async (next: TableDocument, selected: string) => {
    const current = documentRef.current;
    if (!current || readOnly) return false;
    if (!parseTableDocumentJson(JSON.stringify({ ...next, records: [] }), true)) throw new Error(t("calculations.invalid"));
    const currentLayouts = new Set(getTableViews(current).map(view => view.layout?.type).filter(Boolean));
    const introducedExtendedLayouts = [...new Set(
      getTableViews(next)
        .map(view => view.layout?.type)
        .filter((type): type is TableViewExtendedLayoutType => isTableViewExtendedLayoutType(type) && !currentLayouts.has(type)),
    )];
    const introducedCapabilities = introducedTableCapabilities(current, next);
    if ((current.schemaVersion !== next.schemaVersion || introducedExtendedLayouts.length > 0 || introducedCapabilities.length > 0)
      && (!window.edgeeverDesktop?.isAvailable || getConfiguredDesktopApiBaseUrl())) {
      const health = await api.getInstanceHealth().catch(() => null);
      if (!health) throw new Error(t("structuredTable.views.connectToUpgrade"));
      if ((health.tableSchemaVersion ?? 0) < next.schemaVersion) {
        throw new Error(t("structuredTable.views.upgradeServer"));
      }
      if (introducedExtendedLayouts.some(type => !(health.tableViewLayouts ?? []).includes(type))) {
        throw new Error(t("structuredTable.views.upgradeServer"));
      }
      if (introducedCapabilities.some(cap => !(health.tableCapabilities ?? []).includes(cap))) {
        throw new Error(t("structuredTable.views.upgradeServer"));
      }
      if (documentRef.current !== current) throw new Error(t("structuredTable.views.changed"));
    }
    changeDocument(next);
    selectView(selected);
    return true;
  };
  const scrollRef = useRef<HTMLDivElement>(null);
  const [filterField, setFilterField] = useState<TableField>();
  const [inserting, setInserting] = useState(false);
  const [insert, setInsert] = useState<{ id: string; after: boolean }>();
  const selection = useTableSelectionMode({
    memoId: memo.id,
    readOnly,
    document,
    activeView,
    visibleRecords,
    editingRef,
    escapeBlocked: Boolean(inspecting || detailRecordId || activityRow || formOpen || automationOpen || addFieldOpen || insert),
    editRecord,
    confirmDelete: (count) => window.confirm(t("structuredTable.batch.confirmDelete", { count })),
  });
  const allColumns = useMemo(() => getTableViewColumns(document?.fields ?? [], activeView), [document?.fields, activeView]);
  const columns = useMemo(() => allColumns.filter(column => !column.hidden), [allColumns]);
  const gridFields = useMemo(() => {
    const byId = new Map(document?.fields.map(field => [field.id, field]));
    return columns.map(column => byId.get(column.fieldId)!);
  }, [columns, document?.fields]);
  const ghostRow = useTableGhostRow({
    memoId: memo.id,
    readOnly,
    recordLimitReached: (document?.records.length ?? 0) >= TABLE_RECORD_LIMIT,
    document,
    documentRef,
    activeView,
    gridFields,
    visibleRecords,
    searchQuery,
    editingRef,
    draftRef,
    setEditing,
    setSaveError,
    editRecord,
    attachmentUploads,
    setAttachmentUploads,
    attachmentUploadKey,
    pageTitleLimitMessage: t("structuredTable.pageTitleLimit"),
  });
  commitGhostTextRef.current = ghostRow.commitTextValue;
  const assistantMarkdown = aiAssistantOpen && document ? markdownFor(document).markdown : memo.contentMarkdown;
  const assistantLauncher = !readOnly && !aiAssistantOpen ? (
    <IconTooltip
      side="left"
      label={`${t("aiAssistant.open")} (${formatShortcutBinding(shortcutSettings.openAiAssistant)})`}
    >
      <Button
        type="button"
        variant="outline"
        size="icon"
        data-ai-assistant-launcher=""
        className={`${AI_ASSISTANT_LAUNCHER_POSITION} absolute z-30 size-11 rounded-full border-slate-200 bg-card text-slate-950 shadow-[0_8px_24px_rgba(15,23,42,0.14)] hover:bg-card hover:text-slate-950`}
        aria-label={t("aiAssistant.open")}
        onClick={() => {
          setAiSidebarOpen(true);
          if (dirty) saveRef.current();
        }}
      >
        <Sparkles className="size-5" strokeWidth={1.75} />
      </Button>
    </IconTooltip>
  ) : null;
  const assistantSidebar = (
    <AiSidebarErrorBoundary open={aiAssistantOpen} onOpenChange={setAiSidebarOpen}>
      <AiSidebar
        open={aiAssistantOpen}
        onOpenChange={setAiSidebarOpen}
        companionAvailable={companionAvailable}
        contentMarkdown={assistantMarkdown}
        memoId={memo.id}
        notebookId={memo.notebookId}
        notebookTitle={notebookOptions.find((notebook) => notebook.id === memo.notebookId)?.name}
        noteTitle={title}
        beforeCompanionApply={async () => {
          if (dirty && !(await save())) throw new Error("save failed");
          await beforeCompanionApply?.();
        }}
        onCompanionNotesChanged={onCompanionNotesChanged}
        onOpenCompanionNote={onOpenCompanionNote}
      />
    </AiSidebarErrorBoundary>
  );

  if (!document || !activeView) {
    return (
      <div className="relative flex h-full min-h-0 min-w-0 bg-transparent">
        <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-2 border-b border-[var(--workspace-divider)] px-3 py-2">
            <Button type="button" variant="ghost" size="sm" onClick={onBackToList}>
              <ChevronLeft className="h-4 w-4" />
              {t("structuredTable.back")}
            </Button>
          </div>
          <p className="p-6 text-sm text-slate-500">{t("structuredTable.unreadable")}</p>
          {assistantLauncher}
        </div>
        {assistantSidebar}
      </div>
    );
  }

  const filtered = activeView.filters.length > 0 || searchQuery.trim().length > 0;
  const countLabel = filtered
    ? t("structuredTable.recordCountFiltered", { count: visibleRecords.length, total: document.records.length })
    : t("structuredTable.recordCount", { count: document.records.length });
  const saveLabel = saveError ? saveError : saving ? t("structuredTable.saving") : dirty ? t("structuredTable.unsaved") : !readOnly && document ? t("structuredTable.saved") : "";
  const commitField = (next: TableDocument, formula = false) => commitDefinition(
    formula || document.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION ? withActivity(next, true) : next,
    activeView.id,
  );
  const editColumns = async (edit: (columns: TableViewColumn[]) => void) => {
    const current = documentRef.current;
    if (!current || readOnly) return;
    const views = getTableViews(current);
    const view = views.find(candidate => candidate.id === activeView.id);
    if (!view) return;
    const columns = getTableViewColumns(current.fields, view);
    edit(columns);
    try {
      await commitDefinition(saveTableViews(current, views.map(item => item.id === view.id ? { ...view, columns } : item)), view.id);
    } catch (error) {
      setEditError(String(error));
    }
  };
  const moveColumn: MoveColumn = (source, target, after) => {
    if (source === target) return;
    void editColumns(columns => {
      const from = columns.findIndex(column => column.fieldId === source);
      if (from < 0 || !columns.some(column => column.fieldId === target)) return;
      const [moved] = columns.splice(from, 1);
      columns.splice(columns.findIndex(column => column.fieldId === target) + Number(after), 0, moved!);
    });
  };
  const placeField = (next: TableDocument, id: string, after: boolean, formula = false) => {
    const added = next.fields.find(field => !document.fields.some(old => old.id === field.id));
    if (!added) throw new Error(t("structuredTable.fieldLimit"));
    const views = getTableViews(next).map(view => {
      if (view.id !== activeView.id) return view;
      const columns = getTableViewColumns(next.fields, view).filter(item => item.fieldId !== added.id);
      columns.splice(columns.findIndex(item => item.fieldId === id) + Number(after), 0, { fieldId: added.id });
      return { ...view, columns };
    });
    return commitField(saveTableViews(next, views), formula);
  };
  const boundFields = calculationFields(document);
  for (const view of views) for (const id of tableViewLayoutRequiredFieldIds(view.layout)) boundFields.add(id);
  const runColumnAction = async (action: ColumnAction, field: TableField, index: number) => {
    const id = field.id;
    if (action === "insertLeft" || action === "insertRight") return setInsert({ id, after: action === "insertRight" });
    if (action === "filter") return setFilterField(field);
    if (action === "left" || action === "right") {
      const after = action === "right";
      return moveColumn(id, columns[index + (after ? 1 : -1)]!.fieldId, after);
    }
    if (action === "remove") {
      if (window.confirm(t("structuredTable.columnMenu.confirm", { name: field.name }))) await commitField(removeTableField(document, id));
      return;
    }
    if (action === "copy") {
      const copyId = createTableId("fld");
      let name = "";
      for (let i = 1; ; i++) {
        const suffix = " " + t("structuredTable.columnMenu.suffix") + (i === 1 ? "" : " " + i);
        name = field.name.slice(0, FIELD_NAME_LIMIT - suffix.length) + suffix;
        if (!document.fields.some(item => item.name.toLocaleLowerCase() === name.toLocaleLowerCase())) break;
      }
      const next = addTableField(document, { ...field, id: copyId, name, page: undefined });
      const formula = document.computed?.[id];
      if (Object.hasOwn(document.computed ?? {}, id)) next.computed = { ...document.computed, [copyId]: formula! };
      else next.records = next.records.map(row => ({ ...row, cells: { ...row.cells, [copyId]: row.cells[id] ?? null } }));
      await placeField(next, id, true);
      return;
    }
    if (action === "asc" || action === "desc" || action === "unsort") {
      const sorts = activeView.sorts.filter(sort => sort.fieldId !== id);
      if (action !== "unsort") sorts.unshift({ fieldId: id, direction: action });
      const next = views.map(view => view.id === activeView.id ? { ...view, sorts } : view);
      await commitDefinition(saveTableViews(document, next), activeView.id);
      return;
    }
    await editColumns(items => {
      for (let i = 0; i < items.length; i++) {
        const item = items[i]!;
        if (action === "freeze" || action === "unfreeze") {
          items[i] = { ...item, freezeEnd: action === "freeze" && item.fieldId === id };
        } else if (item.fieldId === id) {
          if (action === "hide") items[i] = { ...item, hidden: true, freezeEnd: false };
          if (action === "reset") items[i] = { ...item, width: undefined };
          if (action === "fit") items[i] = { ...item, width: fitColumn(field, visibleRecords) };
        }
      }
    });
  };
  const recordLimitReached = document.records.length >= TABLE_RECORD_LIMIT;
  const uniqueFieldName = (fields: readonly TableField[], baseName: string) => {
    const taken = new Set(fields.map((field) => field.name.toLocaleLowerCase()));
    if (!taken.has(baseName.toLocaleLowerCase())) return baseName;
    for (let suffix = 2; ; suffix += 1) {
      const candidate = `${baseName} ${suffix}`.slice(0, FIELD_NAME_LIMIT);
      if (!taken.has(candidate.toLocaleLowerCase())) return candidate;
    }
  };
  const addCoverFieldForGallery = () => {
    if (readOnly || document.fields.length >= TABLE_FIELD_LIMIT) return;
    const coverId = createTableId("fld");
    const coverName = uniqueFieldName(document.fields, t("structuredTable.starterFields.cover"));
    const withField = addTableField(document, { id: coverId, name: coverName, type: "attachment" });
    const nextViews = getTableViews(withField).map((view) =>
      view.id === activeView.id && view.layout?.type === "gallery"
        ? { ...view, layout: { ...view.layout, coverFieldId: coverId } }
        : view,
    );
    void commitField(saveTableViews(withField, nextViews)).catch((error) => setEditError(String(error)));
  };
  const uploadGalleryCover = async (recordId: string, file: File) => {
    if (readOnly || uploadingCoverRecordId) return;
    setUploadingCoverRecordId(recordId);
    setEditError(null);
    try {
      const { resource } = await repository.uploadMemoResource(memo.id, file);
      const attachment: TableAttachment = {
        resourceId: resource.id,
        filename: resource.filename || file.name,
        mimeType: resource.mimeType || file.type || "image/png",
        byteSize: resource.byteSize ?? file.size,
      };
      const current = documentRef.current;
      if (!current || !current.records.some((row) => row.id === recordId)) {
        void repository.deleteResource(resource.id).catch(() => undefined);
        return;
      }
      let working = current;
      const currentViews = getTableViews(working);
      const currentView = currentViews.find((view) => view.id === activeView.id) ?? currentViews[0];
      let coverFieldId: string;
      const boundCover = currentView?.layout?.type === "gallery" ? currentView.layout.coverFieldId : undefined;
      const existingAttachmentField = (boundCover && working.fields.find((field) => field.id === boundCover && field.type === "attachment"))
        ?? working.fields.find((field) => field.type === "attachment");
      if (existingAttachmentField) {
        coverFieldId = existingAttachmentField.id;
        if (currentView?.layout?.type === "gallery" && currentView.layout.coverFieldId !== coverFieldId) {
          working = saveTableViews(
            working,
            currentViews.map((view) => view.id === currentView.id && view.layout?.type === "gallery"
              ? { ...view, layout: { ...view.layout, coverFieldId } }
              : view),
          );
        }
      } else {
        if (working.fields.length >= TABLE_FIELD_LIMIT) {
          void repository.deleteResource(resource.id).catch(() => undefined);
          setEditError(t("structuredTable.fieldLimit"));
          return;
        }
        coverFieldId = createTableId("fld");
        const coverName = uniqueFieldName(working.fields, t("structuredTable.starterFields.cover"));
        working = addTableField(working, { id: coverFieldId, name: coverName, type: "attachment" });
        if (currentView?.layout?.type === "gallery") {
          working = saveTableViews(
            working,
            getTableViews(working).map((view) => view.id === currentView.id && view.layout?.type === "gallery"
              ? { ...view, layout: { ...view.layout, coverFieldId } }
              : view),
          );
        }
      }
      const targetRow = working.records.find((row) => row.id === recordId);
      const existing = attachmentItems(targetRow?.cells[coverFieldId] ?? null)
        .filter((item) => item.resourceId !== attachment.resourceId)
        .slice(0, TABLE_ATTACHMENT_LIMIT - 1);
      const next = updateTableCell(withActivity(working), recordId, coverFieldId, [attachment, ...existing]);
      pendingUploadIdsRef.current.add(resource.id);
      changeDocument(next);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : t("structuredTable.saveError"));
    } finally {
      setUploadingCoverRecordId(null);
    }
  };
  const enableRowPagesFromList = () => {
    if (readOnly) return;
    const candidate = document.fields.find((field) => field.type === "text" && !Object.hasOwn(document.computed ?? {}, field.id));
    if (!candidate) return;
    void commitField(setTablePageField(document, candidate.id)).catch((error) => setEditError(String(error)));
  };
  const addNumberFieldForChart = () => {
    if (readOnly || document.fields.length >= TABLE_FIELD_LIMIT) return;
    const numberId = createTableId("fld");
    const numberName = uniqueFieldName(document.fields, t("structuredTable.starterFields.numberDefault"));
    void commitField(addTableField(document, { id: numberId, name: numberName, type: "number" })).catch((error) => setEditError(String(error)));
  };

  const refreshBlocked = refreshing || saving || dirty || Boolean(editing) || isLocalMemoId(memo.id);
  const refreshTable = async () => {
    if (refreshBlocked || refreshingRef.current) return;
    refreshingRef.current = true;
    setRefreshing(true);
    setSaveError(null);
    try {
      const latest = (await api.getMemo(memo.id)).memo;
      if (latest.revision < memoRef.current.revision) return;
      const next = parseTableDocument(latest.contentMarkdown);
      if (!next) {
        setSaveError(t("structuredTable.unreadable"));
        return;
      }
      const nextTitle = latest.title ?? "";
      setTitle(nextTitle);
      titleRef.current = nextTitle;
      setDocument(next);
      setUndoState(EMPTY_TABLE_UNDO_STATE);
      selection.clearSelection();
      setEditError(null);
      documentRef.current = next;
      savedDraftRef.current = { title: nextTitle, document: next };
      setDirty(false);
      setSaveFailed(false);
      setEditing(null);
      editingRef.current = null;
      memoRef.current = latest;
      await onSaved(latest).catch(() => undefined);
    } catch (error) {
      setSaveError(error instanceof Error && error.message ? error.message : t("structuredTable.refreshError"));
    } finally {
      refreshingRef.current = false;
      setRefreshing(false);
    }
  };

  const addOptionToField = (fieldId: string, option: string) => {
    const current = documentRef.current;
    if (!current || readOnly) return;
    const target = current.fields.find((item) => item.id === fieldId);
    const cleaned = option.replace(/\s+/g, " ").trim().slice(0, FIELD_NAME_LIMIT);
    if (!target || !isSelectLikeFieldType(target.type) || !cleaned) return;
    const existing = target.options ?? [];
    if (existing.length >= TABLE_OPTION_LIMIT || existing.includes(cleaned)) return;
    changeDocument(updateTableField(current, fieldId, { options: [...existing, cleaned] }), true);
  };

  const renderRecordCell = (field: TableField, record: TableRecord) => (
    <RecordCell
      field={field}
      record={record}
      active={editing?.recordId === record.id && editing.fieldId === field.id}
      inspecting={inspecting?.recordId === record.id && inspecting.fieldId === field.id}
      readOnly={readOnly || Object.hasOwn(document.computed ?? {}, field.id)}
      reserveTrailingDetailSlot={gridFields[0]?.id === field.id}
      memoId={memo.id}
      repository={repository}
      onCreateOption={isSelectLikeFieldType(field.type) ? (option) => addOptionToField(field.id, option) : undefined}
      onAdd={(attachment) => {
        const current = documentRef.current;
        const rowRecord = current?.records.find((item) => item.id === record.id);
        const existing = attachmentItems(rowRecord?.cells[field.id] ?? null);
        if (!current || !rowRecord || !current.fields.some((candidate) => candidate.id === field.id && candidate.type === "attachment")
          || existing.length >= TABLE_ATTACHMENT_LIMIT || existing.some((item) => item.resourceId === attachment.resourceId)) return false;
        try {
          changeDocument(updateTableCell(withActivity(current), record.id, field.id, [...existing, attachment]));
          return true;
        } catch (error) {
          setEditError(String(error));
          return false;
        }
      }}
      onRemove={(resourceId) => {
        const current = documentRef.current;
        const rowRecord = current?.records.find((item) => item.id === record.id);
        if (!current || !rowRecord) return;
        let next: TableDocument;
        try {
          next = updateTableCell(withActivity(current), record.id, field.id,
            attachmentItems(rowRecord.cells[field.id] ?? null).filter((item) => item.resourceId !== resourceId));
          changeDocument(next);
        } catch (error) {
          setEditError(String(error));
          return;
        }
        // The active snapshot may still need this file. Its acknowledgement
        // will either transfer ownership or retire the abandoned upload.
        if (!savingRef.current && pendingUploadIdsRef.current.has(resourceId)
          && !listTableAttachmentResourceIds(next).has(resourceId)) {
          pendingUploadIdsRef.current.delete(resourceId);
          void repository.deleteResource(resourceId).catch(() => undefined);
        }
      }}
      onUploaded={(resourceId) => pendingUploadIdsRef.current.add(resourceId)}
      uploadState={field.type === "attachment" ? attachmentUploads.get(attachmentUploadKey(record.id, field.id)) : undefined}
      onUploadState={(state) => {
        const key = attachmentUploadKey(record.id, field.id);
        setAttachmentUploads((current) => {
          const next = new Map(current);
          if (state === undefined) next.delete(key);
          else next.set(key, state);
          return next;
        });
      }}
      onEdit={(cell) => {
        editingRef.current = cell;
        if (cell) draftRef.current = displayCell(field, record.cells[field.id] ?? null);
        setEditing(cell);
      }}
      onInspect={setInspecting}
      onCommit={commitEditing}
      onDraft={(value) => { draftRef.current = value; }}
      onChange={value => editRecord(table => updateTableCell(table, record.id, field.id, value))}
    />
  );

  const renderPageTitle = (field: TableField, record: TableRecord) => {
    const label = displayCell(field, record.cells[field.id] ?? null);
    const isFirstColumn = gridFields[0]?.id === field.id;
    return (
      <div className={`group/page flex items-center gap-1 ${isFirstColumn ? "group-hover/row:pr-7 group-focus-within/row:pr-7" : ""}`}>
        <button type="button" disabled={!!opening} onClick={() => void openPage(record.id)}
          data-row-page-link=""
          className="grid-hit grid-text-button flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 text-left text-[13px] text-slate-800 focus-visible:ring-2 focus-visible:ring-slate-900/15">
          <FileText aria-hidden="true" className="size-3.5 shrink-0 text-slate-300 transition-colors group-hover/page:text-slate-600 dark:text-slate-400/45 dark:group-hover/page:text-slate-700" />
          <span className="grid-cell-text truncate font-medium decoration-slate-300 underline-offset-4 group-hover/page:underline">{opening === record.id ? "…" : label.trim() || t("common.untitledMemo")}</span>
        </button>
        <IconTooltip label={t("structuredTable.editPageTitle")}>
          <Button type="button" size="icon" variant="ghost" className="relative z-[1] size-7 shrink-0 text-slate-400 hover:text-slate-800 md:opacity-0 md:group-hover/page:opacity-100 md:focus-visible:opacity-100"
            aria-label={t("structuredTable.editPageTitle")}
            onClick={() => {
              const nextCell = { recordId: record.id, fieldId: field.id };
              editingRef.current = nextCell;
              draftRef.current = label;
              setEditing(nextCell);
            }}>
            <Pencil className="size-3.5" />
          </Button>
        </IconTooltip>
      </div>
    );
  };

  const updateColumnSummary = (fieldId: string, summary: TableSummaryType) => {
    void editColumns((items) => {
      const idx = items.findIndex((item) => item.fieldId === fieldId);
      if (idx < 0) return;
      if (summary === "none") {
        const { summary: _removed, ...rest } = items[idx]!;
        items[idx] = rest;
      } else {
        items[idx] = { ...items[idx]!, summary };
      }
    });
  };
  const updateGroupBy = (groupBy: TableViewGroup | undefined) => {
    const next = views.map((view) => {
      if (view.id !== activeView.id) return view;
      const { groupBy: _old, ...rest } = view;
      return groupBy ? { ...rest, groupBy } : rest;
    });
    void commitDefinition(saveTableViews(document, next), activeView.id).catch((error) => setEditError(String(error)));
  };
  const insertAdjacentRecord = (anchorId: string, after: boolean) => {
    const anchorIndex = document.records.findIndex((row) => row.id === anchorId);
    if (anchorIndex < 0) return;
    editRecord((table) => insertTableRecordAt(table, anchorIndex + (after ? 1 : 0)));
  };
  const duplicateOneRecord = (recordId: string) => {
    editRecord((table) => duplicateTableRecord(table, recordId));
  };
  const deleteOneRecord = (recordId: string) => {
    editRecord((table) => removeTableRecord(table, recordId));
    selection.removeSelectedRecord(recordId);
  };
  const addRecordAndOpenDetail = () => {
    if (readOnly || recordLimitReached) return;
    const newId = createTableId("rec");
    const seedCells = buildViewFilterSeedCells(document, activeView);
    if (editRecord((table) => addTableRecord(table, newId, seedCells))) {
      setDetailRecordId(newId);
    }
  };
  const hasInlineCreateSurface =
    ghostRow.showGhostRow
    || (!readOnly && !recordLimitReached && (activeView.layout?.type === "gallery" || activeView.layout?.type === "list"));

  return (
    <div className="relative flex h-full min-h-0 min-w-0 overflow-clip bg-transparent">
    <div className="relative flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <header className="shrink-0 bg-transparent">
        <div className={MEMO_EDITOR_TOP_ROW_CLASS_NAME}>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 px-4 sm:flex-nowrap">
            <MemoEditorTopRowLeading
              mobileBackButton={(
                <IconTooltip label={t("structuredTable.back")}>
                  <Button type="button" variant="ghost" size="icon" className="lg:hidden" aria-label={t("structuredTable.back")} onClick={onBackToList}>
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                </IconTooltip>
              )}
              titleInput={(
                <MemoTitleInput
                  className="w-full min-w-0 px-2"
                  ariaLabel={t("structuredTable.title")}
                  placeholder={t("structuredTable.title")}
                  readOnly={readOnly}
                  value={title}
                  onValueChange={(value) => {
                    setTitle(value);
                    titleRef.current = value;
                    if (documentRef.current) setDirty(value !== savedDraftRef.current?.title || documentRef.current !== savedDraftRef.current?.document);
                  }}
                />
              )}
            />
          </div>
          <div className="flex shrink-0 items-center gap-1 pr-1 sm:gap-1.5 sm:pr-2">
            <span className="hidden whitespace-nowrap text-xs text-slate-400 sm:inline">{countLabel}</span>
            {saveLabel ? <span className={saveError ? "whitespace-nowrap text-xs text-rose-600" : "whitespace-nowrap text-xs text-slate-400"}>{saveLabel}</span> : null}
            {formAccepting && !readOnly && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1.5 rounded-full border-[var(--workspace-divider)] bg-card px-2.5 text-xs font-medium text-slate-700 hover:bg-workspace-hover hover:text-slate-900"
                    onClick={() => setFormOpen(true)}
                  >
                    <span aria-hidden="true" className="size-1.5 rounded-full bg-slate-700" />
                    {t("structuredTable.formLive")}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("structuredTable.formLiveTooltip")}</TooltipContent>
              </Tooltip>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-slate-500 hover:bg-workspace-selection/55 hover:text-slate-900"
                    disabled={refreshBlocked}
                    aria-label={t("structuredTable.refresh")}
                    onClick={() => { void refreshTable(); }}
                  >
                    <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent>{t(dirty || editing ? "structuredTable.unsaved" : "structuredTable.refreshTooltip")}</TooltipContent>
            </Tooltip>
            <TableHeaderMoreMenu
              document={document}
              records={visibleRecords}
              view={activeView}
              title={title}
              readOnly={readOnly}
              formAccepting={formAccepting}
              onOpenForm={() => setFormOpen(true)}
              onError={setEditError}
            />
          </div>
        </div>
      </header>
      {addFieldOpen && (
        <Dialog open onOpenChange={(open) => { if (!open) setAddFieldOpen(false); }}>
          <DialogContent className="max-w-sm" showCloseButton={false} aria-describedby={undefined}>
            <DialogTitle>{t("structuredTable.addField")}</DialogTitle>
            <FieldEditor document={document} close={() => setAddFieldOpen(false)} commit={commitField} />
            <Button type="button" variant="ghost" onClick={() => setAddFieldOpen(false)}>
              {t("structuredTable.views.cancel")}
            </Button>
          </DialogContent>
        </Dialog>
      )}
      {insert && <Dialog open onOpenChange={open => { if (!open && !inserting) setInsert(undefined); }}>
        <DialogContent className="max-w-sm" showCloseButton={false} aria-describedby={undefined}>
          <DialogTitle>{t(insert.after ? "structuredTable.columnMenu.insertRight" : "structuredTable.columnMenu.insertLeft")}</DialogTitle>
          <fieldset className="min-w-0 space-y-2" disabled={inserting} aria-busy={inserting}>
            <FieldEditor document={document} close={() => setInsert(undefined)}
              commit={async (next, formula) => {
                setInserting(true);
                try {
                  if (!await placeField(next, insert.id, insert.after, formula)) throw new Error(t("structuredTable.views.changed"));
                  return true;
                } finally { setInserting(false); }
              }} />
          </fieldset>
          <Button variant="ghost" disabled={inserting} onClick={() => setInsert(undefined)}>
            {t("structuredTable.views.cancel")}
          </Button>
        </DialogContent>
      </Dialog>}
      <TableViewControls filterField={filterField} clearFilterField={() => setFilterField(undefined)} fields={document.fields.map(field => ({ ...field, computed: Object.hasOwn(document.computed ?? {}, field.id) }))}
        views={views} active={activeView} readOnly={readOnly}
        onAddRecord={addRecordAndOpenDetail}
        recordLimitReached={recordLimitReached}
        searchQuery={searchQuery} onSearchQueryChange={setSearchQuery}
        onGroupBy={updateGroupBy}
        onSelect={selectView} onCommit={(next, selected) => commitDefinition(saveTableViews(document, next), selected)}
        onRowHeight={height => {
          const next = views.map(view => view.id === activeView.id ? { ...view, rowHeight: height } : view);
          void commitDefinition(saveTableViews(document, next), activeView.id).catch(error => setEditError(String(error)));
        }}
        columnConfig={!readOnly && activeView.layout?.type !== "chart" ? (
          <TableColumnOrder fields={gridFields} move={moveColumn}
            hidden={document.fields.filter(field => allColumns.some(column => column.fieldId === field.id && column.hidden))}
            show={id => void editColumns(items => {
              const index = items.findIndex(item => item.fieldId === id);
              if (index >= 0) items[index] = { ...items[index]!, hidden: false };
            })}
            hide={id => void editColumns(items => {
              if (items.filter(item => !item.hidden).length <= 1) return;
              const index = items.findIndex(item => item.fieldId === id);
              if (index >= 0) items[index] = { ...items[index]!, hidden: true, freezeEnd: false };
            })}
            onAddField={() => setAddFieldOpen(true)}
            addFieldDisabled={document.fields.length >= TABLE_FIELD_LIMIT} />
        ) : undefined}
        toolbarActions={!readOnly ? (
          <TableAutomationButton
            count={document.rules?.length ?? 0}
            disabled={!document.fields.some((field) => field.type !== "attachment" && field.type !== "multiSelect")}
            onClick={() => setAutomationOpen(true)}
          />
        ) : undefined}
        rightActions={!readOnly && (undoState.past.length > 0 || undoState.future.length > 0) ? <>
          {undoState.past.length > 0 && <Tooltip>
            <TooltipTrigger asChild><Button variant="ghost" size="icon-sm" className="size-7 text-slate-500 hover:bg-workspace-selection/55 hover:text-slate-900" aria-label={t("calculations.undo")}
              disabled={!!editing} onClick={handleUndo}><Undo2 className="size-3.5" /></Button></TooltipTrigger>
            <TooltipContent>{t("calculations.undo")}</TooltipContent>
          </Tooltip>}
          {undoState.future.length > 0 && <Tooltip>
            <TooltipTrigger asChild><Button variant="ghost" size="icon-sm" className="size-7 text-slate-500 hover:bg-workspace-selection/55 hover:text-slate-900" aria-label={t("calculations.redo")}
              disabled={!!editing} onClick={handleRedo}><Redo2 className="size-3.5" /></Button></TooltipTrigger>
            <TooltipContent>{t("calculations.redo")}</TooltipContent>
          </Tooltip>}
        </> : undefined} />
      {!readOnly && !activeView.layout && selection.hasSelection && (
        <TableBatchBar
          selectedCount={selection.activeSelectedIds.size}
          writableFields={document.fields.filter((field) => !Object.hasOwn(document.computed ?? {}, field.id))}
          canDuplicate={document.records.length + selection.activeSelectedIds.size <= TABLE_RECORD_LIMIT}
          onBatchEdit={selection.batchEditSelected}
          onBatchDuplicate={selection.batchDuplicateSelected}
          onBatchDelete={selection.batchDeleteSelected}
          onClearSelection={selection.clearSelection}
        />
      )}
      {detailRecordId && (
        <TableRecordDetailDialog
          document={document}
          view={activeView}
          recordId={detailRecordId}
          visibleRecordIds={visibleRecords.map((row) => row.id)}
          readOnly={readOnly}
          memoId={memo.id}
          repository={repository}
          recordLimitReached={recordLimitReached}
          openingRecordId={opening}
          onNavigate={setDetailRecordId}
          onClose={() => setDetailRecordId(null)}
          onChangeCell={(recId, fieldId, value) => editRecord((table) => updateTableCell(table, recId, fieldId, value))}
          onCreateOption={addOptionToField}
          onDuplicate={duplicateOneRecord}
          onDelete={deleteOneRecord}
          onActivity={setActivityRow}
          onOpenPage={onOpenPage ? (recId) => { void openPage(recId); } : undefined}
          onAttachmentUploaded={(resourceId) => pendingUploadIdsRef.current.add(resourceId)}
        />
      )}
      {activityRow && <TableHistoryDialog key={activityRow} document={document} recordId={activityRow}
        close={() => setActivityRow(null)} readOnly={readOnly} commit={next => commitDefinition(next, activeView.id)} />}
      {conflict && <div role="alert" className="flex flex-wrap items-center gap-2 px-3 py-1 text-sm text-destructive">
        <span>{t("calculations.conflict")}</span>
        <Button size="sm" variant="outline" disabled={adopting || dirty || saving || !!editing} onClick={async () => {
          if (!window.confirm(t("calculations.confirmCloud"))) return;
          setAdopting(true);
          setEditError(null);
          try {
            const { memo: remote } = await repository.adoptCloudMemo(memo.id);
            await onSaved(remote);
          } catch (error) {
            setEditError(String(error));
          } finally {
            setAdopting(false);
          }
        }}>{t("calculations.adoptCloud")}</Button>
      </div>}
      {desktopConflict.error && <p role="alert" className="break-words px-3 py-1 text-sm text-destructive">{desktopConflict.error.message}</p>}
      {editError && <p role="alert" className="break-words px-3 py-1 text-sm text-destructive">{editError}</p>}
      {ghostRow.hiddenCreatedRecordId && document.records.some((row) => row.id === ghostRow.hiddenCreatedRecordId) && (
        <div role="status" className="flex flex-wrap items-center gap-2 border-b border-[var(--workspace-divider)] bg-[var(--workspace-memo-list)]/70 px-4 py-1.5 text-xs text-slate-600">
          <span>{t("structuredTable.ghostRow.hiddenByFilter")}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => {
              setDetailRecordId(ghostRow.hiddenCreatedRecordId);
              ghostRow.dismissHiddenNotice();
            }}
          >
            {t("structuredTable.ghostRow.openRecord")}
          </Button>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="ml-auto size-6"
                aria-label={t("common.close")}
                onClick={ghostRow.dismissHiddenNotice}
              >
                <X className="size-3.5" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{t("common.close")}</TooltipContent>
          </Tooltip>
        </div>
      )}
      <TableFormDialog
        memoId={memo.id}
        memoTitle={title}
        fields={tableFormFields(document)}
        open={formOpen}
        onOpenChange={setFormOpen}
      />
      {!readOnly && (
        <TableCalculations
          key={memo.id}
          document={document}
          open={automationOpen}
          onOpenChange={setAutomationOpen}
          hideTrigger
          commit={next => commitDefinition(withActivity(next, true), activeView.id)}
        />
      )}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
        {activeView.layout?.type === "board" || activeView.layout?.type === "calendar" ? (
          <TableLayout
            onActivity={setActivityRow}
            key={activeView.id}
            layout={activeView.layout}
            fields={document.fields}
            viewColumns={activeView.columns}
            records={visibleRecords}
            readOnly={readOnly || Object.hasOwn(document.computed ?? {}, activeView.layout.fieldId)}
            onMove={(id, value) => editRecord(table => updateTableCell(
              table,
              id,
              (activeView.layout as Extract<TableViewLayout, { type: "board" | "calendar" }>).fieldId,
              value,
            ))}
            onAddRecordInLane={!recordLimitReached ? (value) => {
              const newId = createTableId("rec");
              const fieldId = (activeView.layout as Extract<TableViewLayout, { type: "board" | "calendar" }>).fieldId;
              if (editRecord((table) => addTableRecord(table, newId, value ? { [fieldId]: value } : {}))) {
                setDetailRecordId(newId);
              }
            } : undefined}
            onOpenRecord={setDetailRecordId}
            onOpenPage={onOpenPage ? (recordId) => { void openPage(recordId); } : undefined}
            openingRecordId={opening}
          />
        ) : activeView.layout?.type === "gallery" ? (
          <TableGalleryView
            key={activeView.id}
            layout={activeView.layout}
            fields={document.fields}
            viewColumns={activeView.columns}
            records={visibleRecords}
            readOnly={readOnly}
            onActivity={setActivityRow}
            onUpdateLayout={(nextLayout) => {
              const next = views.map(view => view.id === activeView.id ? { ...view, layout: nextLayout } : view);
              void commitDefinition(saveTableViews(document, next), activeView.id).catch(error => setEditError(String(error)));
            }}
            onAddCoverField={document.fields.length < TABLE_FIELD_LIMIT ? addCoverFieldForGallery : undefined}
            onUploadCover={uploadGalleryCover}
            uploadingRecordId={uploadingCoverRecordId}
            onOpenRecord={setDetailRecordId}
            onOpenPage={onOpenPage ? (recordId) => { void openPage(recordId); } : undefined}
            onAddRecord={!readOnly && !recordLimitReached ? addRecordAndOpenDetail : undefined}
            openingRecordId={opening}
          />
        ) : activeView.layout?.type === "list" ? (
          <TableListView
            key={activeView.id}
            fields={document.fields}
            viewColumns={activeView.columns}
            records={visibleRecords}
            readOnly={readOnly}
            onActivity={setActivityRow}
            onEnableRowPages={enableRowPagesFromList}
            onOpenRecord={setDetailRecordId}
            onOpenPage={onOpenPage ? (recordId) => { void openPage(recordId); } : undefined}
            onAddRecord={!readOnly && !recordLimitReached ? addRecordAndOpenDetail : undefined}
            openingRecordId={opening}
          />
        ) : activeView.layout?.type === "chart" ? (
          <TableChartView
            key={activeView.id}
            layout={activeView.layout}
            fields={document.fields}
            records={visibleRecords}
            readOnly={readOnly}
            onUpdateLayout={(nextLayout) => {
              const next = views.map(view => view.id === activeView.id ? { ...view, layout: nextLayout } : view);
              void commitDefinition(saveTableViews(document, next), activeView.id).catch(error => setEditError(String(error)));
            }}
            onAddNumberField={document.fields.length < TABLE_FIELD_LIMIT ? addNumberFieldForChart : undefined}
          />
        ) : (
          <TableGridView
            memoId={memo.id}
            document={document}
            activeView={activeView}
            rows={visibleRecords}
            columns={columns}
            gridFields={gridFields}
            boundFields={boundFields}
            readOnly={readOnly}
            recordLimitReached={recordLimitReached}
            scrollRef={scrollRef}
            editingRecordId={editing?.recordId}
            editingFieldId={editing?.fieldId}
            inspectingRecordId={inspecting?.recordId}
            selectedIds={selection.activeSelectedIds}
            onToggleSelect={selection.toggleSelectRecord}
            onToggleSelectAll={selection.toggleSelectAllVisible}
            onMoveColumn={moveColumn}
            onResizeColumn={(fieldId, width) => {
              void editColumns((items) => {
                const idx = items.findIndex((item) => item.fieldId === fieldId);
                if (idx >= 0) items[idx] = { ...items[idx]!, width };
              });
            }}
            onColumnAction={(action, field, index) => { void runColumnAction(action, field, index).catch(error => setEditError(String(error))); }}
            onChangeSummary={updateColumnSummary}
            onReorderRow={(sourceId, targetId, after) => editRecord((table) => reorderTableRecord(table, sourceId, targetId, after))}
            onOpenDetail={setDetailRecordId}
            onInsertAbove={(recordId) => insertAdjacentRecord(recordId, false)}
            onInsertBelow={(recordId) => insertAdjacentRecord(recordId, true)}
            onAddInGroup={(fieldId, seedValue) => {
              const newId = createTableId("rec");
              if (editRecord((table) => addTableRecord(table, newId, seedValue !== undefined ? { [fieldId]: seedValue } : {}))) {
                setDetailRecordId(newId);
              }
            }}
            onDuplicate={duplicateOneRecord}
            onActivity={setActivityRow}
            onDelete={deleteOneRecord}
            onCellKeyDown={handleCellTab}
            renderHeader={(field) => <FieldHeader document={document} field={field} readOnly={readOnly} commit={commitField} />}
            renderAddFieldHeader={!readOnly ? () => <FieldHeader document={document} readOnly={readOnly} commit={commitField} iconOnly /> : undefined}
            renderResizeHandle={(field, width, preview, commit) => (
              <ColumnResizeHandle key={memo.id} name={field.name} width={width} preview={preview} commit={commit} />
            )}
            renderCell={(field, row) =>
              field.page && onOpenPage && !readOnly && !(editing?.fieldId === field.id && editing.recordId === row.id)
                ? renderPageTitle(field, row) : renderRecordCell(field, row)
            }
            renderGhostRow={ghostRow.showGhostRow ? ({ showLeadColumn, leadSticky, sticky }) => (
              <TableGhostRow
                memoId={memo.id}
                document={document}
                gridFields={gridFields}
                showLeadColumn={showLeadColumn}
                leadSticky={leadSticky}
                sticky={sticky}
                repository={repository}
                editingFieldId={editing?.recordId === GHOST_ROW_RECORD_ID ? editing.fieldId : null}
                generation={ghostRow.generation}
                uploadStates={ghostRow.uploadStates}
                onStartEdit={ghostRow.startEdit}
                onCancelEdit={ghostRow.cancelEdit}
                onDraft={(value) => { draftRef.current = value; }}
                onCommitText={ghostRow.commitTextValue}
                onPromote={(field, value) => { ghostRow.promote(field, value); }}
                onCreateOption={addOptionToField}
                onAddAttachment={ghostRow.addAttachment}
                onUploadedAttachment={(resourceId) => pendingUploadIdsRef.current.add(resourceId)}
                onAttachmentUploadState={ghostRow.setAttachmentUploadState}
                onCellKeyDown={ghostRow.handleCellKeyDown}
              />
            ) : undefined}
            pendingFocusCell={ghostRow.pendingFocusCell}
            onClearPendingFocus={ghostRow.clearPendingFocus}
          />
        )}
        {visibleRecords.length === 0 && activeView.layout?.type !== "chart" && (filtered || !hasInlineCreateSurface) ? (
          <p className="px-4 py-8 text-sm text-slate-500">{filtered ? t("structuredTable.noMatches") : t("structuredTable.empty")}</p>
        ) : null}
      </div>
      {assistantLauncher}
    </div>
    {assistantSidebar}
    </div>
  );
};

export default TableEditorPane;
