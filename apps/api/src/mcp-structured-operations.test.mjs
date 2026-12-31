import { describe, expect, test } from "bun:test";
import { getTableViewColumns, parseTableDocument, serializeTableDocument } from "@edgeever/shared";
import { AppError } from "./app-error";
import { applyDiagramOperations, parseDiagramMemoIr } from "./mcp-diagram-tools";
import { applyTableSchemaOperations, applyMcpTableOperations } from "./mcp-table-tools";

const diagram = () => ({ schemaVersion: 1, kind: "mind-map", theme: "marine", structure: "tree", nodes: [
  { id: "root", label: "Root", shape: "topic", x: 10, y: 20, width: 100, height: 40 },
  { id: "child", label: "Child", shape: "topic", parentId: "root", x: 210, y: 20, width: 100, height: 40 },
], edges: [{ id: "edge", source: "root", target: "child" }] });
const table = () => ({ schemaVersion: 1, fields: [{ id: "name", name: "Name", type: "text" }], records: [{ id: "row", cells: { name: "Keep" } }], view: { filters: [], sort: null } });

describe("MCP adapters for shared structured operations", () => {
  test("keeps existing diagrams editable with current catalog themes and preserves visual identity", async () => {
    const current = diagram();
    const mutation = await applyDiagramOperations({ operations: [
      { op: "add_node", node: { id: "second", label: "Second", parentId: "root" } },
      { op: "update_node", nodeId: "child", changes: { label: "Edited" } },
      { op: "update_edge", edgeId: "edge", changes: { label: "Connection" } },
    ] }, current);
    expect(mutation.document).toMatchObject({ theme: "marine", structure: "tree" });
    expect(mutation.document.nodes.find(node => node.id === "root")).toMatchObject({ x: 10, y: 20, width: 100, height: 40 });
    expect(mutation.document.edges.find(edge => edge.id === "edge").label).toBe("Connection");
    expect(current).toEqual(diagram());
  });

  test("retains MCP AppError semantics and validates hierarchy cycles and cascades", async () => {
    expect(() => parseDiagramMemoIr({ kind: "architecture", nodes: [{ id: "a", label: "A", parentId: "a", type: "boundary" }] })).toThrow(AppError);
    await expect(applyDiagramOperations({ operations: [{ op: "remove_node", nodeId: "root" }] }, diagram())).rejects.toMatchObject({ code: "invalid_params", status: 400 });
    const current = diagram();
    const result = await applyDiagramOperations({ operations: [
      { op: "add_node", node: { id: "replacement", label: "Replacement" } },
      { op: "remove_node", nodeId: "root", cascade: true },
    ] }, current);
    expect(result.document.nodes.map(node => node.id)).toEqual(["replacement"]);
    expect(result.document.edges).toHaveLength(0);
  });

  test("summary edits respect the authored side and sibling order, including after reparenting or cascading", async () => {
    const current = diagram();
    current.structure = "map";
    const topic = current.nodes[1];
    current.nodes.push(
      { ...topic, id: "last", y: 240 },
      { ...topic, id: "left", x: -210, y: 50 },
      { ...topic, id: "middle", y: 120 },
      { ...topic, id: "s", y: 340 },
      { ...topic, id: "nested", parentId: "s", x: 410, y: 340 },
    );
    const summary = { id: "range", parentId: "root", startNodeId: "child", endNodeId: "last", summaryNodeId: "s" };
    const add = value => applyDiagramOperations({ operations: [{ op: "add_summary", summary: value }] }, current);
    await expect(add({ ...summary, startNodeId: "left" })).rejects.toMatchObject({ code: "invalid_params", status: 400 });
    const added = await add(summary);
    expect(added.document.summaries).toEqual([summary]);
    expect(current.summaries).toBeUndefined();
    const moved = await applyDiagramOperations({ operations: [
      { op: "update_node", nodeId: "child", changes: { parentId: "left" } },
    ] }, added.document);
    expect(moved.document.summaries).toEqual([{ ...summary, startNodeId: "middle" }]);
    expect(added.document.summaries).toEqual([summary]);
    const cleared = await applyDiagramOperations({ operations: [
      { op: "remove_node", nodeId: "s", cascade: true },
    ] }, moved.document);
    expect(cleared.document.summaries).toBeUndefined();
    expect(cleared.document.nodes.map(n => n.id)).toEqual(["root", "child", "last", "left", "middle"]);
    expect(cleared.changes).toMatchObject({ removedNodes: 2, removedSummaries: 1 });
  });

  test("isolates layouts by view and rejects invalid batches without mutating the table", () => {
    const original = { ...table(), schemaVersion: 2, views: ["one", "two"].map(id =>
      ({ id, name: id, match: "all", filters: [], sorts: [] })) };
    const change = { op: "update_view_layout", viewId: "two", fieldId: "name", width: 240, rowHeight: "high" };
    const result = applyTableSchemaOperations(original, [change]);
    expect(result.views[0]).toEqual(original.views[0]);
    expect(result.views[1].columns).toEqual([{ fieldId: "name", width: 240 }]);
    for (const patch of [{ width: 0 }, { hidden: true }, { viewId: "other" }, { freezeThrough: "missing" },
      { rowHeight: "unknown" }, { sorts: [{ fieldId: "name", direction: "invalid" }] }]) {
      expect(() => applyTableSchemaOperations(original, [change, { ...change, ...patch }])).toThrow(AppError);
    }
    expect(original.views[1].columns).toBeUndefined();
  });

  test("shares schema validation without mutating the old table", () => {
    const current = table();
    const result = applyTableSchemaOperations(current, [
      { op: "add_field", field: { name: "Status", type: "select", options: ["Open", "Done"] } },
      { op: "update_field", fieldId: "name", changes: { name: "Title" } },
    ]);
    expect(result.fields.map(field => field.name)).toEqual(["Title", "Status"]);
    expect(current).toEqual(table());
    expect(() => applyTableSchemaOperations(current, [{ op: "remove_field", fieldId: "name" }])).toThrow(AppError);
    expect(() => applyTableSchemaOperations(current, [{ op: "add_field", field: { name: "name", type: "text" } }])).toThrow(AppError);
  });

  test("column layout upgrades old tables and survives independent view and schema edits", () => {
    const old = table();
    const columns = [{ fieldId: "name", width: 320 }];
    const arranged = applyTableSchemaOperations(old, [
      { op: "upsert_view", view: { id: "default", columns } },
      { op: "upsert_view", view: { id: "copy", name: "Copy", rowHeight: "auto", columns } },
      { op: "upsert_view", view: { id: "default", name: "Roadmap" } },
      { op: "add_field", field: { type: "text", name: "Owner" } },
    ]);
    const owner = arranged.fields[1].id;
    const moved = applyTableSchemaOperations(arranged, [
      { op: "upsert_view", view: { id: "copy", columns: [{ fieldId: owner }, { fieldId: "name", width: 96 }] } },
    ]);
    const restored = parseTableDocument(serializeTableDocument(moved));
    expect(restored.views[0].columns).toEqual(columns);
    expect(getTableViewColumns(restored.fields, restored.views[0])).toEqual([...columns, { fieldId: owner }]);
    expect(restored.views[1].rowHeight).toBe("auto");
    expect(restored.views[1].columns).toEqual([{ fieldId: owner }, { fieldId: "name", width: 96 }]);
    expect(restored.records[0].cells.name).toBe("Keep");
    const removed = applyTableSchemaOperations(restored, [{ op: "remove_field", fieldId: owner }]);
    expect(removed.views[1].columns).toEqual([{ fieldId: "name", width: 96 }]);
    for (const invalid of [[{ fieldId: "missing" }], [...columns, ...columns], [{ fieldId: "name", width: 0 }]]) {
      expect(() => applyTableSchemaOperations(old, [{ op: "upsert_view", view: { id: "default", columns: invalid } }])).toThrow(AppError);
    }
  });

  test("uses the database ownership check for attachment cells and rejects invalid cell types", async () => {
    const current = table();
    current.fields.push({ id: "attachment", name: "File", type: "attachment" });
    const bindings = [];
    const db = { prepare: () => ({ bind: (...args) => { bindings.push(args); return { first: async () => ({ id: "res", filename: "file.pdf", mime_type: "application/pdf", byte_size: 12 }) }; } }) };
    const patch = cells => applyMcpTableOperations(db, "memo", current, [{ op: "update_record", recordId: "row", cells }]);
    const { document } = await patch({ attachment: ["res"] });
    const cells = document.records[0].cells;
    expect(bindings).toEqual([["res", "memo"]]);
    expect(cells.attachment).toEqual([{ resourceId: "res", filename: "file.pdf", mimeType: "application/pdf", byteSize: 12 }]);
    await expect(patch({ name: 12 })).rejects.toBeInstanceOf(AppError);
    await expect(patch({ attachment: ["res", "res"] })).rejects.toMatchObject({ code: "invalid_params" });
  });

  test("upserts gallery, list, and chart views via MCP operations and guards bound fields", () => {
    const withFields = applyTableSchemaOperations(table(), [
      { op: "add_field", field: { name: "Status", type: "select", options: ["Open", "Done"] } },
      { op: "add_field", field: { name: "Score", type: "number" } },
      { op: "add_field", field: { name: "Cover", type: "attachment" } },
    ]);
    const statusId = withFields.fields.find((f) => f.name === "Status").id;
    const scoreId = withFields.fields.find((f) => f.name === "Score").id;
    const coverId = withFields.fields.find((f) => f.name === "Cover").id;

    const updated = applyTableSchemaOperations(withFields, [
      { op: "upsert_view", view: { id: "v_gallery", name: "Cards", layout: { type: "gallery", coverFieldId: coverId, cardSize: "small", coverFit: "cover" } } },
      { op: "upsert_view", view: { id: "v_list", name: "Index", layout: { type: "list" } } },
      { op: "upsert_view", view: { id: "v_chart", name: "Summary", layout: { type: "chart", chartType: "donut", groupFieldId: statusId, aggregation: "sum", valueFieldId: scoreId } } },
    ]);
    expect(updated.schemaVersion).toBe(3);
    expect(updated.views.find((v) => v.id === "v_gallery")?.layout).toEqual({
      type: "gallery",
      coverFieldId: coverId,
      cardSize: "small",
      coverFit: "cover",
    });
    expect(updated.views.find((v) => v.id === "v_list")?.layout).toEqual({ type: "list" });
    expect(updated.views.find((v) => v.id === "v_chart")?.layout).toEqual({
      type: "chart",
      chartType: "donut",
      groupFieldId: statusId,
      aggregation: "sum",
      valueFieldId: scoreId,
    });
    expect(() => applyTableSchemaOperations(updated, [{ op: "remove_field", fieldId: scoreId }])).toThrow(AppError);
    expect(() => applyTableSchemaOperations(updated, [{ op: "upsert_view", view: { id: "bad", name: "Bad", layout: { type: "chart", chartType: "pie", groupFieldId: statusId, aggregation: "count" } } }])).toThrow(AppError);
  });
});
