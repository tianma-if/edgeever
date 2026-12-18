import {
  applyTableView,
  filterTableRecordsBySearch,
  tableDisplayRecord,
  type NamedTableView,
  type TableCellValue,
  type TableDocument,
  type TableField,
  type TableViewFilter,
} from "@edgeever/shared";

export const GHOST_ROW_RECORD_ID = "__ghost_row__";

export type GhostRowVisibilityInput = {
  readOnly: boolean;
  recordLimitReached: boolean;
  hasGroupBy: boolean;
};

export const shouldShowGhostRow = ({
  readOnly,
  recordLimitReached,
  hasGroupBy,
}: GhostRowVisibilityInput): boolean => !readOnly && !recordLimitReached && !hasGroupBy;

export const hasMeaningfulGhostCellValue = (
  field: Pick<TableField, "type">,
  value: TableCellValue,
): boolean => {
  if (field.type === "checkbox") return value === true;
  if (field.type === "number") {
    if (typeof value === "number") return Number.isFinite(value);
    if (typeof value === "string") {
      const trimmed = value.trim();
      return trimmed.length > 0 && Number.isFinite(Number(trimmed));
    }
    return false;
  }
  if (field.type === "multiSelect" || field.type === "attachment") {
    return Array.isArray(value) && value.length > 0;
  }
  return typeof value === "string" && value.trim().length > 0;
};

const extractSeedValueFromFilter = (
  field: TableField,
  filter: TableViewFilter,
): { matched: true; value: TableCellValue } | { matched: false } => {
  if (field.type === "attachment") return { matched: false };

  if (filter.legacy) {
    if (filter.operator !== "eq") return { matched: false };
    const raw = filter.value ?? "";
    if (field.type === "number") {
      const parsed = Number(raw);
      return Number.isFinite(parsed) && raw.trim() !== ""
        ? { matched: true, value: parsed }
        : { matched: false };
    }
    if (field.type === "checkbox") {
      return { matched: true, value: raw === "true" };
    }
    if (field.type === "multiSelect") {
      return raw.trim() ? { matched: true, value: [raw] } : { matched: false };
    }
    return raw !== "" ? { matched: true, value: raw } : { matched: false };
  }

  if (filter.operator === "eq" && filter.value !== undefined && filter.value !== null && filter.value !== "") {
    if (field.type === "number") {
      return typeof filter.value === "number" && Number.isFinite(filter.value)
        ? { matched: true, value: filter.value }
        : { matched: false };
    }
    if (field.type === "checkbox") {
      return typeof filter.value === "boolean"
        ? { matched: true, value: filter.value }
        : { matched: false };
    }
    return typeof filter.value === "string"
      ? { matched: true, value: filter.value }
      : { matched: false };
  }

  if (field.type === "select" && filter.operator === "in" && filter.values?.length === 1) {
    const single = filter.values[0];
    return single ? { matched: true, value: single } : { matched: false };
  }

  if (field.type === "multiSelect") {
    if (filter.operator === "hasAll" && filter.values && filter.values.length > 0) {
      return { matched: true, value: [...filter.values] };
    }
    if (filter.operator === "hasAny" && filter.values?.length === 1) {
      return { matched: true, value: [filter.values[0]!] };
    }
  }

  return { matched: false };
};

/**
 * Extract unambiguous exact-match filter seed values when `view.match === "all"`.
 */
export const buildViewFilterSeedCells = (
  document: TableDocument,
  view: NamedTableView,
  excludeFieldId?: string,
): Record<string, TableCellValue> => {
  const initial: Record<string, TableCellValue> = {};

  if (view.match === "all" && view.filters.length > 0) {
    const fieldsById = new Map(document.fields.map((field) => [field.id, field]));
    const computed = document.computed ?? {};
    const countsByField = new Map<string, number>();
    for (const filter of view.filters) {
      countsByField.set(filter.fieldId, (countsByField.get(filter.fieldId) ?? 0) + 1);
    }

    for (const filter of view.filters) {
      if (excludeFieldId && filter.fieldId === excludeFieldId) continue;
      if ((countsByField.get(filter.fieldId) ?? 0) !== 1) continue;
      if (Object.hasOwn(computed, filter.fieldId)) continue;
      const targetField = fieldsById.get(filter.fieldId);
      if (!targetField) continue;
      const seeded = extractSeedValueFromFilter(targetField, filter);
      if (seeded.matched) {
        initial[filter.fieldId] = seeded.value;
      }
    }
  }

  return initial;
};

/**
 * Build initial cells when promoting the ghost row into a real record.
 * Unambiguous exact-match filters on other writable fields are seeded when `view.match === "all"`,
 * while the user's directly entered field value always takes precedence.
 */
export const buildGhostRowInitialCells = (
  document: TableDocument,
  view: NamedTableView,
  fieldId: string,
  value: TableCellValue,
): Record<string, TableCellValue> => ({
  ...buildViewFilterSeedCells(document, view, fieldId),
  [fieldId]: value,
});

export const isRecordVisibleInTableView = (
  document: TableDocument,
  view: NamedTableView,
  searchQuery: string,
  recordId: string,
  now?: Date,
): boolean => {
  const records = document.computed
    ? document.records.map((row) => tableDisplayRecord(document, row))
    : document.records;
  const viewed = applyTableView(document, records, view, now);
  const finalRows = searchQuery.trim()
    ? filterTableRecordsBySearch(document.fields, viewed, searchQuery)
    : viewed;
  return finalRows.some((row) => row.id === recordId);
};

export const findFirstWritableGridFieldId = (
  fields: readonly TableField[],
  computed: TableDocument["computed"],
): string | null => {
  const map = computed ?? {};
  const candidate = fields.find((field) => !Object.hasOwn(map, field.id));
  return candidate?.id ?? null;
};

const isTabFocusableField = (
  field: TableField,
  computed: NonNullable<TableDocument["computed"]>,
): boolean => !Object.hasOwn(computed, field.id) && field.type !== "attachment";

export const findFirstTabFieldId = (
  fields: readonly TableField[],
  computed: TableDocument["computed"],
): string | null => {
  const map = computed ?? {};
  const candidate = fields.find((field) => isTabFocusableField(field, map));
  return candidate?.id ?? null;
};

export const findLastTabFieldId = (
  fields: readonly TableField[],
  computed: TableDocument["computed"],
): string | null => {
  const map = computed ?? {};
  for (let index = fields.length - 1; index >= 0; index -= 1) {
    const candidate = fields[index]!;
    if (isTabFocusableField(candidate, map)) return candidate.id;
  }
  return null;
};

export const findAdjacentTabFieldId = (
  fields: readonly TableField[],
  computed: TableDocument["computed"],
  fieldId: string,
  step: 1 | -1,
): string | null => {
  const map = computed ?? {};
  const start = fields.findIndex((field) => field.id === fieldId);
  if (start < 0) return null;
  for (let index = start + step; index >= 0 && index < fields.length; index += step) {
    const candidate = fields[index]!;
    if (isTabFocusableField(candidate, map)) return candidate.id;
  }
  return null;
};

export const findAdjacentWritableFieldId = (
  fields: readonly TableField[],
  computed: TableDocument["computed"],
  fieldId: string,
  step: 1 | -1,
): string | null => {
  const map = computed ?? {};
  const start = fields.findIndex((field) => field.id === fieldId);
  if (start < 0) return null;
  for (let index = start + step; index >= 0 && index < fields.length; index += step) {
    const candidate = fields[index]!;
    if (!Object.hasOwn(map, candidate.id)) return candidate.id;
  }
  return null;
};
