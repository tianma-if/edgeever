import { TableSelect, TableOption } from "./TableSelect";
import { TableConditionOptions } from "./TableConditionOptions";
import { DatePicker } from "./ui/date-picker";
import { IconTooltip } from "./editor/EditorPaneChrome";
import { useLayoutEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowDownUp,
  ArrowUp,
  BarChart3,
  CalendarDays,
  ChevronLeft,
  ChevronsUpDown,
  Filter,
  Layers,
  LayoutGrid,
  List,
  Loader2,
  MoreVertical, MoreHorizontal,
  Plus,
  Rows2,
  Rows3,
  Rows4,
  Search,
  Square,
  SquareKanban,
  Table2,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  TABLE_ROW_HEIGHTS,
  createTableId,
  isGroupableTableFieldType,
  isOptionListOperator,
  isValidTypedTableFilter,
  tableFilterNeedsValue,
  TABLE_VIEW_FILTER_LIMIT,
  TABLE_VIEW_OPERATORS,
  type NamedTableView,
  type TableField,
  type TableViewFilter,
  type TableViewGroup,
  type TableViewOperator,
  type TableViewSort,
} from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  TABLE_VIEW_PRESET_KINDS,
  buildNewTableView,
  eligibleTableViewFields,
  pickDefaultChartGroupField,
  tableViewLayoutKind,
  type TableViewFieldCandidate,
  type TableViewLayoutKind,
  type TableViewPresetKind,
} from "@/lib/table-view-presets";

type Mode = "filter" | "sort" | "copy" | "rename" | "delete";
type FilterDraft = { id: number; rule: TableViewFilter };
type Props = {
  filterField?: TableField;
  clearFilterField: () => void;
  onRowHeight: (height: typeof TABLE_ROW_HEIGHTS[number]) => void;
  onGroupBy?: (groupBy: TableViewGroup | undefined) => void;
  onAddRecord?: () => void;
  recordLimitReached?: boolean;
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
  fields: TableViewFieldCandidate[];
  views: NamedTableView[];
  active: NamedTableView;
  readOnly: boolean;
  onSelect: (id: string) => void;
  onCommit: (views: NamedTableView[], selected: string) => Promise<boolean>;
  columnConfig?: ReactNode;
  toolbarActions?: ReactNode;
  rightActions?: ReactNode;
};

const selectClass = "h-8 min-w-0 rounded-md border border-slate-200 bg-card px-2 text-xs text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15";
const newRule = (field: TableField, operator: TableViewOperator = TABLE_VIEW_OPERATORS[field.type][0]): TableViewFilter =>
  field.type === "checkbox" ? { fieldId: field.id, operator, value: false } : { fieldId: field.id, operator };

const viewLayoutIcons = {
  grid: Table2,
  board: SquareKanban,
  calendar: CalendarDays,
  gallery: LayoutGrid,
  list: List,
  chart: BarChart3,
} as const;

const viewLayoutDescriptions: Record<TableViewPresetKind, string> = {
  grid: "structuredTable.views.descGrid",
  board: "structuredTable.views.descBoard",
  calendar: "structuredTable.views.descCalendar",
  gallery: "structuredTable.views.descGallery",
  list: "structuredTable.views.descList",
  chart: "structuredTable.views.descChart",
};

function IconAction({ label, children, onClick, disabled }: {
  label: string; children: ReactNode; onClick: () => void; disabled?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={label} onClick={onClick} disabled={disabled}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function AddViewPopover({ fields, views, readOnly, onCommit }: Pick<Props, "fields" | "views" | "readOnly" | "onCommit">) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [pickedLayout, setPickedLayout] = useState<TableViewLayoutKind | null>(null);
  const [pendingTarget, setPendingTarget] = useState<string | null>(null);
  const [error, setError] = useState("");
  const busy = pendingTarget !== null;

  const reset = () => {
    setPickedLayout(null);
    setPendingTarget(null);
    setError("");
  };

  const handleOpenChange = (next: boolean) => {
    if (!next && busy) return;
    setOpen(next);
    if (!next) reset();
  };

  const createView = async (
    input:
      | { kind: "grid" }
      | { kind: "list" }
      | { kind: "gallery"; coverFieldId?: string }
      | { kind: "board" | "calendar"; fieldId: string }
      | { kind: "chart"; groupFieldId: string; dateGranularity?: "month" },
    targetKey: string,
  ) => {
    if (busy || readOnly) return;
    const defaultViewLabel = t("structuredTable.views.default");
    const baseName = t(`structuredTable.views.${input.kind}`);
    const created = input.kind === "grid"
      ? buildNewTableView({ kind: "grid", baseName, views, defaultViewLabel })
      : input.kind === "list"
        ? buildNewTableView({ kind: "list", baseName, views, defaultViewLabel })
        : input.kind === "gallery"
          ? buildNewTableView({ kind: "gallery", coverFieldId: input.coverFieldId, baseName, views, defaultViewLabel })
          : input.kind === "chart"
            ? buildNewTableView({
              kind: "chart",
              groupFieldId: input.groupFieldId,
              dateGranularity: input.dateGranularity,
              baseName,
              views,
              defaultViewLabel,
            })
            : buildNewTableView({ kind: input.kind, fieldId: input.fieldId, baseName, views, defaultViewLabel });
    setPendingTarget(targetKey);
    setError("");
    try {
      if (await onCommit([...views, created], created.id)) {
        setOpen(false);
        reset();
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t("structuredTable.saveError"));
    } finally {
      setPendingTarget(null);
    }
  };

  const handleSelectPreset = (kind: TableViewPresetKind) => {
    if (busy || readOnly) return;
    setError("");
    if (kind === "grid" || kind === "list") {
      void createView({ kind }, kind);
      return;
    }
    if (kind === "gallery") {
      const coverFieldId = eligibleTableViewFields(fields, "gallery")[0]?.id;
      void createView({ kind: "gallery", coverFieldId }, "gallery");
      return;
    }
    if (kind === "chart") {
      const defaultField = pickDefaultChartGroupField(fields);
      if (!defaultField) {
        setPickedLayout("chart");
        return;
      }
      const dateGranularity = defaultField.type === "date" || defaultField.type === "datetime" ? "month" : undefined;
      void createView({ kind: "chart", groupFieldId: defaultField.id, dateGranularity }, "chart");
      return;
    }
    const candidates = eligibleTableViewFields(fields, kind);
    if (candidates.length === 1) {
      void createView({ kind, fieldId: candidates[0]!.id }, kind);
      return;
    }
    setPickedLayout(kind);
  };

  const candidates = pickedLayout ? eligibleTableViewFields(fields, pickedLayout) : [];
  const PickedIcon = pickedLayout ? viewLayoutIcons[pickedLayout] : null;

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={`h-7 shrink-0 gap-1 rounded-md px-2 text-xs font-normal transition-colors ${
            open
              ? "bg-workspace-selection text-slate-950"
              : "text-slate-500 hover:bg-workspace-selection/55 hover:text-slate-900"
          }`}
        >
          <Plus aria-hidden="true" className="size-3.5 shrink-0" />
          <span>{t("structuredTable.views.new")}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={6}
        aria-label={t("structuredTable.views.addTitle")}
        onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }}
        onPointerDownOutside={(event) => { if (busy) event.preventDefault(); }}
        onInteractOutside={(event) => { if (busy) event.preventDefault(); }}
        className="w-[25rem] max-w-[calc(100vw-1rem)] rounded-lg border border-slate-200 bg-card p-3 text-slate-900 shadow-lg data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-1"
      >
        {pickedLayout === null ? (
          <div>
            <div className="px-1 pb-2.5">
              <p className="text-xs font-semibold text-slate-900">
                {t("structuredTable.views.addTitle")}
              </p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                {t("structuredTable.views.addSubtitle")}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {TABLE_VIEW_PRESET_KINDS.map((kind) => {
                const Icon = viewLayoutIcons[kind];
                const unavailable = (kind === "board" || kind === "calendar" || kind === "chart")
                  && eligibleTableViewFields(fields, kind).length === 0;
                const isPending = pendingTarget === kind;
                return (
                  <button
                    key={kind}
                    type="button"
                    disabled={busy}
                    onClick={() => handleSelectPreset(kind)}
                    className={`group flex items-start gap-2.5 rounded-md border border-transparent px-2.5 py-2 text-left transition-colors duration-150 hover:border-slate-200 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 dark:hover:bg-slate-200/35 ${
                      unavailable ? "text-slate-400" : "text-slate-800"
                    }`}
                  >
                    <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-slate-100/85 text-slate-600 transition-colors group-hover:bg-card group-hover:text-slate-900 dark:bg-slate-200/45">
                      {isPending
                        ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin text-slate-400" />
                        : <Icon aria-hidden="true" className="size-4 stroke-[1.7]" />}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-xs font-medium leading-tight">{t(`structuredTable.views.${kind}`)}</span>
                      <span className="line-clamp-2 text-[11px] leading-snug text-slate-500">
                        {t(viewLayoutDescriptions[kind])}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="grid gap-2">
            <div className="flex items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={busy}
                aria-label={t("structuredTable.views.back")}
                className="rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-200/40"
                onClick={() => { setPickedLayout(null); setError(""); }}
              >
                <ChevronLeft className="size-4" />
              </Button>
              {PickedIcon && <PickedIcon aria-hidden="true" className="size-3.5 shrink-0 text-slate-400" />}
              <span className="truncate text-xs font-medium text-slate-900">
                {candidates.length > 0
                  ? t(pickedLayout === "board" ? "structuredTable.views.chooseGroupField" : "structuredTable.views.chooseDateField")
                  : t(`structuredTable.views.${pickedLayout}`)}
              </span>
            </div>
            {candidates.length > 0 && (pickedLayout === "board" || pickedLayout === "calendar") ? (
              <div
                className="grid max-h-56 gap-0.5 overflow-y-auto"
                role="group"
                aria-label={t(pickedLayout === "board" ? "structuredTable.views.chooseGroupField" : "structuredTable.views.chooseDateField")}
              >
                {candidates.map((field) => {
                  const targetKey = `${pickedLayout}:${field.id}`;
                  const isPending = pendingTarget === targetKey;
                  return (
                    <button
                      key={field.id}
                      type="button"
                      disabled={busy}
                      onClick={() => { void createView({ kind: pickedLayout, fieldId: field.id }, targetKey); }}
                      className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-slate-800 transition-colors hover:bg-slate-100/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15 disabled:pointer-events-none disabled:opacity-50 dark:hover:bg-slate-200/45"
                    >
                      <span className="truncate">{field.name}</span>
                      {isPending && <Loader2 aria-hidden="true" className="size-3.5 shrink-0 animate-spin text-slate-400" />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="rounded-md bg-slate-50 px-2.5 py-2 text-xs leading-relaxed text-slate-500 dark:bg-slate-200/35">
                {t(pickedLayout === "board"
                  ? "structuredTable.views.boardNeedsField"
                  : pickedLayout === "calendar"
                    ? "structuredTable.views.calendarNeedsField"
                    : "structuredTable.views.chartNeedsField")}
              </p>
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="mt-2 rounded-lg bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
            {error}
          </p>
        )}
      </PopoverContent>
    </Popover>
  );
}

const optionValues = (rule: TableViewFilter) => (!rule.legacy && rule.values) || (rule.value ? [String(rule.value)] : []);

function FilterValue({ field, rule, onChange }: {
  field: TableField; rule: TableViewFilter; onChange: (rule: TableViewFilter) => void;
}) {
  const { t } = useTranslation();
  if (!tableFilterNeedsValue(rule.operator)) return null;
  const label = t("structuredTable.filterValue");
  const value = String(rule.value ?? "");
  const change = (next: string) => {
    if (rule.legacy) onChange({ ...rule, value: next });
    else onChange({ ...rule, value: field.type === "number" ? next === "" ? undefined : Number(next) : field.type === "checkbox" ? next === "true" : next });
  };
  if (field.type === "checkbox" && rule.operator === "eq") {
    return (
      <TableSelect className={selectClass} value={String(value === "true")} onValueChange={next => change(next)} aria-label={label}>
        <TableOption value="false">{t("structuredTable.views.unchecked")}</TableOption>
        <TableOption value="true">{t("structuredTable.views.checked")}</TableOption>
      </TableSelect>
    );
  }
  if (field.type === "select" && (rule.operator === "eq" || rule.operator === "neq" || rule.operator === "in" || rule.operator === "notIn")) {
    const operator = rule.operator === "neq" || rule.operator === "notIn" ? "notIn" : "in";
    return <TableConditionOptions field={field} label={label} values={optionValues(rule)}
      change={values => onChange({ fieldId: field.id, operator, values })} />;
  }
  if (field.type === "multiSelect" && isOptionListOperator(rule.operator)) {
    return <TableConditionOptions field={field} label={label} values={optionValues(rule)}
      change={values => onChange({ fieldId: field.id, operator: rule.operator, values })} />;
  }
  const type = field.type === "number" && (!rule.legacy || (rule.operator === "eq" && Number.isFinite(Number(value)))) ? "number"
    : (field.type === "date" || field.type === "datetime") && (!rule.legacy || (rule.operator === "eq" && /^\d{4}-\d{2}-\d{2}$/.test(value))) ? "date" : "text";
  const withTime = field.type === "datetime" && rule.operator !== "eq";
  return (
    <div className="flex min-w-0 flex-wrap gap-2">
      {type === "date" ? <DatePicker className="h-8 w-full text-xs" label={label} value={value} withTime={withTime} onChange={change} /> :
        <Input className="h-8 min-w-0 flex-1 text-xs" aria-label={label} type={type} step={type === "number" ? "any" : undefined}
          value={value} onChange={(event) => change(event.target.value)} />}
      {rule.operator === "between" && (
        <DatePicker className="h-8 w-full text-xs" label={t("structuredTable.views.endDate")} withTime={withTime}
          value={rule.endValue ?? ""} onChange={endValue => onChange({ ...rule, endValue })} />
      )}
    </div>
  );
}

function ViewDialog({ filterField, mode, fields, views, active, readOnly, onCommit, close, focusOpener }: Props & {
  mode: Mode; close: () => void; focusOpener: () => void;
}) {
  const { t } = useTranslation();
  const label = (view: NamedTableView) => view.name || t("structuredTable.views.default");
  const [name, setName] = useState(() => mode === "copy" ? t("structuredTable.views.copyName", { name: label(active) }) : mode === "rename" ? label(active) : "");
  const [match, setMatch] = useState(active.match);
  const [filters, setFilters] = useState<FilterDraft[]>(() => {
    const rules = active.filters.map((rule, id) => ({ id, rule }));
    if (filterField) rules.unshift({ id: rules.length, rule: newRule(filterField) });
    return rules;
  });
  const nextId = useRef(filters.length);
  const [sorts, setSorts] = useState(active.sorts);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const descriptionId = useId();
  const byId = new Map(fields.map((field) => [field.id, field]));
  const named = mode === "copy" || mode === "rename";
  const compact = named || mode === "delete";
  const valid = named ? Boolean(name.trim()) : mode === "filter"
    ? filters.every(({ rule }) => {
      const field = byId.get(rule.fieldId);
      return field && (rule.legacy || isValidTypedTableFilter(field, rule));
    })
    : mode === "sort" ? sorts.every((rule) => byId.has(rule.fieldId)) : views.length > 1;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!valid || busy || readOnly) return;
    let selected = active.id;
    let next: NamedTableView[];
    if (mode === "copy") {
      selected = createTableId("view");
      next = [...views, { ...active, id: selected, name }];
    } else if (mode === "delete") {
      next = views.filter((view) => view.id !== active.id);
      selected = next[Math.max(0, views.findIndex((view) => view.id === active.id) - 1)]!.id;
    } else {
      next = views.map((view) => view.id !== active.id ? view : {
        ...view, ...(mode === "filter" ? { match, filters: filters.map(({ rule }) => rule) }
          : mode === "sort" ? { sorts } : { name }),
      });
    }
    setBusy(true);
    setError("");
    try {
      if (await onCommit(next, selected)) close();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t("structuredTable.saveError"));
    } finally {
      setBusy(false);
    }
  };

  const changeFilter = (id: number, rule: TableViewFilter) => setFilters((items) => items.map((item) => item.id === id ? { id, rule } : item));
  const title = mode === "filter" || mode === "sort" ? t(`structuredTable.${mode}`) : t(`structuredTable.views.${mode}`);
  return (
    <DialogContent
      className={compact ? "w-[calc(100%-1.5rem)] max-w-sm p-4 sm:p-5" : "w-[calc(100%-1.5rem)] max-w-2xl p-4 sm:p-6"}
      showCloseButton={false}
      aria-describedby={mode === "delete" ? descriptionId : undefined}
      onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }}
      onPointerDownOutside={(event) => { if (busy) event.preventDefault(); }}
      onCloseAutoFocus={(event) => { event.preventDefault(); focusOpener(); }}
    >
      <form className="grid gap-4" onSubmit={(event) => { void submit(event); }}>
        <DialogTitle>{title}</DialogTitle>
        {named && (
          <label className="grid gap-2 text-sm">
            {t("structuredTable.views.name")}
            <Input autoFocus value={name} onChange={(event) => setName(event.target.value)} />
          </label>
        )}
        {mode === "delete" && <DialogDescription id={descriptionId}>{t("structuredTable.views.deleteConfirm", { name: label(active) })}</DialogDescription>}
        {mode === "filter" && (
          <fieldset className="grid min-w-0 gap-2" disabled={readOnly}>
            {filters.length > 0 && (
              <TableSelect className={`${selectClass} w-fit`} aria-label={t("structuredTable.views.match")}
                value={match} onValueChange={next => setMatch(next === "any" ? "any" : "all")}>
                <TableOption value="all">{t("structuredTable.views.all")}</TableOption>
                <TableOption value="any">{t("structuredTable.views.any")}</TableOption>
              </TableSelect>
            )}
            <div className="grid max-h-[45vh] min-w-0 gap-2 overflow-y-auto pr-1">
              {filters.map(({ id, rule }) => {
                const field = byId.get(rule.fieldId);
                if (!field) return null;
                const available: readonly TableViewOperator[] = TABLE_VIEW_OPERATORS[field.type];
                const current = field.type !== "select" ? rule.operator : rule.operator === "eq" ? "in" : rule.operator === "neq" ? "notIn" : rule.operator;
                const operators = available.filter(op => field.type !== "select" || (op !== "eq" && op !== "neq"));
                if (!operators.includes(current)) operators.push(current);
                return (
                  <div key={id} className="grid min-w-0 grid-cols-[1fr_1fr_auto] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.7fr)_auto]">
                    <TableSelect className={selectClass} aria-label={t("structuredTable.fieldName")} value={field.id}
                      onValueChange={next => changeFilter(id, newRule(byId.get(next)!))}>
                      {fields.map((option) => <TableOption key={option.id} value={option.id}>{option.name}</TableOption>)}
                    </TableSelect>
                    <TableSelect className={selectClass} aria-label={t("structuredTable.views.operator")} value={current}
                      onValueChange={next => changeFilter(id, isOptionListOperator(next as TableViewOperator)
                        ? { fieldId: field.id, operator: next as TableViewOperator, values: optionValues(rule) } : newRule(field, next as TableViewOperator))}>
                      {operators.map((operator) => {
                        const label = (field.type === "date" || field.type === "datetime") && operator === "lt"
                          ? "before"
                          : (field.type === "date" || field.type === "datetime") && operator === "gt"
                            ? "after"
                            : operator;
                        return <TableOption key={operator} value={operator}>{t(`structuredTable.operators.${label}`)}</TableOption>;
                      })}
                    </TableSelect>
                    <div className="col-span-3 col-start-1 row-start-2 empty:hidden sm:col-span-1 sm:col-start-3 sm:row-start-1 sm:empty:block">
                      <FilterValue field={field} rule={rule} onChange={(next) => changeFilter(id, next)} />
                    </div>
                    <div className="col-start-3 row-start-1 sm:col-start-4">
                      <IconAction label={t("structuredTable.views.removeRule")} onClick={() => setFilters((items) => items.filter((item) => item.id !== id))}><X className="size-4" /></IconAction>
                    </div>
                  </div>
                );
              })}
            </div>
            <Button type="button" variant="ghost" size="sm" className="w-fit" disabled={filters.length >= TABLE_VIEW_FILTER_LIMIT || !fields.length}
              onClick={() => { const id = nextId.current++; setFilters((items) => [...items, { id, rule: newRule(fields[0]!) }]); }}>
              <Plus className="size-4" /> {t("structuredTable.addFilter")}
            </Button>
          </fieldset>
        )}
        {mode === "sort" && (
          <TableSortRules fields={fields} sorts={sorts} setSorts={setSorts} readOnly={readOnly} />
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="ghost" disabled={busy} onClick={close}>{t("structuredTable.views.cancel")}</Button>
          {!readOnly && <Button type="submit" variant={mode === "delete" ? "danger" : "solid"} disabled={!valid || busy}>
            {t(mode === "delete" ? "structuredTable.views.delete" : "structuredTable.views.apply")}
          </Button>}
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

const heightIcons = { low: Rows4, medium: Rows3, high: Rows2, extraHigh: Square, auto: ChevronsUpDown };

export function TableViewControls(props: Props) {
  const { t } = useTranslation();
  const { views, active, readOnly, onSelect, columnConfig, toolbarActions, rightActions } = props;
  const [dialogMode, setMode] = useState<Mode | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuTooltipOpen, setMenuTooltipOpen] = useState(false);
  const [searchExpanded, setSearchExpanded] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchOpen = searchExpanded || Boolean(props.searchQuery);
  const mode = props.filterField ? "filter" : dialogMode;
  const close = () => { setMode(null); props.clearFilterField(); };
  const opener = useRef<HTMLButtonElement | null>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const open = (next: Mode, button: HTMLButtonElement | null) => {
    opener.current = button;
    setMode(next);
  };
  return (
    <Dialog open={mode !== null} onOpenChange={(open) => { if (!open) close(); }}>
      <div
        data-table-view-tabs=""
        className="flex min-w-0 items-center gap-1 border-b border-[var(--workspace-memo-divider)] bg-transparent px-3 py-1 sm:px-4"
      >
        <div
          className="flex min-w-0 items-center gap-1 overflow-x-auto py-0.5"
          role="group"
          aria-label={t("structuredTable.views.label")}
        >
          {views.map((view) => {
            const isActive = view.id === active.id;
            const ViewIcon = viewLayoutIcons[tableViewLayoutKind(view)];
            return (
              <div
                key={view.id}
                className={`flex h-7 shrink-0 items-center rounded-md transition-colors ${
                  isActive
                    ? "bg-workspace-selection text-slate-950"
                    : "text-slate-500 hover:bg-workspace-selection/55 hover:text-slate-900"
                }`}
              >
                <Button
                  variant="ghost"
                  size="sm"
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => onSelect(view.id)}
                  onDoubleClick={(event) => {
                    if (!readOnly && isActive) open("rename", event.currentTarget);
                  }}
                  className={`flex h-7 shrink-0 items-center gap-1.5 rounded-md text-xs outline-none hover:bg-transparent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-slate-900/20 ${
                    isActive
                      ? `font-medium text-slate-950 ${!readOnly ? "pl-2.5 pr-1" : "px-2.5"}`
                      : "px-2.5 font-normal text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <ViewIcon
                    aria-hidden="true"
                    className={`size-3.5 shrink-0 ${isActive ? "text-slate-700" : "text-slate-400"}`}
                  />
                  <span className="max-w-44 truncate">{view.name || t("structuredTable.views.default")}</span>
                </Button>
                {isActive && !readOnly && (
                  <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
                    <Tooltip open={!menuOpen && menuTooltipOpen} onOpenChange={setMenuTooltipOpen}>
                      <TooltipTrigger asChild>
                        <DropdownMenuTrigger asChild>
                          <Button
                            ref={menuButton}
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            aria-label={t("structuredTable.views.actions")}
                            className="mr-0.5 size-6 shrink-0 rounded-sm text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:hover:bg-slate-300/20"
                          >
                            <MoreVertical className="size-3.5" />
                          </Button>
                        </DropdownMenuTrigger>
                      </TooltipTrigger>
                      <TooltipContent>{t("structuredTable.views.actions")}</TooltipContent>
                    </Tooltip>
                    <DropdownMenuContent align="start">
                      <DropdownMenuItem onSelect={() => open("rename", menuButton.current)}>{t("structuredTable.views.rename")}</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => open("copy", menuButton.current)}>{t("structuredTable.views.copy")}</DropdownMenuItem>
                      <DropdownMenuItem disabled={views.length <= 1} onSelect={() => open("delete", menuButton.current)}>{t("structuredTable.views.delete")}</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            );
          })}
        </div>
        {!readOnly && (
          <div className="flex shrink-0 items-center py-0.5">
            <AddViewPopover fields={props.fields} views={views} readOnly={readOnly} onCommit={props.onCommit} />
          </div>
        )}
      </div>
      <div
        data-table-view-toolbar=""
        className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-[var(--workspace-divider)] bg-transparent px-3 py-1 sm:px-4"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-0.5 py-0.5">
          {!readOnly && props.onAddRecord && (
            <>
              {props.recordLimitReached ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="inline-flex">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled
                        aria-label={t("structuredTable.recordLimit")}
                        className="h-7 gap-1 border-[var(--workspace-divider)] bg-card px-2.5 text-xs font-medium text-slate-400"
                      >
                        <Plus className="size-3.5 shrink-0" />
                        {t("structuredTable.addRecord")}
                      </Button>
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>{t("structuredTable.recordLimit")}</TooltipContent>
                </Tooltip>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={props.onAddRecord}
                  className="h-7 gap-1 border-[var(--workspace-divider)] bg-card px-2.5 text-xs font-medium text-slate-800 hover:bg-workspace-hover hover:text-slate-950"
                >
                  <Plus className="size-3.5 shrink-0 text-slate-600" />
                  {t("structuredTable.addRecord")}
                </Button>
              )}
              <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-[var(--workspace-divider)]" />
            </>
          )}
          {columnConfig}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className={`h-7 gap-1.5 px-2 text-xs ${
              active.filters.length
                ? "bg-workspace-selection font-medium text-slate-950 hover:bg-workspace-selection/90 hover:text-slate-950"
                : "font-normal text-slate-600 hover:bg-workspace-selection/55 hover:text-slate-900"
            }`}
            onClick={(event) => open("filter", event.currentTarget)}
          >
            <Filter className={`size-3.5 ${active.filters.length ? "text-slate-700" : "text-slate-400"}`} />
            {t("structuredTable.filter")}
            {active.filters.length > 0 && <span className="tabular-nums text-[11px] text-slate-500">{active.filters.length}</span>}
          </Button>
          {!readOnly && !active.layout && props.onGroupBy && (
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className={`h-7 gap-1.5 px-2 text-xs ${
                    active.groupBy
                      ? "bg-workspace-selection font-medium text-slate-950 hover:bg-workspace-selection/90 hover:text-slate-950"
                      : "font-normal text-slate-600 hover:bg-workspace-selection/55 hover:text-slate-900"
                  }`}
                >
                  <Layers className={`size-3.5 ${active.groupBy ? "text-slate-700" : "text-slate-400"}`} />
                  {t("structuredTable.group.label")}
                  {active.groupBy && (
                    <span className="max-w-20 truncate text-[11px] text-slate-500">
                      · {props.fields.find((f) => f.id === active.groupBy?.fieldId)?.name ?? ""}
                    </span>
                  )}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-60 space-y-2 rounded-lg border-slate-200 bg-card p-3 shadow-md">
                <p className="text-xs font-medium text-slate-800">{t("structuredTable.group.title")}</p>
                <div className="grid gap-1.5">
                  <TableSelect
                    aria-label={t("structuredTable.group.field")}
                    className={`${selectClass} h-8 w-full text-xs`}
                    value={active.groupBy?.fieldId ?? ""}
                    onValueChange={(fieldId) => props.onGroupBy?.(fieldId ? { fieldId, direction: active.groupBy?.direction ?? "asc" } : undefined)}
                  >
                    <TableOption value="">{t("structuredTable.group.none")}</TableOption>
                    {props.fields.filter((f) => isGroupableTableFieldType(f.type)).map((field) => (
                      <TableOption key={field.id} value={field.id}>{field.name}</TableOption>
                    ))}
                  </TableSelect>
                  {active.groupBy && (
                    <TableSelect
                      aria-label={t("structuredTable.views.direction")}
                      className={`${selectClass} h-8 w-full text-xs`}
                      value={active.groupBy.direction ?? "asc"}
                      onValueChange={(direction) => props.onGroupBy?.({
                        fieldId: active.groupBy!.fieldId,
                        direction: direction === "desc" ? "desc" : "asc",
                      })}
                    >
                      <TableOption value="asc">{t("structuredTable.ascending")}</TableOption>
                      <TableOption value="desc">{t("structuredTable.descending")}</TableOption>
                    </TableSelect>
                  )}
                </div>
              </PopoverContent>
            </Popover>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className={`h-7 gap-1.5 px-2 text-xs ${
              active.sorts.length
                ? "bg-workspace-selection font-medium text-slate-950 hover:bg-workspace-selection/90 hover:text-slate-950"
                : "font-normal text-slate-600 hover:bg-workspace-selection/55 hover:text-slate-900"
            }`}
            onClick={(event) => open("sort", event.currentTarget)}
          >
            <ArrowDownUp className={`size-3.5 ${active.sorts.length ? "text-slate-700" : "text-slate-400"}`} />
            {t("structuredTable.sort")}
            {active.sorts.length > 0 && <span className="tabular-nums text-[11px] text-slate-500">{active.sorts.length}</span>}
          </Button>
          {!readOnly && !active.layout && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1.5 px-2 text-xs font-normal text-slate-600 hover:bg-workspace-selection/55 hover:text-slate-900"
                >
                  <ChevronsUpDown className="size-3.5 text-slate-400" />
                  {t("structuredTable.rowHeight.label")}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuLabel className="text-slate-500">{t("structuredTable.rowHeight.title")}</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={active.rowHeight ?? "low"}>
                  {TABLE_ROW_HEIGHTS.map(height => {
                    const Icon = heightIcons[height];
                    return (
                      <DropdownMenuRadioItem key={height} value={height}
                        className="gap-2 data-[state=checked]:font-medium data-[state=checked]:text-slate-950"
                        onSelect={() => {
                          if (height !== (active.rowHeight ?? "low")) props.onRowHeight(height);
                        }}>
                        <Icon className="size-3.5 text-slate-400" />{t(`structuredTable.rowHeight.${height}`)}
                      </DropdownMenuRadioItem>
                    );
                  })}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {toolbarActions && (
            <>
              <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-[var(--workspace-divider)]" />
              {toolbarActions}
            </>
          )}
        </div>
        {(rightActions || props.onSearchQueryChange) && (
          <div className="ml-auto flex shrink-0 items-center gap-0.5 py-0.5">
            {rightActions}
            {props.onSearchQueryChange && (
              searchOpen ? (
                <div className="relative flex items-center">
                  <Search className="pointer-events-none absolute left-2 size-3.5 text-slate-400" aria-hidden="true" />
                  <Input
                    ref={searchInputRef}
                    value={props.searchQuery ?? ""}
                    onChange={(event) => props.onSearchQueryChange?.(event.target.value)}
                    onBlur={() => {
                      if (!props.searchQuery) setSearchExpanded(false);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        if (props.searchQuery) props.onSearchQueryChange?.("");
                        else {
                          setSearchExpanded(false);
                          event.currentTarget.blur();
                        }
                      }
                    }}
                    placeholder={t("structuredTable.searchPlaceholder")}
                    aria-label={t("structuredTable.searchPlaceholder")}
                    className="h-7 w-36 rounded-md border-[var(--workspace-divider)] bg-card pl-7 pr-6 text-xs text-slate-800 placeholder:text-slate-400 focus-visible:border-slate-400 focus-visible:ring-slate-900/10 sm:w-44"
                  />
                  {props.searchQuery ? (
                    <button
                      type="button"
                      aria-label={t("structuredTable.clearSearch")}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        props.onSearchQueryChange?.("");
                        searchInputRef.current?.focus();
                      }}
                      className="absolute right-1.5 rounded p-0.5 text-slate-400 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20"
                    >
                      <X className="size-3" />
                    </button>
                  ) : null}
                </div>
              ) : (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t("structuredTable.searchOpen")}
                      className="size-7 text-slate-500 hover:bg-workspace-selection/55 hover:text-slate-900"
                      onClick={() => {
                        setSearchExpanded(true);
                        window.requestAnimationFrame(() => searchInputRef.current?.focus());
                      }}
                    >
                      <Search className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>{t("structuredTable.searchOpen")}</TooltipContent>
                </Tooltip>
              )
            )}
          </div>
        )}
      </div>
      {mode && <ViewDialog key={`${active.id}:${mode}`} {...props} mode={mode} close={close} focusOpener={() => opener.current?.focus()} />}
    </Dialog>
  );
}

export function TableViewTabs<T extends { id: string }>({ items, active, label, icon, onSelect, onMove, fixed, onRename,
  addLabel, onAdd, menuLabel, menu, visible = true }: {
  items: T[];
  active: T;
  label: (item: T) => string;
  icon: (item: T) => typeof Table2;
  onSelect: (item: T) => void;
  onMove?: (item: T, target: T) => void;
  fixed?: string;
  onRename?: (item: T) => void;
  addLabel: string;
  onAdd?: (button: HTMLButtonElement) => void;
  menuLabel: string;
  menu: (item: T, button: HTMLButtonElement | null) => ReactNode;
  visible?: boolean;
}) {
  const { t } = useTranslation();
  const selected = useRef<HTMLButtonElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [target, setTarget] = useState<T>();
  const [drag, setDrag] = useState<T>();
  useLayoutEffect(() => {
    if (visible) selected.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [active.id, visible]);
  return (
    <div className="flex min-w-0 flex-1 items-center gap-1">
      <div className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none]" role="group" aria-label={t("structuredTable.views.label")}>
        {items.map(item => {
          const Icon = icon(item);
          const current = item.id === active.id;
          const movable = Boolean(onMove && item.id !== fixed);
          return (
            <Button key={item.id} ref={current ? selected : undefined} type="button" variant="ghost" size="sm"
              aria-pressed={current} draggable={movable}
              onClick={() => onSelect(item)} onDoubleClick={() => onRename?.(item)}
              onContextMenu={event => {
                if (!onAdd) return;
                event.preventDefault();
                setTarget(item);
              }}
              onDragStart={event => { event.dataTransfer.setData("text/plain", label(item)); setDrag(item); }}
              onDragEnd={() => setDrag(undefined)}
              onDragOver={event => { if (movable && drag) event.preventDefault(); }}
              onDrop={event => {
                if (!movable || !drag || drag.id === item.id) return;
                event.preventDefault();
                onMove?.(drag, item);
              }}
              className="relative flex h-10 shrink-0 items-center gap-1.5 px-2.5 text-sm text-muted-foreground hover:text-foreground focus-visible:ring-inset aria-pressed:font-medium aria-pressed:text-foreground">
              <Icon aria-hidden="true" className="size-3.5" />
              <span className="max-w-44 truncate">{label(item)}</span>
              {current && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 bg-foreground" />}
            </Button>
          );
        })}
      </div>
      {onAdd && <>
        <IconTooltip label={addLabel}>
          <Button type="button" variant="ghost" size="icon" aria-label={addLabel} onClick={event => onAdd(event.currentTarget)}>
            <Plus className="size-4" />
          </Button>
        </IconTooltip>
        <DropdownMenu open={Boolean(target)} onOpenChange={open => setTarget(open ? active : undefined)}>
          <IconTooltip label={menuLabel}>
            <DropdownMenuTrigger asChild>
              <Button ref={menuButton} type="button" variant="ghost" size="icon" aria-label={menuLabel}>
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
          </IconTooltip>
          <DropdownMenuContent align="end">{target && menu(target, menuButton.current)}</DropdownMenuContent>
        </DropdownMenu>
      </>}
    </div>
  );
}

export function TableSortRules({ fields, sorts, setSorts, readOnly }: {
  fields: Pick<TableField, "id" | "name" | "type">[];
  sorts: TableViewSort[];
  setSorts: (rules: TableViewSort[]) => void;
  readOnly: boolean;
}) {
  const { t } = useTranslation();
  const byId = new Map(fields.map(field => [field.id, field]));
  const setSort = (index: number, rule: TableViewSort) => setSorts(sorts.map((item, position) => position === index ? rule : item));
  const moveSort = (index: number, delta: number) => {
    const next = [...sorts];
    const target = index + delta;
    [next[index], next[target]] = [next[target]!, next[index]!];
    setSorts(next);
  };
  const unusedSortField = fields.find((field) => !sorts.some((sort) => sort.fieldId === field.id));
  return (
    <fieldset className="grid min-w-0 gap-2" disabled={readOnly}>
      <div className="grid max-h-[45vh] gap-2 overflow-y-auto pr-1">
        {sorts.map((rule, index) => {
          const optionOrder = byId.get(rule.fieldId)?.type === "select" && !rule.legacy;
          return (
            <div key={rule.fieldId} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2">
              <TableSelect className={selectClass} aria-label={t("structuredTable.fieldName")} value={rule.fieldId}
                onValueChange={next => setSort(index, { fieldId: next, direction: rule.direction })}>
                {fields.filter((field) => field.id === rule.fieldId || !sorts.some((sort) => sort.fieldId === field.id))
                  .map((field) => <TableOption key={field.id} value={field.id}>{field.name}</TableOption>)}
              </TableSelect>
              <TableSelect className={selectClass} aria-label={t("structuredTable.views.direction")} value={rule.direction}
                onValueChange={next => setSort(index, { ...rule, direction: next === "desc" ? "desc" : "asc" })}>
                <TableOption value="asc">{t(optionOrder ? "structuredTable.views.optionOrder" : "structuredTable.ascending")}</TableOption>
                <TableOption value="desc">{t(optionOrder ? "structuredTable.views.reverseOptionOrder" : "structuredTable.descending")}</TableOption>
              </TableSelect>
              <div className="flex">
                <IconAction label={t("structuredTable.views.moveUp")} disabled={index === 0} onClick={() => moveSort(index, -1)}><ArrowUp className="size-4" /></IconAction>
                <IconAction label={t("structuredTable.views.moveDown")} disabled={index === sorts.length - 1} onClick={() => moveSort(index, 1)}><ArrowDown className="size-4" /></IconAction>
                <IconAction label={t("structuredTable.views.removeRule")} onClick={() => setSorts(sorts.filter((item) => item.fieldId !== rule.fieldId))}><X className="size-4" /></IconAction>
              </div>
            </div>
          );
        })}
      </div>
      <Button type="button" variant="ghost" size="sm" className="w-fit" disabled={!unusedSortField}
        onClick={() => { if (unusedSortField) setSorts([...sorts, { fieldId: unusedSortField.id, direction: "asc" }]); }}>
        <Plus className="size-4" /> {t("structuredTable.views.addSort")}
      </Button>
    </fieldset>
  );
}
