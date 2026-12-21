import { expect, test } from "bun:test";
import { appendTableHistory, clearTableHistory, mergeTableHistory, tableFieldHistory } from "./table-history";

test("offline history merges concurrent events once, orders causal changes before clocks and retains cleanup", () => {
  const fields = [{ id: "state", name: "State", type: "select", options: ["new", "working", "testing", "done"] }];
  const tracked = new Set(["state"]);
  const row = state => ({ id: "task", cells: { state } });
  const context = (operationId, occurredAt) => ({ operationId, occurredAt, source: "user" });
  const empty = { events: [], deleted: [] };
  const first = appendTableHistory(empty, fields, tracked, row("new"), row("working"), context("one", "2026-12-15T09:00Z"));
  const left = appendTableHistory(first, fields, tracked, row("working"), row("testing"), context("two", "2026-12-15T08:59Z"));
  const right = appendTableHistory(first, fields, tracked, row("working"), row("done"), context("three", "2026-12-15T09:10Z"));
  const merged = mergeTableHistory(left, right, left);
  expect(merged.events).toHaveLength(3);
  expect(tableFieldHistory(merged, "task", "state").map(event => event.newValue)).toEqual(["working", "testing", "done"]);
  const cleaned = clearTableHistory(merged, [first.events[0].id]);
  expect(mergeTableHistory(cleaned, first).events).toHaveLength(2);
  expect(mergeTableHistory(first, cleaned)).toEqual(mergeTableHistory(cleaned, first));
  expect(appendTableHistory(merged, fields, tracked, row("done"), row("done"), context("unchanged", "2026-12-15T09:20Z"))).toEqual(merged);
  expect(empty.events).toEqual([]);
  expect(() => mergeTableHistory(first, { events: [{ ...first.events[0], newValue: "forged" }], deleted: [] })).toThrow("Conflicting history event");
});

test("history captures field options at the change and detects causal cycles", () => {
  const field = { id: "state", name: "Phase", type: "select", options: ["A", "B"] };
  const history = appendTableHistory({ events: [], deleted: [] }, [field], new Set([field.id]),
    { id: "task", cells: { state: "A" } }, { id: "task", cells: { state: "B" } },
    { occurredAt: "2026-12-15T09:00Z", operationId: "edit", source: "automation" });
  field.options[0] = "Renamed";
  expect(history.events[0].options).toEqual(["A", "B"]);
  expect(history.events[0]).toMatchObject({ fieldName: "Phase", oldValue: "A", newValue: "B", source: "automation" });
  const event = history.events[0];
  expect(() => tableFieldHistory({ events: [{ ...event, parents: [event.id] }], deleted: [] }, "task", "state")).toThrow("Circular history dependency");
});


import { addTableRecord, defaultTableHistoryTracking, parseTableDocument, serializeTableDocument, setTableHistoryTracking, updateTableCell, updateTableField, removeTableField } from "./table";
test("tracked edits preserve intermediate automation changes and replay without generating history", () => {
  let table = { schemaVersion: 3, fields: [{ id: "state", name: "State", type: "text" }], records: [],
    views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
    rules: [{ trigger: { field: "state" }, condition: true, actions: [{ field: "state", value: "reviewed" }] }] };
  table = setTableHistoryTracking(table, "state", true);
  table = addTableRecord(table, "task", { state: "new" }, { occurredAt: "2026-12-15T09:00Z", operationId: "create", source: "api" });
  const changed = updateTableCell(table, "task", "state", "working", { occurredAt: "2026-12-15T10:00Z", operationId: "edit" });
  const events = tableFieldHistory(changed.history, "task", "state");
  expect(events.map(event => [event.oldValue,event.newValue,event.source])).toEqual([[null,"new","api"],["new","working","user"],["working","reviewed","automation"]]);
  expect(events.slice(1).every(event => event.operationId === "edit" && event.occurredAt === "2026-12-15T10:00Z")).toBe(true);
  const restored = parseTableDocument(serializeTableDocument(changed));
  expect(restored).toEqual(changed);
  expect(serializeTableDocument(restored)).toBe(serializeTableDocument(changed));
  const disabled = setTableHistoryTracking(restored, "state", false);
  expect(updateTableCell(disabled, "task", "state", "done").history).toEqual(changed.history);
  expect(parseTableDocument(serializeTableDocument({ ...changed, schemaVersion: 3 }))).toBeNull();
});

test("explicitly disabled history tracking survives web activity defaults and later edits", () => {
  let table = setTableHistoryTracking({
    schemaVersion: 3,
    fields: [{ id: "state", name: "State", type: "text" }, { id: "note", name: "Note", type: "text" }],
    records: [{ id: "task", cells: { state: "new", note: "" } }],
    views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
  }, "state", true);
  table = defaultTableHistoryTracking(table);
  expect(table.fields.find(field => field.id === "note")?.trackHistory).toBe(true);
  table = setTableHistoryTracking(table, "state", false);
  const edited = updateTableCell(defaultTableHistoryTracking(table), "task", "note", "changed", {
    occurredAt: "2026-12-15T11:00:00Z", operationId: "edit-note",
  });
  const restored = parseTableDocument(serializeTableDocument(defaultTableHistoryTracking(edited)));
  expect(restored.fields.find(field => field.id === "state")?.trackHistory).toBe(false);
  expect(restored.fields.find(field => field.id === "note")?.trackHistory).toBe(true);
  expect(restored.history.events.map(event => [event.fieldId, event.newValue])).toEqual([["note", "changed"]]);
});

test("restored history boundaries survive serialization and reject invalid ranges", () => {
  const base = setTableHistoryTracking({
    schemaVersion: 3, fields: [{ id: "state", name: "State", type: "text" }], records: [],
    views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
  }, "state", true);
  const bounded = { ...base, historyRef: 6, historySince: 2 };
  expect(parseTableDocument(serializeTableDocument(bounded))).toMatchObject({ historyRef: 6, historySince: 2 });
  expect(parseTableDocument(serializeTableDocument({ ...base, historyRef: 2, historySince: 6 }))).toBeNull();
  expect(parseTableDocument(serializeTableDocument({ ...base, historySince: 2 }))).toBeNull();
});


import { parseTableHistory } from "./table-history";
test("portable history rejects malformed cells and cross-property parents", () => {
  const event = { id: "one", recordId: "row", fieldId: "status", fieldName: "Status", oldValue: null, newValue: "started",
    occurredAt: "2026-12-15T09:00Z", operationId: "change", source: "user", parents: [] };
  expect(() => parseTableHistory({ events: [{ ...event, newValue: { forged: true } }], deleted: [] })).toThrow();
  expect(() => parseTableHistory({ events: [event, { ...event, id: "two", fieldId: "other", parents: ["one"] }], deleted: [] })).toThrow("another property");
});

import { tableDisplayRecord } from "./table";
import { formatTableFormula, parseTableFormula } from "./table-formula-text";

test("history formulas use completed adjacent intervals and preserve offline event time", () => {
  let table = setTableHistoryTracking({
    schemaVersion: 1, fields: [{ id: "status", type: "text", name: "Status" }], view: { filters: [], sort: null },
    records: [{ id: "task", cells: { status: "new" } }],
  }, "status", true);
  for (const [state, hour] of [["working", "09:00"], ["testing", "10:00"], ["working", "10:30"], ["done", "11:00"]])
    table = updateTableCell(table, "task", "status", state, { occurredAt: "2026-12-15T" + hour + ":00+08:00" });
  const expressions = { path: 'STATUS_PATH("status")', duration: 'MINUTES_IN("status", "working")', total: 'CHANGE_COUNT("status")',
    entered: 'ENTER_COUNT("status", "working")', finished: 'LAST_ENTERED("status", "done")', log: 'HISTORY_LOG("status")' };
  table.computed = Object.fromEntries(Object.entries(expressions).map(([name, text]) => [name, parseTableFormula(text)]));
  for (const [id, formula] of Object.entries(table.computed)) {
    expect(parseTableFormula(formatTableFormula(formula))).toEqual(formula);
    table.fields.push({ id, name: id, type: ["duration", "total", "entered"].includes(id) ? "number" : id === "finished" ? "datetime" : "text" });
  }
  const restored = parseTableDocument(serializeTableDocument(table));
  const display = tableDisplayRecord(restored, restored.records[0]).cells;
  expect(display).toMatchObject({ path: "new → working → testing → working → done", duration: 90, total: 4, entered: 2, finished: "2026-12-15T11:00:00+08:00" });
  expect(display.log).toContain("testing → working");
});

test("cascade is opt-in and a cycle rolls back both changes and history", () => {
  const table = setTableHistoryTracking({ schemaVersion: 3, fields: ["a","b","c"].map(id => ({ id, name: id, type: "number" })),
    views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
    records: [{ id: "row", cells: { a: 0, b: 0, c: 0 } }],
    rules: [{ trigger: { field: "a" }, condition: true, actions: [{ field: "b", value: 2 }] },
      { trigger: { field: "b" }, condition: true, actions: [{ field: "c", value: 3 }] }],
  }, "b", true);
  expect(updateTableCell(table, "row", "a", 1).records[0].cells.c).toBe(0);
  table.rules[0].cascade = true;
  expect(updateTableCell(table, "row", "a", 1).records[0].cells.c).toBe(3);
  table.rules[1].cascade = true;
  table.rules[1].actions.push({ field: "a", value: 4 });
  expect(() => updateTableCell(table, "row", "a", 1)).toThrow("#1 → #2 → #1");
  expect(table.records[0].cells).toEqual({ a: 0, b: 0, c: 0 });
  expect(table.history.events).toEqual([]);
});

test("renaming a trigger preserves its automation, computed result and history after reload", () => {
  const table = setTableHistoryTracking({
    schemaVersion: 3,
    fields: [
      { id: "state", name: "State", type: "text" },
      { id: "note", name: "Note", type: "text" },
      { id: "summary", name: "Summary", type: "text" },
    ],
    views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
    records: [{ id: "task", cells: { state: "new", note: "", summary: null } }],
    rules: [{ trigger: { field: "state" }, condition: true, actions: [{ field: "note", value: { field: "state" } }] }],
    computed: { summary: { field: "note" } },
  }, "state", true);
  const renamed = updateTableField(table, "state", { name: "Phase" });
  const restored = parseTableDocument(serializeTableDocument(renamed));
  const changed = updateTableCell(restored, "task", "state", "done");
  expect(changed.history.events[0].fieldName).toBe("Phase");
  expect(tableDisplayRecord(changed, changed.records[0]).cells).toMatchObject({ note: "done", summary: "done" });
  expect(() => removeTableField(changed, "state")).toThrow();
  expect(() => removeTableField(changed, "note")).toThrow();
});
