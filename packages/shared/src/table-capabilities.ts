import type { TableDocument, TableField } from "./table";
import { getTableViews } from "./table";
import { extraBinaryOps, extraUnaryOps, type Formula } from "./table-formula";
import type { TableViewFilter } from "./table-view";

export const TABLE_SUPPORTED_CAPABILITIES = [
  "multiSelect",
  "linkedRecords",
  "groupBy",
  "columnSummary",
  "extendedDateFilters",
  "extendedFormulas",
] as const;

export type TableCapability = (typeof TABLE_SUPPORTED_CAPABILITIES)[number];

const EXTENDED_DATE_OPERATORS = new Set<string>([
  "today",
  "yesterday",
  "tomorrow",
  "past7Days",
  "next7Days",
  "thisMonth",
]);

const usesExtendedDateFilter = (field: TableField | undefined, filter: TableViewFilter): boolean => {
  if (!field || filter.legacy) return false;
  if (EXTENDED_DATE_OPERATORS.has(filter.operator)) return true;
  if (field.type === "datetime" && filter.operator !== "empty" && filter.operator !== "notEmpty") {
    return true;
  }
  return false;
};

const extendedOps = new Set<string>([...extraBinaryOps, ...extraUnaryOps]);
function usesExtendedFormula(node: Formula): boolean {
  if (!node || typeof node !== "object") return false;
  if ("call" in node) return usesExtendedFormula(node.call.body) || node.args.some(usesExtendedFormula);
  if (!("op" in node)) return false;
  if (extendedOps.has(node.op)) return true;
  if ("value" in node) return usesExtendedFormula(node.value);
  if (node.op === "if") return usesExtendedFormula(node.condition) || usesExtendedFormula(node.yes) || usesExtendedFormula(node.no);
  return usesExtendedFormula(node.left) || usesExtendedFormula(node.right);
}

/** Detect opt-in capabilities required by a table document for server capability gating. */
export function detectTableCapabilities(document: TableDocument): Set<TableCapability> {
  const used = new Set<TableCapability>();
  if (Object.values(document.computed ?? {}).some(usesExtendedFormula)
    || document.functions?.some(fn => usesExtendedFormula(fn.body))
    || document.rules?.some(rule => usesExtendedFormula(rule.condition) || rule.actions.some(action => usesExtendedFormula(action.value)))) {
    used.add("extendedFormulas");
  }
  const fieldsById = new Map(document.fields.map((field) => [field.id, field]));
  if (document.fields.some((field) => field.type === "multiSelect")) {
    used.add("multiSelect");
  }
  if (document.fields.some(field => field.type === "link" || field.type === "lookup")) used.add("linkedRecords");
  for (const view of getTableViews(document)) {
    if (view.groupBy) used.add("groupBy");
    if (view.columns?.some((column) => column.summary && column.summary !== "none")) {
      used.add("columnSummary");
    }
    if (view.filters.some((filter) => usesExtendedDateFilter(fieldsById.get(filter.fieldId), filter))) {
      used.add("extendedDateFilters");
    }
  }
  return used;
}

export function introducedTableCapabilities(
  previous: TableDocument,
  next: TableDocument,
): TableCapability[] {
  const before = detectTableCapabilities(previous);
  const after = detectTableCapabilities(next);
  return [...after].filter((capability) => !before.has(capability));
}
