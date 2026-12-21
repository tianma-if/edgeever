import { describe, expect, test } from "bun:test";
import { groupTableRecords } from "@edgeever/shared";
import { canvasFill, canvasFilter, moveCanvasRows } from "./table-canvas-actions";

describe("Canvas commands", () => {
  const records = ["a", "b", "c", "d"].map(id => ({ id, cells: {} }));
  test("moves disjoint selections atomically without reordering the source list", () => {
    const table = { records };
    expect(moveCanvasRows(table, records, [2, 0], 4).records.map(r => r.id)).toEqual(["b","d","a","c"]);
    expect(moveCanvasRows(table, records, [1, 2], 0).records.map(r => r.id)).toEqual(["b","c","a","d"]);
    expect(moveCanvasRows(table, records, [1, 2], 2)).toBe(table);
    expect(moveCanvasRows(table, records, [9], 0)).toBe(table);
    expect(records.map(r => r.id)).toEqual(["a","b","c","d"]);
  });
  test("filtered multi-row drag preserves hidden slots and ignores projected values", () => {
    const visible = records.filter(row => row.id !== "b").map(row => ({ ...row, cells: { formula: 22 } }));
    const next = moveCanvasRows({ records }, visible, [0, 2], 2);
    expect(next.records).toEqual([records[2], records[1], records[0], records[3]]);
    expect(next.records[1]).toBe(records[1]);
  });

  test("mixed-group selections preserve display order without changing unrelated groups", () => {
    const field = { id: "phase", name: "Phase", type: "select", options: ["A", "B", "C"] };
    const table = { schemaVersion: 3, fields: [field], views: [],
      records: records.map((row, i) => ({ ...row, cells: { phase: ["B","C","A","B"][i] } })) };
    const groups = groupTableRecords(field, table.records);
    const visible = groups.flatMap(group => group.records);
    const group = { field, target: groups[1] };
    const result = moveCanvasRows(table, visible, [1, 0], 3, group);
    expect(result.records.map(row => row.id)).toEqual(["d", "b", "c", "a"]);
    expect(result.records[1]).toBe(table.records[1]);
    expect(result.records[2].cells.phase).toBe("B");
    const computed = { ...table, computed: { phase: {} } };
    expect(moveCanvasRows(computed, visible, [0], 3, group)).toBe(computed);
    expect(moveCanvasRows(computed, visible, [1], 3, group).records.map(row => row.id)).toEqual(["d","b","c","a"]);
  });

  test("moving between calendar-day groups retains the original local time", () => {
    const field = { id: "time", name: "Time", type: "datetime" };
    const table = { schemaVersion: 3, fields: [field], views: [],
      records: [new Date(2026, 4, 1, 14, 25), new Date(2026, 4, 6, 9, 30)].map((date, i) =>
        ({ id: String(i), cells: { time: date.toISOString() } })) };
    const target = groupTableRecords(field, table.records)[1];
    const result = moveCanvasRows(table, table.records, [0], 1, { field, target });
    expect(result.records[0].cells.time).toBe(new Date(2026, 4, 6, 14, 25).toISOString());
  });

  const series = (type, ...values) => canvasFill({ id: "x", type }, values.map(x => ({ cells: {x} })));
  test("extends numeric series in either direction and repeats irregular sequences", () => {
    expect(series("number", 0.1, 0.2)(2)).toBe(0.3);
    expect(series("number", 10, 8)(-1)).toBe(12);
    expect(series("number", 3, 5, 6)(-1)).toBe(6);
    expect(series("text", "x", "y")(-3)).toBe("y");
    expect(series("checkbox", false)(4)).toBe(false);
    expect(series("multiSelect", ["a","b"])(3)).toEqual(["a","b"]);
  });
  test("date series handle leap years and month boundaries", () => {
    expect(series("date", "2024-02-28", "2024-02-29")(2)).toBe("2024-03-01");
    expect(series("date", "2025-03-01", "2025-03-02")(-1)).toBe("2025-02-28");
  });
  test("builds typed quick filters without losing zero or false", () => {
    expect(canvasFilter({ id: "x", type: "number" }, 0)).toEqual({ fieldId: "x", operator: "eq", value: 0 });
    expect(canvasFilter({ id: "x", type: "checkbox" }, false)).toMatchObject({ operator: "eq", value: false });
    expect(canvasFilter({ id: "x", type: "multiSelect" }, ["a","b"])).toMatchObject({ operator: "hasAll", values: ["a","b"] });
    expect(canvasFilter({ id: "x", type: "text" }, "")).toMatchObject({ operator: "empty" });
  });
});
