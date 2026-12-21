import { updateTableCell, type TableRecordGroup, type TableDocument, type TableRecord, type TableField, type TableCellValue, type TableViewFilter } from "@edgeever/shared";

type DropGroup = { field: TableField; target: TableRecordGroup };

function groupValue({ field, target }: DropGroup, row: TableRecord) {
  if (field.type !== "datetime" || target.empty) return target.seedValue;
  // Datetimes are grouped by local calendar day. Keep the source wall-clock time.
  const value = row.cells[field.id];
  const time = new Date(typeof value === "string" && value ? value : target.label + "T00:00:00");
  const [year, month, day] = target.label.split("-").map(Number);
  time.setFullYear(year!, month! - 1, day!);
  return time.toISOString();
}

// Only the dragged rows and the visible destination group exchange slots.
// Never persist projected cells from the grid (formulas, lookups, etc.).
export function moveCanvasRows(table: TableDocument, visible: readonly TableRecord[], indices: number[], drop: number, group?: DropGroup) {
  if (!indices.length || !Number.isInteger(drop) || drop < 0 || drop > visible.length) return table;
  const moved = new Set<string>();
  for (const index of indices) {
    const row = visible[index];
    if (!row) return table;
    moved.add(row.id);
  }
  const destination = new Set((group?.target.records ?? visible).map(row => row.id));
  const changing = [...moved].filter(id => !destination.has(id));
  if (group && changing.length && (group.field.type === "lookup" || Object.hasOwn(table.computed ?? {}, group.field.id))) return table;

  const order: string[] = [];
  const insert = () => {
    for (const row of visible) if (moved.has(row.id)) order.push(row.id);
  };
  visible.forEach((row, index) => {
    if (index === drop) insert();
    if (destination.has(row.id) && !moved.has(row.id)) order.push(row.id);
  });
  if (drop === visible.length) insert();

  let next = table;
  if (group && changing.length) {
    const occurredAt = new Date().toISOString();
    for (const row of table.records) {
      if (!moved.has(row.id) || destination.has(row.id)) continue;
      const value = groupValue(group, row);
      if (value === undefined) return table;
      next = updateTableCell(next, row.id, group.field.id, value, { occurredAt });
    }
  }
  const byId = new Map(next.records.map(row => [row.id, row]));
  if (order.length !== destination.size + changing.length || order.some(id => !byId.has(id))) return table;
  let cursor = 0;
  const records = next.records.map(row => destination.has(row.id) || moved.has(row.id) ? byId.get(order[cursor++]!)! : row);
  return records.every((row, i) => row === next.records[i]) ? next : { ...next, records };
}

export function canvasFilter(field: TableField, value: TableCellValue): TableViewFilter {
  const fieldId = field.id;
  if (field.type === "checkbox") return { fieldId, operator: "eq", value: value === true };
  if (value == null || value === "" || (Array.isArray(value) && !value.length)) return { fieldId, operator: "empty" };
  if (field.type === "multiSelect" && Array.isArray(value)) {
    return { fieldId, operator: "hasAll", values: value.filter((v): v is string => typeof v === "string") };
  }
  if (Array.isArray(value) || ["attachment", "link", "lookup"].includes(field.type)) return { fieldId, operator: "notEmpty" };
  return { fieldId, operator: "eq", value };
}

// Extend regular numeric and calendar-day series. Other selections tile in both directions.
export function canvasFill(field: TableField, source: readonly TableRecord[]) {
  const values = source.map(row => row.cells[field.id] ?? null);
  const numeric = field.type === "number";
  if (values.length > 1 && (numeric || field.type === "date")) {
    const numbers = values.map(value => numeric
      ? typeof value === "number" ? value : NaN
      : typeof value === "string" ? Date.parse(value) : NaN);
    const start = numbers[0]!;
    const step = numbers[1]! - start;
    if (numbers.every((value, index) => Number.isFinite(value) && Math.abs(value - (start + index * step)) < 1e-9)) {
      return (index: number): TableCellValue => {
        const result = start + step * index;
        if (numeric && Number.isFinite(result)) return Number(result.toPrecision(15));
        if (!numeric && Number.isFinite(new Date(result).getTime())) return new Date(result).toISOString().slice(0, 10);
        return null;
      };
    }
  }
  return (index: number) => values[((index % values.length) + values.length) % values.length] ?? null;
}
