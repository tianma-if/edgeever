import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { globSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { compileView } from "./table-record-query";
import { buildTableFormSubmission } from "./table-form-service";
import { AppError } from "./app-error";
import { apiError } from "./http-errors";
import { createMemoRecord } from "./memo-service";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter";
import { registerSharedTableRoutes } from "./shared-table-routes";
import {
  applyTableView,
  parseTableDocument,
  saveTableViews,
  serializeTableDocument,
  tableDisplayRecord,
} from "../../../packages/shared/src/table";

describe("API table query and form support for multiSelect and extended date/datetime filters", () => {
  test("multiSelect SQLite filter compilation matches JS applyTableView", () => {
    const fields = [
      { id: "tags", name: "Tags", type: "multiSelect", options: ["Frontend", "Backend", "Urgent"] },
    ];
    const records = [
      { id: "r1", cells: { tags: ["Frontend", "Urgent"] } },
      { id: "r2", cells: { tags: ["Backend"] } },
      { id: "r3", cells: { tags: ["Frontend", "Backend"] } },
      { id: "r4", cells: { tags: [] } },
    ];
    const baseView = { id: "default", name: "", match: "all", sorts: [], filters: [] };
    const doc = { schemaVersion: 3, fields, records, views: [baseView] };

    const db = new Database(":memory:");
    try {
      db.run("CREATE TABLE rows(id TEXT, cells_json TEXT)");
      for (const row of records) {
        db.run("INSERT INTO rows VALUES (?, ?)", [row.id, JSON.stringify(row.cells)]);
      }
      const cases = [
        { operator: "hasAny", values: ["Urgent", "Backend"], expected: ["r1", "r2", "r3"] },
        { operator: "hasAll", values: ["Frontend", "Backend"], expected: ["r3"] },
        { operator: "hasNone", values: ["Frontend"], expected: ["r2", "r4"] },
        { operator: "empty", expected: ["r4"] },
        { operator: "notEmpty", expected: ["r1", "r2", "r3"] },
      ];
      for (const entry of cases) {
        const filter = { fieldId: "tags", operator: entry.operator, ...(entry.values ? { values: entry.values } : {}) };
        const saved = saveTableViews(doc, [{ ...baseView, filters: [filter] }]);
        const restored = parseTableDocument(serializeTableDocument(saved));
        const jsIds = applyTableView(restored).map((r) => r.id);
        expect(jsIds).toEqual(entry.expected);
        const args = [];
        const { predicate } = compileView(
          restored,
          restored.views[0],
          undefined,
          (f) => `json_extract(cells_json,'$."${f.id}"')`,
          (v) => "?" + args.push(v),
        );
        const sqlIds = db.query("SELECT id FROM rows WHERE " + predicate + " ORDER BY id").all(...args).map((r) => r.id);
        expect(sqlIds).toEqual(entry.expected);
      }
    } finally {
      db.close();
    }
  });

  test("datetime SQLite comparison filters match expected records", () => {
    const fields = [{ id: "ts", name: "Timestamp", type: "datetime" }];
    const records = [
      { id: "r1", cells: { ts: "2026-12-16T08:00:00.000Z" } },
      { id: "r2", cells: { ts: "2026-12-18T12:00:00.000Z" } },
      { id: "r3", cells: { ts: "2026-12-20T18:00:00.000Z" } },
      { id: "r4", cells: { ts: "" } },
    ];
    const baseView = { id: "default", name: "", match: "all", sorts: [], filters: [] };
    const doc = { schemaVersion: 3, fields, records, views: [baseView] };

    const db = new Database(":memory:");
    try {
      db.run("CREATE TABLE rows(id TEXT, cells_json TEXT)");
      for (const row of records) {
        db.run("INSERT INTO rows VALUES (?, ?)", [row.id, JSON.stringify(row.cells)]);
      }
      const cases = [
        { filter: { fieldId: "ts", operator: "eq", value: "2026-12-18" }, expected: ["r2"] },
        { filter: { fieldId: "ts", operator: "lt", value: "2026-12-18" }, expected: ["r1"] },
        { filter: { fieldId: "ts", operator: "gt", value: "2026-12-18" }, expected: ["r3"] },
        { filter: { fieldId: "ts", operator: "between", value: "2026-12-16", endValue: "2026-12-18" }, expected: ["r1", "r2"] },
        { filter: { fieldId: "ts", operator: "empty" }, expected: ["r4"] },
      ];
      for (const { filter, expected } of cases) {
        const saved = saveTableViews(doc, [{ ...baseView, filters: [filter] }]);
        const args = [];
        const { predicate } = compileView(
          saved,
          saved.views[0],
          undefined,
          (f) => `json_extract(cells_json,'$."${f.id}"')`,
          (v) => "?" + args.push(v),
        );
        const sqlIds = db.query("SELECT id FROM rows WHERE " + predicate + " ORDER BY id").all(...args).map((r) => r.id);
        expect(sqlIds).toEqual(expected);
      }
    } finally {
      db.close();
    }
  });

  test("public table form validates multiSelect options and required state", () => {
    const doc = {
      schemaVersion: 2,
      fields: [{ id: "tags", name: "Tags", type: "multiSelect", options: ["A", "B"] }],
      records: [],
      views: [{ id: "default", name: "", match: "all", filters: [], sorts: [] }],
    };
    const submitted = buildTableFormSubmission(doc, [{ fieldId: "tags", required: true }], { tags: ["A", "B", "A"] }, new Map());
    expect(submitted.tags).toEqual(["A", "B"]);
    expect(() => buildTableFormSubmission(doc, [{ fieldId: "tags", required: true }], { tags: [] }, new Map())).toThrow();
    expect(() => buildTableFormSubmission(doc, [{ fieldId: "tags", required: false }], { tags: ["Unknown"] }, new Map())).toThrow();
  });

  test("POST /api/v1/memos/:id/table/operations applies atomic record ops, preserves formulas/multiSelect, and rejects stale revision", async () => {
    const sqlite = new Database(":memory:");
    const resourcesDirectory = mkdtempSync(join(tmpdir(), "edgeever-table-ops-"));
    try {
      for (const file of globSync("migrations/*.sql").sort()) sqlite.exec(readFileSync(file, "utf8"));
      const storage = createSelfHostedStorageAdapter(sqlite, resourcesDirectory);
      const workspaceId = "ws_default";
      const ownerAuth = {
        kind: "user",
        actorType: "user",
        actorId: "usr_owner",
        username: "admin",
        displayName: "Admin",
        scopes: [],
        workspaceId,
        role: "owner",
      };
      const app = new Hono();
      app.use("/api/v1/*", async (context, next) => {
        context.set("auth", ownerAuth);
        await next();
      });
      app.onError((error, context) => {
        if (error instanceof AppError) return apiError(context, error.code, error.message, error.status);
        throw error;
      });
      registerSharedTableRoutes(app);

      const inbox = sqlite.query("SELECT id FROM notebooks WHERE workspace_id = ? AND slug = 'inbox'").get(workspaceId).id;
      const initialDoc = {
        schemaVersion: 4,
        fields: [
          { id: "title", name: "Title", type: "text" },
          { id: "qty", name: "Qty", type: "number" },
          { id: "price", name: "Price", type: "number" },
          { id: "total", name: "Total", type: "number" },
          { id: "bulk", name: "Bulk", type: "checkbox" },
          { id: "tags", name: "Tags", type: "multiSelect", options: ["Urgent", "Mobile"] },
        ],
        computed: {
          total: { op: "multiply", left: { field: "qty" }, right: { field: "price" } },
        },
        rules: [
          {
            trigger: { field: "qty" },
            condition: { op: "gte", left: { field: "qty" }, right: 4 },
            actions: [{ field: "bulk", value: true }],
          },
        ],
        records: [
          { id: "rec_1", cells: { title: "Alpha", qty: 2, price: 15, total: null, bulk: false, tags: ["Urgent"] } },
        ],
        views: [{ id: "default", name: "", match: "all", filters: [], sorts: [] }],
      };
      const created = await createMemoRecord(
        storage.db,
        workspaceId,
        { notebookId: inbox, title: "Ops Table", contentMarkdown: serializeTableDocument(initialDoc) },
        { actorType: "user", actorId: "usr_owner" },
        "Admin",
      );
      const memoId = created.id ?? created.memo?.id;
      const revision = created.revision ?? created.memo?.revision ?? 1;

      const send = (body) => app.request(
        `/api/v1/memos/${memoId}/table/operations`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
        { storage },
      );

      // Add + update atomically
      const res1 = await send({
        expectedRevision: revision,
        operations: [
          { op: "update_record", recordId: "rec_1", cells: { qty: 4, tags: ["Urgent", "Mobile"] } },
          { op: "add_record", recordId: "rec_2", cells: { title: "Beta", qty: 3, price: 20, tags: ["Mobile"] } },
        ],
      });
      expect(res1.status).toBe(200);
      const payload1 = await res1.json();
      expect(payload1.memo.revision).toBe(revision + 1);
      const parsed1 = parseTableDocument(payload1.memo.contentMarkdown);
      expect(parsed1.records).toHaveLength(2);
      const rec1 = parsed1.records.find((r) => r.id === "rec_1");
      const rec2 = parsed1.records.find((r) => r.id === "rec_2");
      expect(tableDisplayRecord(parsed1, rec1).cells.total).toBe(60);
      expect(rec1.cells.bulk).toBe(true);
      expect(rec1.cells.tags).toEqual(["Urgent", "Mobile"]);
      expect(tableDisplayRecord(parsed1, rec2).cells.total).toBe(60);

      // Stale revision must fail with 409
      const resStale = await send({
        expectedRevision: revision,
        operations: [{ op: "remove_record", recordId: "rec_2" }],
      });
      expect(resStale.status).toBe(409);

      // Remove with current revision succeeds
      const res2 = await send({
        expectedRevision: payload1.memo.revision,
        operations: [{ op: "remove_record", recordId: "rec_2" }],
      });
      expect(res2.status).toBe(200);
      const payload2 = await res2.json();
      const parsed2 = parseTableDocument(payload2.memo.contentMarkdown);
      expect(parsed2.records.map((r) => r.id)).toEqual(["rec_1"]);
    } finally {
      sqlite.close();
      rmSync(resourcesDirectory, { recursive: true, force: true });
    }
  });
});
