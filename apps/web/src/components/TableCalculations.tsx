import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ChevronDown,
  ChevronRight,
  Clock,
  CornerDownRight,
  GitBranch,
  Loader2,
  Play,
  Plus,
  SlidersHorizontal,
  Trash2,
  Workflow,
  X,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  addTableField,
  calculationFields,
  calculationsRequireEngine,
  checkCalculationTypes,
  clearTableFieldCells,
  createTableId,
  evaluateFormula,
  formulaRequiresEngine,
  getTableViews,
  hasTableFieldValues,
  TABLE_ENGINE_SCHEMA_VERSION,
  TABLE_FIELD_LIMIT,
  TABLE_LAYOUT_SCHEMA_VERSION,
  tableViewLayoutRequiredFieldIds,
  updateTableField,
  type Formula,
  type TableDocument,
  type TableField,
  type TableRule,
} from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { TableConditionOptions } from "./TableConditionOptions";
import {
  ExpressionValidityContext,
  TableExpressionEditor,
  TableFunctionsContext,
} from "./TableExpressionEditor";
import { TableOption, TableSelect } from "./TableSelect";

type CalculationProps = { document: TableDocument; commit: (next: TableDocument) => Promise<boolean> };

const inlineSelectClass = "h-8 min-w-0 w-auto max-w-full rounded-md border-slate-200 bg-card px-2.5 text-xs text-slate-800 shadow-none";

function StepBadge({ label, icon: Icon }: { label: string; icon: typeof Play }) {
  return (
    <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-md border border-slate-200/80 bg-slate-100/85 px-2 text-[11px] font-medium text-slate-600 dark:bg-slate-200/35">
      <Icon className="size-3 shrink-0 text-slate-500" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}

function StageConnector() {
  return (
    <div className="flex items-center pl-4" aria-hidden="true">
      <div className="h-3 w-px bg-slate-200" />
    </div>
  );
}

export function InlineFormula({ document: source, formulaId, name, commit, close }: CalculationProps & {
  formulaId: string; name: string; close: () => void;
}) {
  const { t } = useTranslation();
  const [newId] = useState(() => createTableId("fld"));
  const selectedId = formulaId || newId;
  const original = source.fields.find(field => field.id === selectedId);
  const wasFormula = !!original && Object.hasOwn(source.computed ?? {}, selectedId);
  const [resultType, setResultType] = useState<TableField["type"]>(
    original && original.type !== "attachment" && original.type !== "multiSelect" && original.type !== "link" && original.type !== "lookup" ? original.type : "text",
  );
  const canRetype = useMemo(() => {
    if (!original) return true;
    const computed = { ...source.computed };
    delete computed[selectedId];
    return !calculationFields({ ...source, computed }).has(selectedId)
      && !getTableViews(source).some(view => tableViewLayoutRequiredFieldIds(view.layout).includes(selectedId));
  }, [original, source, selectedId]);
  const [written, setWritten] = useState(wasFormula);
  const document = useMemo(() => {
    if (formulaId === "") return addTableField(source, { id: newId, name: name.trim() || t("calculations.textMode"), type: resultType });
    if (original && canRetype && original.type !== resultType) {
      const base = { ...source, computed: { ...source.computed } };
      delete base.computed[selectedId];
      return updateTableField(base, selectedId, { type: resultType });
    }
    return source;
  }, [source, formulaId, newId, name, t, resultType, original, canRetype, selectedId]);
  const [value, setValue] = useState<Formula>(() => written ? source.computed![selectedId]! : "");
  const [invalid, setInvalid] = useState(false);
  const validity = useCallback((_id: string, nextInvalid: boolean) => setInvalid(nextInvalid), []);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const fields = document.fields.filter(field => field.type !== "attachment" && field.type !== "link" && field.type !== "lookup");

  const preview = useMemo(() => {
    const row = document.records[0];
    if (!written || !row || invalid) return;
    try {
      return String(evaluateFormula({ field: selectedId }, row, { ...source.computed, [selectedId]: value }, undefined, source.history) ?? "—");
    } catch { return; }
  }, [document.records, invalid, selectedId, source.computed, source.history, value, written]);

  const save = async () => {
    if (!name.trim() || source.fields.some(field => field.id !== selectedId && field.name === name.trim())) {
      setError(t("calculations.uniqueName"));
      return;
    }
    setBusy(true);
    try {
      const computed = { ...source.computed, [selectedId]: value };
      const prepared = original && !wasFormula ? clearTableFieldCells(document, selectedId) : document;
      const cleaned = prepared.fields.some((field) => field.id === selectedId && field.autoFillNow)
        ? {
          ...prepared,
          fields: prepared.fields.map((field) => {
            if (field.id !== selectedId) return field;
            const { autoFillNow: _removed, ...rest } = field;
            return rest;
          }),
        }
        : prepared;
      checkCalculationTypes(fields, computed, source.rules ?? []);
      for (const row of cleaned.records) evaluateFormula({ field: selectedId }, row, computed, undefined, source.history);
      if (original && !wasFormula && hasTableFieldValues(source, selectedId)) {
        const confirmKey = original.type === "attachment"
          ? "calculations.confirmConvertAttachment"
          : "calculations.confirmConvertToFormula";
        if (!window.confirm(t(confirmKey))) return;
      }
      const next: TableDocument = {
        ...cleaned,
        computed,
        views: getTableViews(cleaned),
        schemaVersion: source.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION || formulaRequiresEngine(value)
          ? TABLE_ENGINE_SCHEMA_VERSION : TABLE_LAYOUT_SCHEMA_VERSION,
      };
      const result = original && original.name !== name.trim() ? updateTableField(next, selectedId, { name: name.trim() }) : next;
      if (await commit(result)) close();
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure);
      setError(/circular/i.test(message) ? t("structuredTable.editorHints.cycle")
        : /→|Invalid function|requires a stored field|Expected |Invalid result|^Formula|^Field/.test(message)
          ? t("structuredTable.editorHints.type") : message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <TableFunctionsContext.Provider value={source.functions ?? []}>
      <ExpressionValidityContext.Provider value={validity}>
        <div className="grid min-w-0 gap-2.5 pt-0.5">
          <TableExpressionEditor
            column
            fresh={!written}
            value={value}
            fields={fields.filter(f => f.id !== selectedId)}
            change={nextValue => {
              setWritten(true);
              setError("");
              setValue(nextValue);
              if (canRetype) {
                const candidates: TableField["type"][] = ["number", "checkbox", "datetime", "date", "text"];
                if (original && ["url", "select"].includes(original.type)) candidates.unshift(original.type);
                for (const type of candidates) {
                  try {
                    checkCalculationTypes(fields.map(f => f.id === selectedId ? { ...f, type } : f), { [selectedId]: nextValue }, []);
                    setResultType(type);
                    break;
                  } catch { /* Try the next compatible result type. */ }
                }
              }
            }}
          />
          {preview !== undefined && <div className="break-words rounded-md bg-muted p-2 text-xs">
            <span className="mr-2 text-muted-foreground">{t("structuredTable.fieldPanel.preview")}</span>{preview}
          </div>}
          {error && (
            <p role="alert" className="break-words rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
              {error}
            </p>
          )}
          <Button
            type="button"
            variant="solid"
            size="sm"
            className="h-8 justify-self-end px-3 text-xs"
            disabled={busy || invalid || !written}
            onClick={save}
          >
            {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
            {t("structuredTable.views.apply")}
          </Button>
        </div>
      </ExpressionValidityContext.Provider>
    </TableFunctionsContext.Provider>
  );
}

export function TableCalculations({
  document: source,
  commit,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  hideTrigger = false,
}: CalculationProps & {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}) {
  const { t } = useTranslation();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = useCallback((next: boolean) => {
    if (controlledOnOpenChange) controlledOnOpenChange(next);
    else setUncontrolledOpen(next);
  }, [controlledOnOpenChange]);

  const [extra, setExtra] = useState<TableField | null>(null);
  const [advanced, setAdvanced] = useState<number[]>([]);
  const [collapsed, setCollapsed] = useState<number[]>([]);
  const document = extra ? addTableField(source, extra) : source;
  const functions = source.functions ?? [];
  const computed = source.computed ?? {};
  const [rules, setRules] = useState(source.rules ?? []);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const prevOpen = useRef(false);
  const bodyRef = useRef<HTMLDivElement>(null);
  const prevRuleCount = useRef(0);

  useEffect(() => {
    if (open && !prevOpen.current) {
      setExtra(null);
      setAdvanced([]);
      setCollapsed([]);
      setRules(source.rules ?? []);
      setError("");
      prevRuleCount.current = source.rules?.length ?? 0;
    }
    prevOpen.current = open;
  }, [open, source.rules]);

  useEffect(() => {
    if (open && rules.length > prevRuleCount.current) {
      window.requestAnimationFrame(() => {
        bodyRef.current?.scrollTo({ top: bodyRef.current.scrollHeight, behavior: "smooth" });
      });
    }
    prevRuleCount.current = rules.length;
  }, [open, rules.length]);

  const [invalidExpressions, setInvalidExpressions] = useState<Set<string>>(() => new Set());
  const setValidity = useCallback((id: string, invalid: boolean) => setInvalidExpressions(current => {
    if (current.has(id) === invalid) return current;
    const next = new Set(current);
    if (invalid) next.add(id); else next.delete(id);
    return next;
  }), []);

  const fields = document.fields.filter(field => field.type !== "attachment" && field.type !== "link" && field.type !== "lookup");
  const targets = fields.filter(field => field.type !== "multiSelect" && !Object.hasOwn(computed, field.id));
  const fieldById = useMemo(() => new Map(fields.map(field => [field.id, field])), [fields]);
  const views = getTableViews(document);
  const update = (index: number, rule: TableRule) => {
    setError("");
    setRules(current => current.map((item, i) => i === index ? rule : item));
  };

  const selects = targets.filter(field => field.type === "select" && field.options?.length);
  const timestamps = targets.filter(field => field.type === "datetime");
  const canCreateTimestampTemplate = selects.length > 0 && (timestamps.length > 0 || document.fields.length < TABLE_FIELD_LIMIT);

  const timestampRule = (field: string, values: string[], target: string): TableRule => ({
    trigger: { field },
    condition: values.length === 1 ? { op: "eq", left: { field }, right: values[0]! } : { op: "in", value: { field }, values },
    actions: [{ field: target, value: { triggerTime: true } }],
  });

  const simpleRule = (rule: TableRule) => {
    const field = rule.trigger === "create" ? null : rule.trigger.field;
    const sourceField = selects.find(item => item.id === field);
    const condition = rule.condition;
    const action = rule.actions[0];
    if (!sourceField || rule.cascade || !condition || typeof condition !== "object" || !("op" in condition)) return null;
    const values = condition.op === "in"
      ? condition.values
      : condition.op === "eq" && typeof condition.right === "string" ? [condition.right] : null;
    const ref = condition.op === "in" ? condition.value : condition.op === "eq" ? condition.left : null;
    if (
      !values || !ref || typeof ref !== "object" || !("field" in ref) || ref.previous || ref.field !== field
      || rule.actions.length !== 1 || !action || !("field" in action)
      || !timestamps.some(item => item.id === action.field)
      || !action.value || typeof action.value !== "object" || !("triggerTime" in action.value)
    ) return null;
    return { source: sourceField, values, target: action.field };
  };

  const newTimestamp = () => {
    if (document.fields.length >= TABLE_FIELD_LIMIT) return;
    const base = t("calculations.completedAt");
    let name = base;
    for (let n = 2; document.fields.some(field => field.name === name); n++) name = base + " " + n;
    const id = createTableId("fld");
    setExtra({ id, name, type: "datetime" });
    return id;
  };

  const removeRule = (index: number) => {
    setError("");
    setRules(current => current.filter((_, i) => i !== index));
    setAdvanced(current => current.filter(i => i !== index).map(i => i > index ? i - 1 : i));
    setCollapsed(current => current.filter(i => i !== index).map(i => i > index ? i - 1 : i));
  };

  const toggleCollapse = (index: number) => {
    setCollapsed(current => current.includes(index) ? current.filter(i => i !== index) : [...current, index]);
  };

  const addAdvanced = () => {
    setError("");
    setRules(current => [...current, { trigger: "create", condition: true, actions: [] }]);
  };

  const addRule = () => {
    setError("");
    const field = selects.find(item => /^(状态|status)$/i.test(item.name)) ?? selects[0];
    if (!field) return addAdvanced();
    const target = timestamps.find(item => item.name === t("calculations.completedAt"))?.id ?? extra?.id ?? newTimestamp() ?? timestamps[0]?.id;
    if (!target) return addAdvanced();
    const value = field.options!.find(option => /^(完成|已完成|done|completed)$/i.test(option)) ?? field.options![0]!;
    setRules(current => [...current, timestampRule(field.id, [value], target)]);
  };

  const createDefaultCondition = (rule: TableRule): Formula => {
    if (rule.trigger !== "create") {
      const triggerField = fieldById.get(rule.trigger.field);
      if (triggerField?.type === "select" && triggerField.options?.length) {
        return { op: "in", value: { field: triggerField.id }, values: [triggerField.options[0]!] };
      }
      if (triggerField) return { op: "eq", left: { field: triggerField.id }, right: "" };
    }
    return fields[0] ? { op: "eq", left: { field: fields[0].id }, right: "" } : true;
  };

  const describeRule = (rule: TableRule, simple: ReturnType<typeof simpleRule>) => {
    if (simple) {
      const targetName = fieldById.get(simple.target)?.name ?? simple.target;
      const valuesText = simple.values.length > 0 ? simple.values.join(", ") : "…";
      return `${simple.source.name} = ${valuesText} → ${targetName}`;
    }
    const triggerLabel = rule.trigger === "create"
      ? t("calculations.create")
      : `${fieldById.get(rule.trigger.field)?.name ?? rule.trigger.field} · ${t("calculations.changed")}`;
    const actionLabel = rule.actions.length === 0
      ? t("calculations.summaryNoActions")
      : rule.actions.length === 1
        ? (() => {
            const first = rule.actions[0]!;
            return "field" in first
              ? (fieldById.get(first.field)?.name ?? first.field)
              : (first.variable.trim() || t("calculations.variable"));
          })()
        : t("calculations.summaryActionsCount", { count: rule.actions.length });
    return `${triggerLabel} → ${actionLabel}`;
  };

  const hasIncompleteRule = rules.some(rule => !rule.actions.length || simpleRule(rule)?.values.length === 0);
  const applyDisabled = busy || invalidExpressions.size > 0 || hasIncompleteRule;

  const save = async () => {
    if (invalidExpressions.size) return;
    if (!functions.length && !Object.keys(computed).length && !rules.length && !Object.keys(document.computed ?? {}).length && !document.rules?.length) {
      setOpen(false);
      return;
    }
    setBusy(true);
    setError("");
    try {
      checkCalculationTypes(fields, computed, rules);
      for (const row of document.records) for (const field of Object.keys(computed)) evaluateFormula({ field }, row, computed, undefined, document.history);
      const next: TableDocument = {
        ...document,
        ...(functions.length ? { functions } : {}),
        schemaVersion: functions.length || document.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION || calculationsRequireEngine({ computed, rules })
          ? TABLE_ENGINE_SCHEMA_VERSION : TABLE_LAYOUT_SCHEMA_VERSION,
        fields: document.fields,
        records: document.records,
        views,
        cellEncoding: document.cellEncoding,
        computed,
        rules,
      };
      if (await commit(next)) setOpen(false);
    } catch (failure) {
      setError(String(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <TableFunctionsContext.Provider value={functions}>
      <ExpressionValidityContext.Provider value={setValidity}>
        <Dialog open={open} onOpenChange={(next) => { if (!busy) setOpen(next); }}>
          {!hideTrigger && (
            <DialogTrigger asChild>
              <Button type="button" variant="ghost" size="sm" disabled={!fields.length}>
                <Workflow className="size-3.5" aria-hidden="true" />
                {t("calculations.automation")}
              </Button>
            </DialogTrigger>
          )}
          <DialogContent
            showCloseButton={false}
            tabIndex={-1}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              (event.currentTarget as HTMLElement).focus();
            }}
            onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }}
            onPointerDownOutside={(event) => { if (busy) event.preventDefault(); }}
            className="flex max-h-[86vh] w-[calc(100vw-2rem)] max-w-[760px] flex-col gap-0 overflow-hidden p-0 focus:outline-none"
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--workspace-divider)] bg-card px-5 py-3.5">
              <div className="flex min-w-0 items-start gap-3">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200/80 bg-slate-50 text-slate-700 dark:bg-slate-200/30">
                  <Workflow className="size-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <DialogTitle className="flex items-center gap-2 text-sm font-semibold leading-snug text-slate-950">
                    <span>{t("calculations.automation")}</span>
                    {rules.length > 0 && (
                      <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-slate-100 px-1.5 text-[11px] font-medium tabular-nums text-slate-600 dark:bg-slate-200/40">
                        {rules.length}
                      </span>
                    )}
                  </DialogTitle>
                  <DialogDescription className="mt-0.5 text-xs leading-relaxed text-slate-500">
                    {t("calculations.intro")}
                  </DialogDescription>
                </div>
              </div>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={busy}
                    aria-label={t("common.close")}
                    className="shrink-0 text-slate-400 hover:bg-slate-100 hover:text-slate-900"
                    onClick={() => setOpen(false)}
                  >
                    <X className="size-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{t("common.close")}</TooltipContent>
              </Tooltip>
            </div>

            <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto bg-slate-50/55 px-5 py-4 dark:bg-slate-50/35">
              {!rules.length ? (
                <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-200 bg-card/85 px-6 py-8 text-center">
                  <span className="flex size-10 items-center justify-center rounded-xl border border-slate-200/80 bg-slate-50 text-slate-500 dark:bg-slate-200/30">
                    <Workflow className="size-5 stroke-[1.6]" aria-hidden="true" />
                  </span>
                  <p className="mt-3 text-sm font-medium text-slate-900">{t("calculations.emptyTitle")}</p>
                  <div className="mt-5 grid w-full max-w-xl gap-2.5 sm:grid-cols-2">
                    {canCreateTimestampTemplate && (
                      <button
                        type="button"
                        onClick={addRule}
                        className="group flex items-start gap-3 rounded-lg border border-slate-200/90 bg-card p-3 text-left transition-colors hover:border-slate-300 hover:bg-slate-50/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15"
                      >
                        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-600 transition-colors group-hover:bg-workspace-selection group-hover:text-slate-900 dark:bg-slate-200/40">
                          <Clock className="size-3.5" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-medium text-slate-900">{t("calculations.templateTimestampTitle")}</span>
                          <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-500">{t("calculations.templateTimestampDesc")}</span>
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={addAdvanced}
                      className={`group flex items-start gap-3 rounded-lg border border-slate-200/90 bg-card p-3 text-left transition-colors hover:border-slate-300 hover:bg-slate-50/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15 ${!canCreateTimestampTemplate ? "sm:col-span-2" : ""}`}
                    >
                      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-600 transition-colors group-hover:bg-workspace-selection group-hover:text-slate-900 dark:bg-slate-200/40">
                        <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-xs font-medium text-slate-900">{t("calculations.templateCustomTitle")}</span>
                        <span className="mt-0.5 block text-[11px] leading-relaxed text-slate-500">{t("calculations.templateCustomDesc")}</span>
                      </span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid gap-3.5">
                  {rules.map((rule, index) => {
                    const simple = simpleRule(rule);
                    const isAdvanced = !simple || advanced.includes(index);
                    const isCollapsed = collapsed.includes(index);
                    const summary = describeRule(rule, simple);
                    const missingSimpleValues = Boolean(simple && !isAdvanced && simple.values.length === 0);
                    const missingActions = rule.actions.length === 0;

                    return (
                      <section
                        key={index}
                        className="min-w-0 overflow-hidden rounded-xl border border-slate-200/90 bg-card shadow-xs"
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-card px-3.5 py-2.5 dark:border-slate-200/40">
                          <button
                            type="button"
                            aria-expanded={!isCollapsed}
                            aria-label={isCollapsed ? t("calculations.expandRule") : t("calculations.collapseRule")}
                            onClick={() => toggleCollapse(index)}
                            className="flex min-w-0 flex-1 items-center gap-2 rounded-md py-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15"
                          >
                            {isCollapsed
                              ? <ChevronRight className="size-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                              : <ChevronDown className="size-3.5 shrink-0 text-slate-400" aria-hidden="true" />}
                            <span className="inline-flex h-5 shrink-0 items-center rounded bg-slate-100 px-1.5 text-[11px] font-semibold tabular-nums text-slate-600 dark:bg-slate-200/40">
                              {t("calculations.ruleIndex", { index: index + 1 })}
                            </span>
                            <span className="min-w-0 truncate text-xs font-medium text-slate-800">{summary}</span>
                            <span className="hidden shrink-0 rounded-full border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-500 sm:inline-flex">
                              {isAdvanced ? t("calculations.advancedMode") : t("calculations.quickMode")}
                            </span>
                            {rule.cascade && (
                              <span className="hidden shrink-0 rounded-full border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-500 sm:inline-flex">
                                {t("calculations.cascadeBadge")}
                              </span>
                            )}
                          </button>
                          <div className="flex shrink-0 items-center gap-1">
                            {simple && !isAdvanced && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-xs font-normal text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                onClick={() => setAdvanced(current => current.includes(index) ? current : [...current, index])}
                              >
                                {t("calculations.advanced")}
                              </Button>
                            )}
                            {simple && isAdvanced && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-xs font-normal text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                                onClick={() => setAdvanced(current => current.filter(i => i !== index))}
                              >
                                {t("calculations.simpleMode")}
                              </Button>
                            )}
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Button
                                  type="button"
                                  size="icon-xs"
                                  variant="ghost"
                                  aria-label={t("calculations.remove")}
                                  className="text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                                  onClick={() => removeRule(index)}
                                >
                                  <Trash2 className="size-3.5" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>{t("calculations.remove")}</TooltipContent>
                            </Tooltip>
                          </div>
                        </div>

                        {!isCollapsed && (
                          <div className="p-3.5">
                            {simple && !isAdvanced ? (
                              <div className="grid gap-1.5">
                                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200/75 bg-slate-50/55 px-3 py-2.5 text-xs text-slate-600 dark:bg-slate-100/30">
                                  <StepBadge label={t("calculations.stepWhen")} icon={Play} />
                                  <TableSelect
                                    aria-label={t("calculations.when")}
                                    className={`${inlineSelectClass} min-w-[7.5rem]`}
                                    value={simple.source.id}
                                    onValueChange={id => {
                                      const field = selects.find(item => item.id === id)!;
                                      update(index, timestampRule(id, [field.options![0]!], simple.target));
                                    }}
                                  >
                                    {selects.map(field => <TableOption key={field.id} value={field.id}>{field.name}</TableOption>)}
                                  </TableSelect>
                                  <span className="text-slate-500">{t("calculations.becomes")}</span>
                                  <TableConditionOptions
                                    className="min-w-[8.5rem] flex-1 sm:flex-none"
                                    label={t("calculations.becomes")}
                                    field={simple.source}
                                    values={simple.values}
                                    change={values => update(index, timestampRule(simple.source.id, values, simple.target))}
                                  />
                                </div>
                                {missingSimpleValues && (
                                  <p className="flex items-center gap-1.5 px-1 text-[11px] text-amber-700">
                                    <AlertCircle className="size-3 shrink-0" aria-hidden="true" />
                                    <span>{t("calculations.chooseOptionHint")}</span>
                                  </p>
                                )}
                                <div className="flex items-center pl-4 text-slate-300" aria-hidden="true">
                                  <ArrowDown className="size-3.5" />
                                </div>
                                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200/75 bg-slate-50/55 px-3 py-2.5 text-xs text-slate-600 dark:bg-slate-100/30">
                                  <StepBadge label={t("calculations.stepThen")} icon={CornerDownRight} />
                                  <span className="text-slate-500">{t("calculations.setFieldPrefix")}</span>
                                  <TableSelect
                                    aria-label={t("calculations.set")}
                                    className={`${inlineSelectClass} min-w-[8rem]`}
                                    value={simple.target}
                                    onValueChange={id => {
                                      const target = id || newTimestamp();
                                      if (target) update(index, timestampRule(simple.source.id, simple.values, target));
                                    }}
                                  >
                                    {timestamps.map(field => <TableOption key={field.id} value={field.id}>{field.name}</TableOption>)}
                                    {!extra && document.fields.length < TABLE_FIELD_LIMIT && (
                                      <TableOption value="">{t("calculations.newTimestamp")}</TableOption>
                                    )}
                                  </TableSelect>
                                  <span className="text-slate-500">{t("calculations.toTime")}</span>
                                </div>
                              </div>
                            ) : (
                              <div className="grid min-w-0">
                                <div className="grid min-w-0 gap-2.5 rounded-lg border border-slate-200/75 bg-slate-50/55 p-3 dark:bg-slate-100/30">
                                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                                    <StepBadge label={t("calculations.stepWhen")} icon={Play} />
                                    <span className="text-xs font-medium text-slate-700">{t("calculations.when")}</span>
                                    <TableSelect
                                      aria-label={t("calculations.when")}
                                      className={`${inlineSelectClass} min-w-[10rem] flex-1`}
                                      value={rule.trigger === "create" ? "" : rule.trigger.field}
                                      onValueChange={next => update(index, { ...rule, trigger: next ? { field: next } : "create" })}
                                    >
                                      <TableOption value="">{t("calculations.create")}</TableOption>
                                      {targets.map(field => (
                                        <TableOption key={field.id} value={field.id}>
                                          {field.name} · {t("calculations.changed")}
                                        </TableOption>
                                      ))}
                                    </TableSelect>
                                  </div>
                                  <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-slate-600">
                                    <Checkbox
                                      checked={!!rule.cascade}
                                      onCheckedChange={enabled => {
                                        const next = { ...rule };
                                        if (enabled) next.cascade = true; else delete next.cascade;
                                        update(index, next);
                                      }}
                                    />
                                    <span>{t("calculations.cascade")}</span>
                                  </label>
                                </div>

                                <StageConnector />

                                <div className="grid min-w-0 gap-2 rounded-lg border border-slate-200/75 bg-slate-50/55 p-3 dark:bg-slate-100/30">
                                  {rule.condition === true ? (
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex min-w-0 items-center gap-2">
                                        <StepBadge label={t("calculations.stepIf")} icon={GitBranch} />
                                        <span className="text-xs text-slate-500">{t("calculations.alwaysRun")}</span>
                                      </div>
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        className="h-7 gap-1 px-2 text-xs"
                                        disabled={!fields.length}
                                        onClick={() => update(index, { ...rule, condition: createDefaultCondition(rule) })}
                                      >
                                        <Plus className="size-3.5" aria-hidden="true" />
                                        {t("calculations.addCondition")}
                                      </Button>
                                    </div>
                                  ) : (
                                    <TableExpressionEditor
                                      header={
                                        <div className="flex items-center gap-2">
                                          <StepBadge label={t("calculations.stepIf")} icon={GitBranch} />
                                          <span className="text-xs font-medium text-slate-700">{t("calculations.condition")}</span>
                                        </div>
                                      }
                                      headerActions={
                                        <Button
                                          type="button"
                                          variant="ghost"
                                          size="sm"
                                          className="h-6 px-2 text-[11px] font-normal text-slate-500 hover:bg-slate-200/60 hover:text-slate-900"
                                          onClick={() => update(index, { ...rule, condition: true })}
                                        >
                                          {t("calculations.clearCondition")}
                                        </Button>
                                      }
                                      value={rule.condition}
                                      variables={[]}
                                      fields={fields}
                                      change={condition => update(index, { ...rule, condition })}
                                    />
                                  )}
                                </div>

                                <StageConnector />

                                <div className="grid min-w-0 gap-2.5 rounded-lg border border-slate-200/75 bg-slate-50/55 p-3 dark:bg-slate-100/30">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <StepBadge label={t("calculations.stepThen")} icon={CornerDownRight} />
                                      <span className="text-xs font-medium text-slate-700">{t("calculations.actions")}</span>
                                      {rule.actions.length > 0 && (
                                        <span className="text-[11px] tabular-nums text-slate-400">{rule.actions.length}</span>
                                      )}
                                    </div>
                                  </div>

                                  {missingActions ? (
                                    <div className="flex items-center justify-center gap-1.5 rounded-md border border-dashed border-slate-200 bg-card/70 px-3 py-3 text-xs text-slate-500">
                                      <AlertCircle className="size-3.5 shrink-0 text-amber-600" aria-hidden="true" />
                                      <span>{t("calculations.noActionsHint")}</span>
                                    </div>
                                  ) : (
                                    <div className="grid min-w-0 gap-2">
                                      {rule.actions.map((action, i) => {
                                        const replace = (item: typeof action) => update(index, {
                                          ...rule,
                                          actions: rule.actions.map((old, pos) => pos === i ? item : old),
                                        });
                                        return (
                                          <div
                                            key={i}
                                            className="grid min-w-0 gap-2.5 rounded-lg border border-slate-200/90 bg-card p-3"
                                          >
                                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                                              <span className="inline-flex size-5 shrink-0 items-center justify-center rounded bg-slate-100 text-[11px] font-medium tabular-nums text-slate-500 dark:bg-slate-200/40">
                                                {i + 1}
                                              </span>
                                              {"field" in action ? (
                                                <>
                                                  <span className="text-xs font-medium text-slate-600">{t("calculations.set")}</span>
                                                  <TableSelect
                                                    aria-label={t("calculations.set")}
                                                    className={`${inlineSelectClass} min-w-[8rem]`}
                                                    value={action.field}
                                                    onValueChange={next => replace({ ...action, field: next })}
                                                  >
                                                    {targets.map(field => <TableOption key={field.id} value={field.id}>{field.name}</TableOption>)}
                                                  </TableSelect>
                                                </>
                                              ) : (
                                                <>
                                                  <span className="text-xs font-medium text-slate-600">{t("calculations.setVariable")}</span>
                                                  <Input
                                                    aria-label={t("calculations.variable")}
                                                    placeholder={t("calculations.variableNamePlaceholder")}
                                                    className="h-8 w-40 max-w-full rounded-md border-slate-200 bg-card px-2.5 font-mono text-xs text-slate-900"
                                                    value={action.variable}
                                                    onChange={event => replace({ ...action, variable: event.target.value })}
                                                  />
                                                </>
                                              )}
                                              <Tooltip>
                                                <TooltipTrigger asChild>
                                                  <Button
                                                    type="button"
                                                    size="icon-xs"
                                                    variant="ghost"
                                                    aria-label={t("calculations.remove")}
                                                    className="ml-auto text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                                                    onClick={() => update(index, { ...rule, actions: rule.actions.filter((_, pos) => pos !== i) })}
                                                  >
                                                    <Trash2 className="size-3.5" />
                                                  </Button>
                                                </TooltipTrigger>
                                                <TooltipContent>{t("calculations.remove")}</TooltipContent>
                                              </Tooltip>
                                            </div>
                                            <TableExpressionEditor
                                              header={<span className="text-[11px] font-medium text-slate-500">{t("calculations.value")}</span>}
                                              value={action.value}
                                              fields={fields}
                                              variables={rule.actions.slice(0, i).flatMap(item => "variable" in item ? [item.variable] : [])}
                                              change={value => replace({ ...action, value })}
                                            />
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}

                                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="sm"
                                      className="h-7 gap-1.5 px-2.5 text-xs"
                                      disabled={!targets.length}
                                      onClick={() => update(index, {
                                        ...rule,
                                        actions: [...rule.actions, { field: targets[0]!.id, value: { triggerTime: true } }],
                                      })}
                                    >
                                      <Plus className="size-3.5" aria-hidden="true" />
                                      {t("calculations.set")}
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      className="h-7 gap-1.5 px-2.5 text-xs text-slate-600 hover:bg-slate-200/60 hover:text-slate-900"
                                      onClick={() => update(index, {
                                        ...rule,
                                        actions: [...rule.actions, { variable: "", value: 0 }],
                                      })}
                                    >
                                      <Plus className="size-3.5" aria-hidden="true" />
                                      {t("calculations.setVariable")}
                                    </Button>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </section>
                    );
                  })}
                </div>
              )}
            </div>

            {error && (
              <div role="alert" className="flex shrink-0 items-start gap-2 border-t border-rose-200 bg-rose-50 px-5 py-2.5 text-xs text-rose-700">
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span className="break-words">{error}</span>
              </div>
            )}

            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--workspace-divider)] bg-card px-5 py-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 px-2.5 text-xs"
                  disabled={busy}
                  onClick={addRule}
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  {t("calculations.rule")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 gap-1.5 px-2.5 text-xs text-slate-600 hover:text-slate-900"
                  disabled={busy}
                  onClick={addAdvanced}
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  {t("calculations.advancedRule")}
                </Button>
              </div>
              <div className="ml-auto flex flex-wrap items-center gap-2">
                {!busy && (hasIncompleteRule || invalidExpressions.size > 0) && (
                  <span className="text-[11px] text-amber-700">{t("calculations.incompleteRulesHint")}</span>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 px-3 text-xs"
                  disabled={busy}
                  onClick={() => setOpen(false)}
                >
                  {t("common.cancel")}
                </Button>
                <Button
                  type="button"
                  variant="solid"
                  size="sm"
                  className="h-8 px-3.5 text-xs"
                  disabled={applyDisabled}
                  onClick={save}
                >
                  {busy && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
                  {t("structuredTable.views.apply")}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </ExpressionValidityContext.Provider>
    </TableFunctionsContext.Provider>
  );
}
