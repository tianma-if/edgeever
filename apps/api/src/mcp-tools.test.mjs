import { describe, expect, test } from "bun:test";
import { MCP_TOOLS } from "./mcp-tools";
import { assertOpenAiCompatibleToolSchema, COMPANION_MCP_TOOLS } from "./companion-tool-catalog";

describe("MCP tool catalog", () => {
  test("keeps tool names unique and schemas object-shaped", () => {
    const names = MCP_TOOLS.map((tool) => tool.name);

    expect(new Set(names).size).toBe(names.length);
    expect(MCP_TOOLS.length).toBeGreaterThan(20);
    for (const tool of MCP_TOOLS) {
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.outputSchema).toEqual({ type: "object" });
      expect(tool.annotations.openWorldHint).toBe(false);
    }
  });

  test("keeps Agent tool JSON schemas compatible with OpenAI-style function calling", () => {
    expect(COMPANION_MCP_TOOLS.length).toBeGreaterThan(20);
    expect(() => assertOpenAiCompatibleToolSchema({ type: "object", oneOf: [] }, "bad_tool"))
      .toThrow(/oneOf/);
    expect(() => assertOpenAiCompatibleToolSchema({ type: "object", anyOf: [] }, "bad_tool"))
      .toThrow(/anyOf/);
    expect(() => assertOpenAiCompatibleToolSchema({ properties: { op: { const: "add_node" } } }, "bad_tool"))
      .toThrow(/const/);
    for (const tool of COMPANION_MCP_TOOLS) {
      expect(() => assertOpenAiCompatibleToolSchema(tool.inputSchema, tool.name)).not.toThrow();
    }
  });

  test("marks reads and destructive writes consistently", () => {
    const byName = new Map(MCP_TOOLS.map((tool) => [tool.name, tool]));

    expect(byName.get("get_memo")?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
    });
    expect(byName.get("trash_memos")?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
    });
    expect(byName.get("move_memos")?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    });
    expect(byName.get("create_infographic_memo")?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
    });
    expect(byName.get("create_infographic_memo")?.inputSchema.properties.template.enum).toContain("chart-pie-donut-plain-text");
    expect(byName.get("create_poster_memo")?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false, idempotentHint: false });
    expect(COMPANION_MCP_TOOLS.some(tool => tool.name === "create_poster_memo")).toBe(true);
    expect(byName.get("create_html_note")?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false, idempotentHint: false });
    expect(byName.get("update_html_note")?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false, idempotentHint: false });
    expect(byName.get("get_html_note")?.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, idempotentHint: true });
    expect(byName.get("create_html_note")?.inputSchema.required).toEqual(["notebookId", "title", "html"]);
    expect(byName.get("create_html_note")?.description).toContain("navigate their own iframe");
    expect(byName.get("update_html_note")?.inputSchema.required).toEqual(["memoId"]);
    expect(byName.get("create_diagram_memo")?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
    });
    expect(byName.get("create_diagram_memo")?.inputSchema).toMatchObject({
      required: ["notebookId", "kind", "nodes"],
      properties: {
        kind: { enum: ["mind-map", "flowchart", "architecture"] },
        nodes: {
          minItems: 1,
          maxItems: 200,
          items: { required: ["id", "label"] },
        },
        edges: { maxItems: 400 },
        layout: { properties: { direction: { enum: ["left-to-right", "top-to-bottom"] } } },
      },
    });
    expect(byName.get("create_diagram_memo")?.inputSchema.properties.nodes.items.properties.x).toBeUndefined();
    expect(byName.get("create_diagram_memo")?.inputSchema.properties.nodes.items.properties.width).toBeUndefined();
    expect(byName.get("create_diagram_memo")?.inputSchema.properties.edges.items.properties.id).toBeUndefined();
    expect(byName.get("get_diagram")?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
    });
    expect(byName.get("get_diagram")?.inputSchema).toMatchObject({
      required: ["memoId"],
      properties: { includeLayout: { type: "boolean" } },
    });
    expect(byName.get("update_diagram")?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
    });
    expect(byName.get("update_diagram")?.inputSchema).toMatchObject({
      required: ["memoId", "expectedRevision", "operations"],
      properties: {
        operations: {
          minItems: 1,
          maxItems: 100,
          items: {
            type: "object",
            required: ["op"],
            properties: {
              op: { enum: ["add_node", "update_node", "remove_node", "add_edge", "update_edge", "remove_edge"] },
            },
          },
        },
      },
    });
    expect(byName.get("update_diagram")?.inputSchema.properties.operations.items.oneOf).toBeUndefined();
    expect(byName.get("update_diagram")?.inputSchema.properties.operations.items.properties.op.const).toBeUndefined();
    expect(byName.get("update_diagram")?.inputSchema.properties.operations.items.properties.edge.properties.id)
      .toEqual({ type: "string", minLength: 1, maxLength: 100 });
    expect(byName.get("rename_notebook")?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    });
    expect(byName.get("rename_notebook")?.inputSchema).toMatchObject({
      required: ["notebookId", "name"],
      properties: {
        name: { type: "string", minLength: 1, maxLength: 80 },
      },
    });
    expect(byName.get("list_note_templates")?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
    });
    expect(byName.get("delete_note_template")?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
    });
    expect(byName.get("restore_default_ai_instructions")?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
    });
    expect(byName.get("search_memos")?.inputSchema.properties.createdAfter.format).toBeUndefined();
    expect(byName.get("search_memos")?.description).toContain("createdAfter");
    expect(byName.get("read_resource")?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
    });
    expect(byName.get("create_resource_download_url")?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
    });
    expect(COMPANION_MCP_TOOLS.some(tool => tool.name === "read_resource")).toBe(true);
    expect(COMPANION_MCP_TOOLS.some(tool => tool.name === "create_resource_download_url")).toBe(false);
  });
});
