import { useRelationOptions, useRelations, useTargetFields } from "./TableRelations";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  CalendarClock,
  CalendarDays,
  FileText,
  Hash,
  Link2,
  List,
  ListChecks,
  Paperclip,
  Plus,
  Sigma,
  SquareCheck,
  Trash2,
  Type,
} from "lucide-react";
import {
  addTableField,
  calculationFields,
  checkCalculationTypes,
  clearTableFieldCells,
  createTableId,
  hasTableFieldValues,
  setTableHistoryTracking,
  getTablePageField,
  getTableViews,
  isDateLikeFieldType,
  isSelectLikeFieldType,
  removeTableField,
  setTablePageField,
  TABLE_FIELD_LIMIT,
  TABLE_FIELD_TYPES,
  tableViewLayoutRequiredFieldIds,
  updateTableField,
  type TableCellValue,
  type TableDocument,
  type TableField,
  type TableFieldType,
  type TableRecord,
  type TableSelectColor,
} from "@edgeever/shared";
import { TableSelect, TableOption } from "./TableSelect";
import { SelectOptionsEditor, appendSelectOptionsFromText } from "./SelectOptionsEditor";
import { clampColumnWidth } from "@/components/TableAttachmentCell";
import { InlineFormula } from "@/components/TableCalculations";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export const TABLE_CONTROL_CLASS_NAME = "h-8 rounded-md border border-slate-200 bg-card px-2 text-xs text-slate-800 outline-none focus-visible:border-slate-400 focus-visible:ring-2 focus-visible:ring-slate-900/15 disabled:cursor-not-allowed disabled:opacity-50";

export const TABLE_FIELD_WIDTH = 160;

export const TABLE_FIELD_ICONS = {
  text: Type,
  number: Hash,
  checkbox: SquareCheck,
  date: CalendarDays,
  datetime: CalendarClock,
  select: List,
  multiSelect: ListChecks,
  url: Link2,
  attachment: Paperclip,
  link: Link2,
  lookup: List,
  formula: Sigma,
};

export const displayTableCell = (field: TableField, value: TableCellValue) => {
  if (field.type === "checkbox") return value === true ? "true" : "false";
  if (Array.isArray(value)) return value.map((item) => typeof item === "string" ? item : item.filename).join(", ");
  if (value === null || value === undefined || value === "") return "";
  return String(value);
};

export function fitTableColumn(field: TableField, rows: TableRecord[]) {
  const ctx = window.document.createElement("canvas").getContext("2d");
  if (!ctx) return TABLE_FIELD_WIDTH;
  ctx.font = "14px " + getComputedStyle(window.document.body).fontFamily;
  let width = ctx.measureText(field.name).width + 64;
  for (const row of rows) {
    for (const line of displayTableCell(field, row.cells[field.id] ?? null).split("\n")) {
      width = Math.max(width, ctx.measureText(line).width + (field.type === "text" ? 44 : 80));
      if (width >= 600) return 600;
    }
  }
  return clampColumnWidth(Math.ceil(Math.min(width, 600)));
}

export type TableFieldEditorProps = {
  document: TableDocument;
  field?: TableField;
  readOnly: boolean;
  commit: (next: TableDocument, formula?: boolean) => Promise<boolean>;
};

export function TableFieldHeader({ document, field, readOnly, commit, iconOnly }: TableFieldEditorProps & { iconOnly?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [tooltipOpen, setTooltipOpen] = useState(false);
  const computed = !!field && Object.hasOwn(document.computed ?? {}, field.id);
  const Icon = !field ? Plus : TABLE_FIELD_ICONS[computed ? "formula" : field.type];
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
      <Button
        variant={field ? "ghost" : "outline"}
        size="sm"
        type="button"
        aria-label={title}
        disabled={readOnly || full}
        className={field ? "flex h-7 w-full min-w-0 justify-start gap-1.5 rounded-md px-2 text-xs font-medium text-slate-600 hover:bg-workspace-selection/55 hover:text-slate-900" : undefined}
      >
        <Icon className="size-3.5 shrink-0 text-slate-400/75" aria-hidden="true" />
        <span className="truncate">{field?.name ?? title}</span>
      </Button>
    </PopoverTrigger>
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      {trigger}
      <PopoverContent align={field ? "start" : "end"} aria-label={title} className="w-72 max-w-[calc(100vw-1rem)] space-y-2 rounded-lg border-slate-200 bg-card p-3 shadow-md">
        {open && <TableFieldEditor document={document} field={field} commit={commit} close={() => setOpen(false)} />}
      </PopoverContent>
    </Popover>
  );
}

export type EditorType = TableFieldType | "formula";

export function TableFieldEditor({ document, field, commit, close, embedded }: Omit<TableFieldEditorProps, "readOnly"> & {
  close: () => void;
  embedded?: { name: string; type: EditorType };
}) {
  const { t } = useTranslation();
  const computed = !!field && Object.hasOwn(document.computed ?? {}, field.id);
  const [draftName, setName] = useState(field?.name ?? "");
  const name = embedded?.name ?? draftName;
  const [optionList, setOptionList] = useState<string[]>(() => field?.options ? [...field.options] : []);
  const [optionColors, setOptionColors] = useState<Record<string, TableSelectColor>>(() => ({ ...field?.optionColors }));
  const [optionDraft, setOptionDraft] = useState("");
  const [autoFillNow, setAutoFillNow] = useState(Boolean(field?.autoFillNow));
  const [draftType, setType] = useState<EditorType>(computed ? "formula" : field?.type ?? "text");
  const type = embedded?.type ?? draftType;
  const instant = embedded && field && !computed && field.type === type ? field : undefined;
  const { repository, tables } = useRelations();
  const options = useRelationOptions(repository, tables[0]?.id ?? "", type === "link");
  const [targetId, setTargetId] = useState(field?.link?.targetMemoId ?? "");
  const [displayId, setDisplayId] = useState(field?.link?.displayFieldId ?? "");
  const [sourceId, setSourceId] = useState(field?.lookup?.relationFieldId ?? "");
  const [lookupId, setLookupId] = useState(field?.lookup?.targetFieldId ?? "");
  const links = document.fields.filter(item => item.link && item.id !== field?.id);
  const lookupTarget = links.find(item => item.id === sourceId)?.link?.targetMemoId;
  const targetFields = useTargetFields(document, type === "link" ? targetId : type === "lookup" ? lookupTarget ?? "" : "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const referenced = !!field && document.fields.some(f => f.lookup?.relationFieldId === field.id);
  const bound = !!field && (referenced || getTableViews(document).some(view => tableViewLayoutRequiredFieldIds(view.layout).includes(field.id))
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
    const dateLike = isDateLikeFieldType(type);
    const finalOptions = selectLike ? appendSelectOptionsFromText(optionList, optionDraft) : undefined;
    const patch = {
      name: nextName,
      type,
      ...(type === "link" ? { link: { targetMemoId: targetId, ...(displayId && { displayFieldId: displayId }) } } : {}),
      ...(type === "lookup" ? { lookup: { relationFieldId: sourceId, targetFieldId: lookupId } } : {}),
      ...(selectLike ? { options: finalOptions, optionColors } : {}),
      ...(dateLike ? { autoFillNow } : {}),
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
        checkCalculationTypes(next.fields.filter(item => item.type !== "attachment"), next.computed ?? {}, next.rules ?? []);
        if (!window.confirm(t("calculations.confirmRemoveFormula"))) return;
        void save(() => next);
      } catch (failure) {
        setError(String(failure));
      }
      return;
    }
    if (field && (type !== field.type || (type === "link" && targetId !== field.link?.targetMemoId)) &&
      hasTableFieldValues(document, field.id) && !window.confirm(t("structuredTable.fieldPanel.convert", { name: field.name }))) return;
    void save(() => {
      if (!field) return addTableField(document, { id: createTableId("fld"), ...patch });
      const base = type === "link" && targetId !== field.link?.targetMemoId ? clearTableFieldCells(document, field.id) : document;
      return updateTableField(base, field.id, patch);
    });
  };
  return (
    <>
      {!embedded && <>
      <label className="block space-y-1 text-xs text-muted-foreground">
        <span>{t("structuredTable.fieldName")}</span>
        <Input
          aria-label={t("structuredTable.fieldName")}
          value={name}
          placeholder={t("structuredTable.fieldName")}
          onChange={event => { setName(event.target.value); setError(""); }}
        />
      </label>
      <label className="block space-y-1 text-xs text-muted-foreground">
        <span>{t("structuredTable.fieldType")}</span>
        <TableSelect
          className={`${TABLE_CONTROL_CLASS_NAME} w-full`}
          aria-label={t("structuredTable.fieldType")}
          value={type}
          disabled={bound && !computed}
          onValueChange={value => { setType(value as typeof type); setError(""); }}
        >
          {[...TABLE_FIELD_TYPES, "formula" as const].map(item => {
            const Icon = TABLE_FIELD_ICONS[item];
            const label = item === "formula" ? t("calculations.textMode")
              : item === "datetime" ? t("calculations.datetime") : t("structuredTable.types." + item);
            return (
              <TableOption key={item} value={item} disabled={item === "formula" && Boolean(field?.page)}>
                <span className="flex items-center gap-2">
                  <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                  {label}
                </span>
              </TableOption>
            );
          })}
        </TableSelect>
      </label>
      </>}
      {type === "link" && <>
        <TableSelect className="w-full" value={targetId} disabled={referenced} aria-label={t("structuredTable.targetTable")}
          placeholder={t("structuredTable.targetTable")} onValueChange={id => { setTargetId(id); setDisplayId(""); }}>
          {[...tables, ...options].map(item => <TableOption value={item.id} key={item.id}>{item.title || t("structuredTable.name")}</TableOption>)}
        </TableSelect>
        {targetFields.length > 0 && <TableSelect className="w-full" value={displayId} aria-label={t("structuredTable.displayField")}
          placeholder={t("structuredTable.displayField")} onValueChange={setDisplayId}>
          {targetFields.filter(f => !f.link && !f.lookup).map(item => <TableOption key={item.id} value={item.id}>{item.name}</TableOption>)}
        </TableSelect>}
      </>}
      {type === "lookup" && <>
        <TableSelect className="w-full" value={sourceId} aria-label={t("structuredTable.types.link")} placeholder={t("structuredTable.types.link")}
          onValueChange={id => { setSourceId(id); setLookupId(""); }}>
          {links.map(item => <TableOption key={item.id} value={item.id}>{item.name}</TableOption>)}
        </TableSelect>
        <TableSelect className="w-full" value={lookupId} aria-label={t("structuredTable.targetField")} placeholder={t("structuredTable.targetField")}
          onValueChange={setLookupId}>
          {targetFields.filter(f => !f.lookup).map(item => <TableOption key={item.id} value={item.id}>{item.name}</TableOption>)}
        </TableSelect>
      </>}
      {field?.page && <p className="text-xs text-muted-foreground">{t("calculations.pageCannotBeFormula")}</p>}
      {type !== "formula" && isSelectLikeFieldType(type) && (
        <SelectOptionsEditor
          options={optionList}
          optionColors={optionColors}
          draft={optionDraft}
          onDraftChange={setOptionDraft}
          onChange={(nextOptions, nextColors) => {
            if (instant) void save(() => updateTableField(document, instant.id, { options: nextOptions, optionColors: nextColors }), true);
            setOptionList(nextOptions);
            setOptionColors(nextColors);
          }}
        />
      )}
      {type !== "formula" && isDateLikeFieldType(type) && (
        <div className="space-y-1">
          <label className={`flex h-8 items-center justify-between gap-2 rounded-md border border-slate-200/80 px-2.5 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 ${busy ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}>
            <span className="truncate">
              {type === "datetime" ? t("structuredTable.autoFillCurrentTime") : t("structuredTable.autoFillCurrentDate")}
            </span>
            <Switch
              size="sm"
              checked={autoFillNow}
              disabled={busy}
              aria-label={type === "datetime" ? t("structuredTable.autoFillCurrentTime") : t("structuredTable.autoFillCurrentDate")}
              onCheckedChange={checked => {
                setAutoFillNow(checked);
                if (instant) void save(() => updateTableField(document, instant.id, { autoFillNow: checked }), true);
              }}
            />
          </label>
          <p className="px-1 text-[11px] leading-snug text-muted-foreground">
            {t("structuredTable.autoFillCurrentHint")}
          </p>
        </div>
      )}
      {type === "formula" ? (
        <InlineFormula
          document={document}
          formulaId={field?.id ?? ""}
          name={name}
          close={close}
          commit={next => commit(next, true)}
        />
      ) : (!instant || type === "link" || type === "lookup") && (
        <div className="flex justify-end">
          <Button size="sm" disabled={busy || (type === "link" && !targetId) || (type === "lookup" && (!sourceId || !lookupId))} onClick={apply}>{t("structuredTable.views.apply")}</Button>
        </div>
      )}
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
      {instant && type !== "lookup" && (
        <label className="flex items-center justify-between gap-2 rounded-md px-2.5 py-2 text-xs hover:bg-muted">
          {t("structuredTable.fieldPanel.history")}
          <Switch size="sm" checked={!!instant.trackHistory} disabled={busy}
            aria-label={t("structuredTable.fieldPanel.history")}
            onCheckedChange={checked => void save(() => setTableHistoryTracking(document, instant.id, checked), true)} />
        </label>
      )}
      {!embedded && field && (
        <div className="border-t pt-1">
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-start"
            disabled={busy || bound || document.fields.length <= 1}
            onClick={() => void save(() => removeTableField(document, field.id))}
          >
            <Trash2 className="size-4" />
            {t("structuredTable.deleteField")}
          </Button>
        </div>
      )}
    </>
  );
}
