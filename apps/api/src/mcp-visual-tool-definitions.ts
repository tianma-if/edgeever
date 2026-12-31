import {
  ARCHITECTURE_RESOURCE_ICONS,
  INFOGRAPHIC_NOTE_TEMPLATES,
  POSTER_FORMATS,
  POSTER_TEMPLATES,
  POSTER_TEMPLATE_SELECTION_INSTRUCTION,
} from "@edgeever/shared";
import { posterOperationsInputSchema, posterPatchInputSchema } from "./mcp-poster-schema";

const DIAGRAM_IR_NODE_TYPES = [
  "topic",
  "process",
  "decision",
  "start",
  "end",
  "terminator",
  "client",
  "frontend",
  "service",
  "database",
  "storage",
  "queue",
  "security",
  "external",
  "boundary",
] as const;

const diagramNodeProperties = {
  id: { type: "string", minLength: 1, maxLength: 100 },
  label: { type: "string", maxLength: 500 },
  type: { type: "string", enum: [...DIAGRAM_IR_NODE_TYPES] },
  parentId: { type: "string", minLength: 1, maxLength: 100 },
  resourceIcon: { type: "string", enum: [...ARCHITECTURE_RESOURCE_ICONS] },
};

const diagramNodeSchema = {
  type: "object",
  required: ["id", "label"],
  additionalProperties: false,
  properties: diagramNodeProperties,
};

const diagramSummaryProperties = {
  id: diagramNodeProperties.id,
  parentId: diagramNodeProperties.id,
  startNodeId: diagramNodeProperties.id,
  endNodeId: diagramNodeProperties.id,
  summaryNodeId: diagramNodeProperties.id,
};

const diagramSummarySchema = {
  type: "object",
  description: "A unique mind-map summary over an inclusive, non-overlapping range of siblings on one side. Its summaryNodeId references a separate topic with the same parentId. Use the same start and end for one topic. Unsupported for org, timeline and fishbone.",
  required: Object.keys(diagramSummaryProperties),
  additionalProperties: false,
  properties: diagramSummaryProperties,
};

const diagramEdgeProperties = {
  source: { type: "string", minLength: 1, maxLength: 100 },
  target: { type: "string", minLength: 1, maxLength: 100 },
  label: { type: "string", maxLength: 500 },
  type: { type: "string", enum: ["dependency", "request", "async", "data"] },
  bidirectional: { type: "boolean" },
};

const diagramEdgeSchema = {
  type: "object",
  required: ["source", "target"],
  additionalProperties: false,
  properties: diagramEdgeProperties,
};

const mutableDiagramEdgeSchema = {
  ...diagramEdgeSchema,
  properties: {
    id: { type: "string", minLength: 1, maxLength: 100 },
    ...diagramEdgeProperties,
  },
};

const infographicLabel = {
  type: "object",
  additionalProperties: false,
  required: ["label"],
  properties: {
    label: { type: "string", minLength: 1, maxLength: 160 },
    desc: { type: "string", maxLength: 240 },
  },
};

const infographicChild = {
  type: "object",
  additionalProperties: false,
  required: ["label"],
  properties: {
    label: { type: "string", minLength: 1, maxLength: 160 },
    desc: { type: "string", maxLength: 240 },
    children: { type: "array", maxItems: 8, items: infographicLabel },
  },
};

const infographicDataSchema = {
  type: "object",
  additionalProperties: false,
  required: ["title"],
  properties: {
    title: { type: "string", minLength: 1, maxLength: 160 },
    desc: { type: "string", maxLength: 240 },
    values: {
      type: "array",
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["label", "value"],
        properties: {
          label: { type: "string", minLength: 1, maxLength: 80 },
          value: { type: "number" },
        },
      },
    },
    compares: { type: "array", maxItems: 4, items: infographicChild },
    sequences: { type: "array", maxItems: 12, items: infographicLabel },
    lists: { type: "array", maxItems: 12, items: infographicLabel },
    root: infographicChild,
    nodes: {
      type: "array",
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "label"],
        properties: {
          id: { type: "string", minLength: 1, maxLength: 40 },
          label: { type: "string", minLength: 1, maxLength: 80 },
          desc: { type: "string", maxLength: 240 },
        },
      },
    },
    relations: {
      type: "array",
      maxItems: 24,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["from", "to"],
        properties: {
          from: { type: "string", minLength: 1, maxLength: 40 },
          to: { type: "string", minLength: 1, maxLength: 40 },
          direction: { type: "string", maxLength: 20 },
        },
      },
    },
  },
};

export const VISUAL_MCP_TOOL_DEFINITIONS = [
  {
    name: "create_infographic_memo",
    description:
      "Create an AntV infographic note (信息图). Use this for 信息图, infographic, 占比, 构成, 饼图, 柱状图, 折线图, 对比, 四象限, 时间线, and a process infographic. Do not use create_diagram_memo, create_memo, or a mind map. Use chart-pie-donut-plain-text with data.values for a share or 占比; chart-column-simple for columns; chart-line-plain-text for a trend; compare-binary-horizontal-badge-card-vs for two subjects with matched children; compare-quadrant-quarter-simple-card for four quadrants; sequence-timeline-rounded-rect-node for a timeline; sequence-steps-simple for steps; list-grid-simple for a parallel list; hierarchy-tree-tech-style-capsule-item for a tree; relation-network-simple-circle-node for a network. Fill only the data array that matches the template. data.title is the note title. If the user did not supply the figures, say in data.desc that the values are illustrative and are not an official disclosure. 思维导图, 流程图, and 架构图 still use create_diagram_memo.",
    inputSchema: {
      type: "object",
      required: ["notebookId", "template", "data"],
      additionalProperties: false,
      properties: {
        notebookId: { type: "string", minLength: 1 },
        title: { type: "string", maxLength: 160 },
        template: { type: "string", enum: [...INFOGRAPHIC_NOTE_TEMPLATES] },
        data: infographicDataSchema,
        tags: { type: "array", maxItems: 100, items: { type: "string" } },
      },
    },
  },
  {
    name: "create_diagram_memo",
    description:
      "Create an editable visual diagram memo from a semantic graph; EdgeEver generates node sizes, coordinates, edge IDs, and a deterministic layout. Mind maps and flowcharts always start with the default plain theme; any supplied theme is ignored for those kinds. For mind maps, omit node type and use parentId for hierarchy. To group a range under a summary, include its topic in nodes and link it in summaries. Flowchart node types are process, decision, start, or end. Architecture node types are client, frontend, service, database, storage, queue, security, external, or boundary; boundary nodes contain components through those components' parentId and cannot be edge endpoints. Give every architecture boundary at least one contained component, or omit the boundary rather than creating an empty section.",
    inputSchema: {
      type: "object",
      required: ["notebookId", "kind", "nodes"],
      additionalProperties: false,
      properties: {
        notebookId: { type: "string", minLength: 1 },
        title: { type: "string", maxLength: 160 },
        kind: { type: "string", enum: ["mind-map", "flowchart", "architecture"] },
        theme: { type: "string", description: "Color scheme for architecture diagrams. Mind maps and flowcharts always start with the default plain theme.", enum: ["plain", "brand", "sun", "wa", "island", "rose", "mint", "cosmos", "tea", "naive", "macaron", "ocean", "ink", "classic", "paper"] },
        structure: { type: "string", enum: ["map", "line", "capsule", "box", "circle", "ellipse", "hexagon", "logic", "tree", "brace", "org", "timeline", "fishbone"] },
        layout: {
          type: "object",
          additionalProperties: false,
          properties: {
            direction: { type: "string", enum: ["left-to-right", "top-to-bottom"] },
          },
        },
        tags: { type: "array", maxItems: 100, items: { type: "string" } },
        nodes: {
          type: "array",
          minItems: 1,
          maxItems: 200,
          items: diagramNodeSchema,
        },
        summaries: { type: "array", maxItems: 200, items: diagramSummarySchema },
        edges: {
          type: "array",
          maxItems: 400,
          items: diagramEdgeSchema,
        },
      },
    },
  },
  {
    name: "create_poster_memo",
    description: POSTER_TEMPLATE_SELECTION_INSTRUCTION + " Create an editable poster note (海报笔记). Use this when asked to generate a poster, not create_memo or update_memo with poster-style prose. First plan the takeaway and content hierarchy. For explanatory topics (industry layouts, knowledge summaries, comparisons or guides), supply 3–6 concise sections with heading/body and choose layout=grid for categories or layout=list for steps. Do not reduce an informative topic to a title and generic subtitle. Use supplied note content when referenced; do not invent statistics, sources or brand relationships. For quotes, slogans or an explicitly minimal cover, omit sections. Optional badge/footer require sections. EdgeEver compiles editable elements and fits text to the selected format. Do not inspect other notes or local files to reverse-engineer the poster format. If this tool fails, report the error; never silently substitute an ordinary Markdown note. Use get_poster then update_poster only for subsequent edits.",
    inputSchema: {
      type: "object", required: ["notebookId", "title", "heading"], additionalProperties: false,
      properties: {
        notebookId: { type: "string", minLength: 1 }, title: { type: "string", minLength: 1, maxLength: 160 },
        heading: { type: "string", minLength: 1, maxLength: 80 }, subtitle: { type: "string", maxLength: 240 },
        layout: { type: "string", enum: ["auto", "grid", "list"], description: "With sections: grid for categories/comparisons, list for ordered steps; auto adapts to canvas aspect ratio." },
        badge: { type: "string", maxLength: 24, description: "Optional short topic label; requires sections." },
        footer: { type: "string", maxLength: 100, description: "Optional takeaway or supplied source; requires sections. Never invent attribution." },
        sections: { type: "array", minItems: 2, maxItems: 6, description: "Main content for informative posters. Each section must convey a distinct useful point, not repeat the subtitle.", items: { type: "object", additionalProperties: false, required: ["heading", "body"], properties: { heading: { type: "string", minLength: 1, maxLength: 32 }, body: { type: "string", minLength: 1, maxLength: 120 } } } },
        template: { type: "string", enum: [...POSTER_TEMPLATES], description: "Basic server style ID from templates in get_poster_capabilities; select using its zhUse/enUse. Full browser designs use request_poster_render.templateId." },
        format: { type: "string", enum: POSTER_FORMATS.map(format => format.id) },
        tags: { type: "array", maxItems: 100, items: { type: "string" } },
      },
    },
  },
  {
    name: "request_poster_render",
    description: "Queue a fresh PNG preview on an online desktop/Web client. Read get_poster and pass expectedRevision. Optional templateId applies a full browser design template, preserving additional decorations; use for the initial design of a new poster, or an explicitly requested template change to an existing poster. Requires write:memos and write:resources. Returns a job, not an image. No online client means pending; query get_poster_render_job and only claim rendered after completed, then get_poster_preview. Pending expires after 10 minutes; rendering after 2 minutes. Do not busy-poll.",
    inputSchema: { type: "object", required: ["memoId", "expectedRevision"], additionalProperties: false, properties: { memoId: { type: "string", minLength: 1 }, expectedRevision: { type: "integer", minimum: 0 }, templateId: { type: "string", description: "ID from browserDesignTemplates in get_poster_capabilities" } } },
  },
  {
    name: "get_poster_render_job",
    description: "Read client render status: pending, rendering, completed or failed. Completion provides resultRevision; read get_poster_preview for the current image. A pending task needs an online desktop/Web workspace. Poll at intervals of at least 5 seconds, never loop rapidly or claim success early.",
    inputSchema: { type: "object", required: ["jobId"], additionalProperties: false, properties: { jobId: { type: "string", minLength: 1 } } },
  },
  {
    name: "get_poster_capabilities",
    description: "Read before creating a poster. Discover supported poster templates with bilingual zhUse/enUse descriptions and recommended platform IDs (fit), fonts, platform dimensions, limits, detailed editing fields, operations and rendering/export availability. Read before designing or guessing parameter values.",
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
  },
  {
    name: "get_poster_preview",
    description: "Read the current saved rendered preview of a poster. Returns available=false when it has not been rendered after edits. Never treat source data or an old preview as current. For a fresh image call request_poster_render; an online desktop/Web workspace renders it.",
    inputSchema: { type: "object", required: ["memoId"], additionalProperties: false, properties: { memoId: { type: "string", minLength: 1 } } },
  },
  {
    name: "export_poster",
    description: "Export a poster's editable JSON source or its current saved preview image. This does not render a new image; saved_preview fails clearly when no current browser-rendered preview exists. Return the source as a .json file, not as a raster image. Image URLs require normal authenticated resource access.",
    inputSchema: { type: "object", required: ["memoId", "format"], additionalProperties: false, properties: { memoId: { type: "string", minLength: 1 }, format: { type: "string", enum: ["source", "saved_preview"] } } },
  },
  {
    name: "get_poster",
    description: "Read an editable poster's canvas, element IDs, text, colors and geometry. Read before update_poster; never decode or replace poster Markdown.",
    inputSchema: { type: "object", required: ["memoId"], additionalProperties: false, properties: { memoId: { type: "string", minLength: 1 } } },
  },
  {
    name: "update_poster",
    description: "Edit an existing poster: typography, image crop, shapes, strokes, shadows, visibility, elements, layers, groups, canvas and platform sizes. Read get_poster_capabilities for supported fields and operation arguments. Edits run first, operations next in order, resize last. Use operations lock=false in a separate call before editing locked elements. apply_template replaces all elements and is only for an explicit template change. Image resource IDs must belong to this poster. Preserve unmentioned elements and locked elements. Read get_poster first and pass its expectedRevision. Use dryRun to validate without saving. Changes invalidate the saved preview; call request_poster_render to have an online desktop/Web client render a fresh one.",
    inputSchema: {
      type: "object", required: ["memoId", "expectedRevision"], additionalProperties: false,
      properties: {
        memoId: { type: "string", minLength: 1 }, expectedRevision: { type: "integer", minimum: 0 }, dryRun: { type: "boolean" },
        background: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
        backgroundGradient: { type: ["object", "null"], additionalProperties: false, required: ["kind", "from", "to"], properties: {
          kind: { type: "string", enum: ["linear", "radial"] }, from: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" }, to: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" }, angle: { type: "number", minimum: -360, maximum: 360 },
        } },
        canvas: { type: "object", required: ["width", "height"], additionalProperties: false, properties: {
          width: { type: "integer", minimum: 320, maximum: 4096 }, height: { type: "integer", minimum: 320, maximum: 4096 }, scaleElements: { type: "boolean" },
        } },
        platform: { type: "string", description: "Platform ID from get_poster_capabilities. Resizes the canvas and scales elements. Do not combine with canvas." },
        operations: posterOperationsInputSchema,
        edits: { type: "array", maxItems: 100, items: {
          type: "object", required: ["id", "patch"], additionalProperties: false,
          properties: { id: { type: "string", minLength: 1 }, patch: posterPatchInputSchema,
          },
        } },
      },
    },
  },
  {
    name: "get_diagram",
    description:
      "Read an editable diagram as a semantic graph including mind-map summaries and their range references. Coordinates and dimensions are omitted by default; set includeLayout only for an explicit visual-layout task.",
    inputSchema: {
      type: "object",
      required: ["memoId"],
      additionalProperties: false,
      properties: {
        memoId: { type: "string", minLength: 1 },
        includeLayout: { type: "boolean", description: "Include node coordinates and dimensions. Defaults to false." },
      },
    },
  },
  {
    name: "update_diagram",
    description:
      "Apply validated semantic operations to an existing diagram while preserving unaffected authored layout. Use expectedRevision to prevent concurrent overwrites. Use add_summary with summary, update_summary with summaryId and changes, or remove_summary with summaryId to unlink the range while keeping its topic and children. Set reflow to all only when the user explicitly wants a complete automatic layout.",
    inputSchema: {
      type: "object",
      required: ["memoId", "expectedRevision", "operations"],
      additionalProperties: false,
      properties: {
        memoId: { type: "string", minLength: 1 },
        expectedRevision: { type: "integer", minimum: 0 },
        dryRun: { type: "boolean" },
        reflow: { type: "string", enum: ["preserve", "all"] },
        operations: {
          type: "array",
          minItems: 1,
          maxItems: 100,
          items: {
            type: "object",
            required: ["op"],
            additionalProperties: false,
            properties: {
              op: {
                type: "string",
                enum: ["add_node", "update_node", "remove_node", "add_edge", "update_edge", "remove_edge", "add_summary", "update_summary", "remove_summary"],
              },
              node: diagramNodeSchema,
              nodeId: { type: "string", minLength: 1 },
              summary: diagramSummarySchema,
              summaryId: diagramNodeProperties.id,
              edge: mutableDiagramEdgeSchema,
              edgeId: { type: "string", minLength: 1 },
              changes: {
                type: "object",
                additionalProperties: false,
                properties: {
                  label: { type: "string", maxLength: 500 },
                  type: { type: "string", enum: [...DIAGRAM_IR_NODE_TYPES] },
                  parentId: { type: "string", maxLength: 100 },
                  startNodeId: diagramNodeProperties.id,
                  endNodeId: diagramNodeProperties.id,
                  summaryNodeId: diagramNodeProperties.id,
                  resourceIcon: { type: "string", enum: [...ARCHITECTURE_RESOURCE_ICONS] },
                  source: { type: "string", minLength: 1, maxLength: 100 },
                  target: { type: "string", minLength: 1, maxLength: 100 },
                  bidirectional: { type: "boolean" },
                },
              },
              cascade: { type: "boolean" },
            },
          },
        },
      },
    },
  },
];
