import { Fragment, createContext, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import CodeMirror from "@uiw/react-codemirror";
import { autocompletion, type CompletionContext } from "@codemirror/autocomplete";
import { useTranslation } from "react-i18next";
import {
  extraBinaryOps, extraUnaryOps, formulaOpName,
  formatTableFormula,
  historyFunctions,
  parseTableFormula,
  TABLE_FORMULA_FUNCTIONS,
  type Formula,
  type TableField,
  type TableFunction,
} from "@edgeever/shared";
import { cn } from "@/lib/utils";
import { TableConditionOptions } from "./TableConditionOptions";
import { TableOption, TableOptionGroup, TableOptionSeparator, TableSelect } from "./TableSelect";
import { useAppearanceTheme } from "./ThemeProvider";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";

export const TableFunctionsContext = createContext<TableFunction[]>([]);
export const ExpressionValidityContext = createContext<(id: string, invalid: boolean) => void>(() => {});
export const tableFunctionName = (fn: TableFunction) => "FN_" + fn.name + "_V" + fn.version;

const selectControl = "h-8 min-w-0 w-auto max-w-full rounded-md border-slate-200 bg-card px-2.5 text-xs text-slate-800 shadow-none";
const inputControl = "h-8 min-w-[6.5rem] flex-1 rounded-md border-slate-200 bg-card px-2.5 text-xs text-slate-900";
const binaryOps = [
  "eq", "neq", "lt", "lte", "gt", "gte", "and", "or",
  "add", "subtract", "multiply", "divide", "minutesBetween", "daysBetween", "concat",
] as const;

const extendedNames = new Set([...extraUnaryOps, ...extraBinaryOps].map(formulaOpName));
const EXPRESSION_GROUPS = [
  { id: "references", keys: ["field", "previous", "triggerTime", "variable", "today"] as readonly string[] },
  { id: "logic", keys: ["eq", "neq", "in", "notIn", "lt", "lte", "gt", "gte", "empty", "and", "or", "not", "if"] as readonly string[] },
  { id: "mathDate", keys: ["add", "subtract", "multiply", "divide", "abs", "minutesBetween", "daysBetween", "sum", "avg", "min", "max", "round", "mod", "floor", "ceil", "year", "month", "day"] as readonly string[] },
  { id: "textHistory", keys: ["concat", "upper", "lower", "trim", "len", "contains", "leftText", "rightText", "count", "includes", "join", ...historyFunctions] as readonly string[] },
  { id: "literals", keys: ["string", "number", "boolean", "null"] as readonly string[] },
] as const;

type VisualExpressionProps = {
  value: Formula;
  change: (value: Formula) => void;
  fields: TableField[];
  variables?: string[];
  depth?: number;
  compact?: boolean;
};

function VisualExpression({ value, change, fields, variables, depth = 0, compact = false }: VisualExpressionProps) {
  const { t } = useTranslation();
  const functions = useContext(TableFunctionsContext);
  const node = value !== null && typeof value === "object" ? value : null;
  const kind = !node
    ? value === null ? "null" : typeof value
    : "call" in node ? tableFunctionName(node.call)
      : "history" in node ? node.history
        : "op" in node ? node.op
          : "field" in node ? node.previous ? "previous" : "field"
            : "variable" in node ? "variable"
              : "today" in node ? "today" : "triggerTime";

  const choices: Record<string, Formula> = {
    field: { field: fields[0]!.id },
    today: { today: true },
    string: "",
    number: 0,
    boolean: true,
    null: null,
    empty: { op: "empty", value: "" },
    not: { op: "not", value: true },
    abs: { op: "abs", value: 0 },
    if: { op: "if", condition: true, yes: "", no: "" },
  };
  const selects = fields.filter(field => field.type === "select");
  const membership = node && "values" in node ? node : null;
  const ref = membership?.value;
  const selected = ref && typeof ref === "object" && "field" in ref ? ref : null;
  const source = selects.find(field => field.id === selected?.field);
  if (selects.length) {
    for (const op of ["in", "notIn"] as const) {
      choices[op] = { op, value: selected ?? { field: selects[0]!.id }, values: membership?.values ?? [] };
    }
  }
  const customKeys: string[] = [];
  for (const fn of functions) {
    const key = tableFunctionName(fn);
    customKeys.push(key);
    choices[key] = { call: fn, args: fn.parameters.map(() => 0) };
  }
  for (const name of historyFunctions) {
    choices[name] = {
      history: name,
      fieldId: fields.find(field => field.trackHistory)?.id ?? fields[0]!.id,
      ...(["ENTER_COUNT", "LAST_ENTERED", "MINUTES_IN"].includes(name) ? { match: "" } : {}),
    };
  }
  const tags = fields.find(field => field.type === "multiSelect");
  for (const op of extraUnaryOps) {
    if (op === "count") {
      if (tags) choices[op] = { op, value: { field: tags.id } };
      continue;
    }
    const value = op === "year" || op === "month" || op === "day" ? { today: true as const }
      : op === "floor" || op === "ceil" ? 0 : "";
    choices[op] = { op, value };
  }
  for (const op of extraBinaryOps) {
    if (op === "join" || op === "includes") {
      if (tags) choices[op] = { op, left: { field: tags.id }, right: op === "join" ? ", " : tags.options?.[0] ?? "" };
      continue;
    }
    const text = op === "leftText" || op === "rightText" || op === "contains";
    choices[op] = { op, left: text ? "" : 0, right: op === "contains" ? "" : op === "round" ? 2 : 1 };
  }
  for (const op of binaryOps) {
    const def = op === "and" || op === "or"
      ? true
      : op === "concat" || op === "minutesBetween" || op === "daysBetween" ? "" : 0;
    choices[op] = { op, left: def, right: def };
  }
  if (variables) {
    choices.previous = { field: fields[0]!.id, previous: true };
    choices.triggerTime = { triggerTime: true };
    if (variables.length) choices.variable = { variable: variables[0]! };
  }

  const groupedKeys = [
    ...EXPRESSION_GROUPS.map(group => ({
      id: group.id,
      keys: group.keys.filter(key => Object.hasOwn(choices, key)),
    })),
    ...(customKeys.length ? [{ id: "custom", keys: customKeys }] : []),
  ].filter(group => group.keys.length > 0);

  const optionLabel = (key: string) =>
    extendedNames.has(formulaOpName(key)) ? t("structuredTable.formulaLabels." + formulaOpName(key)) : key.startsWith("FN_")
      ? key
      : key === "in" || key === "notIn"
        ? t(`structuredTable.operators.${key}`)
        : t(`calculations.${key}`);

  const branchClass = compact
    ? "grid min-w-0 gap-1.5 border-l-2 border-slate-200 py-0.5 pl-2.5"
    : cn(
        "grid min-w-0 gap-1.5 rounded-md border border-slate-200/80 p-2.5",
        depth % 2 === 0 ? "bg-slate-50/70 dark:bg-slate-100/35" : "bg-card",
      );

  const renderChild = (labelKey: string, input: Formula, update: (next: Formula) => void, rawLabel?: string) => (
    <div className={branchClass}>
      <span className="text-[11px] font-medium text-slate-500">{rawLabel ?? t(`calculations.${labelKey}`)}</span>
      <VisualExpression
        fields={fields}
        variables={variables}
        value={input}
        change={update}
        depth={depth + 1}
        compact={compact}
      />
    </div>
  );

  return (
    <div className="grid min-w-0 gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <TableSelect
          aria-label={t("calculations.expression")}
          className={selectControl}
          value={kind}
          onValueChange={next => change(choices[next]!)}
        >
          {groupedKeys.map((group, groupIndex) => (
            <Fragment key={group.id}>
              {groupIndex > 0 && <TableOptionSeparator />}
              <TableOptionGroup label={t(`calculations.exprGroups.${group.id}`)}>
                {group.keys.map(key => (
                  <TableOption key={key} value={key}>{optionLabel(key)}</TableOption>
                ))}
              </TableOptionGroup>
            </Fragment>
          ))}
        </TableSelect>

        {node && "field" in node && (
          <TableSelect
            aria-label={t("calculations.field")}
            className={selectControl}
            value={node.field}
            onValueChange={next => change({ ...node, field: next })}
          >
            {fields.map(field => <TableOption key={field.id} value={field.id}>{field.name}</TableOption>)}
          </TableSelect>
        )}

        {node && "history" in node && (
          <>
            <TableSelect
              aria-label={t("calculations.field")}
              className={selectControl}
              value={node.fieldId}
              onValueChange={fieldId => change({ ...node, fieldId })}
            >
              {fields.map(field => <TableOption key={field.id} value={field.id}>{field.name}</TableOption>)}
            </TableSelect>
            {node.match !== undefined && (
              <Input
                aria-label={t("calculations.value")}
                className={inputControl}
                value={node.match}
                onChange={event => change({ ...node, match: event.target.value })}
              />
            )}
          </>
        )}

        {node && "variable" in node && (
          <TableSelect
            aria-label={t("calculations.variable")}
            className={selectControl}
            value={node.variable}
            onValueChange={next => change({ variable: next })}
          >
            {variables?.map(name => <TableOption key={name} value={name}>{name}</TableOption>)}
          </TableSelect>
        )}

        {(typeof value === "string" || typeof value === "number") && (
          <Input
            aria-label={t("calculations.value")}
            className={cn(inputControl, typeof value === "number" && "tabular-nums")}
            type={typeof value === "number" ? "number" : "text"}
            value={value}
            onChange={event => change(typeof value === "number" ? Number(event.target.value) : event.target.value)}
          />
        )}

        {typeof value === "boolean" && (
          <label className="inline-flex h-8 cursor-pointer items-center gap-2 rounded-md border border-slate-200 bg-card px-2.5 text-xs text-slate-800 transition-colors hover:bg-slate-50">
            <Checkbox checked={value} onCheckedChange={checked => change(checked === true)} />
            <span>{t(value ? "calculations.booleanTrue" : "calculations.booleanFalse")}</span>
          </label>
        )}
      </div>

      {node && "call" in node && (
        <div className="grid min-w-0 gap-1.5">
          {node.args.map((arg, index) => (
            <Fragment key={index}>
              {renderChild(
                "",
                arg,
                next => change({ ...node, args: node.args.map((item, i) => i === index ? next : item) }),
                node.call.parameters[index],
              )}
            </Fragment>
          ))}
        </div>
      )}

      {node && "op" in node && (
        "values" in node ? (
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <TableSelect
              aria-label={t("calculations.field")}
              className={selectControl}
              value={selected?.field ?? ""}
              onValueChange={field => change({ ...node, value: { ...selected, field }, values: [] })}
            >
              {selects.map(field => <TableOption key={field.id} value={field.id}>{field.name}</TableOption>)}
            </TableSelect>
            {variables && selected && (
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-card px-2.5 text-xs text-slate-700 transition-colors hover:bg-slate-50">
                <Checkbox
                  checked={!!selected.previous}
                  onCheckedChange={previous => change({
                    ...node,
                    value: { field: selected.field, ...(previous ? { previous: true } : {}) },
                  })}
                />
                <span>{t("calculations.previous")}</span>
              </label>
            )}
            {source && (
              <TableConditionOptions
                className="min-w-[8rem] flex-1 sm:flex-none"
                field={source}
                label={t("calculations.value")}
                values={node.values}
                change={values => change({ ...node, values })}
              />
            )}
          </div>
        ) : "value" in node ? (
          renderChild("value", node.value, next => change({ ...node, value: next }))
        ) : node.op === "if" ? (
          <div className="grid min-w-0 gap-1.5">
            {renderChild("condition", node.condition, condition => change({ ...node, condition }))}
            {renderChild("yes", node.yes, yes => change({ ...node, yes }))}
            {renderChild("no", node.no, no => change({ ...node, no }))}
          </div>
        ) : (
          <div className={cn("grid min-w-0 gap-1.5", !compact && depth === 0 && "sm:grid-cols-2")}>
            {renderChild("left", node.left, left => change({ ...node, left }))}
            {renderChild("right", node.right, right => change({ ...node, right }))}
          </div>
        )
      )}
    </div>
  );
}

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

export function TableExpressionEditor(props: Omit<VisualExpressionProps, "depth" | "compact"> & {
  column?: boolean;
  fresh?: boolean;
  header?: ReactNode;
  headerActions?: ReactNode;
}) {
  const { t } = useTranslation();
  const { resolvedTheme } = useAppearanceTheme();
  const [textMode, setTextMode] = useState(!!props.column);
  const label = (id: string) => {
    const field = props.fields.find(item => item.id === id);
    return field && !props.fields.some(other => other.id !== id && (other.name === field.name || other.id === field.name)) ? field.name : id;
  };
  const resolve = (name: string) => {
    const field = props.fields.find(item => item.id === name) ?? props.fields.find(item => label(item.id) === name);
    if (!field) throw new Error(t("structuredTable.editorHints.field") + " · " + name);
    return field.id;
  };
  const format = () => formatTableFormula(mapReferences(props.value, label));
  const [draft, setDraft] = useState(() => props.fresh ? "" : format());
  const [error, setError] = useState("");
  const id = useId();
  const custom = useContext(TableFunctionsContext);
  const validity = useContext(ExpressionValidityContext);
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

  const completion = useMemo(() => autocompletion({
    override: [(context: CompletionContext) => {
      const word = context.matchBefore(/[A-Za-z_][A-Za-z_0-9]*/);
      if (!word && !context.explicit) return null;
      const select = props.fields.find(field => field.type === "select" && field.options?.length);
      const tags = props.fields.find(field => field.type === "multiSelect");
      const functions = TABLE_FORMULA_FUNCTIONS.filter(item => props.variables !== undefined || !["PREVIOUS", "VARIABLE", "TRIGGER_TIME"].includes(item.name));
      return {
        from: word?.from ?? context.pos,
        options: [
          ...custom.map(fn => ({
            label: tableFunctionName(fn),
            type: "function",
            detail: "(" + fn.parameters.join(", ") + ")",
            apply: tableFunctionName(fn) + "(" + fn.parameters.map(() => "0").join(", ") + ")",
          })),
          ...functions.map(item => ({
            label: item.name,
            type: "function",
            detail: `(${item.arguments.map((arg, index) => arg + ": " + item.argumentTypes[index]).join(", ")}) → ${item.returns}`,
            info: t((extendedNames.has(item.name) ? "structuredTable.formulaLabels." : "calculations.functionHelp.") + item.name),
            apply: select && (item.name === "IN" || item.name === "NOT_IN")
              ? formatTableFormula({ op: item.name === "IN" ? "in" : "notIn", value: { field: label(select.id) }, values: select.options!.slice(0, 2) })
              : `${item.name}(${item.argumentTypes.map(type => type === "multiSelect" && tags ? `FIELD(${JSON.stringify(label(tags.id))})` : type === "number" ? "0" : type === "date | datetime" ? "TODAY()" : '""').join(", ")})`,
          })),
          ...props.fields.map(field => ({ label: field.name, type: "variable", detail: field.type, apply: `FIELD(${JSON.stringify(label(field.id))})` })),
          ...(props.variables ?? []).map(name => ({ label: name, type: "variable", apply: `VARIABLE(${JSON.stringify(name)})` })),
        ],
      };
    }],
  }), [custom, props.fields, props.variables, t]);

  return (
    <div className="grid min-w-0 gap-2">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          {props.header ?? (
            <span className="text-[11px] font-medium text-slate-500">{t("calculations.expression")}</span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {props.headerActions}
          <div className="inline-flex shrink-0 items-center rounded-md border border-slate-200/90 bg-slate-100/80 p-0.5 dark:bg-slate-200/20">
            <button
              type="button"
              disabled={!!error || !props.fields.length}
              aria-pressed={!textMode}
              onClick={() => setTextMode(false)}
              className={cn(
                "inline-flex h-6 items-center rounded-[4px] px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15 disabled:pointer-events-none disabled:opacity-45",
                !textMode ? "bg-card text-slate-900 shadow-xs" : "text-slate-500 hover:text-slate-800",
              )}
            >
              {t("calculations.visual")}
            </button>
            <button
              type="button"
              aria-pressed={textMode}
              onClick={() => { if (!textMode) setDraft(format()); setTextMode(true); }}
              className={cn(
                "inline-flex h-6 items-center rounded-[4px] px-2 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/15",
                textMode ? "bg-card text-slate-900 shadow-xs" : "text-slate-500 hover:text-slate-800",
              )}
            >
              {t("calculations.textMode")}
            </button>
          </div>
        </div>
      </div>

      {textMode ? (
        <div className="grid min-w-0 gap-1.5">
          <CodeMirror
            className="min-w-0 overflow-hidden rounded-md border border-slate-200 bg-card font-mono text-xs transition-colors focus-within:border-slate-400 focus-within:ring-2 focus-within:ring-slate-900/10 [&_.cm-content]:px-2.5 [&_.cm-content]:py-2 [&_.cm-editor]:bg-transparent [&_.cm-focused]:outline-none [&_.cm-line]:px-0"
            placeholder={t("calculations.placeholder")}
            value={draft}
            theme={resolvedTheme}
            aria-label={t("calculations.expression")}
            minHeight={props.column ? "96px" : "68px"}
            maxHeight="196px"
            extensions={[completion]}
            basicSetup={{ lineNumbers: false, foldGutter: false }}
            onChange={source => {
              setDraft(source);
              try {
                const next = mapReferences(parseTableFormula(source, custom), resolve);
                last.current = JSON.stringify(next);
                props.change(next);
                setError("");
                validity(id, false);
              } catch (failure) {
                const message = failure instanceof Error ? failure.message : String(failure);
                const location = message.match(/\(\d+(?::\d+)?\)$/)?.[0] ?? "";
                const hint = /arguments|unknown function/i.test(message)
                  ? t("structuredTable.editorHints.arguments") : t("structuredTable.editorHints.syntax");
                setError(message.startsWith(t("structuredTable.editorHints.field") + " · ")
                  ? message : [hint, location].filter(Boolean).join(" "));
                validity(id, true);
              }
            }}
          />
          {!props.column && <p className="text-[11px] leading-relaxed text-slate-500">{t("calculations.textHelp")}</p>}
          {error && (
            <p role="alert" className="break-words rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
              {error}
            </p>
          )}
        </div>
      ) : (
        <VisualExpression
          fields={props.fields}
          variables={props.variables}
          value={props.value}
          change={props.change}
          compact={props.column}
        />
      )}
    </div>
  );
}
