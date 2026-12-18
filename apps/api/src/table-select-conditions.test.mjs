import { test, expect } from "bun:test";
import { Database } from "bun:sqlite";
import { compileView } from "./table-record-query";
import { applyTableView, parseTableDocument, serializeTableDocument, saveTableViews, applyTableRules, evaluateFormula } from "../../../packages/shared/src/table";
import { applyTableSchemaOperations } from "../../../packages/shared/src/table-operations";

const values = ["Ready", "Won't do"];
const fields = [
  { id: "status", name: "Status", type: "select", options: [...values, "Other"] },
  { id: "time", name: "Time", type: "datetime" },
];
const records = [...fields[0].options, null].map((status, i) => ({ id: "row" + i, cells: { status } }));
const view = { id: "default", name: "", match: "all", sorts: [], filters: [] };
const table = { schemaVersion: 3, fields, records, views: [view] };

test("saved select lists agree with SQLite including nulls and quoted options", () => {
  const db = new Database(":memory:");
  try {
    db.run("CREATE TABLE rows(id TEXT, status TEXT)");
    for (const row of records) db.run("INSERT INTO rows VALUES (?, ?)", [row.id, row.cells.status]);
    for (const operator of ["in", "notIn", "eq", "neq"]) {
      const filter = { fieldId: "status", operator, ...(["eq", "neq"].includes(operator) ? { value: values[0] } : { values }) };
      const saved = saveTableViews(table, [{ ...view, filters: [filter] }]);
      const restored = parseTableDocument(serializeTableDocument(saved));
      expect(restored.views[0].filters).toEqual([filter]);
      const args = [];
      const { predicate } = compileView(restored, restored.views[0], undefined, () => "status", value => "?" + args.push(value));
      const ids = applyTableView(restored).map(row => row.id);
      expect(ids).toEqual({ in: ["row0", "row1"], notIn: ["row2", "row3"], eq: ["row0"], neq: ["row1", "row2", "row3"] }[operator]);
      expect(db.query("SELECT id FROM rows WHERE " + predicate).all(...args).map(row => row.id)).toEqual(ids);
    }
    for (const invalid of [[], [""], ["x", "x"], [1]]) {
      expect(() => saveTableViews(table, [{ ...view, filters: [{ fieldId: "status", operator: "notIn", values: invalid }] }])).toThrow();
    }
  } finally { db.close(); }
});

test("schema operations save multi-option formulas and timestamp rules without changing stored status", () => {
  const rule = { op: "add_timestamp_rule", fieldId: "status", targetFieldId: "time", values };
  const saved = applyTableSchemaOperations(table, [rule, { op: "set_formula", name: "Other", type: "checkbox",
    formula: 'NOT_IN(FIELD("status"), "Ready", "Won\'t do")' }]);
  const { rules, computed } = parseTableDocument(serializeTableDocument(saved));
  const time = "2026-01-01T12:00:00Z";
  for (const row of records) {
    const matches = values.includes(row.cells.status);
    expect(evaluateFormula(Object.values(computed)[0], row, computed)).toBe(!matches);
    const next = applyTableRules(fields, rules, {}, { ...row, cells: { status: "Before" } }, row, time);
    expect(next.cells.status).toBe(row.cells.status);
    expect(next.cells.time ?? null).toBe(matches ? time : null);
  }
  expect(() => applyTableSchemaOperations(table, [{ ...rule, values: [] }])).toThrow();
});
