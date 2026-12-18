import { TableSelect, TableOption } from "./TableSelect";
import { TableConditionOptions } from "./TableConditionOptions";
import { Checkbox } from "./ui/checkbox";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { autocompletion, type CompletionContext } from "@codemirror/autocomplete";
import { useAppearanceTheme } from "./ThemeProvider";
import { Workflow, Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { calculationFields, calculationsRequireEngine, clearTableFieldCells, formulaRequiresEngine, hasTableFieldValues, updateTableField, addTableField, createTableId, TABLE_FIELD_LIMIT, type TableFunction, TABLE_ENGINE_SCHEMA_VERSION, historyFunctions, TABLE_FORMULA_FUNCTIONS, formatTableFormula, parseTableFormula, checkCalculationTypes, evaluateFormula, getTableViews, tableViewLayoutRequiredFieldIds, TABLE_LAYOUT_SCHEMA_VERSION, type Formula, type TableDocument, type TableField, type TableRule } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

const Functions = createContext<TableFunction[]>([]);
const functionName = (fn: TableFunction) => "FN_" + fn.name + "_V" + fn.version;
const control = "min-w-0 w-auto max-w-full text-sm";
const binary = ["eq", "neq", "lt", "lte", "gt", "gte", "and", "or", "add", "subtract", "multiply", "divide", "minutesBetween", "daysBetween", "concat"] as const;

function VisualExpression({ value, change, fields, variables }: {
  value: Formula; change: (value: Formula) => void; fields: TableField[]; variables?: string[];
}) {
  const { t } = useTranslation();
  const functions = useContext(Functions);
  const node = value !== null && typeof value === "object" ? value : null;
  const kind = !node ? value === null ? "null" : typeof value : "call" in node ? functionName(node.call) : "history" in node ? node.history : "op" in node ? node.op : "field" in node ? node.previous ? "previous" : "field" : "variable" in node ? "variable" : "today" in node ? "today" : "triggerTime";
  const choices: Record<string, Formula> = { field: { field: fields[0]!.id }, today: { today: true }, string: "", number: 0, boolean: true, null: null,
    empty: { op: "empty", value: "" }, not: { op: "not", value: true }, abs: { op: "abs", value: 0 }, if: { op: "if", condition: true, yes: "", no: "" } };
  const selects = fields.filter(field => field.type === "select");
  const membership = node && "values" in node ? node : null;
  const ref = membership?.value;
  const selected = ref && typeof ref === "object" && "field" in ref ? ref : null;
  const source = selects.find(field => field.id === selected?.field);
  if (selects.length) for (const op of ["in", "notIn"] as const) {
    choices[op] = { op, value: selected ?? { field: selects[0]!.id }, values: membership?.values ?? [] };
  }
  for (const fn of functions) choices[functionName(fn)] = { call: fn, args: fn.parameters.map(() => 0) };
  for (const name of historyFunctions) choices[name] = { history: name, fieldId: fields.find(field => field.trackHistory)?.id ?? fields[0]!.id,
    ...(["ENTER_COUNT", "LAST_ENTERED", "MINUTES_IN"].includes(name) ? { match: "" } : {}) };
  for (const op of binary) {
    const def = op === "and" || op === "or" ? true : op === "concat" || op === "minutesBetween" || op === "daysBetween" ? "" : 0;
    choices[op] = { op, left: def, right: def };
  }
  if (variables) {
    choices.previous = { field: fields[0]!.id, previous: true };
    choices.triggerTime = { triggerTime: true };
    if (variables.length) choices.variable = { variable: variables[0]! };
  }
  const child = (label: string, input: Formula, update: (next: Formula) => void) => <div className="grid gap-1 border-l pl-3">
    <span className="text-xs text-muted-foreground">{t(`calculations.${label}`)}</span>
    <VisualExpression fields={fields} variables={variables} value={input} change={update} />
  </div>;
  return <div className="grid min-w-0 gap-2">
    <div className="flex flex-wrap items-center gap-2">
      <TableSelect aria-label={t("calculations.expression")} className={control} value={kind} onValueChange={next => change(choices[next]!)}>
        {Object.keys(choices).map(key => <TableOption key={key} value={key}>{key.startsWith("FN_") ? key : key === "in" || key === "notIn" ? t(`structuredTable.operators.${key}`) : t(`calculations.${key}`)}</TableOption>)}
      </TableSelect>
      {node && "field" in node && <TableSelect aria-label={t("calculations.field")} className={control} value={node.field} onValueChange={next => change({ ...node, field: next })}>
        {fields.map(field => <TableOption key={field.id} value={field.id}>{field.name}</TableOption>)}
      </TableSelect>}
      {node && "history" in node && <>
        <TableSelect aria-label={t("calculations.field")} value={node.fieldId} onValueChange={fieldId => change({ ...node, fieldId })}>
          {fields.map(field => <TableOption key={field.id} value={field.id}>{field.name}</TableOption>)}
        </TableSelect>
        {node.match !== undefined && <Input aria-label={t("calculations.value")} value={node.match} onChange={event => change({ ...node, match: event.target.value })} />}
      </>}
      {node && "variable" in node && <TableSelect className={control} value={node.variable} onValueChange={next => change({ variable: next })}>
        {variables?.map(name => <TableOption key={name} value={name}>{name}</TableOption>)}
      </TableSelect>}
      {(typeof value === "string" || typeof value === "number") && <Input className="w-40 flex-1" type={typeof value === "number" ? "number" : "text"} value={value}
        onChange={event => change(typeof value === "number" ? Number(event.target.value) : event.target.value)} />}
      {typeof value === "boolean" && <label className="flex items-center gap-2 text-sm"><Checkbox checked={value} onCheckedChange={checked => change(checked === true)} />{String(value)}</label>}
    </div>
    {node && "call" in node && node.args.map((arg, index) => <div key={index} className="grid gap-1 border-l pl-3">
      <span className="text-xs text-muted-foreground">{node.call.parameters[index]}</span>
      <VisualExpression value={arg} fields={fields} variables={variables} change={value => change({ ...node, args: node.args.map((item, i) => i === index ? value : item) })} />
    </div>)}
    {node && "op" in node && ("values" in node ? <div className="flex flex-wrap items-center gap-2">
      <TableSelect aria-label={t("calculations.field")} value={selected?.field ?? ""} onValueChange={field => change({ ...node, value: { ...selected, field }, values: [] })}>
        {selects.map(field => <TableOption key={field.id} value={field.id}>{field.name}</TableOption>)}
      </TableSelect>
      {variables && selected && <label className="flex items-center gap-1 text-sm">
        <Checkbox checked={!!selected.previous} onCheckedChange={previous => change({ ...node, value: { field: selected.field, ...(previous ? { previous: true } : {}) } })} />
        {t("calculations.previous")}
      </label>}
      {source && <TableConditionOptions field={source} label={t("calculations.value")} values={node.values} change={values => change({ ...node, values })} />}
    </div> : "value" in node ? child("value", node.value, value => change({ ...node, value })) : node.op === "if" ? <>
      {child("condition", node.condition, condition => change({ ...node, condition }))}
      {child("yes", node.yes, yes => change({ ...node, yes }))}
      {child("no", node.no, no => change({ ...node, no }))}
    </> : <>{child("left", node.left, left => change({ ...node, left }))}{child("right", node.right, right => change({ ...node, right }))}</>)}
  </div>;
}

const ExpressionValidity = createContext<(id: string, invalid: boolean) => void>(() => {});

// Keep references stable even when two properties have the same display name.
function mapReferences(formula: Formula, resolve: (key: string) => string): Formula {
  if (!formula || typeof formula !== "object") return formula;
  const map = (value: Formula) => mapReferences(value, resolve);
  if ("field" in formula) return { ...formula, field: resolve(formula.field) };
  if ("history" in formula) return { ...formula, fieldId: resolve(formula.fieldId) };
  if ("call" in formula) return { ...formula, args: formula.args.map(map) };
  if (!("op" in formula)) return formula;
  if ("value" in formula) return { ...formula, value: map(formula.value) };
  if (formula.op === "if") return { ...formula, condition: map(formula.condition), yes: map(formula.yes), no: map(formula.no) };
  return { ...formula, left: map(formula.left), right: map(formula.right) };
}

function Expression(props: Parameters<typeof VisualExpression>[0] & { column?: boolean; fresh?: boolean }) {
  const { t } = useTranslation();
  const { resolvedTheme } = useAppearanceTheme();
  const [textMode, setTextMode] = useState(!!props.column);
  const label = (id: string) => {
    const field = props.fields.find(item => item.id === id);
    return field && !props.fields.some(other => other.id !== id && (other.name === field.name || other.id === field.name)) ? field.name : id;
  };
  const resolve = (name: string) => {
    const field = props.fields.find(item => item.id === name) ?? props.fields.find(item => label(item.id) === name);
    if (!field) throw new Error(t("calculations.unknownProperty") + " · " + name);
    return field.id;
  };
  const format = () => formatTableFormula(mapReferences(props.value, label));
  const [draft, setDraft] = useState(() => props.fresh ? "" : format());
  const [error, setError] = useState("");
  const id = useId();
  const custom = useContext(Functions);
  const validity = useContext(ExpressionValidity);
  const last = useRef(JSON.stringify(props.value));
  const signature = JSON.stringify(props.value);
  useEffect(() => {
    if (signature !== last.current) {
      last.current = signature;
      setDraft(format());
      setError("");
      validity(id, false);
    }
  }, [signature, props.value, validity, id]);
  useEffect(() => () => validity(id, false), [validity, id]);
  const completion = useMemo(() => autocompletion({ override: [(context: CompletionContext) => {
    const word = context.matchBefore(/[A-Za-z_][A-Za-z_0-9]*/);
    if (!word && !context.explicit) return null;
    const select = props.fields.find(field => field.type === "select" && field.options?.length);
    const functions = TABLE_FORMULA_FUNCTIONS.filter(item => props.variables !== undefined || !["PREVIOUS", "VARIABLE", "TRIGGER_TIME"].includes(item.name));
    return { from: word?.from ?? context.pos, options: [
      ...custom.map(fn => ({ label: functionName(fn), type: "function", detail: "(" + fn.parameters.join(", ") + ")", apply: functionName(fn) + "(" + fn.parameters.map(() => "0").join(", ") + ")" })),
      ...functions.map(item => ({ label: item.name, type: "function", detail: `(${item.arguments.map((arg, index) => arg + ": " + item.argumentTypes[index]).join(", ")}) → ${item.returns}`,
        info: t("calculations.functionHelp." + item.name), apply: select && (item.name === "IN" || item.name === "NOT_IN")
          ? formatTableFormula({ op: item.name === "IN" ? "in" : "notIn", value: { field: label(select.id) }, values: select.options!.slice(0, 2) })
          : `${item.name}(${item.arguments.map(() => '""').join(", ")})` })),
      ...props.fields.map(field => ({ label: field.name, type: "variable", detail: field.type, apply: `FIELD(${JSON.stringify(label(field.id))})` })),
      ...(props.variables ?? []).map(name => ({ label: name, type: "variable", apply: `VARIABLE(${JSON.stringify(name)})` })),
    ] };
  }] }), [custom, props.fields, props.variables, t]);
  return <div className="grid min-w-0 gap-2">
    <div className="flex gap-2">
      <Button size="sm" variant={textMode ? "ghost" : "soft"} disabled={!!error || !props.fields.length} onClick={() => setTextMode(false)}>{t("calculations.visual")}</Button>
      <Button size="sm" variant={textMode ? "soft" : "ghost"} onClick={() => { if (!textMode) setDraft(format()); setTextMode(true); }}>{t("calculations.textMode")}</Button>
    </div>
    {textMode ? <>
      <CodeMirror className="min-w-0 overflow-hidden rounded-lg border bg-muted/25 text-sm focus-within:border-primary focus-within:ring-1 focus-within:ring-primary"
        placeholder={t("calculations.placeholder")} value={draft} theme={resolvedTheme} aria-label={t("calculations.expression")} minHeight={props.column ? "100px" : "72px"} maxHeight="200px"
        extensions={[completion]} basicSetup={{ lineNumbers: false, foldGutter: false }}
        onChange={source => {
          setDraft(source);
          try {
            const next = mapReferences(parseTableFormula(source, custom), resolve);
            last.current = JSON.stringify(next);
            props.change(next);
            setError("");
            validity(id, false);
          } catch (failure) { setError(String(failure)); validity(id, true); }
        }} />
      {!props.column && <p className="text-xs text-muted-foreground">{t("calculations.textHelp")}</p>}
      {error && <p role="alert" className="break-words text-xs text-destructive">{error}</p>}
    </> : <VisualExpression {...props} />}

  </div>;
}

type CalculationProps = { document: TableDocument; commit: (next: TableDocument) => Promise<boolean> };

export function InlineFormula({ document: source, formulaId, name, commit, close }: CalculationProps & {
  formulaId: string; name: string; close: () => void;
}) {
  const { t } = useTranslation();
  const [newId] = useState(() => createTableId("fld"));
  const selectedId = formulaId || newId;
  const original = source.fields.find(field => field.id === selectedId);
  const wasFormula = !!original && Object.hasOwn(source.computed ?? {}, selectedId);
  const [resultType, setResultType] = useState<TableField["type"]>(
    original && original.type !== "attachment" && original.type !== "multiSelect" ? original.type : "text",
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
  const validity = useCallback((_id: string, invalid: boolean) => setInvalid(invalid), []);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const fields = document.fields.filter(field => field.type !== "attachment" && field.type !== "multiSelect");
  const save = async () => {
    if (!name.trim() || source.fields.some(field => field.id !== selectedId && field.name === name.trim())) {
      setError(t("calculations.uniqueName"));
      return;
    }
    setBusy(true);
    try {
      const computed = { ...source.computed, [selectedId]: value };
      const prepared = original && !wasFormula ? clearTableFieldCells(document, selectedId) : document;
      checkCalculationTypes(fields, computed, source.rules ?? []);
      for (const row of prepared.records) evaluateFormula({ field: selectedId }, row, computed, undefined, source.history);
      if (original && !wasFormula && hasTableFieldValues(source, selectedId)) {
        const confirmKey = original.type === "attachment"
          ? "calculations.confirmConvertAttachment"
          : "calculations.confirmConvertToFormula";
        if (!window.confirm(t(confirmKey))) return;
      }
      const next: TableDocument = { ...prepared, computed, views: getTableViews(prepared),
        schemaVersion: source.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION || formulaRequiresEngine(value)
          ? TABLE_ENGINE_SCHEMA_VERSION : TABLE_LAYOUT_SCHEMA_VERSION };
      const result = original && original.name !== name.trim() ? updateTableField(next, selectedId, { name: name.trim() }) : next;
      if (await commit(result)) close();
    } catch (failure) { setError(String(failure)); }
    finally { setBusy(false); }
  };
  return <Functions.Provider value={source.functions ?? []}><ExpressionValidity.Provider value={validity}>
    <div className="grid min-w-0 gap-2">

        <Expression column fresh={!written} value={value} fields={fields.filter(f => f.id !== selectedId)}
          change={value => {
            setWritten(true);
            setError("");
            setValue(value);
            if (canRetype) {
              const candidates: TableField["type"][] = ["number", "checkbox", "datetime", "date", "text"];
              if (original && ["url", "select"].includes(original.type)) candidates.unshift(original.type);
              for (const type of candidates) {
                try {
                  checkCalculationTypes(fields.map(f => f.id === selectedId ? { ...f, type } : f), { [selectedId]: value }, []);
                  setResultType(type);
                  break;
                } catch { /* Try the next compatible result type. */ }
              }
            }
          }}
        />
      {error && <p role="alert" className="break-words text-xs text-destructive">{error}</p>}
      <Button size="sm" className="justify-self-end" disabled={busy || invalid || !written} onClick={save}>{t("structuredTable.views.apply")}</Button>
    </div>
  </ExpressionValidity.Provider></Functions.Provider>;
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
  const document = extra ? addTableField(source, extra) : source;
  const functions = source.functions ?? [];
  const computed = source.computed ?? {};
  const [rules, setRules] = useState(source.rules ?? []);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const prevOpen = useRef(false);
  useEffect(() => {
    if (open && !prevOpen.current) {
      setExtra(null);
      setAdvanced([]);
      setRules(source.rules ?? []);
      setError("");
    }
    prevOpen.current = open;
  }, [open, source.rules]);
  const [invalidExpressions, setInvalidExpressions] = useState<Set<string>>(() => new Set());
  const setValidity = useCallback((id: string, invalid: boolean) => setInvalidExpressions(current => {
    if (current.has(id) === invalid) return current;
    const next = new Set(current);
    if (invalid) next.add(id); else next.delete(id);
    return next;
  }), []);
  const fields = document.fields.filter(field => field.type !== "attachment" && field.type !== "multiSelect");
  const targets = fields.filter(field => !Object.hasOwn(computed, field.id));
  const views = getTableViews(document);
  const update = (index: number, rule: TableRule) => setRules(rules.map((item, i) => i === index ? rule : item));
  const selects = targets.filter(field => field.type === "select" && field.options?.length);
  const timestamps = targets.filter(field => field.type === "datetime");
  const timestampRule = (field: string, values: string[], target: string): TableRule => ({
    trigger: { field }, condition: values.length === 1 ? { op: "eq", left: { field }, right: values[0]! } : { op: "in", value: { field }, values },
    actions: [{ field: target, value: { triggerTime: true } }],
  });
  const simpleRule = (rule: TableRule) => {
    const field = rule.trigger === "create" ? null : rule.trigger.field;
    const source = selects.find(item => item.id === field);
    const condition = rule.condition;
    const action = rule.actions[0];
    if (!source || rule.cascade || !condition || typeof condition !== "object" || !("op" in condition)) return null;
    const values = condition.op === "in" ? condition.values : condition.op === "eq" && typeof condition.right === "string" ? [condition.right] : null;
    const ref = condition.op === "in" ? condition.value : condition.op === "eq" ? condition.left : null;
    if (!values || !ref || typeof ref !== "object" || !("field" in ref) || ref.previous || ref.field !== field || rule.actions.length !== 1 || !action || !("field" in action)
      || !timestamps.some(item => item.id === action.field) || !action.value || typeof action.value !== "object" || !("triggerTime" in action.value)) return null;
    return { source, values, target: action.field };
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
    setRules(rules.filter((_, i) => i !== index));
    setAdvanced(advanced.filter(i => i !== index).map(i => i > index ? i - 1 : i));
  };
  const addAdvanced = () => setRules([...rules, { trigger: "create", condition: true, actions: [] }]);
  const addRule = () => {
    const field = selects.find(item => /^(状态|status)$/i.test(item.name)) ?? selects[0];
    if (!field) return addAdvanced();
    const target = timestamps.find(item => item.name === t("calculations.completedAt"))?.id ?? extra?.id ?? newTimestamp() ?? timestamps[0]?.id;
    if (!target) return addAdvanced();
    const value = field.options!.find(option => /^(完成|已完成|done|completed)$/i.test(option)) ?? field.options![0]!;
    setRules([...rules, timestampRule(field.id, [value], target)]);
  };
  const save = async () => {
    if (invalidExpressions.size) return;
    if (!functions.length && !Object.keys(computed).length && !rules.length && !Object.keys(document.computed ?? {}).length && !document.rules?.length) {
      setOpen(false);
      return;
    }
    setBusy(true);
    try {
      checkCalculationTypes(fields, computed, rules);
      for (const row of document.records) for (const field of Object.keys(computed)) evaluateFormula({ field }, row, computed, undefined, document.history);
      const next: TableDocument = { ...document, ...(functions.length ? { functions } : {}), schemaVersion: functions.length || document.schemaVersion === TABLE_ENGINE_SCHEMA_VERSION || calculationsRequireEngine({ computed, rules }) ? TABLE_ENGINE_SCHEMA_VERSION : TABLE_LAYOUT_SCHEMA_VERSION, fields: document.fields, records: document.records,
        views, cellEncoding: document.cellEncoding, computed, rules };
      if (await commit(next)) setOpen(false);
    } catch (failure) { setError(String(failure)); }
    finally { setBusy(false); }
  };
  return <Functions.Provider value={functions}><ExpressionValidity.Provider value={setValidity}><Dialog open={open} onOpenChange={setOpen}>
    {!hideTrigger && <DialogTrigger asChild><Button variant="ghost" size="sm" disabled={!fields.length}><Workflow className="size-[13px]" />{t("calculations.automation")}</Button></DialogTrigger>}
    <DialogContent className="max-h-[90vh] min-w-0 gap-3 overflow-auto sm:max-w-[740px] [&>*]:min-w-0">
      <DialogTitle>{t("calculations.automation")}</DialogTitle>
      {!rules.length && <p className="text-sm text-muted-foreground">{t("calculations.intro")}</p>}
      {rules.map((rule, index) => {
        const simple = simpleRule(rule);
        return <section key={index} className="grid gap-3 rounded-lg border p-3">
        {simple && !advanced.includes(index) ? <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {t("calculations.on")}
            <TableSelect aria-label={t("calculations.when")} value={simple.source.id} onValueChange={id => {
              const field = selects.find(item => item.id === id)!;
              update(index, timestampRule(id, [field.options![0]!], simple.target));
            }}>
              {selects.map(field => <TableOption key={field.id} value={field.id}>{field.name}</TableOption>)}
            </TableSelect>
            {t("calculations.becomes")}
            <TableConditionOptions label={t("calculations.becomes")} field={simple.source} values={simple.values}
              change={values => update(index, timestampRule(simple.source.id, values, simple.target))} />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {t("calculations.set")}
            <TableSelect aria-label={t("calculations.set")} value={simple.target} onValueChange={id => {
              const target = id || newTimestamp();
              if (target) update(index, timestampRule(simple.source.id, simple.values, target));
            }}>
              {timestamps.map(field => <TableOption key={field.id} value={field.id}>{field.name}</TableOption>)}
              {!extra && document.fields.length < TABLE_FIELD_LIMIT && <TableOption value="">{t("calculations.newTimestamp")}</TableOption>}
            </TableSelect>
            {t("calculations.toTime")}
          </div>
          <div className="flex justify-between">
            <Button variant="ghost" size="sm" onClick={() => setAdvanced([...advanced, index])}>{t("calculations.advanced")}</Button>
            <Button variant="ghost" size="sm" onClick={() => removeRule(index)}>{t("calculations.remove")}</Button>
          </div>
        </> : <>
        <div className="flex items-center gap-2"><strong>{t("calculations.when")}</strong>
          <TableSelect aria-label={t("calculations.when")} className={`${control} flex-1`} value={rule.trigger === "create" ? "" : rule.trigger.field}
            onValueChange={next => update(index, { ...rule, trigger: next ? { field: next } : "create" })}>
            <TableOption value="">{t("calculations.create")}</TableOption>
            {targets.map(field => <TableOption key={field.id} value={field.id}>{field.name} · {t("calculations.changed")}</TableOption>)}
          </TableSelect>
          <Button size="icon" variant="ghost" aria-label={t("calculations.remove")} onClick={() => removeRule(index)}><Trash2 /></Button>
        </div>
        <label className="flex items-center gap-2 text-sm"><Checkbox checked={!!rule.cascade} onCheckedChange={enabled => {
          const next = { ...rule };
          if (enabled) next.cascade = true; else delete next.cascade;
          update(index, next);
        }} />{t("calculations.cascade")}</label>
        <span className="text-xs">{t("calculations.condition")}</span>
        <Expression value={rule.condition} variables={[]} fields={fields} change={condition => update(index, { ...rule, condition })} />
        {rule.actions.map((action, i) => {
          const replace = (item: typeof action) => update(index, { ...rule, actions: rule.actions.map((old, pos) => pos === i ? item : old) });
          return <div className="grid gap-2 border-l-2 pl-3" key={i}>
            <div className="flex items-center gap-2">{t("calculations.set")}
              {"field" in action ? <TableSelect aria-label={t("calculations.set")} className={control} value={action.field} onValueChange={next => replace({ ...action, field: next })}>
                {targets.map(field => <TableOption key={field.id} value={field.id}>{field.name}</TableOption>)}
              </TableSelect> : <Input value={action.variable} onChange={event => replace({ ...action, variable: event.target.value })} />}
              <Button size="icon" variant="ghost" aria-label={t("calculations.remove")} onClick={() => update(index, { ...rule, actions: rule.actions.filter((_, pos) => pos !== i) })}><Trash2 /></Button>
            </div>
            <Expression value={action.value} fields={fields} variables={rule.actions.slice(0, i).flatMap(item => "variable" in item ? [item.variable] : [])}
              change={value => replace({ ...action, value })} />
          </div>;
        })}
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={!targets.length} onClick={() => update(index, { ...rule, actions: [...rule.actions, { field: targets[0]!.id, value: { triggerTime: true } }] })}><Plus />{t("calculations.set")}</Button>
          <Button variant="outline" size="sm" onClick={() => update(index, { ...rule, actions: [...rule.actions, { variable: "", value: 0 }] })}><Plus />{t("calculations.variable")}</Button>
        </div>
        </>}
      </section>})}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={addRule}><Plus />{t("calculations.rule")}</Button>
          <Button variant="ghost" onClick={addAdvanced}>{t("calculations.advancedRule")}</Button>
        </div>
        <Button disabled={busy || invalidExpressions.size > 0 || rules.some(rule => !rule.actions.length || simpleRule(rule)?.values.length === 0)} onClick={save}>{t("structuredTable.views.apply")}</Button>
      </div>
    </DialogContent>
  </Dialog></ExpressionValidity.Provider></Functions.Provider>;
}
