import { afterEach, describe, expect, test } from "bun:test";
import { tableDisplayRecord } from "@edgeever/shared";
import {
  buildTableChartData,
  computeChartYAxis,
  eligibleChartGroupFields,
  eligibleChartValueFields,
  formatChartAxisValue,
  formatChartNumber,
  pickDefaultChartGroupField,
} from "./table-chart";

const LABELS = {
  empty: "Empty",
  other: "Other",
  checked: "Checked",
  unchecked: "Unchecked",
};

const systemZone = process.env.TZ;

afterEach(() => {
  process.env.TZ = systemZone ?? "UTC";
});

describe("table chart field helpers and formatting", () => {
  test("selects eligible group fields, value fields, and default group priority", () => {
    const fields = [
      { id: "f_att", name: "Files", type: "attachment" },
      { id: "f_url", name: "Link", type: "url" },
      { id: "f_num", name: "Amount", type: "number" },
      { id: "f_formula_num", name: "Total (Formula)", type: "number" },
      { id: "f_text", name: "Title", type: "text" },
      { id: "f_chk", name: "Done", type: "checkbox" },
      { id: "f_dt", name: "Updated", type: "datetime" },
      { id: "f_date", name: "Due", type: "date" },
      { id: "f_sel", name: "Status", type: "select", options: ["Todo", "Done"] },
    ];

    expect(eligibleChartGroupFields(fields).map((field) => field.id)).toEqual([
      "f_url",
      "f_num",
      "f_formula_num",
      "f_text",
      "f_chk",
      "f_dt",
      "f_date",
      "f_sel",
    ]);
    expect(eligibleChartValueFields(fields).map((field) => field.id)).toEqual([
      "f_num",
      "f_formula_num",
    ]);

    expect(pickDefaultChartGroupField(fields)?.id).toBe("f_sel");
    expect(pickDefaultChartGroupField(fields.filter((f) => f.type !== "select"))?.id).toBe("f_date");
    expect(
      pickDefaultChartGroupField(fields.filter((f) => f.type !== "select" && f.type !== "date"))?.id,
    ).toBe("f_dt");
    expect(
      pickDefaultChartGroupField(
        fields.filter((f) => !["select", "date", "datetime"].includes(f.type)),
      )?.id,
    ).toBe("f_chk");
    expect(
      pickDefaultChartGroupField(
        fields.filter((f) => !["select", "date", "datetime", "checkbox"].includes(f.type)),
      )?.id,
    ).toBe("f_text");
    expect(
      pickDefaultChartGroupField(
        fields.filter((f) => ["attachment", "url", "number"].includes(f.type)),
      )?.id,
    ).toBe("f_num");
    expect(
      pickDefaultChartGroupField(fields.filter((f) => ["attachment", "url"].includes(f.type)))?.id,
    ).toBe("f_url");
    expect(pickDefaultChartGroupField([{ id: "f_att", name: "Files", type: "attachment" }])).toBeNull();
  });

  test("formats numbers cleanly without trailing zeros or -0", () => {
    expect(formatChartNumber(0)).toBe("0");
    expect(formatChartNumber(-0)).toBe("0");
    expect(formatChartNumber(-0.001)).toBe("0");
    expect(formatChartNumber(42)).toBe("42");
    expect(formatChartNumber(42.0)).toBe("42");
    expect(formatChartNumber(42.5)).toBe("42.5");
    expect(formatChartNumber(42.345)).toBe("42.35");
    expect(formatChartNumber(-1234.564)).toBe("-1,234.56");
    expect(formatChartNumber(Number.NaN)).toBe("0");
    expect(formatChartNumber(Number.POSITIVE_INFINITY)).toBe("0");

    expect(formatChartAxisValue(500)).toBe("500");
    expect(formatChartAxisValue(12500)).toBe("12.5K");
    expect(formatChartAxisValue(-2_500_000)).toBe("-2.5M");
    expect(formatChartAxisValue(1_200_000_000)).toBe("1.2B");
  });

  test("computes nice Y-axis ticks across positive, negative, and zero ranges", () => {
    const pos = computeChartYAxis(0, 12, 4, true);
    expect(pos.min).toBe(0);
    expect(pos.max).toBeGreaterThanOrEqual(12);
    expect(pos.ticks.every((tick) => Number.isInteger(tick))).toBe(true);

    const mixed = computeChartYAxis(-15, 32, 4, false);
    expect(mixed.min).toBeLessThanOrEqual(-15);
    expect(mixed.max).toBeGreaterThanOrEqual(32);
    expect(mixed.ticks).toContain(0);

    const neg = computeChartYAxis(-25, -5, 4, false);
    expect(neg.min).toBeLessThanOrEqual(-25);
    expect(neg.max).toBe(0);
    expect(neg.ticks[neg.ticks.length - 1]).toBe(0);

    const zero = computeChartYAxis(0, 0, 4, true);
    expect(zero).toEqual({ min: 0, max: 1, ticks: [0, 1] });
  });
});

describe("buildTableChartData", () => {
  test("aggregates count, sum, and avg including negative numbers, nulls, and formula cells", () => {
    const fields = [
      { id: "cat", name: "Category", type: "text" },
      { id: "qty", name: "Qty", type: "number" },
      { id: "price", name: "Price", type: "number" },
      { id: "revenue", name: "Revenue", type: "number" },
    ];
    const tableDocument = {
      schemaVersion: 3,
      fields,
      computed: {
        revenue: { op: "multiply", left: { field: "qty" }, right: { field: "price" } },
      },
      views: [{ id: "default", name: "", match: "all", filters: [], sorts: [] }],
      records: [
        { id: "r1", cells: { cat: "Cloud", qty: 2, price: 50, revenue: null } },
        { id: "r2", cells: { cat: "Cloud", qty: 3, price: -10, revenue: null } },
        { id: "r3", cells: { cat: "Cloud", qty: null, price: 20, revenue: null } },
        { id: "r4", cells: { cat: "Mobile", qty: 4, price: 25, revenue: null } },
        { id: "r5", cells: { cat: "OnlyNull", qty: null, price: null, revenue: null } },
        { id: "r6", cells: { cat: "  ", qty: 1, price: -20, revenue: null } },
      ],
    };
    const evaluatedRecords = tableDocument.records.map((record) =>
      tableDisplayRecord(tableDocument, record),
    );
    // Inject a formula-error string to verify non-numeric strings are ignored cleanly.
    evaluatedRecords.push({
      id: "r7",
      cells: { cat: "Mobile", qty: 1, price: 1, revenue: "Error: div by zero" },
    });

    const countData = buildTableChartData({
      layout: { type: "chart", chartType: "bar", groupFieldId: "cat", aggregation: "count" },
      fields,
      records: evaluatedRecords,
      labels: LABELS,
    });
    expect(countData.totalRecords).toBe(7);
    expect(countData.plottedRecords).toBe(7);
    expect(countData.totalValue).toBe(7);
    expect(countData.buckets.map((b) => [b.label, b.value, b.count])).toEqual([
      ["Cloud", 3, 3],
      ["Mobile", 2, 2],
      ["OnlyNull", 1, 1],
      ["Empty", 1, 1],
    ]);
    expect(countData.buckets[3].isEmpty).toBe(true);
    expect(countData.buckets[3].color).toBe("gray");
    expect(countData.buckets[0].color).toBe("green");
    expect(countData.buckets[1].color).toBe("blue");

    const sumData = buildTableChartData({
      layout: {
        type: "chart",
        chartType: "bar",
        groupFieldId: "cat",
        aggregation: "sum",
        valueFieldId: "revenue",
      },
      fields,
      records: evaluatedRecords,
      labels: LABELS,
    });
    expect(sumData.totalRecords).toBe(7);
    expect(sumData.plottedRecords).toBe(4);
    expect(sumData.totalValue).toBe(150);
    expect(sumData.maxValue).toBe(100);
    expect(sumData.minValue).toBe(-20);
    expect(sumData.buckets.map((b) => [b.label, b.value, b.count])).toEqual([
      ["Mobile", 100, 1],
      ["Cloud", 70, 2],
      ["Empty", -20, 1],
    ]);
    // Positive total = 170; negative bucket share must be 0.
    expect(sumData.buckets[0].share).toBeCloseTo(100 / 170, 6);
    expect(sumData.buckets[1].share).toBeCloseTo(70 / 170, 6);
    expect(sumData.buckets[2].share).toBe(0);

    const avgData = buildTableChartData({
      layout: {
        type: "chart",
        chartType: "bar",
        groupFieldId: "cat",
        aggregation: "avg",
        valueFieldId: "revenue",
      },
      fields,
      records: evaluatedRecords,
      labels: LABELS,
    });
    expect(avgData.plottedRecords).toBe(4);
    expect(avgData.totalValue).toBeCloseTo(150 / 4, 6);
    expect(avgData.buckets.map((b) => [b.label, b.value, b.count])).toEqual([
      ["Mobile", 100, 1],
      ["Cloud", 35, 2],
      ["Empty", -20, 1],
    ]);
  });

  test("preserves select option ordering, explicit optionColors, legacy values, and empty last", () => {
    const fields = [
      {
        id: "status",
        name: "Status",
        type: "select",
        options: ["Todo", "In Progress", "Done"],
        optionColors: { Todo: "amber", Done: "green" },
      },
    ];
    const records = [
      { id: "r1", cells: { status: "" } },
      { id: "r2", cells: { status: "Done" } },
      { id: "r3", cells: { status: "LegacyArchived" } },
      { id: "r4", cells: { status: "Todo" } },
      { id: "r5", cells: { status: "In Progress" } },
      { id: "r6", cells: { status: "Done" } },
    ];

    const data = buildTableChartData({
      layout: { type: "chart", chartType: "bar", groupFieldId: "status", aggregation: "count" },
      fields,
      records,
      labels: LABELS,
    });

    expect(data.buckets.map((b) => [b.label, b.value])).toEqual([
      ["Todo", 1],
      ["In Progress", 1],
      ["Done", 2],
      ["LegacyArchived", 1],
      ["Empty", 1],
    ]);
    expect(data.buckets[0].color).toBe("amber");
    expect(data.buckets[2].color).toBe("green");
    expect(data.buckets[4].color).toBe("gray");
    expect(data.buckets[4].isEmpty).toBe(true);
  });

  test("buckets date and datetime across day, ISO week, and month chronologically", () => {
    process.env.TZ = "Asia/Shanghai";
    const fields = [
      { id: "dayField", name: "Date", type: "date" },
      { id: "tsField", name: "Timestamp", type: "datetime" },
    ];
    const records = [
      { id: "r1", cells: { dayField: "2026-01-03", tsField: "2026-01-03T23:55:00Z" } },
      { id: "r2", cells: { dayField: "2025-12-29", tsField: "2025-12-29T00:10:00+08:00" } },
      { id: "r3", cells: { dayField: "2025-12-28", tsField: "2025-12-28T12:00:00Z" } },
      { id: "r4", cells: { dayField: "2026-02-14", tsField: "2026-02-14T08:30:00Z" } },
      { id: "r5", cells: { dayField: "not-a-date", tsField: "" } },
    ];

    const byDay = buildTableChartData({
      layout: {
        type: "chart",
        chartType: "line",
        groupFieldId: "dayField",
        aggregation: "count",
        dateGranularity: "day",
      },
      fields,
      records,
      labels: LABELS,
    });
    expect(byDay.buckets.map((b) => [b.label, b.value])).toEqual([
      ["2025-12-28", 1],
      ["2025-12-29", 1],
      ["2026-01-03", 1],
      ["2026-02-14", 1],
      ["Empty", 1],
    ]);
    expect(byDay.buckets[4].isEmpty).toBe(true);

    // 2025-12-28 is Sunday of 2025-W52; 2025-12-29 (Mon) and 2026-01-03 (Sat) are both 2026-W01.
    const byWeek = buildTableChartData({
      layout: {
        type: "chart",
        chartType: "bar",
        groupFieldId: "tsField",
        aggregation: "count",
        dateGranularity: "week",
      },
      fields,
      records,
      labels: LABELS,
    });
    expect(byWeek.buckets.map((b) => [b.label, b.value])).toEqual([
      ["2025-W52", 1],
      ["2026-W01", 2],
      ["2026-W07", 1],
      ["Empty", 1],
    ]);

    const byMonth = buildTableChartData({
      layout: {
        type: "chart",
        chartType: "line",
        groupFieldId: "tsField",
        aggregation: "count",
        dateGranularity: "month",
      },
      fields,
      records,
      labels: LABELS,
    });
    expect(byMonth.buckets.map((b) => [b.label, b.value])).toEqual([
      ["2025-12", 2],
      ["2026-01", 1],
      ["2026-02", 1],
      ["Empty", 1],
    ]);
  });

  test.each([
    ["Asia/Shanghai", "2027-01-01", "2026-W53", "2027-01"],
    ["UTC", "2026-12-31", "2026-W53", "2026-12"],
    ["America/New_York", "2026-12-31", "2026-W53", "2026-12"],
  ])("counts a timestamp on the local day that the table shows, in %s", (zone, day, week, month) => {
    process.env.TZ = zone;
    const labels = ["day", "week", "month"].map((dateGranularity) => buildTableChartData({
      layout: { type: "chart", chartType: "bar", groupFieldId: "ts", aggregation: "count", dateGranularity },
      fields: [{ id: "ts", name: "Started", type: "datetime" }],
      records: [{ id: "r1", cells: { ts: "2026-12-31T23:30:00.000Z" } }],
      labels: LABELS,
    }).buckets[0].label);
    expect(labels).toEqual([day, week, month]);
  });

  test("does not move a date without a time or without a time zone", () => {
    process.env.TZ = "America/New_York";
    const data = buildTableChartData({
      layout: { type: "chart", chartType: "bar", groupFieldId: "ts", aggregation: "count", dateGranularity: "day" },
      fields: [{ id: "ts", name: "Started", type: "datetime" }],
      records: [
        { id: "r1", cells: { ts: "2026-12-17" } },
        { id: "r2", cells: { ts: "2026-12-18 00:30" } },
      ],
      labels: LABELS,
    });
    expect(data.buckets.map((bucket) => bucket.label)).toEqual(["2026-12-17", "2026-12-18"]);
  });

  test("keeps the 24 most recent chronological date buckets on bar and line charts", () => {
    const fields = [{ id: "d", name: "Date", type: "date" }];
    const records = Array.from({ length: 30 }, (_, index) => {
      const day = String(index + 1).padStart(2, "0");
      return { id: `r${index}`, cells: { d: `2026-03-${day}` } };
    });

    const data = buildTableChartData({
      layout: {
        type: "chart",
        chartType: "line",
        groupFieldId: "d",
        aggregation: "count",
        dateGranularity: "day",
      },
      fields,
      records,
      labels: LABELS,
    });
    expect(data.buckets).toHaveLength(24);
    expect(data.buckets[0].label).toBe("2026-03-07");
    expect(data.buckets[23].label).toBe("2026-03-30");
    expect(data.totalRecords).toBe(30);
    expect(data.plottedRecords).toBe(24);
  });

  test("groups checkbox fields into checked (green) and unchecked (gray)", () => {
    const fields = [{ id: "done", name: "Done", type: "checkbox" }];
    const records = [
      { id: "r1", cells: { done: false } },
      { id: "r2", cells: { done: true } },
      { id: "r3", cells: { done: true } },
      { id: "r4", cells: { done: null } },
    ];

    const data = buildTableChartData({
      layout: { type: "chart", chartType: "donut", groupFieldId: "done", aggregation: "count" },
      fields,
      records,
      labels: LABELS,
    });
    expect(data.buckets).toEqual([
      { key: "v:true", label: "Checked", value: 2, count: 2, share: 0.5, color: "green" },
      { key: "v:false", label: "Unchecked", value: 2, count: 2, share: 0.5, color: "gray" },
    ]);
  });

  test("sorts numeric group fields ascending for line charts", () => {
    const fields = [{ id: "tier", name: "Tier", type: "number" }];
    const records = [
      { id: "r1", cells: { tier: 100 } },
      { id: "r2", cells: { tier: 2 } },
      { id: "r3", cells: { tier: 10 } },
      { id: "r4", cells: { tier: 10 } },
    ];

    const lineData = buildTableChartData({
      layout: { type: "chart", chartType: "line", groupFieldId: "tier", aggregation: "count" },
      fields,
      records,
      labels: LABELS,
    });
    expect(lineData.buckets.map((b) => [b.label, b.value])).toEqual([
      ["2", 1],
      ["10", 2],
      ["100", 1],
    ]);
  });

  test("folds excess buckets into Other with exact count, sum, and weighted avg", () => {
    const fields = [
      { id: "item", name: "Item", type: "text" },
      { id: "score", name: "Score", type: "number" },
    ];
    // 12 categories:
    // Top 9 have 1 record each with scores 100, 90, ..., 20 (sum 540).
    // Tail 3 categories have different sample sizes to verify weighted average:
    // - Tail10: 1 record * 15 = 15 (avg 15)
    // - Tail11: 4 records * 4 = 16 (avg 4)
    // - Tail12: 5 records * 1 = 5 (avg 1)
    // Combined Other: count = 10, sum = 36, weighted avg = 3.6 (NOT naive (15+4+1)/3 = 6.67!).
    const records = [];
    for (let i = 0; i < 9; i += 1) {
      records.push({ id: `top_${i}`, cells: { item: `Top${i + 1}`, score: 100 - i * 10 } });
    }
    records.push({ id: "t10_0", cells: { item: "Tail10", score: 15 } });
    for (let i = 0; i < 4; i += 1) {
      records.push({ id: `t11_${i}`, cells: { item: "Tail11", score: 4 } });
    }
    for (let i = 0; i < 5; i += 1) {
      records.push({ id: `t12_${i}`, cells: { item: "Tail12", score: 1 } });
    }

    const donutAvg = buildTableChartData({
      layout: {
        type: "chart",
        chartType: "donut",
        groupFieldId: "item",
        aggregation: "avg",
        valueFieldId: "score",
      },
      fields,
      records,
      labels: LABELS,
    });

    expect(donutAvg.buckets).toHaveLength(10);
    const otherAvg = donutAvg.buckets[9];
    expect(otherAvg.isOther).toBe(true);
    expect(otherAvg.label).toBe("Other");
    expect(otherAvg.color).toBe("gray");
    expect(otherAvg.count).toBe(10);
    expect(otherAvg.value).toBeCloseTo(3.6, 6);

    const donutSum = buildTableChartData({
      layout: {
        type: "chart",
        chartType: "donut",
        groupFieldId: "item",
        aggregation: "sum",
        valueFieldId: "score",
      },
      fields,
      records,
      labels: LABELS,
    });
    expect(donutSum.buckets).toHaveLength(10);
    const otherSum = donutSum.buckets[9];
    expect(otherSum.isOther).toBe(true);
    expect(otherSum.count).toBe(10);
    expect(otherSum.value).toBe(36);
    expect(donutSum.totalValue).toBe(576);

    const donutCount = buildTableChartData({
      layout: {
        type: "chart",
        chartType: "donut",
        groupFieldId: "item",
        aggregation: "count",
      },
      fields,
      records,
      labels: LABELS,
    });
    expect(donutCount.buckets).toHaveLength(10);
    expect(donutCount.buckets[0].label).toBe("Tail12");
    expect(donutCount.buckets[0].value).toBe(5);
    expect(donutCount.buckets[1].label).toBe("Tail11");
    expect(donutCount.buckets[1].value).toBe(4);
    expect(donutCount.buckets[9].isOther).toBe(true);
    expect(donutCount.buckets[9].count).toBe(3);
    expect(donutCount.buckets[9].value).toBe(3);
    expect(donutCount.buckets.reduce((acc, b) => acc + b.count, 0)).toBe(records.length);
  });

  test("handles 2,000 rows with bar chart Top-24 bucketing smoothly", () => {
    const fields = [
      { id: "tag", name: "Tag", type: "text" },
      { id: "val", name: "Value", type: "number" },
    ];
    const records = Array.from({ length: 2000 }, (_, index) => ({
      id: `r_${index}`,
      cells: { tag: `Group-${index % 50}`, val: (index % 50) + 1 },
    }));

    const data = buildTableChartData({
      layout: {
        type: "chart",
        chartType: "bar",
        groupFieldId: "tag",
        aggregation: "sum",
        valueFieldId: "val",
      },
      fields,
      records,
      labels: LABELS,
    });

    expect(data.buckets).toHaveLength(24);
    expect(data.buckets[23].isOther).toBe(true);
    expect(data.totalRecords).toBe(2000);
    expect(data.plottedRecords).toBe(2000);
    // Each of the 50 groups appears 40 times; sum of 1..50 is 1275 => total = 51000.
    expect(data.totalValue).toBe(51000);
  });

  test("returns empty dataset for empty records, all-null numbers, or invalid field references", () => {
    const fields = [
      { id: "cat", name: "Category", type: "text" },
      { id: "val", name: "Value", type: "number" },
    ];

    const emptyRecords = buildTableChartData({
      layout: { type: "chart", chartType: "bar", groupFieldId: "cat", aggregation: "count" },
      fields,
      records: [],
      labels: LABELS,
    });
    expect(emptyRecords.buckets).toEqual([]);
    expect(emptyRecords.totalRecords).toBe(0);
    expect(emptyRecords.plottedRecords).toBe(0);
    expect(emptyRecords.totalValue).toBe(0);

    const allNullNumbers = buildTableChartData({
      layout: {
        type: "chart",
        chartType: "bar",
        groupFieldId: "cat",
        aggregation: "sum",
        valueFieldId: "val",
      },
      fields,
      records: [
        { id: "r1", cells: { cat: "A", val: null } },
        { id: "r2", cells: { cat: "B", val: undefined } },
        { id: "r3", cells: { cat: "C", val: Number.NaN } },
      ],
      labels: LABELS,
    });
    expect(allNullNumbers.buckets).toEqual([]);
    expect(allNullNumbers.totalRecords).toBe(3);
    expect(allNullNumbers.plottedRecords).toBe(0);
    expect(allNullNumbers.totalValue).toBe(0);

    const missingGroup = buildTableChartData({
      layout: { type: "chart", chartType: "bar", groupFieldId: "missing", aggregation: "count" },
      fields,
      records: [{ id: "r1", cells: { cat: "A", val: 10 } }],
      labels: LABELS,
    });
    expect(missingGroup.buckets).toEqual([]);
    expect(missingGroup.groupField).toBeNull();
  });
});
