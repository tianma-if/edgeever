import { createTableId, type NamedTableView, type TableField } from "@edgeever/shared";

export type TableViewPresetKind = "grid" | "board" | "calendar";
export type TableViewLayoutKind = Exclude<TableViewPresetKind, "grid">;
export type TableViewFieldCandidate = TableField & { computed?: boolean };

export const TABLE_VIEW_PRESET_KINDS: readonly TableViewPresetKind[] = ["grid", "board", "calendar"];

export const tableViewLayoutKind = (view: Pick<NamedTableView, "layout">): TableViewPresetKind =>
  view.layout?.type ?? "grid";

export const eligibleTableViewFields = (
  fields: readonly TableViewFieldCandidate[],
  kind: TableViewLayoutKind,
): TableViewFieldCandidate[] => {
  const requiredType = kind === "board" ? "select" : "date";
  return fields.filter((field) => !field.computed && field.type === requiredType);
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

type NewTableViewInput =
  | {
    kind: "grid";
    baseName: string;
    views: readonly Pick<NamedTableView, "name">[];
    defaultViewLabel: string;
    id?: string;
  }
  | {
    kind: TableViewLayoutKind;
    fieldId: string;
    baseName: string;
    views: readonly Pick<NamedTableView, "name">[];
    defaultViewLabel: string;
    id?: string;
  };

export const buildNewTableView = (input: NewTableViewInput): NamedTableView => ({
  id: input.id ?? createTableId("view"),
  name: nextTableViewName(input.baseName, input.views, input.defaultViewLabel),
  match: "all",
  filters: [],
  sorts: [],
  ...(input.kind === "grid" ? {} : { layout: { type: input.kind, fieldId: input.fieldId } }),
});
