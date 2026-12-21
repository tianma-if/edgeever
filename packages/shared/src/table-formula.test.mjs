import { expect, test } from "bun:test";
import { applyTableRules, checkCalculationTypes, evaluateFormula } from "./table-formula";
import { applyTableOperations } from "./table-operations";

test("shared table batches run creation and change rules and reject formula assignments atomically", async () => {
  const table = {
    schemaVersion: 3, records: [],
    views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
    fields: ["quantity", "total", "count"].map(id => ({ id, name: id, type: "number" })),
    computed: { total: { op: "multiply", left: { field: "quantity" }, right: 2 } },
    rules: [
      { trigger: "create", condition: true, actions: [{ field: "count", value: 1 }] },
      { trigger: { field: "quantity" }, condition: { op: "eq", left: { field: "total" }, right: 8 },
        actions: [{ field: "count", value: { op: "add", left: { field: "count" }, right: 1 } }] },
    ],
  };
  const add = { op: "add_record", recordId: "task", cells: { quantity: 2 } };
  const update = { op: "update_record", recordId: "task", cells: { quantity: 4 } };
  const run = operations => applyTableOperations(table, operations, async () => null);
  const result = await run([add, update]);
  expect(result.document.records[0].cells).toMatchObject({ quantity: 4, count: 2 });
  for (const op of ["add_record", "update_record"]) {
    await expect(run([add, update, { op, recordId: op === "add_record" ? "another" : "task", cells: { total: 42 } }]))
      .rejects.toThrow("Formula field is read-only: total");
    expect(table.records).toEqual([]);
  }
});

test("previous formula references resolve the full dependency chain on the original row", () => {
  const fields = ["quantity", "subtotal", "total", "delta"].map(id => ({ id, name: id, type: "number" }));
  const computed = {
    subtotal: { op: "multiply", left: { field: "quantity" }, right: 5 },
    total: { op: "add", left: { field: "subtotal" }, right: 2 },
  };
  const before = { field: "total", previous: true };
  const rules = [{ trigger: { field: "quantity" }, condition: { op: "eq", left: before, right: 12 }, actions: [
    { field: "delta", value: { op: "subtract", left: { field: "total" }, right: before } },
  ] }];
  const original = { id: "item", cells: { quantity: 2, subtotal: null, total: 99, delta: null } };
  const edited = { ...original, cells: { ...original.cells, quantity: 5 } };
  const time = "2026-12-12T03:00:00Z";
  expect(applyTableRules(fields, rules, computed, original, edited, time).cells.delta).toBe(15);
  expect(evaluateFormula(before, edited, computed, { previous: null, time, variables: new Map() })).toBeNull();
  expect(original.cells.total).toBe(99);
});

test("empty table type checks identify inactive branches and variable assignment locations", () => {
  const fields = ["number", "date", "datetime", "text"].map(type => ({ id: type, name: `column-${type}`, type }));
  const validate = (value, target = "number") => checkCalculationTypes(fields, {}, [{ trigger: "create", condition: false,
    actions: [{ variable: "result", value }, { field: target, value: { variable: "result" } }] }]);
  expect(() => validate({ op: "if", condition: true, yes: 3, no: "bad" })).toThrow("#1.2 column-number");
  expect(() => validate({ op: "minutesBetween", left: { field: "date" }, right: { triggerTime: true } })).toThrow("#1.1");
  expect(() => checkCalculationTypes(fields, { number: { op: "multiply", left: 3, right: false } }, [])).toThrow("column-number");
  expect(() => validate({ op: "if", condition: true, yes: { triggerTime: true }, no: null }, "datetime")).not.toThrow();
  expect(() => checkCalculationTypes(fields, { datetime: { triggerTime: true } }, [])).toThrow("automation");
  expect(() => checkCalculationTypes(fields, { number: { field: "text", previous: true } }, [])).toThrow("automation");
});
import { tableDisplayRecord, tableDocumentToCsv, tableFallbackMarkdown } from "./table";

test("formula columns render consistently without persisting derived values", () => {
  const fields = ["amount", "double", "total"].map(id => ({ id, name: id, type: "number" }));
  const row = { id: "item", cells: { amount: 7, double: 11, total: null } };
  const table = { schemaVersion: 3, fields, records: [row], views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
    computed: { total: { op: "add", left: { field: "double" }, right: 1 }, double: { op: "multiply", left: { field: "amount" }, right: 2 } } };
  expect(tableDisplayRecord(table, row).cells).toEqual({ amount: 7, double: 14, total: 15 });
  expect(tableDocumentToCsv(table)).toContain("7,14,15");
  expect(tableFallbackMarkdown(table)).toContain("| 7 | 14 | 15 |");
  expect(parseTableDocument(serializeTableDocument(table)).records[0].cells).toEqual({ amount: 7, double: 11, total: null });
});

test("calendar days and zoned instants use separate, device-independent arithmetic", () => {
  const minutes = (left, right) => evaluateFormula({ op: "minutesBetween", left, right }, { id: "a", cells: {} }, {});
  expect(minutes("2026-03-09", "2026-03-08")).toBe(1440);
  expect(minutes("2026-03-09T00:00:00-04:00", "2026-03-08T00:00:00-05:00")).toBe(1380);
  expect(minutes("2026-12-12T09:00:00+08:00", "2026-12-12T01:00:00.000Z")).toBe(0);
  for (const value of ["2026-12-12", "2026-12-12T09:00", "2026-02-30T12:00:00Z", "2026-12-12T24:00:00Z"]) {
    expect(() => minutes(value, "2026-12-12T01:00Z")).toThrow("time zones");
  }
});
import { addTableRecord, checkFormulaDependencies, clearTableFieldCells, hasTableFieldValues, parseTableDocument, removeTableField, saveTableViews, serializeTableDocument, updateTableCell, updateTableCells, updateTableField } from "./table";

test("empty tables reject cycles in inactive branches and protect every referenced field", () => {
  const fields = ["a", "b", "c", "d", "e", "free"].map(id => ({ id, name: id, type: "text" }));
  const views = [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }];
  const computed = { a: { op: "if", condition: true, yes: "ok", no: { field: "b" } }, b: { field: "a" } };
  const base = { schemaVersion: 3, fields, views, records: [] };
  expect(() => checkFormulaDependencies(computed)).toThrow("a -> b -> a");
  expect(parseTableDocument(serializeTableDocument({ ...base, computed }))).toBeNull();
  const rules = [{ trigger: { field: "c" }, condition: { op: "empty", value: { field: "d" } }, actions: [{ field: "e", value: { field: "b", previous: true } }] }];
  const table = { ...base, computed: { a: computed.a }, rules };
  for (const id of ["a", "b", "c", "d", "e"]) {
    expect(() => removeTableField(table, id)).toThrow();
    expect(() => updateTableField(table, id, { type: "number" })).toThrow();
  }
  const changed = removeTableField(updateTableField(table, "b", { name: "Renamed" }), "free");
  expect(parseTableDocument(serializeTableDocument(changed)).computed).toEqual(table.computed);
});

test("a multi-field edit evaluates once against all submitted values after coercion", () => {
  const fields = ["price", "quantity", "total"].map(id => ({ id, name: id, type: "number" }));
  const views = [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }];
  const rules = [{ trigger: { field: "price" }, condition: true, actions: [
    { field: "total", value: { op: "multiply", left: { field: "price" }, right: { field: "quantity" } } },
  ] }];
  const base = addTableRecord({ schemaVersion: 3, fields, views, rules, records: [] }, "item", { price: "3", quantity: "1" });
  const changed = updateTableCells(base, "item", { price: "4", quantity: "5" });
  expect(changed.records[0].cells).toEqual({ price: 4, quantity: 5, total: 20 });
  expect(base.records[0].cells).toEqual({ price: 3, quantity: 1, total: null });
});

test("table edits persist rules and their outputs without replaying changes on reopen", () => {
  const fields = ["status", "stamp", "count"].map(id => ({ id, name: id, type: id === "count" ? "number" : id === "stamp" ? "datetime" : "text" }));
  const views = [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }];
  const rules = [
    { trigger: "create", condition: { op: "eq", left: { field: "status" }, right: "open" }, actions: [{ field: "count", value: 0 }] },
    { trigger: { field: "status" }, condition: true, actions: [
      { field: "stamp", value: { triggerTime: true } },
      { field: "count", value: { op: "add", left: { field: "count" }, right: 1 } },
    ] },
  ];
  const base = addTableRecord({ schemaVersion: 3, fields, views, rules, records: [] }, "task", { status: "open" });
  expect(base.records[0].cells.count).toBe(0);
  const next = updateTableCell(base, "task", "status", "done");
  expect(next.records[0].cells.count).toBe(1);
  expect(new Date(next.records[0].cells.stamp).toISOString()).toBe(next.records[0].cells.stamp);
  const restored = parseTableDocument(serializeTableDocument(saveTableViews(next, views)));
  expect(restored.rules).toEqual(rules);
  expect(updateTableCell(restored, "task", "status", "done").records).toEqual(next.records);
  expect(parseTableDocument(serializeTableDocument({ ...next, computed: { count: { field: "missing" } } }))).toBeNull();
});

test("offline rework retains the first start and counts only active minutes", () => {
  const fields = ["status", "first", "last", "end", "work", "rework"].map(id => ({
    id, name: id, type: ["work", "rework"].includes(id) ? "number" : "text",
  }));
  const time = { triggerTime: true };
  const rules = [
    { condition: { op: "eq", left: { field: "status" }, right: "active" }, actions: [
      { field: "first", value: { op: "if", condition: { op: "empty", value: { field: "first" } }, yes: time, no: { field: "first" } } },
      { field: "last", value: time },
      { field: "rework", value: { op: "if", condition: { op: "eq", left: { field: "status", previous: true }, right: "test" },
        yes: { op: "add", left: { field: "rework" }, right: 1 }, no: { field: "rework" } } },
    ] },
    { condition: { op: "eq", left: { field: "status", previous: true }, right: "active" }, actions: [
      { variable: "elapsed", value: { op: "minutesBetween", left: time, right: { field: "last" } } },
      { field: "work", value: { op: "add", left: { field: "work" }, right: { variable: "elapsed" } } },
    ] },
    { condition: { op: "eq", left: { field: "status" }, right: "done" }, actions: [{ field: "end", value: time }] },
  ].map(rule => ({ ...rule, trigger: { field: "status" } }));
  let row = { id: "task", cells: { status: "new", first: null, last: null, end: null, work: 0, rework: 0 } };
  for (const [status, clock] of [["active", "09:00"], ["test", "10:00"], ["active", "10:30"], ["done", "11:00"]]) {
    row = applyTableRules(fields, rules, {}, row, { ...row, cells: { ...row.cells, status } }, `2026-12-12T${clock}:00+08:00`);
  }
  expect(row.cells).toMatchObject({ work: 90, rework: 1, first: "2026-12-12T09:00:00+08:00", last: "2026-12-12T10:30:00+08:00" });
  expect(evaluateFormula({ field: "duration" }, row, { duration: { op: "minutesBetween", left: { field: "end" }, right: { field: "first" } } })).toBe(120);
});

test("a failed action never partially modifies the edited row and cycles identify the dependency", () => {
  const row = { id: "a", cells: { amount: 0 } };
  expect(() => applyTableRules([{ id: "amount", name: "Amount", type: "number" }], [{ trigger: "create", condition: true,
    actions: [{ field: "amount", value: 42 }, { field: "amount", value: "wrong" }] }], {}, null, row, "2026-12-12T00:00:00Z")).toThrow("Amount");
  expect(row.cells.amount).toBe(0);
  expect(() => evaluateFormula({ field: "a" }, row, { a: { field: "b" }, b: { field: "a" } })).toThrow("a -> b -> a");
});

// Later conditions previously saw the original edit while actions saw prior rule results.
test("ordered rules share the current result and clearing survives serialization", () => {
  const fields = [{ id: "state", name: "State", type: "select", options: ["active", "done"] },
    { id: "count", name: "Count", type: "number" }, { id: "stamp", name: "Stamp", type: "datetime" }];
  const previous = { id: "row", cells: { state: "active", count: 0, stamp: "2026-12-15T01:00Z" } };
  const rules = [
    { trigger: { field: "state" }, condition: true, actions: [{ field: "count", value: 2 }] },
    { trigger: { field: "state" }, condition: { op: "eq", left: { field: "count" }, right: 2 },
      actions: [{ field: "state", value: "" }, { field: "stamp", value: null }] },
  ];
  for (const nullable of [false, true]) {
    const table = { schemaVersion: 3, fields, records: [previous], rules,
      ...(nullable ? { cellEncoding: "nullable-v1" } : {}),
      views: [{ id: "grid", name: "Grid", filters: [], sorts: [], match: "all" }] };
    const updated = updateTableCell(table, "row", "state", "done");
    expect(updated.records[0].cells).toEqual({ state: "", count: 2, stamp: nullable ? null : "" });
    expect(parseTableDocument(serializeTableDocument(updated))).toEqual(updated);
    expect(previous.cells.state).toBe("active");
  }
});


import { parseTableFormula, formatTableFormula, TABLE_FORMULA_FUNCTIONS } from "./table-formula-text";
test("formula text preserves nested logic and rejects executable JavaScript", () => {
  const formula = parseTableFormula('IF(EMPTY(PREVIOUS("start")), TRIGGER_TIME(), FIELD("start"))');
  expect(formula).toEqual({ op: "if", condition: { op: "empty", value: { field: "start", previous: true } }, yes: { triggerTime: true }, no: { field: "start" } });
  expect(parseTableFormula(formatTableFormula(formula))).toEqual(formula);
  expect(evaluateFormula(parseTableFormula('FIELD("amount") * 2 + -3'), { id: "row", cells: { amount: 7 } }, {})).toBe(11);
  for (const text of ['globalThis.fetch("/")', 'FIELD("x"); alert(1)', '(() => 1)()', 'FIELD(...["x"])', 'FIELD("x")["constructor"]', '1e999']) expect(() => parseTableFormula(text)).toThrow();
});

import { formulaReferencesHistoryField, formulaRequiresEngine, formulaUsesToday, isTableFunction } from "./table-formula";
test("published functions are pure and calls stay pinned across upgrades", () => {
  const fn = { name: "Double", version: 1, parameters: ["x"], body: { op: "multiply", left: { field: "x" }, right: 2 } };
  const next = { ...fn, version: 2, body: { ...fn.body, right: 3 } };
  const source = 'FN_Double_V1(FIELD("quantity"))';
  const formula = parseTableFormula(source, [next, fn]);
  expect(formatTableFormula(formula)).toBe(source);
  expect(evaluateFormula(formula, { cells: { quantity: 4 } }, {})).toBe(8);
  expect(evaluateFormula(parseTableFormula(source.replace("V1", "V2"), [fn, next]), { cells: { quantity: 4 } }, {})).toBe(12);
  expect(() => parseTableFormula("FN_Double_V1()", [fn])).toThrow();
  expect(isTableFunction({ ...fn, body: null })).toBe(true);
  for (const body of [{ field: "other" }, { triggerTime: true }, { ...fn.body, variable: "x" }, formula]) {
    expect(isTableFunction({ ...fn, body })).toBe(false);
  }
  let wide = { field: "x" };
  for (let depth = 0; depth < 9; depth++) wide = { op: "add", left: wide, right: wide };
  expect(isTableFunction({ ...fn, body: wide })).toBe(false);
  expect(formulaRequiresEngine(formula)).toBe(true);
  expect(formulaRequiresEngine({ op: "eq", left: { field: "x" }, right: '"history":' })).toBe(false);
  expect(formulaReferencesHistoryField({ op: "eq", left: { field: "x" }, right: '"history":' }, new Set(["x"]))).toBe(false);
  expect(formulaReferencesHistoryField({ history: "STATUS_PATH", fieldId: "x" }, new Set(["x"]))).toBe(true);
  expect(() => checkCalculationTypes([{ id: "total", type: "number" }, { id: "quantity", type: "text" }], { total: formula }, [])).toThrow();
});

test("every catalog signature parses and round-trips with the advertised arity", () => {
  const names = new Set();
  const variadic = new Set(["IN", "NOT_IN", "AND", "OR", "CONCAT"]);
  for (const fn of TABLE_FORMULA_FUNCTIONS) {
    expect(names.has(fn.name)).toBe(false);
    names.add(fn.name);
    expect(fn.argumentTypes).toHaveLength(fn.arguments.length);
    expect(fn.returns).toBeTruthy();
    const args = fn.arguments.map(name => JSON.stringify(name));
    if (fn.name === "IN" || fn.name === "NOT_IN") args[0] = 'FIELD("status")';
    const parsed = parseTableFormula(fn.name + "(" + args.join(", ") + ")");
    expect(parseTableFormula(formatTableFormula(parsed))).toEqual(parsed);
    if (["SUM", "MIN", "MAX", "AVG"].includes(fn.name)) {
      for (const argumentsText of ["1", "1,2,3,4"]) {
        const aggregate = parseTableFormula(fn.name + "(" + argumentsText + ")");
        expect(parseTableFormula(formatTableFormula(aggregate))).toEqual(aggregate);
      }
      expect(() => parseTableFormula(fn.name + "()")).toThrow();
    } else if (variadic.has(fn.name)) {
      const triple = parseTableFormula(fn.name + "(" + [...args, '"extra"'].join(", ") + ")");
      expect(parseTableFormula(formatTableFormula(triple))).toEqual(triple);
      expect(() => parseTableFormula(fn.name + '("onlyOne")')).toThrow();
    } else {
      expect(() => parseTableFormula(fn.name + "(" + [...args, "0"].join(", ") + ")")).toThrow();
    }
  }
});

test("hasTableFieldValues and clearTableFieldCells handle empty attachments, checkboxes and formula retyping", () => {
  const base = {
    schemaVersion: 3,
    fields: [
      { id: "qty", name: "Qty", type: "number" },
      { id: "files", name: "Files", type: "attachment" },
      { id: "done", name: "Done", type: "checkbox" },
      { id: "note", name: "Note", type: "select", options: ["A", "B"] },
    ],
    views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
    records: [{ id: "r1", cells: { qty: 3, files: [], done: false, note: "" } }],
  };
  expect(hasTableFieldValues(base, "files")).toBe(false);
  expect(hasTableFieldValues(base, "done")).toBe(false);
  expect(hasTableFieldValues(base, "note")).toBe(false);
  expect(hasTableFieldValues(base, "qty")).toBe(true);

  const populated = {
    ...base,
    records: [{
      id: "r1",
      cells: {
        qty: 3,
        files: [{ resourceId: "res_1", filename: "a.png", mimeType: "image/png", byteSize: 10 }],
        done: true,
        note: "A",
      },
    }],
  };
  expect(hasTableFieldValues(populated, "files")).toBe(true);
  expect(hasTableFieldValues(populated, "done")).toBe(true);
  expect(hasTableFieldValues(populated, "note")).toBe(true);

  const convertedAttachment = clearTableFieldCells(updateTableField(populated, "files", { type: "number" }), "files");
  expect(convertedAttachment.fields.find(f => f.id === "files").type).toBe("number");
  expect(convertedAttachment.records[0].cells.files).toBeNull();
  const convertedSelect = clearTableFieldCells(updateTableField(populated, "note", { type: "text" }), "note");
  expect(convertedSelect.fields.find(f => f.id === "note").options).toBeUndefined();
  expect(convertedSelect.records[0].cells.note).toBe("");
});

test("TODAY, DAYS_BETWEEN, comparisons, logical short-circuiting, ABS and CONCAT support deadline and overdue formulas", () => {
  const fields = [
    { id: "status", name: "状态", type: "select", options: ["未开始", "进行中", "完成"] },
    { id: "due", name: "截止日期", type: "date" },
    { id: "daysLeft", name: "剩余天数", type: "number" },
    { id: "overdue", name: "是否已逾期", type: "checkbox" },
    { id: "label", name: "摘要", type: "text" },
  ];
  const daysLeftFormula = parseTableFormula('IF(EMPTY(FIELD("due")), null, DAYS_BETWEEN(FIELD("due"), TODAY()))');
  const overdueFormula = parseTableFormula('AND(NOT(EMPTY(FIELD("due"))), FIELD("status") !== "完成", DAYS_BETWEEN(FIELD("due"), TODAY()) < 0)');
  const labelFormula = parseTableFormula('IF(EMPTY(FIELD("due")), "", IF(FIELD("daysLeft") < 0, CONCAT("已逾期 ", ABS(FIELD("daysLeft")), " 天"), CONCAT("剩余 ", FIELD("daysLeft"), " 天")))');
  const computed = { daysLeft: daysLeftFormula, overdue: overdueFormula, label: labelFormula };

  checkCalculationTypes(fields, computed, []);
  expect(formulaRequiresEngine(daysLeftFormula)).toBe(true);
  expect(formulaUsesToday(daysLeftFormula)).toBe(true);
  expect(formulaUsesToday(labelFormula)).toBe(false);

  const today = "2026-12-16";
  const evalRow = (cells) => ({
    daysLeft: evaluateFormula(daysLeftFormula, { id: "r", cells }, computed, undefined, undefined, { today }),
    overdue: evaluateFormula(overdueFormula, { id: "r", cells }, computed, undefined, undefined, { today }),
    label: evaluateFormula(labelFormula, { id: "r", cells }, computed, undefined, undefined, { today }),
  });

  expect(evalRow({ status: "未开始", due: "" })).toEqual({ daysLeft: null, overdue: false, label: "" });
  expect(evalRow({ status: "完成", due: "2026-12-12" })).toEqual({ daysLeft: -4, overdue: false, label: "已逾期 4 天" });
  expect(evalRow({ status: "进行中", due: "2026-12-12" })).toEqual({ daysLeft: -4, overdue: true, label: "已逾期 4 天" });
  expect(evalRow({ status: "未开始", due: "2026-12-16" })).toEqual({ daysLeft: 0, overdue: false, label: "剩余 0 天" });
  expect(evalRow({ status: "未开始", due: "2026-12-20" })).toEqual({ daysLeft: 4, overdue: false, label: "剩余 4 天" });

  // Logical infix syntax & OR short-circuiting
  const infixOverdue = parseTableFormula('!EMPTY(FIELD("due")) && FIELD("status") !== "完成" && FIELD("due") < TODAY()');
  expect(evaluateFormula(infixOverdue, { id: "r", cells: { status: "未开始", due: "" } }, {}, undefined, undefined, { today })).toBe(false);
  expect(evaluateFormula(infixOverdue, { id: "r", cells: { status: "未开始", due: "2026-12-15" } }, {}, undefined, undefined, { today })).toBe(true);
  const orShortCircuit = parseTableFormula('EMPTY(FIELD("due")) || DAYS_BETWEEN(FIELD("due"), TODAY()) >= 0');
  expect(evaluateFormula(orShortCircuit, { id: "r", cells: { due: "" } }, {}, undefined, undefined, { today })).toBe(true);

  // Serialization requires schemaVersion 4 for engine-only ops
  const v4Table = {
    schemaVersion: 4,
    fields,
    views: [{ id: "grid", name: "Grid", filters: [], sorts: [], match: "all" }],
    records: [{ id: "r1", cells: { status: "进行中", due: "2026-12-12", daysLeft: null, overdue: false, label: "" } }],
    computed,
  };
  expect(parseTableDocument(serializeTableDocument(v4Table))).toEqual(v4Table);
  expect(parseTableDocument(serializeTableDocument({ ...v4Table, schemaVersion: 3 }))).toBeNull();
});

test("formula parsers enforce one bounded expression and unambiguous node shapes", async () => {
  const { validFormulaShape } = await import("./table-formula");
  expect(parseTableFormula(" ((2)) /* note */ ")).toBe(2);
  expect(() => parseTableFormula("1) + (2")).toThrow();
  expect(() => parseTableFormula("1; 2")).toThrow();
  expect(validFormulaShape({ op: "add", left: 1, right: 2, value: 3 })).toBe(false);
  expect(validFormulaShape({ triggerTime: true, field: "cost" })).toBe(false);
  expect(() => parseTableFormula("ABS(".repeat(65) + "1" + ")".repeat(65))).toThrow();
});

test("computed fields reuse one value per evaluation and PREVIOUS uses the event day", () => {
  let reads = 0;
  const computed = { get subtotal() { reads++; return 3; }, day: { today: true } };
  const row = { id: "r", cells: {} };
  expect(evaluateFormula({ op: "add", left: { field: "subtotal" }, right: { field: "subtotal" } }, row, computed)).toBe(6);
  expect(reads).toBe(1);
  expect(evaluateFormula({ field: "day", previous: true }, row, computed,
    { previous: row, variables: new Map(), time: "2020-05-10T12:00Z" }, undefined, { today: "2020-05-10" })).toBe("2020-05-10");
});

test("extended numeric, text and UTC functions validate, evaluate and survive formatting", () => {
  for (const [source, expected] of [
    ["SUM(1, 2, 4, 8)", 15], ["AVG(1, 2, 9)", 4], ["AVG(2, 6)", 4],
    ["MIN(1, 0, -7)", -7], ["MAX(10, 20, 8)", 20], ["ROUND(9.5)", 10],
    ["ROUND(10 / 3, 2)", 3.33], ["-5 % 3", -2], ["MOD(11, 4)", 3],
    ["FLOOR(-2.3)", -3], ["CEIL(-2.3)", -2],
    ['UPPER(TRIM(" ab "))', "AB"], ['LOWER("XY")', "xy"], ['LEN("中文")', 2],
    ['CONTAINS("Canvas", "VAS")', true], ['LEFT("ABC", 2)', "AB"], ['RIGHT("ABC", 0)', ""],
    ['YEAR("2026-01-01T00:20:00+08:00")', 2025], ['MONTH("2024-02-29")', 2], ['DAY("2024-02-29")', 29],
  ]) {
    const formula = parseTableFormula(source);
    expect(formulaRequiresEngine(formula)).toBe(true);
    expect(parseTableFormula(formatTableFormula(formula))).toEqual(formula);
    const type = typeof expected === "number" ? "number" : typeof expected === "boolean" ? "checkbox" : "text";
    checkCalculationTypes([{ id: "out", name: "Out", type }], { out: formula }, []);
    expect(evaluateFormula(formula, { id: "r", cells: {} }, {})).toBe(expected);
  }
  for (const source of ['SUM("1", 2)', "LEFT(2, 1)", "YEAR(1)", "COUNT(123)", 'JOIN("tags")']) {
    expect(() => checkCalculationTypes([{ id: "out", type: "number" }], { out: parseTableFormula(source) }, [])).toThrow();
  }
  expect(() => evaluateFormula(parseTableFormula("1 % 0"), { id: "r", cells: {} }, {})).toThrow();
});

test("selection functions use exact options in formulas and automation and require server support", async () => {
  const { introducedTableCapabilities } = await import("./table-capabilities");
  const base = { schemaVersion: 4, fieldModelVersion: 1, fields: [
    { id: "tags", name: "Tags", type: "multiSelect", options: ["A", "AB"] },
    { id: "n", name: "Count", type: "number" }, { id: "caption", name: "Caption", type: "text" },
    { id: "flag", name: "Flag", type: "checkbox" }, { id: "title", name: "Title", type: "text" }],
    records: [{ id: "r", cells: { tags: ["AB"], n: null, caption: null, flag: false, title: "" } }],
    views: [{ id: "grid", name: "Grid", sorts: [], filters: [], match: "all" }] };
  const computed = { n: parseTableFormula('COUNT(FIELD("tags"))'), caption: parseTableFormula('JOIN(FIELD("tags"))') };
  const rules = [{ trigger: { field: "title" }, condition: parseTableFormula('INCLUDES(FIELD("tags"), "A")'),
    actions: [{ field: "flag", value: true }] }];
  checkCalculationTypes(base.fields, computed, rules);
  expect(introducedTableCapabilities(base, { ...base, rules })).toEqual(["extendedFormulas"]);
  expect(introducedTableCapabilities(base, { ...base, computed })).toEqual(["extendedFormulas"]);
  const restored = parseTableDocument(serializeTableDocument({ ...base, computed, rules }));
  const first = updateTableCell(restored, "r", "title", "First");
  expect(first.records[0].cells.flag).toBe(false);
  const second = updateTableCell(updateTableCell(first, "r", "tags", ["AB", "A"]), "r", "title", "Second");
  expect(tableDisplayRecord(second, second.records[0]).cells).toMatchObject({ n: 2, caption: "AB, A", flag: true });
  expect(() => removeTableField(second, "tags")).toThrow();
});
