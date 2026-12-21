import {
  getTablePageField,
  getTableViewColumns,
  groupTableRecords,
  type NamedTableView,
  type TableCellValue,
  type TableDocument,
  type TableField,
  type TableRecord,
  type TableRecordGroup,
  type TableSelectColor,
} from "@edgeever/shared/mobile-native";

export type MobileTableDisplayMode = "grid" | "list" | "board" | "gallery";

export type MobileTableTheme = {
  isDark: boolean;
  canvasBg: string;
  surfaceBg: string;
  headerBg: string;
  groupBg: string;
  rowAltBg: string;
  borderColor: string;
  hairlineColor: string;
  textColor: string;
  bodyColor: string;
  mutedColor: string;
  subtleColor: string;
  controlBg: string;
  controlActiveBg: string;
  controlActiveText: string;
  fabBg: string;
  fabIcon: string;
  linkColor: string;
  dangerColor: string;
};

export const resolveMobileTableTheme = (isDark: boolean): MobileTableTheme => (
  isDark
    ? {
        isDark: true,
        canvasBg: "#0b1120",
        surfaceBg: "#111827",
        headerBg: "#182234",
        groupBg: "#162033",
        rowAltBg: "#141d2e",
        borderColor: "#263348",
        hairlineColor: "#1f2a3c",
        textColor: "#f8fafc",
        bodyColor: "#e2e8f0",
        mutedColor: "#94a3b8",
        subtleColor: "#64748b",
        controlBg: "#1e293b",
        controlActiveBg: "#e2e8f0",
        controlActiveText: "#0f172a",
        fabBg: "#e2e8f0",
        fabIcon: "#0f172a",
        linkColor: "#60a5fa",
        dangerColor: "#f87171",
      }
    : {
        isDark: false,
        canvasBg: "#f8fafc",
        surfaceBg: "#ffffff",
        headerBg: "#f4f6f8",
        groupBg: "#f1f5f9",
        rowAltBg: "#fafbfc",
        borderColor: "#e2e8f0",
        hairlineColor: "#eef2f6",
        textColor: "#18181b",
        bodyColor: "#27272a",
        mutedColor: "#64748b",
        subtleColor: "#94a3b8",
        controlBg: "#f1f5f9",
        controlActiveBg: "#27272a",
        controlActiveText: "#ffffff",
        fabBg: "#27272a",
        fabIcon: "#ffffff",
        linkColor: "#2563eb",
        dangerColor: "#dc2626",
      }
);

export const TABLE_BADGE_COLORS: Record<
  TableSelectColor,
  { bg: string; fg: string; darkBg: string; darkFg: string }
> = {
  blue: { bg: "#dbeafe", fg: "#1d4ed8", darkBg: "#1e3a5f", darkFg: "#93c5fd" },
  rose: { bg: "#ffe4e6", fg: "#be123c", darkBg: "#4c1d24", darkFg: "#fda4af" },
  purple: { bg: "#f3e8ff", fg: "#7e22ce", darkBg: "#3b1f5e", darkFg: "#d8b4fe" },
  amber: { bg: "#fef3c7", fg: "#b45309", darkBg: "#4d3514", darkFg: "#fcd34d" },
  orange: { bg: "#ffedd5", fg: "#c2410c", darkBg: "#522b14", darkFg: "#fdba74" },
  green: { bg: "#dcfce7", fg: "#15803d", darkBg: "#14452f", darkFg: "#86efac" },
  teal: { bg: "#ccfbf1", fg: "#0f766e", darkBg: "#134340", darkFg: "#5eead4" },
  pink: { bg: "#fce7f3", fg: "#be185d", darkBg: "#4d1d35", darkFg: "#f9a8d4" },
  gray: { bg: "#f1f5f9", fg: "#475569", darkBg: "#334155", darkFg: "#cbd5e1" },
};

export function resolveDefaultMobileDisplayMode(view?: NamedTableView): MobileTableDisplayMode {
  const layoutType = view?.layout?.type;
  if (layoutType === "board") return "board";
  if (layoutType === "gallery") return "gallery";
  if (layoutType === "list") return "list";
  return "grid";
}

export function resolveVisibleTableFields(
  fields: TableField[],
  view?: NamedTableView,
): TableField[] {
  if (!fields.length) return [];
  const fieldById = new Map(fields.map((field) => [field.id, field]));
  const columns = getTableViewColumns(fields, view);
  const visible: TableField[] = [];
  const seen = new Set<string>();
  for (const col of columns) {
    if (col.hidden) continue;
    const field = fieldById.get(col.fieldId);
    if (!field || seen.has(field.id)) continue;
    seen.add(field.id);
    visible.push(field);
  }
  return visible.length > 0 ? visible : fields;
}

export function resolveOrderedModalFields(
  fields: TableField[],
  view?: NamedTableView,
): TableField[] {
  const visible = resolveVisibleTableFields(fields, view);
  const visibleIds = new Set(visible.map((field) => field.id));
  const hidden = fields.filter((field) => !visibleIds.has(field.id));
  return [...visible, ...hidden];
}

const DEFAULT_MOBILE_COLUMN_WIDTHS: Record<TableField["type"], number> = {
  text: 150,
  number: 88,
  checkbox: 60,
  date: 106,
  datetime: 138,
  select: 108,
  multiSelect: 146,
  link: 146,
  lookup: 146,
  url: 144,
  attachment: 120,
};

export function resolveMobileColumnWidth(
  field: TableField,
  configuredWidth?: number,
  isFrozen = false,
): number {
  if (isFrozen) {
    if (typeof configuredWidth === "number" && Number.isFinite(configuredWidth)) {
      return Math.max(116, Math.min(168, Math.round(configuredWidth * 0.72)));
    }
    return field.type === "checkbox" ? 76 : 138;
  }
  const base = DEFAULT_MOBILE_COLUMN_WIDTHS[field.type] ?? 132;
  if (typeof configuredWidth === "number" && Number.isFinite(configuredWidth)) {
    return Math.max(72, Math.min(200, Math.round(configuredWidth * 0.78)));
  }
  return base;
}

export type MobileGridColumnSpec = {
  frozenField: TableField;
  frozenWidth: number;
  scrollFields: TableField[];
  widths: Record<string, number>;
  totalScrollWidth: number;
};

export function resolveMobileGridColumns(
  document: TableDocument,
  view?: NamedTableView,
): MobileGridColumnSpec | null {
  const visible = resolveVisibleTableFields(document.fields, view);
  if (!visible.length) return null;
  const pageField = getTablePageField(document);
  const primaryCandidate =
    (pageField && visible.find((field) => field.id === pageField.id))
    ?? visible[0]!;
  const scrollFields = visible.filter((field) => field.id !== primaryCandidate.id);
  const configuredWidthById = new Map<string, number>();
  for (const col of view?.columns ?? []) {
    if (typeof col.width === "number" && Number.isFinite(col.width)) {
      configuredWidthById.set(col.fieldId, col.width);
    }
  }
  const frozenWidth = resolveMobileColumnWidth(
    primaryCandidate,
    configuredWidthById.get(primaryCandidate.id),
    true,
  );
  const widths: Record<string, number> = { [primaryCandidate.id]: frozenWidth };
  let totalScrollWidth = 0;
  for (const field of scrollFields) {
    const width = resolveMobileColumnWidth(field, configuredWidthById.get(field.id), false);
    widths[field.id] = width;
    totalScrollWidth += width;
  }
  return {
    frozenField: primaryCandidate,
    frozenWidth,
    scrollFields,
    widths,
    totalScrollWidth,
  };
}

export type CompactListFieldLayout = {
  titleField: TableField;
  checkboxField: TableField | null;
  primaryBadgeField: TableField | null;
  secondaryFields: TableField[];
};

export function resolveCompactListFields(
  document: TableDocument,
  view?: NamedTableView,
): CompactListFieldLayout | null {
  const visible = resolveVisibleTableFields(document.fields, view);
  if (!visible.length) return null;
  const pageField = getTablePageField(document);
  const titleField =
    (pageField && visible.find((field) => field.id === pageField.id))
    ?? visible.find((field) => field.type === "text")
    ?? visible[0]!;
  const checkboxField = visible.find(
    (field) =>
      field.id !== titleField.id
      && field.type === "checkbox"
      && !Object.hasOwn(document.computed ?? {}, field.id),
  ) ?? null;
  const primaryBadgeField = visible.find(
    (field) => field.id !== titleField.id && field.type === "select",
  ) ?? null;
  const excludeIds = new Set<string>([
    titleField.id,
    ...(checkboxField ? [checkboxField.id] : []),
    ...(primaryBadgeField ? [primaryBadgeField.id] : []),
  ]);
  const secondaryFields = visible.filter((field) => !excludeIds.has(field.id)).slice(0, 3);
  return {
    titleField,
    checkboxField,
    primaryBadgeField,
    secondaryFields,
  };
}

export function formatCompactCellValue(
  field: TableField,
  value: TableCellValue | undefined,
): string {
  if (value === null || value === undefined || value === "") return "";
  if (field.type === "checkbox") return value === true ? "✓" : "";
  if (field.type === "attachment" && Array.isArray(value)) {
    const names = value
      .map((item) => (typeof item === "string" ? item : item.filename))
      .filter(Boolean);
    if (!names.length) return "";
    return names.length === 1 ? names[0]! : `${names[0]} +${names.length - 1}`;
  }
  if ((field.type === "multiSelect" || field.type === "link" || field.type === "lookup") && Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).join(", ");
  }
  if (field.type === "datetime" && typeof value === "string") {
    const trimmed = value.trim();
    const parsed = new Date(trimmed);
    if (Number.isFinite(parsed.getTime()) && trimmed.includes("T")) {
      const pad = (n: number) => String(n).padStart(2, "0");
      return `${parsed.getFullYear()}-${pad(parsed.getMonth() + 1)}-${pad(parsed.getDate())} ${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
    }
    return trimmed;
  }
  if (field.type === "url" && typeof value === "string") {
    return value.trim().replace(/^https?:\/\//i, "").replace(/\/$/, "");
  }
  return String(value);
}

export type MobileRecordSection = {
  key: string;
  label: string;
  empty: boolean;
  field: TableField | null;
  records: TableRecord[];
  seedValue?: TableCellValue;
};

export function resolveGroupedSections(
  document: TableDocument,
  view: NamedTableView,
  records: TableRecord[],
): MobileRecordSection[] | null {
  const groupSpec = view.groupBy;
  if (!groupSpec) return null;
  const field = document.fields.find((item) => item.id === groupSpec.fieldId);
  if (!field) return null;
  const groups: TableRecordGroup[] = groupTableRecords(field, records, groupSpec.direction ?? "asc");
  return groups.map((group) => ({
    key: group.key || "__empty__",
    label: group.label,
    empty: group.empty,
    field,
    records: group.records,
    seedValue: group.seedValue,
  }));
}

export type MobileBoardLane = {
  key: string;
  label: string;
  empty: boolean;
  optionValue: string;
  records: TableRecord[];
};

export function buildMobileBoardLanes(
  document: TableDocument,
  view: NamedTableView,
  records: TableRecord[],
): { field: TableField; lanes: MobileBoardLane[] } | null {
  const layoutFieldId = view.layout?.type === "board" ? view.layout.fieldId : undefined;
  const field =
    (layoutFieldId ? document.fields.find((item) => item.id === layoutFieldId && item.type === "select") : undefined)
    ?? document.fields.find((item) => item.type === "select");
  if (!field) return null;

  const bucketMap = new Map<string, TableRecord[]>();
  const emptyRecords: TableRecord[] = [];
  for (const option of field.options ?? []) {
    bucketMap.set(option, []);
  }
  for (const record of records) {
    const raw = record.cells[field.id];
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value) {
      emptyRecords.push(record);
    } else {
      const list = bucketMap.get(value);
      if (list) list.push(record);
      else bucketMap.set(value, [record]);
    }
  }

  const lanes: MobileBoardLane[] = [];
  for (const [option, laneRecords] of bucketMap.entries()) {
    lanes.push({
      key: `opt:${option}`,
      label: option,
      empty: false,
      optionValue: option,
      records: laneRecords,
    });
  }
  if (emptyRecords.length > 0 || lanes.length === 0) {
    lanes.push({
      key: "__empty__",
      label: "",
      empty: true,
      optionValue: "",
      records: emptyRecords,
    });
  }
  return { field, lanes };
}
