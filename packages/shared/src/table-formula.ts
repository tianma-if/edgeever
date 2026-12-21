import { tableFieldHistory, type TableHistory } from "./table-history";
import type { TableField, TableRecord } from "./table";
import { isOptionList, isCalendarDate } from "./table-view";

export function isTableTimestamp(value: unknown): value is string {
  return typeof value === "string" && isCalendarDate(value.slice(0, 10))
    && /^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value)
    && Number.isFinite(Date.parse(value));
}

export type FormulaValue = string | number | boolean | null;
export const historyFunctions = ["HISTORY_LOG", "STATUS_PATH", "CHANGE_COUNT", "ENTER_COUNT", "LAST_ENTERED", "MINUTES_IN"] as const;
export type HistoryFunction = typeof historyFunctions[number];
export const extraUnaryOps = ["count", "floor", "ceil", "upper", "lower", "trim", "len", "year", "month", "day"] as const;
export const extraBinaryOps = ["includes", "join", "sum", "avg", "min", "max", "round", "mod", "contains", "leftText", "rightText"] as const;
export const formulaUnaryOps = ["empty", "not", "abs", ...extraUnaryOps] as const;
export type FormulaUnaryOp = typeof formulaUnaryOps[number];
export const formulaBinaryOps = [
  ...extraBinaryOps,
  "eq", "neq", "lt", "lte", "gt", "gte", "and", "or",
  "add", "subtract", "multiply", "divide", "minutesBetween", "daysBetween", "concat",
] as const;
export type FormulaBinaryOp = typeof formulaBinaryOps[number];
export const engineOnlyFormulaOps = new Set<string>([
  ...extraUnaryOps, ...extraBinaryOps,
  "in", "notIn", "not", "abs", "neq", "lt", "lte", "gt", "gte", "and", "or", "daysBetween", "concat",
]);
export type TableFunction = { name: string; version: number; parameters: string[]; body: Formula };
export type Formula = FormulaValue
  | { call: TableFunction; args: Formula[] }
  | { history: HistoryFunction; fieldId: string; match?: string }
  | { field: string; previous?: boolean }
  | { triggerTime: true }
  | { today: true }
  | { variable: string }
  | { op: "in" | "notIn"; value: Formula; values: string[] }
  | { op: FormulaUnaryOp; value: Formula }
  | { op: "if"; condition: Formula; yes: Formula; no: Formula }
  | { op: FormulaBinaryOp; left: Formula; right: Formula };

export const localCalendarDate = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export type TableRule = {
  cascade?: boolean;
  trigger: "create" | { field: string };
  condition: Formula;
  actions: ({ field: string; value: Formula } | { variable: string; value: Formula })[];
};

export const MAX_FORMULA_NODES = 256;
export const MAX_FORMULA_DEPTH = 64;

// Validate portable JSON before recursive semantic checks or evaluation.
export function validFormulaShape(root: unknown): boolean {
  let count = 0;
  function visit(value: unknown, depth: number): boolean {
    if (++count > MAX_FORMULA_NODES || depth > MAX_FORMULA_DEPTH) return false;
    if (value === null || typeof value !== "object") return value === null || typeof value === "string" || typeof value === "boolean" || Number.isFinite(value);
    const node = value as Record<string, unknown>;
    const keys = (...allowed: string[]) => Object.keys(node).every(key => allowed.includes(key));
    const child = (part: unknown) => visit(part, depth + 1);
    if ("call" in node) return keys("call", "args") && isTableFunction(node.call) && Array.isArray(node.args) && node.args.every(child);
    if ("history" in node) return keys("history", "fieldId", "match");
    if ("field" in node) return keys("field", "previous");
    if ("today" in node || "triggerTime" in node || "variable" in node) return Object.keys(node).length === 1;
    if (node.op === "in" || node.op === "notIn") return keys("op", "value", "values") && isOptionList(node.values) && child(node.value);
    if (formulaUnaryOps.some(op => op === node.op)) return keys("op", "value") && child(node.value);
    if (node.op === "if") return keys("op", "condition", "yes", "no") && child(node.condition) && child(node.yes) && child(node.no);
    return formulaBinaryOps.some(op => op === node.op) && keys("op", "left", "right") && child(node.left) && child(node.right);
  }
  return visit(root, 0);
}

export function isTableFunction(value: unknown): value is TableFunction {
  if (!value || typeof value !== "object") return false;
  const fn = value as TableFunction;
  if (typeof fn.name !== "string" || !/^[A-Za-z_][A-Za-z_0-9]{0,47}$/.test(fn.name)
    || !Number.isSafeInteger(fn.version) || fn.version < 1 || !Array.isArray(fn.parameters)
    || fn.parameters.length > 16 || new Set(fn.parameters).size !== fn.parameters.length
    || !fn.parameters.every(param => typeof param === "string" && /^[A-Za-z_][A-Za-z_0-9]{0,47}$/.test(param))) return false;
  let nodes = 0;
  function pure(node: Formula, depth: number): boolean {
    if (depth > MAX_FORMULA_DEPTH || ++nodes > MAX_FORMULA_NODES) return false;
    if (node === null || typeof node !== "object") return node === null || typeof node === "string" || typeof node === "boolean" || Number.isFinite(node);
    if ("field" in node) return !node.previous && fn.parameters.includes(node.field) && Object.keys(node).length === 1;
    if (!("op" in node) || Array.isArray(node)) return false;
    const isUnary = (op: string): op is FormulaUnaryOp => (formulaUnaryOps as readonly string[]).includes(op);
    const isBinary = (op: string): op is FormulaBinaryOp => (formulaBinaryOps as readonly string[]).includes(op);
    const keys = isUnary(node.op) ? ["op", "value"] : node.op === "if" ? ["op", "condition", "yes", "no"] : ["op", "left", "right"];
    if (Object.keys(node).length !== keys.length || !keys.every(key => Object.hasOwn(node, key))) return false;
    if ("value" in node) return pure(node.value, depth + 1);
    if (node.op === "if") return pure(node.condition, depth + 1) && pure(node.yes, depth + 1) && pure(node.no, depth + 1);
    return isBinary(node.op) && pure(node.left, depth + 1) && pure(node.right, depth + 1);
  }
  return pure(fn.body, 0);
}

export function formulaRequiresEngine(node: Formula): boolean {
  if (!node || typeof node !== "object") return false;
  if ("history" in node || "call" in node || "today" in node) return true;
  if (!("op" in node)) return false;
  if (engineOnlyFormulaOps.has(node.op)) return true;
  if ("value" in node) return formulaRequiresEngine(node.value);
  if (node.op === "if") return formulaRequiresEngine(node.condition) || formulaRequiresEngine(node.yes) || formulaRequiresEngine(node.no);
  return formulaRequiresEngine(node.left) || formulaRequiresEngine(node.right);
}

export function formulaUsesToday(node: Formula): boolean {
  if (!node || typeof node !== "object") return false;
  if ("today" in node) return true;
  if ("call" in node) return node.args.some(formulaUsesToday);
  if (!("op" in node)) return false;
  if ("value" in node) return formulaUsesToday(node.value);
  if (node.op === "if") return formulaUsesToday(node.condition) || formulaUsesToday(node.yes) || formulaUsesToday(node.no);
  return formulaUsesToday(node.left) || formulaUsesToday(node.right);
}

export function formulaReferencesHistoryField(node: Formula, fieldIds: ReadonlySet<string>): boolean {
  if (!node || typeof node !== "object") return false;
  if ("history" in node) return fieldIds.has(node.fieldId);
  if ("call" in node) return node.args.some(arg => formulaReferencesHistoryField(arg, fieldIds));
  if (!("op" in node)) return false;
  if ("value" in node) return formulaReferencesHistoryField(node.value, fieldIds);
  if (node.op === "if") return formulaReferencesHistoryField(node.condition, fieldIds)
    || formulaReferencesHistoryField(node.yes, fieldIds)
    || formulaReferencesHistoryField(node.no, fieldIds);
  return formulaReferencesHistoryField(node.left, fieldIds) || formulaReferencesHistoryField(node.right, fieldIds);
}

export function calculationsRequireEngine({ computed = {}, rules = [] }: { computed?: Record<string, Formula>; rules?: TableRule[] }): boolean {
  if (Object.values(computed).some(formulaRequiresEngine)) return true;
  return rules.some(rule => !!rule.cascade || formulaRequiresEngine(rule.condition) || rule.actions.some(action => formulaRequiresEngine(action.value)));
}

function* references(node: Formula): Generator<string> {
  if (!node || typeof node !== "object") return;
  if ("call" in node) { for (const argument of node.args) yield* references(argument); }
  else if ("history" in node) yield node.fieldId;
  else if ("field" in node) yield node.field;
  else if ("op" in node) {
    if ("value" in node) yield* references(node.value);
    else if (node.op === "if") {
      yield* references(node.condition);
      yield* references(node.yes);
      yield* references(node.no);
    } else {
      yield* references(node.left);
      yield* references(node.right);
    }
  }
}

export function checkFormulaDependencies(computed: Record<string, Formula>) {
  const visiting = new Set<string>();
  const checked = new Set<string>();
  function visit(id: string) {
    if (checked.has(id) || !Object.hasOwn(computed, id)) return;
    if (visiting.has(id)) throw new Error(`Circular formula: ${[...visiting, id].join(" -> ")}`);
    visiting.add(id);
    for (const dependency of references(computed[id]!)) visit(dependency);
    visiting.delete(id);
    checked.add(id);
  }
  for (const id of Object.keys(computed)) visit(id);
}

// Validate both branches even when the table is empty. Existing documents remain readable.
export function checkCalculationTypes(fields: TableField[], computed: Record<string, Formula>, rules: TableRule[]) {
  checkFormulaDependencies(computed);
  const byId = new Map(fields.map(field => [field.id, field]));
  type Kind = "number" | "boolean" | "string" | "date" | "datetime" | "null";
  const variables = new Map<string, Kind[]>();
  let location = "";
  let automation = false;
  function fieldKind(id: string): Kind {
    const field = byId.get(id);
    if (!field || field.type === "attachment" || field.type === "link" || field.type === "lookup" || field.type === "multiSelect") throw new Error(`${location}: ${field?.name ?? id}`);
    if (field.type === "checkbox") return "boolean";
    if (field.type === "number" || field.type === "date" || field.type === "datetime") return field.type;
    return "string";
  }
  function expectType(actual: Kind[], expected: Kind, nullable = false) {
    for (const kind of actual) {
      if (kind === expected || (nullable && kind === "null")) continue;
      if (expected === "string" && (kind === "datetime" || kind === "date")) continue;
      throw new Error(`${location}: ${kind} → ${expected}`);
    }
  }
  let parameters: Map<string, Kind[]> | undefined;
  function requireTags(ref: Formula) {
    if (!ref || typeof ref !== "object" || !("field" in ref) || parameters || ref.previous
      || byId.get(ref.field)?.type !== "multiSelect" || Object.hasOwn(computed, ref.field)) {
      throw new Error(location + ": Expected a multi-select field");
    }
  }
  function types(node: Formula): Kind[] {
    if (node === null) return ["null"];
    if (typeof node === "string") return [isTableTimestamp(node) ? "datetime" : isCalendarDate(node) ? "date" : "string"];
    if (typeof node === "boolean") return ["boolean"];
    if (typeof node === "number") return ["number"];
    if ("call" in node) {
      if (!isTableFunction(node.call) || node.args.length !== node.call.parameters.length) throw new Error("Invalid function call");
      const args = node.args.map(types);
      const saved = parameters;
      parameters = new Map(node.call.parameters.map((name, index) => [name, args[index]!]));
      try { return types(node.call.body); } finally { parameters = saved; }
    }
    if ("history" in node) {
      fieldKind(node.fieldId);
      if (Object.hasOwn(computed, node.fieldId)) throw new Error("History requires a stored field");
      return [node.history === "LAST_ENTERED" ? "datetime" : ["HISTORY_LOG", "STATUS_PATH"].includes(node.history) ? "string" : "number"];
    }
    if ("field" in node) {
      if (node.previous && !automation) throw new Error(`${location}: Previous values require an automation`);
      return parameters?.get(node.field) ?? [fieldKind(node.field)];
    }
    if ("triggerTime" in node) {
      if (!automation) throw new Error(`${location}: Trigger time requires an automation`);
      return ["datetime"];
    }
    if ("today" in node) return ["date"];
    if ("variable" in node) {
      const found = variables.get(node.variable);
      if (!found) throw new Error(`${location}: ${node.variable}`);
      return found;
    }
    if ("value" in node) {
      if ("values" in node) {
        const ref = node.value;
        if (!ref || typeof ref !== "object" || !("field" in ref) || byId.get(ref.field)?.type !== "select"
          || !isOptionList(node.values)) throw new Error(location + ": Invalid select condition");
        types(ref);
        return ["boolean"];
      }
      if (node.op === "count") {
        requireTags(node.value);
        return ["number"];
      }
      if (node.op === "empty") {
        types(node.value);
        return ["boolean"];
      }
      if (node.op === "not") {
        expectType(types(node.value), "boolean");
        return ["boolean"];
      }
      if (node.op === "year" || node.op === "month" || node.op === "day") {
        if (types(node.value).some(kind => kind !== "date" && kind !== "datetime")) throw new Error(location + ": Expected a date");
        return ["number"];
      }
      if (node.op === "upper" || node.op === "lower" || node.op === "trim" || node.op === "len") {
        expectType(types(node.value), "string");
        return [node.op === "len" ? "number" : "string"];
      }
      expectType(types(node.value), "number");
      return ["number"];
    }
    if (node.op === "if") {
      expectType(types(node.condition), "boolean");
      return [...new Set([...types(node.yes), ...types(node.no)])];
    }
    if (node.op === "join" || node.op === "includes") {
      requireTags(node.left);
      expectType(types(node.right), "string");
      return [node.op === "join" ? "string" : "boolean"];
    }
    const left = types(node.left);
    const right = types(node.right);
    if (node.op === "eq" || node.op === "neq") return ["boolean"];
    if (node.op === "and" || node.op === "or") {
      expectType([...left, ...right], "boolean");
      return ["boolean"];
    }
    if (node.op === "concat") return ["string"];
    if (node.op === "contains" || node.op === "leftText" || node.op === "rightText") {
      expectType(left, "string");
      expectType(right, node.op === "contains" ? "string" : "number");
      return [node.op === "contains" ? "boolean" : "string"];
    }
    if (node.op === "lt" || node.op === "lte" || node.op === "gt" || node.op === "gte") {
      const combined = [...left, ...right];
      if (combined.includes("datetime") || combined.includes("date")) {
        const expected = combined.includes("datetime") ? "datetime" : "date";
        expectType(combined.filter(kind => kind !== "string"), expected);
      } else {
        expectType(combined, "number");
      }
      return ["boolean"];
    }
    if (node.op === "minutesBetween" || node.op === "daysBetween") {
      const expected = left.includes("datetime") || right.includes("datetime") ? "datetime" : "date";
      // Text columns can contain legacy ISO dates; their actual values are checked at evaluation.
      expectType([...left, ...right].filter(kind => kind !== "string"), expected);
    } else {
      expectType([...left, ...right], "number");
    }
    return ["number"];
  }
  for (const [id, expression] of Object.entries(computed)) {
    location = byId.get(id)?.name ?? id;
    expectType(types(expression), fieldKind(id), true);
  }
  automation = true;
  for (const [index, rule] of rules.entries()) {
    variables.clear();
    location = `#${index + 1}`;
    if (rule.trigger !== "create") {
      fieldKind(rule.trigger.field);
      if (Object.hasOwn(computed, rule.trigger.field)) throw new Error(`${location}: Formula fields cannot trigger rules`);
    }
    expectType(types(rule.condition), "boolean");
    for (const [step, action] of rule.actions.entries()) {
      location = `#${index + 1}.${step + 1} ${"field" in action ? byId.get(action.field)?.name ?? action.field : action.variable}`;
      const actual = types(action.value);
      if ("variable" in action) {
        if (!action.variable.trim()) throw new Error(`${location}: Variable name is required`);
        variables.set(action.variable, actual);
      } else {
        if (Object.hasOwn(computed, action.field)) throw new Error(`${location}: Formula field is read-only`);
        expectType(actual, fieldKind(action.field), true);
      }
    }
  }
}

export function calculationFields({ computed = {}, rules = [] }: { computed?: Record<string, Formula>; rules?: TableRule[] }) {
  const ids = new Set(Object.keys(computed));
  for (const expression of Object.values(computed)) for (const id of references(expression)) ids.add(id);
  for (const rule of rules) {
    if (rule.trigger !== "create") ids.add(rule.trigger.field);
    for (const id of references(rule.condition)) ids.add(id);
    for (const action of rule.actions) {
      if ("field" in action) ids.add(action.field);
      for (const id of references(action.value)) ids.add(id);
    }
  }
  return ids;
}

export function evaluateFormula(expression: Formula, row: TableRecord, computed: Record<string, Formula>,
  event?: { previous: TableRecord | null; time: string; variables: Map<string, FormulaValue>; previousHistory?: TableHistory }, history?: TableHistory, options?: { today?: string }): FormulaValue {
  const path = new Set<string>();
  const cached = new Map<string, FormulaValue>();
  const resolvedToday = options?.today ?? localCalendarDate(event?.time ? new Date(event.time) : new Date());
  function tags(ref: Formula): string[] {
    if (ref && typeof ref === "object" && "field" in ref && !ref.previous && Object.hasOwn(row.cells, ref.field)) {
      const value = row.cells[ref.field];
      if (value === null) return [];
      if (Array.isArray(value) && value.every(item => typeof item === "string")) return value as string[];
    }
    throw new Error("Expected a multi-select field");
  }
  function read(node: Formula): FormulaValue {
    if (node === null || typeof node !== "object") return node;
    if ("call" in node) {
      if (!isTableFunction(node.call) || node.args.length !== node.call.parameters.length) throw new Error("Invalid function call");
      const cells = Object.fromEntries(node.call.parameters.map((name, index) => [name, read(node.args[index]!) ]));
      return evaluateFormula(node.call.body, { id: row.id, cells }, {}, undefined, undefined, { today: resolvedToday });
    }
    if ("history" in node) {
      const events = tableFieldHistory(history ?? { events: [], deleted: [] }, row.id, node.fieldId);
      const render = (value: TableRecord["cells"][string]) => Array.isArray(value)
        ? value.map(item => typeof item === "string" ? item : item.filename).join(", ")
        : String(value ?? "");
      if (node.history === "CHANGE_COUNT") return events.length;
      if (node.history === "HISTORY_LOG") return events.map(item => item.occurredAt + "  " + render(item.oldValue) + " → " + render(item.newValue)).join("\n");
      if (node.history === "STATUS_PATH") return events.length ? [events[0]!.oldValue, ...events.map(item => item.newValue)].filter(value => value !== null && value !== "").map(render).join(" → ") : "";
      const entered = events.filter(item => render(item.newValue) === node.match);
      if (node.history === "ENTER_COUNT") return entered.length;
      if (node.history === "LAST_ENTERED") return entered.at(-1)?.occurredAt ?? null;
      let minutes = 0;
      for (let i = 1; i < events.length; i++) {
        const start = events[i - 1]!, end = events[i]!;
        if (render(start.newValue) !== node.match) continue;
        if (end.parents.length !== 1 || end.parents[0] !== start.id || render(end.oldValue) !== node.match) throw new Error("Ambiguous history interval");
        const duration = Date.parse(end.occurredAt) - Date.parse(start.occurredAt);
        if (duration < 0) throw new Error("Device clock moved backwards");
        minutes += duration / 60000;
      }
      return minutes;
    }
    if ("triggerTime" in node) {
      if (!event) throw new Error("Trigger time requires an automation");
      return event.time;
    }
    if ("today" in node) return resolvedToday;
    if ("variable" in node) {
      if (!event?.variables.has(node.variable)) throw new Error(`Unknown variable: ${node.variable}`);
      return event.variables.get(node.variable)!;
    }
    if ("field" in node) {
      const id = node.field;
      if (node.previous) {
        if (!event) throw new Error("Previous values require an automation");
        return event.previous ? evaluateFormula({ field: id }, event.previous, computed, undefined, event.previousHistory, { today: resolvedToday }) : null;
      }
      if (Object.hasOwn(computed, id)) {
        if (cached.has(id)) return cached.get(id)!;
        if (path.has(id)) throw new Error(`Circular formula: ${[...path, id].join(" -> ")}`);
        path.add(id);
        const result = read(computed[id]!);
        path.delete(id);
        cached.set(id, result);
        return result;
      }
      if (!Object.hasOwn(row.cells, id)) throw new Error(`Unknown field: ${id}`);
      const value = row.cells[id]!;
      if (Array.isArray(value)) throw new Error(`Attachment is not a scalar: ${id}`);
      return value;
    }
    if ("value" in node) {
      if (node.op === "count") return tags(node.value).length;
      const value = read(node.value);
      if ("values" in node) return node.values.length > 0 && node.values.includes(String(value ?? "")) === (node.op === "in");
      if (node.op === "empty") return value === null || value === "";
      if (node.op === "not") {
        if (typeof value !== "boolean") throw new Error("Expected a boolean for not");
        return !value;
      }
      if (node.op === "year" || node.op === "month" || node.op === "day") {
        if (value === "" || value === null) return null;
        if (!isCalendarDate(value) && !isTableTimestamp(value)) throw new Error("Expected a date");
        const date = new Date(value);
        return node.op === "year" ? date.getUTCFullYear() : node.op === "month" ? date.getUTCMonth() + 1 : date.getUTCDate();
      }
      if (node.op === "upper" || node.op === "lower" || node.op === "trim" || node.op === "len") {
        if (typeof value !== "string") throw new Error("Expected text");
        if (node.op === "len") return value.length;
        if (node.op === "trim") return value.trim();
        return node.op === "upper" ? value.toUpperCase() : value.toLowerCase();
      }
      if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("Expected a number for " + node.op);
      if (node.op === "floor") return Math.floor(value);
      if (node.op === "ceil") return Math.ceil(value);
      return Math.abs(value);
    }
    if (node.op === "if") {
      const condition = read(node.condition);
      if (typeof condition !== "boolean") throw new Error("Expected a boolean condition");
      return read(condition ? node.yes : node.no);
    }
    if (node.op === "join" || node.op === "includes") {
      const values = tags(node.left);
      const text = read(node.right);
      if (typeof text !== "string") throw new Error("Expected text");
      return node.op === "join" ? values.join(text) : values.includes(text);
    }
    if (node.op === "and" || node.op === "or") {
      const left = read(node.left);
      if (typeof left !== "boolean") throw new Error(`Expected booleans for ${node.op}`);
      if (node.op === "and" ? !left : left) return left;
      const right = read(node.right);
      if (typeof right !== "boolean") throw new Error(`Expected booleans for ${node.op}`);
      return right;
    }
    const left = read(node.left);
    const right = read(node.right);
    if (node.op === "contains") {
      if (typeof left !== "string" || typeof right !== "string") throw new Error("Expected text");
      return left.toLowerCase().includes(right.toLowerCase());
    }
    if (node.op === "leftText" || node.op === "rightText") {
      if (typeof left !== "string" || typeof right !== "number") throw new Error("Expected text and length");
      const length = Math.max(0, Math.floor(right));
      return node.op === "leftText" ? left.slice(0, length) : length ? left.slice(-length) : "";
    }
    if (node.op === "eq") return left === right;
    if (node.op === "neq") return left !== right;
    if (node.op === "concat") return (left === null ? "" : String(left)) + (right === null ? "" : String(right));
    if (node.op === "lt" || node.op === "lte" || node.op === "gt" || node.op === "gte") {
      let diff: number;
      if (typeof left === "number" && typeof right === "number") {
        diff = left - right;
      } else if ((isCalendarDate(left) && isCalendarDate(right)) || (isTableTimestamp(left) && isTableTimestamp(right))) {
        diff = Date.parse(left) - Date.parse(right);
      } else {
        throw new Error(`Expected comparable numbers or dates for ${node.op}`);
      }
      if (node.op === "lt") return diff < 0;
      if (node.op === "lte") return diff <= 0;
      if (node.op === "gt") return diff > 0;
      return diff >= 0;
    }
    if (node.op === "minutesBetween" || node.op === "daysBetween") {
      if (!((isCalendarDate(left) && isCalendarDate(right)) || (isTableTimestamp(left) && isTableTimestamp(right)))) {
        throw new Error("Expected two calendar dates or two timestamps with time zones");
      }
      const divisor = node.op === "daysBetween" ? 86400000 : 60000;
      return (Date.parse(left) - Date.parse(right)) / divisor;
    }
    if (typeof left !== "number" || typeof right !== "number") throw new Error(`Expected numbers for ${node.op}`);
    let result: number;
    switch (node.op) {
      case "sum":
      case "add": result = left + right; break;
      case "avg": result = (left + right) / 2; break;
      case "min": result = Math.min(left, right); break;
      case "max": result = Math.max(left, right); break;
      case "mod": result = right === 0 ? NaN : left % right; break;
      case "round": {
        const scale = 10 ** Math.min(10, Math.max(0, Math.floor(right)));
        result = Math.round(left * scale) / scale;
        break;
      }
      case "subtract": result = left - right; break;
      case "multiply": result = left * right; break;
      case "divide": result = left / right; break;
      default: throw new Error("Unknown formula operator");
    }
    if (!Number.isFinite(result)) throw new Error(`Invalid result for ${node.op}`);
    return result;
  }
  return read(expression);
}

export function applyTableRules(fields: TableField[], rules: TableRule[], computed: Record<string, Formula>,
  previous: TableRecord | null, edited: TableRecord, time: string, nullable = false, onWrite?: (before: TableRecord, after: TableRecord, ruleIndex: number) => void, getHistory?: () => TableHistory, previousHistory?: TableHistory): TableRecord {
  const result = { ...edited, cells: { ...edited.cells } };
  const queue: { index: number; before: TableRecord | null; chain: number[]; history?: TableHistory }[] = [];
  rules.forEach((rule, index) => {
    if (rule.trigger === "create" ? !previous : previous && previous.cells[rule.trigger.field] !== edited.cells[rule.trigger.field])
      queue.push({ index, before: previous, chain: [], history: previousHistory });
  });
  for (const task of queue) {
    const rule = rules[task.index]!;
    const event = { previous: task.before, previousHistory: task.history, time, variables: new Map<string, FormulaValue>() };
    const matches = evaluateFormula(rule.condition, result, computed, event, getHistory?.());
    if (typeof matches !== "boolean") throw new Error("Expected a boolean rule condition");
    if (!matches) continue;
    if (task.chain.includes(task.index)) throw new Error("Circular automation: " + [...task.chain, task.index].map(index => "#" + (index + 1)).join(" → "));
    for (const action of rule.actions) {
      const value = evaluateFormula(action.value, result, computed, event, getHistory?.());
      if ("variable" in action) {
        event.variables.set(action.variable, value);
        continue;
      }
      const field = fields.find(item => item.id === action.field);
      if (!field || Object.hasOwn(computed, field.id) || field.type === "attachment" || field.type === "link" || field.type === "lookup" || field.type === "multiSelect") throw new Error(`Invalid target: ${action.field}`);
      const expected = field.type === "checkbox" ? "boolean" : field.type === "number" ? "number" : "string";
      if (value !== null && value !== "" && ((field.type === "datetime" && !isTableTimestamp(value)) || (field.type === "date" && !isCalendarDate(value)))) {
        throw new Error(`Invalid ${field.type} value for ${field.name}`);
      }
      if (value !== null && (typeof value !== expected || (field.type === "select" && value !== "" && !field.options?.includes(String(value))))) {
        throw new Error(`Invalid value for ${field.name}`);
      }
      const before = onWrite || rule.cascade ? { ...result, cells: { ...result.cells } } : null;
      result.cells[field.id] = value === null && !nullable ? field.type === "checkbox" ? false : field.type === "number" ? null : "" : value;
      if (before && before.cells[field.id] !== result.cells[field.id]) {
        const history = getHistory?.();
        onWrite?.(before, result, task.index);
        if (rule.cascade) rules.forEach((next, index) => {
          if (next.trigger !== "create" && next.trigger.field === field.id) {
            if (queue.length >= 1024) throw new Error("Automation exceeds 1024 steps");
            queue.push({ index, before, chain: [...task.chain, task.index], history });
          }
        });
      }
    }
  }
  return result;
}
