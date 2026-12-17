import {
  createTableId,
  isChartGroupFieldType,
  type NamedTableView,
  type TableChartDateGranularity,
  type TableChartType,
  type TableField,
  type TableFieldType,
} from "@edgeever/shared";

export type TableViewPresetKind = "grid" | "board" | "calendar" | "gallery" | "list" | "chart";
export type TableViewLayoutKind = Exclude<TableViewPresetKind, "grid">;
export type TableViewFieldCandidate = TableField & { computed?: boolean };

export const TABLE_VIEW_PRESET_KINDS: readonly TableViewPresetKind[] = [
  "grid",
  "board",
  "calendar",
  "gallery",
  "list",
  "chart",
];

const CHART_GROUP_PRIORITY: readonly TableFieldType[] = [
  "select",
  "date",
  "datetime",
  "checkbox",
  "text",
  "number",
  "url",
];

export const tableViewLayoutKind = (view: Pick<NamedTableView, "layout">): TableViewPresetKind =>
  view.layout?.type ?? "grid";

export const eligibleTableViewFields = (
  fields: readonly TableViewFieldCandidate[],
  kind: TableViewLayoutKind,
): TableViewFieldCandidate[] => {
  if (kind === "board") return fields.filter((field) => !field.computed && field.type === "select");
  if (kind === "calendar") return fields.filter((field) => !field.computed && field.type === "date");
  if (kind === "chart") return fields.filter((field) => isChartGroupFieldType(field.type));
  if (kind === "gallery") return fields.filter((field) => field.type === "attachment");
  return [];
};

export const pickDefaultChartGroupField = (
  fields: readonly TableViewFieldCandidate[],
): TableViewFieldCandidate | null => {
  const candidates = eligibleTableViewFields(fields, "chart");
  for (const type of CHART_GROUP_PRIORITY) {
    const match = candidates.find((field) => field.type === type);
    if (match) return match;
  }
  return candidates[0] ?? null;
};

export const nextTableViewName = (
  baseName: string,
  views: readonly Pick<NamedTableView, "name">[],
  defaultViewLabel: string,
): string => {
  const normalizedBase = baseName.trim() || defaultViewLabel.trim() || "View";
  const taken = new Set(
    views.map((view) => (view.name.trim() || defaultViewLabel.trim()).toLocaleLowerCase()),
  );
  if (!taken.has(normalizedBase.toLocaleLowerCase())) return normalizedBase;
  let suffix = 2;
  while (taken.has(`${normalizedBase} ${suffix}`.toLocaleLowerCase())) {
    suffix += 1;
  }
  return `${normalizedBase} ${suffix}`;
};

type NewTableViewBase = {
  baseName: string;
  views: readonly Pick<NamedTableView, "name">[];
  defaultViewLabel: string;
  id?: string;
};

type NewTableViewInput =
  | (NewTableViewBase & { kind: "grid" })
  | (NewTableViewBase & { kind: "board"; fieldId: string })
  | (NewTableViewBase & { kind: "calendar"; fieldId: string })
  | (NewTableViewBase & { kind: "list" })
  | (NewTableViewBase & { kind: "gallery"; coverFieldId?: string })
  | (NewTableViewBase & {
    kind: "chart";
    groupFieldId: string;
    chartType?: TableChartType;
    dateGranularity?: TableChartDateGranularity;
  });

export const buildNewTableView = (input: NewTableViewInput): NamedTableView => {
  const base: NamedTableView = {
    id: input.id ?? createTableId("view"),
    name: nextTableViewName(input.baseName, input.views, input.defaultViewLabel),
    match: "all",
    filters: [],
    sorts: [],
  };
  if (input.kind === "grid") return base;
  if (input.kind === "board" || input.kind === "calendar") {
    return { ...base, layout: { type: input.kind, fieldId: input.fieldId } };
  }
  if (input.kind === "list") {
    return { ...base, layout: { type: "list" } };
  }
  if (input.kind === "gallery") {
    return {
      ...base,
      layout: {
        type: "gallery",
        ...(input.coverFieldId ? { coverFieldId: input.coverFieldId } : {}),
      },
    };
  }
  return {
    ...base,
    layout: {
      type: "chart",
      chartType: input.chartType ?? "bar",
      groupFieldId: input.groupFieldId,
      aggregation: "count",
      ...(input.dateGranularity ? { dateGranularity: input.dateGranularity } : {}),
    },
  };
};
