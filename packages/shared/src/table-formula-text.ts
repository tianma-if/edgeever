import { isOptionList } from "./table-view";
import { parseExpressionAt, tokenizer, type Node } from "acorn";
import { validFormulaShape, MAX_FORMULA_NODES, historyFunctions, type TableFunction, type Formula, type FormulaBinaryOp } from "./table-formula";

export const TABLE_FORMULA_FUNCTIONS = [
  { name: "FIELD", arguments: ["fieldId"], argumentTypes: ["text"], returns: "field" },
  { name: "PREVIOUS", arguments: ["fieldId"], argumentTypes: ["text"], returns: "field?" },
  { name: "VARIABLE", arguments: ["name"], argumentTypes: ["text"], returns: "variable" },
  { name: "TRIGGER_TIME", arguments: [], argumentTypes: [], returns: "datetime" },
  { name: "TODAY", arguments: [], argumentTypes: [], returns: "date" },
  { name: "IN", arguments: ["field", "option", "..."], argumentTypes: ["field", "text", "text"], returns: "boolean" },
  { name: "NOT_IN", arguments: ["field", "option", "..."], argumentTypes: ["field", "text", "text"], returns: "boolean" },
  { name: "EMPTY", arguments: ["value"], argumentTypes: ["any"], returns: "boolean" },
  { name: "NOT", arguments: ["value"], argumentTypes: ["boolean"], returns: "boolean" },
  { name: "ABS", arguments: ["value"], argumentTypes: ["number"], returns: "number" },
  { name: "IF", arguments: ["condition", "yes", "no"], argumentTypes: ["boolean", "any", "any"], returns: "branch" },
  { name: "EQ", arguments: ["left", "right"], argumentTypes: ["any", "any"], returns: "boolean" },
  { name: "NEQ", arguments: ["left", "right"], argumentTypes: ["any", "any"], returns: "boolean" },
  { name: "LT", arguments: ["left", "right"], argumentTypes: ["number | date | datetime", "number | date | datetime"], returns: "boolean" },
  { name: "LTE", arguments: ["left", "right"], argumentTypes: ["number | date | datetime", "number | date | datetime"], returns: "boolean" },
  { name: "GT", arguments: ["left", "right"], argumentTypes: ["number | date | datetime", "number | date | datetime"], returns: "boolean" },
  { name: "GTE", arguments: ["left", "right"], argumentTypes: ["number | date | datetime", "number | date | datetime"], returns: "boolean" },
  { name: "AND", arguments: ["left", "right"], argumentTypes: ["boolean", "boolean"], returns: "boolean" },
  { name: "OR", arguments: ["left", "right"], argumentTypes: ["boolean", "boolean"], returns: "boolean" },
  { name: "ADD", arguments: ["left", "right"], argumentTypes: ["number", "number"], returns: "number" },
  { name: "SUBTRACT", arguments: ["left", "right"], argumentTypes: ["number", "number"], returns: "number" },
  { name: "MULTIPLY", arguments: ["left", "right"], argumentTypes: ["number", "number"], returns: "number" },
  { name: "DIVIDE", arguments: ["left", "right"], argumentTypes: ["number", "number"], returns: "number" },
  { name: "MINUTES_BETWEEN", arguments: ["end", "start"], argumentTypes: ["date | datetime", "date | datetime"], returns: "number" },
  { name: "DAYS_BETWEEN", arguments: ["end", "start"], argumentTypes: ["date | datetime", "date | datetime"], returns: "number" },
  { name: "CONCAT", arguments: ["left", "right"], argumentTypes: ["any", "any"], returns: "text" },
  { name: "HISTORY_LOG", arguments: ["fieldId"], argumentTypes: ["text"], returns: "text" },
  { name: "STATUS_PATH", arguments: ["fieldId"], argumentTypes: ["text"], returns: "text" },
  { name: "CHANGE_COUNT", arguments: ["fieldId"], argumentTypes: ["text"], returns: "number" },
  { name: "ENTER_COUNT", arguments: ["fieldId", "value"], argumentTypes: ["text", "text"], returns: "number" },
  { name: "LAST_ENTERED", arguments: ["fieldId", "value"], argumentTypes: ["text", "text"], returns: "datetime?" },
  { name: "MINUTES_IN", arguments: ["fieldId", "value"], argumentTypes: ["text", "text"], returns: "number" },
] as const;

const infix: Record<string, FormulaBinaryOp> = {
  "===": "eq",
  "!==": "neq",
  "<": "lt",
  "<=": "lte",
  ">": "gt",
  ">=": "gte",
  "&&": "and",
  "||": "or",
  "+": "add",
  "-": "subtract",
  "*": "multiply",
  "/": "divide",
};
const binary: Record<string, FormulaBinaryOp> = {
  EQ: "eq",
  NEQ: "neq",
  LT: "lt",
  LTE: "lte",
  GT: "gt",
  GTE: "gte",
  AND: "and",
  OR: "or",
  ADD: "add",
  SUBTRACT: "subtract",
  MULTIPLY: "multiply",
  DIVIDE: "divide",
  MINUTES_BETWEEN: "minutesBetween",
  DAYS_BETWEEN: "daysBetween",
  CONCAT: "concat",
};
const variadicBinary = new Set(["AND", "OR", "CONCAT"]);
type ExpressionNode = Node & Record<string, any>;

/** Acorn handles syntax and positions. Only the existing formula model is accepted. */
export function parseTableFormula(source: string, functions: TableFunction[] = []): Formula {
  const expression = parseExpressionAt(source, 0, { ecmaVersion: "latest", preserveParens: true }) as ExpressionNode;
  if (tokenizer(source.slice(expression.end), { ecmaVersion: "latest" }).getToken().type.label !== "eof") throw new Error("Expected one formula expression");
  let nodes = 0;
  const reject = (node: ExpressionNode, message: string): never => {
    throw new Error(`${message} (${Math.max(1, node.start)})`);
  };
  function read(node: ExpressionNode): Formula {
    if (++nodes > MAX_FORMULA_NODES * 3) throw new Error("Formula is too complex");
    if (node.type === "ParenthesizedExpression") return read(node.expression);
    if (node.type === "Literal" && (node.value === null || ["string", "boolean", "number"].includes(typeof node.value))) {
      if (typeof node.value === "number" && !Number.isFinite(node.value)) return reject(node, "Expected a finite number");
      return node.value;
    }
    if (node.type === "UnaryExpression" && node.operator === "!") return { op: "not", value: read(node.argument) };
    if (node.type === "UnaryExpression" && node.operator === "-" && node.argument.type === "Literal" && typeof node.argument.value === "number") return -(read(node.argument) as number);
    if (node.type === "ConditionalExpression") return { op: "if", condition: read(node.test), yes: read(node.consequent), no: read(node.alternate) };
    if (node.type === "BinaryExpression" || node.type === "LogicalExpression") {
      const operation = infix[node.operator];
      if (!operation) return reject(node, "Unsupported operator");
      return { op: operation, left: read(node.left), right: read(node.right) };
    }
    if (node.type !== "CallExpression" || node.optional || node.callee.type !== "Identifier") return reject(node, "Expected a formula function or value");
    const name = node.callee.name;
    const custom = functions.find(fn => name === "FN_" + fn.name + "_V" + fn.version);
    if (custom) {
      if (node.arguments.length !== custom.parameters.length) return reject(node, "Incorrect function arguments");
      return { call: custom, args: node.arguments.map(read) };
    }
    const definition = TABLE_FORMULA_FUNCTIONS.find(item => item.name === name);
    const validArity = definition && (variadicBinary.has(name) || name === "IN" || name === "NOT_IN" ? node.arguments.length >= 2 : definition.arguments.length === node.arguments.length);
    if (!validArity || node.arguments.some((item: ExpressionNode) => item.type === "SpreadElement")) return reject(node, "Unknown function or incorrect arguments");
    const args: Formula[] = node.arguments.map(read);
    const history = historyFunctions.find(item => item === name);
    if (history) {
      if (typeof args[0] !== "string" || !args[0] || (args.length > 1 && typeof args[1] !== "string")) return reject(node, "Expected field ID and optional text value");
      return { history, fieldId: args[0], ...(args.length === 2 ? { match: args[1] as string } : {}) };
    }
    if (["FIELD", "PREVIOUS", "VARIABLE"].includes(name)) {
      if (typeof args[0] !== "string" || !args[0]) return reject(node, "Expected a field ID or variable name");
      return name === "VARIABLE" ? { variable: args[0] } : { field: args[0], ...(name === "PREVIOUS" ? { previous: true } : {}) };
    }
    if (name === "TRIGGER_TIME") return { triggerTime: true };
    if (name === "TODAY") return { today: true };
    if (name === "IN" || name === "NOT_IN") {
      const [value, ...values] = args;
      if (!value || typeof value !== "object" || !("field" in value) || !isOptionList(values)) return reject(node, "Expected a field and unique options");
      return { op: name === "IN" ? "in" : "notIn", value, values };
    }
    if (name === "EMPTY") return { op: "empty", value: args[0]! };
    if (name === "NOT") return { op: "not", value: args[0]! };
    if (name === "ABS") return { op: "abs", value: args[0]! };
    if (name === "IF") return { op: "if", condition: args[0]!, yes: args[1]!, no: args[2]! };
    const op = binary[name]!;
    return args.slice(1).reduce<Formula>((left, right) => ({ op, left, right }), args[0]!);
  }
  const formula = read(expression);
  if (!validFormulaShape(formula)) throw new Error("Invalid or oversized formula");
  return formula;
}

export function formatTableFormula(formula: Formula): string {
  if (formula === null || typeof formula !== "object") return JSON.stringify(formula);
  if ("call" in formula) return "FN_" + formula.call.name + "_V" + formula.call.version + "(" + formula.args.map(formatTableFormula).join(", ") + ")";
  if ("history" in formula) return formula.history + "(" + [formula.fieldId, formula.match].filter(item => item !== undefined).map(value => JSON.stringify(value)).join(", ") + ")";
  if ("field" in formula) return `${formula.previous ? "PREVIOUS" : "FIELD"}(${JSON.stringify(formula.field)})`;
  if ("variable" in formula) return `VARIABLE(${JSON.stringify(formula.variable)})`;
  if ("triggerTime" in formula) return "TRIGGER_TIME()";
  if ("today" in formula) return "TODAY()";
  if ("values" in formula) return (formula.op === "in" ? "IN" : "NOT_IN") + "(" + [formula.value, ...formula.values].map(formatTableFormula).join(", ") + ")";
  if ("value" in formula) {
    const name = formula.op === "empty" ? "EMPTY" : formula.op === "not" ? "NOT" : "ABS";
    return `${name}(${formatTableFormula(formula.value)})`;
  }
  if (formula.op === "if") return `IF(${[formula.condition, formula.yes, formula.no].map(formatTableFormula).join(", ")})`;
  const name = Object.entries(binary).find(([, op]) => op === formula.op)![0];
  return `${name}(${formatTableFormula(formula.left)}, ${formatTableFormula(formula.right)})`;
}
