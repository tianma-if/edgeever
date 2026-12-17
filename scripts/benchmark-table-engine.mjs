import { Database } from "bun:sqlite";
import { mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { tableDisplayRecord, serializeTableDocument } from "../packages/shared/src/table.ts";

// Compare candidate history layouts with SQLite before choosing a product schema.
const formulas = [];
for (const count of [250, 1000, 2000]) {
  const table = {
    schemaVersion: 3,
    fields: ["value", "double"].map(id => ({ id, name: id, type: "number" })),
    views: [{ id: "grid", name: "Grid", match: "all", filters: [], sorts: [] }],
    computed: { double: { op: "multiply", left: { field: "value" }, right: 2 } },
    records: Array.from({ length: count }, (_, i) => ({ id: `r${i}`, cells: { value: i, double: null } })),
  };
  const samples = [];
  let records;
  for (let iteration = 0; iteration < 11; iteration++) {
    const start = performance.now();
    records = table.records.map(row => tableDisplayRecord(table, row));
    if (iteration) samples.push(performance.now() - start);
  }
  samples.sort((a, b) => a - b);
  formulas.push({ records: count, medianFormulaMilliseconds: (samples[4] + samples[5]) / 2, documentBytes: Buffer.byteLength(serializeTableDocument(table)), lastValue: records.at(-1).cells.double });
}
const history = [];
for (const count of [10, 100, 1000]) {
  const sqlite = new Database(":memory:");
  sqlite.exec("CREATE TABLE embedded(revision INTEGER PRIMARY KEY, payload TEXT); CREATE TABLE events(id TEXT PRIMARY KEY, payload TEXT)");
  const events = [];
  const snapshot = sqlite.query("INSERT INTO embedded VALUES(?,?)");
  const append = sqlite.query("INSERT INTO events VALUES(?,?)");
  sqlite.transaction(() => {
    for (let i = 0; i < count; i++) {
      const event = { id: `event-${i}`, fieldId: "status", oldValue: i % 2 ? "working" : "testing", newValue: i % 2 ? "testing" : "working", occurredAt: new Date(Date.UTC(2026, 11, 15, 0, i)).toISOString(), source: "user", operationId: `operation-${i}` };
      events.push(event);
      snapshot.run(i, JSON.stringify({ status: event.newValue, history: events }));
      append.run(event.id, JSON.stringify(event));
    }
  })();
  const bytes = table => sqlite.query(`SELECT sum(length(CAST(payload AS BLOB))) AS bytes FROM ${table}`).get().bytes;
  history.push({ events: count, embeddedSnapshotBytes: bytes("embedded"), appendEventBytes: bytes("events") });
  sqlite.close();
}
const result = { kind: "Local candidate measurement, not a product migration or D1 meter", formulas, history };
const output = process.argv[2] ?? "test-results/table-engine-benchmark.json";
await mkdir(dirname(output), { recursive: true });
await Bun.write(output, JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify(result));
