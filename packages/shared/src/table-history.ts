import { createClientUuid } from "./client-id";
import type { TableCellValue, TableField, TableRecord } from "./table";
import { isTableTimestamp } from "./table-formula";

export type TableHistoryEvent = {
  id: string;
  recordId: string;
  fieldId: string;
  fieldName: string;
  oldValue: TableCellValue;
  newValue: TableCellValue;
  occurredAt: string;
  operationId: string;
  source: "user" | "automation" | "import" | "api";
  parents: string[];
  options?: string[];
  actor?: { id: string; label?: string };
};

export type TableHistory = { events: TableHistoryEvent[]; deleted: string[] };
export type TableHistoryContext = Pick<TableHistoryEvent, "occurredAt" | "operationId" | "source" | "actor">;

const eventSignature = (event: TableHistoryEvent) => JSON.stringify([
  event.recordId, event.fieldId, event.fieldName, event.oldValue, event.newValue,
  event.occurredAt, event.operationId, event.source, [...event.parents].sort(), event.options,
  event.actor?.id, event.actor?.label,
]);

/** Cleanup markers win over an old offline event. Conflicting identities are never overwritten. */
export function mergeTableHistory(...histories: TableHistory[]): TableHistory {
  const deleted = new Set(histories.flatMap(history => history.deleted));
  const events = new Map<string, TableHistoryEvent>();
  for (const history of histories) for (const event of history.events) {
    if (deleted.has(event.id)) continue;
    const previous = events.get(event.id);
    if (previous && eventSignature(previous) !== eventSignature(event)) throw new Error(`Conflicting history event: ${event.id}`);
    events.set(event.id, event);
  }
  return { events: [...events.values()].sort((a, b) => a.id.localeCompare(b.id)), deleted: [...deleted].sort() };
}

// Table mutations return new snapshots. Index each immutable snapshot once for formula projections.
const historyIndexes = new WeakMap<TableHistory, Map<string, TableHistoryEvent[]>>();
function fieldEvents(history: TableHistory, recordId: string, fieldId: string) {
  let index = historyIndexes.get(history);
  if (!index) {
    index = new Map();
    for (const event of mergeTableHistory(history).events) {
      const key = JSON.stringify([event.recordId, event.fieldId]);
      const group = index.get(key);
      if (group) group.push(event);
      else index.set(key, [event]);
    }
    historyIndexes.set(history, index);
  }
  return index.get(JSON.stringify([recordId, fieldId])) ?? [];
}

/** Causality precedes device clocks. Missing cleaned parents do not block surviving events. */
export function tableFieldHistory(history: TableHistory, recordId: string, fieldId: string): TableHistoryEvent[] {
  const all = fieldEvents(history, recordId, fieldId);
  const byId = new Map(all.map(event => [event.id, event]));
  const children = new Map<string, string[]>();
  const pending = new Map<string, number>();
  for (const event of all) {
    const parents = [...new Set(event.parents)].filter(id => byId.has(id));
    pending.set(event.id, parents.length);
    for (const parent of parents) children.set(parent, [...(children.get(parent) ?? []), event.id]);
  }
  const compare = (a: TableHistoryEvent, b: TableHistoryEvent) => Date.parse(a.occurredAt) - Date.parse(b.occurredAt) || a.id.localeCompare(b.id);
  const ready = all.filter(event => !pending.get(event.id)).sort(compare);
  const ordered: TableHistoryEvent[] = [];
  while (ready.length) {
    const event = ready.shift()!;
    ordered.push(event);
    for (const child of children.get(event.id) ?? []) {
      const remaining = pending.get(child)! - 1;
      pending.set(child, remaining);
      if (!remaining) { ready.push(byId.get(child)!); ready.sort(compare); }
    }
  }
  if (ordered.length !== all.length) throw new Error("Circular history dependency");
  return ordered;
}

export function appendTableHistory(
  history: TableHistory, fields: TableField[], tracked: ReadonlySet<string>,
  previous: TableRecord | null, next: TableRecord, context: TableHistoryContext,
): TableHistory {
  if (!isTableTimestamp(context.occurredAt) || !context.operationId) throw new Error("History requires an operation ID and a timestamp with a time zone");
  const events: TableHistoryEvent[] = [];
  for (const field of fields) {
    if (!tracked.has(field.id)) continue;
    const oldValue = previous?.cells[field.id] ?? null;
    const newValue = next.cells[field.id] ?? null;
    // A newly materialized empty cell is not a change. Clearing an existing value still is.
    if (!previous && (newValue === "" || Array.isArray(newValue) && !newValue.length)) continue;
    if (JSON.stringify(oldValue) === JSON.stringify(newValue)) continue;
    const existing = tableFieldHistory(history, next.id, field.id);
    const parentIds = new Set(existing.flatMap(event => event.parents));
    // Match parseTableHistory so a save receipt preserves byte-identical draft markdown.
    events.push({
      id: createClientUuid(), recordId: next.id, fieldId: field.id, fieldName: field.name,
      oldValue: structuredClone(oldValue), newValue: structuredClone(newValue),
      occurredAt: context.occurredAt, operationId: context.operationId, source: context.source,
      parents: existing.filter(event => !parentIds.has(event.id)).map(event => event.id).sort(),
      ...(field.options ? { options: [...field.options] } : {}),
      ...(context.actor ? { actor: { ...context.actor } } : {}),
    });
  }
  return mergeTableHistory(history, { events, deleted: [] });
}

export function clearTableHistory(history: TableHistory, eventIds: readonly string[]): TableHistory {
  const existing = new Set(history.events.map(event => event.id));
  if (eventIds.some(id => !existing.has(id) && !history.deleted.includes(id))) throw new Error("Unknown history event");
  return mergeTableHistory(history, { events: [], deleted: [...eventIds] });
}


/** Validate portable or incoming history before it reaches storage or evaluation. */
export function parseTableHistory(value: unknown): TableHistory {
  const object = (input: unknown): input is Record<string, unknown> => !!input && typeof input === "object" && !Array.isArray(input);
  const id = (input: unknown): input is string => typeof input === "string" && input.length > 0 && input.length <= 80;
  const cell = (input: unknown): input is TableCellValue => input === null || typeof input === "string" || typeof input === "boolean"
    || typeof input === "number" && Number.isFinite(input)
    || Array.isArray(input) && (
      input.every(item => typeof item === "string")
      || input.every(item => object(item)
        && id(item.resourceId) && typeof item.filename === "string" && typeof item.mimeType === "string"
        && typeof item.byteSize === "number" && Number.isFinite(item.byteSize) && item.byteSize >= 0)
    );
  if (!object(value) || !Array.isArray(value.events) || !Array.isArray(value.deleted) || !value.deleted.every(id)) throw new Error("Invalid table history");
  const events = value.events.map(item => {
    if (!object(item) || !id(item.id) || !id(item.recordId) || !id(item.fieldId) || typeof item.fieldName !== "string"
      || !cell(item.oldValue) || !cell(item.newValue) || !isTableTimestamp(item.occurredAt) || !id(item.operationId)
      || typeof item.source !== "string" || !["user", "automation", "import", "api"].includes(item.source)
      || !Array.isArray(item.parents) || !item.parents.every(id)
      || item.options !== undefined && (!Array.isArray(item.options) || !item.options.every(option => typeof option === "string"))
      || item.actor !== undefined && (!object(item.actor) || !id(item.actor.id) || item.actor.label !== undefined && typeof item.actor.label !== "string")) throw new Error("Invalid table history event");
    return { id: item.id, recordId: item.recordId, fieldId: item.fieldId, fieldName: item.fieldName,
      oldValue: item.oldValue, newValue: item.newValue, occurredAt: item.occurredAt, operationId: item.operationId,
      source: item.source as TableHistoryEvent["source"], parents: [...new Set(item.parents as string[])],
      ...(item.options ? { options: [...item.options as string[]] } : {}), ...(item.actor ? { actor: { ...item.actor as NonNullable<TableHistoryEvent["actor"]> } } : {}),
    } satisfies TableHistoryEvent;
  });
  const result = mergeTableHistory({ events, deleted: value.deleted as string[] });
  const byId = new Map(result.events.map(event => [event.id, event]));
  const visited = new Set<string>(), visiting = new Set<string>();
  const visit = (event: TableHistoryEvent) => {
    if (visited.has(event.id)) return;
    if (visiting.has(event.id)) throw new Error("Circular history dependency");
    visiting.add(event.id);
    for (const parentId of event.parents) {
      const parent = byId.get(parentId);
      if (!parent) continue;
      if (parent.recordId !== event.recordId || parent.fieldId !== event.fieldId) throw new Error("History parent belongs to another property");
      visit(parent);
    }
    visiting.delete(event.id); visited.add(event.id);
  };
  result.events.forEach(visit);
  return result;
}
