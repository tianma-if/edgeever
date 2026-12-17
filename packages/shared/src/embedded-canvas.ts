import { mergeAttributes, Node } from "@tiptap/core";
import { resourceLinkToMarkdown, resourceNodeToMarkdown } from "./resource-links";
import { normalizeWhiteboardTexts } from "./whiteboard";

export const EMBEDDED_CANVAS_NODE_TYPE = "edgeeverEmbeddedCanvas" as const;

export const EMBEDDED_CANVAS_KINDS = [
  "whiteboard",
  "mind-map",
  "flowchart",
  "architecture",
  "infographic",
] as const;

export type EmbeddedCanvasKind = (typeof EMBEDDED_CANVAS_KINDS)[number];

export const EMBEDDED_CANVAS_SCENE_FILENAME = "embedded-canvas.excalidraw" as const;
export const EMBEDDED_CANVAS_PREVIEW_FILENAME = "embedded-canvas-preview.png" as const;

const RESOURCE_ID_PATTERN = /^[\w-]+$/;

export type EmbeddedCanvasAttributes = {
  kind: EmbeddedCanvasKind;
  resourceId: string;
  previewResourceId: string;
  previewUrl: string;
  title: string;
  width: number | null;
  height: number | null;
  aspectRatio: number | null;
  texts: string[];
};

const EMBEDDED_CANVAS_KIND_SET = new Set<string>(EMBEDDED_CANVAS_KINDS);

const EMBEDDED_CANVAS_DEFAULT_LABEL: Record<EmbeddedCanvasKind, string> = {
  whiteboard: "Whiteboard",
  "mind-map": "Mind Map",
  flowchart: "Flowchart",
  architecture: "Architecture Diagram",
  infographic: "Infographic",
};

const normalizeResourceId = (value: unknown): string => {
  if (typeof value !== "string") return "";
  const trimmed = value.trim().slice(0, 200);
  return trimmed && RESOURCE_ID_PATTERN.test(trimmed) ? trimmed : "";
};

const normalizePreviewUrl = (value: unknown): string => {
  if (typeof value !== "string") return "";
  const trimmed = value.trim().slice(0, 2000);
  if (!trimmed) return "";
  if (
    trimmed.startsWith("/api/")
    || trimmed.startsWith("edgeever-resource://")
    || trimmed.startsWith("edgeever-staged://")
    || trimmed.startsWith("https://")
    || trimmed.startsWith("http://")
  ) {
    return trimmed;
  }
  return "";
};

const normalizePositiveNumber = (value: unknown, min: number, max: number): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return null;
  return Math.round(parsed * 1000) / 1000;
};

const normalizeTexts = (value: unknown): string[] => {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return Array.isArray(parsed)
        ? normalizeWhiteboardTexts(parsed.filter((item): item is string => typeof item === "string"))
        : [];
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  return normalizeWhiteboardTexts(value.filter((item): item is string => typeof item === "string"));
};

export const isEmbeddedCanvasKind = (value: unknown): value is EmbeddedCanvasKind =>
  typeof value === "string" && EMBEDDED_CANVAS_KIND_SET.has(value);

export const isEmbeddedCanvasInternalResourceFilename = (filename: string | null | undefined) =>
  filename === EMBEDDED_CANVAS_SCENE_FILENAME || filename === EMBEDDED_CANVAS_PREVIEW_FILENAME;

export const defaultEmbeddedCanvasLabel = (kind: EmbeddedCanvasKind) =>
  EMBEDDED_CANVAS_DEFAULT_LABEL[kind];

export const resolveEmbeddedCanvasPreviewSrc = (
  attributes: Pick<EmbeddedCanvasAttributes, "previewUrl" | "previewResourceId">,
): string => {
  if (attributes.previewUrl) return attributes.previewUrl;
  if (attributes.previewResourceId) {
    return `/api/v1/resources/${encodeURIComponent(attributes.previewResourceId)}/blob`;
  }
  return "";
};

export const normalizeEmbeddedCanvasAttributes = (
  value: unknown,
): EmbeddedCanvasAttributes | null => {
  if (!value || typeof value !== "object") return null;
  const input = value as Record<string, unknown>;
  const rawKind = input.kind;
  const kind: EmbeddedCanvasKind =
    rawKind === undefined || rawKind === null || rawKind === ""
      ? "whiteboard"
      : isEmbeddedCanvasKind(rawKind)
        ? rawKind
        : ("invalid" as EmbeddedCanvasKind);
  if (!isEmbeddedCanvasKind(kind)) return null;

  const title = typeof input.title === "string" ? input.title.trim().slice(0, 500) : "";

  return {
    kind,
    resourceId: normalizeResourceId(input.resourceId),
    previewResourceId: normalizeResourceId(input.previewResourceId),
    previewUrl: normalizePreviewUrl(input.previewUrl),
    title,
    width: normalizePositiveNumber(input.width, 1, 10_000),
    height: normalizePositiveNumber(input.height, 80, 4_000),
    aspectRatio: normalizePositiveNumber(input.aspectRatio, 0.1, 20),
    texts: normalizeTexts(input.texts),
  };
};

export const embeddedCanvasFallbackMarkdown = (
  attributes: EmbeddedCanvasAttributes,
): string => {
  const label = attributes.title || defaultEmbeddedCanvasLabel(attributes.kind);
  if (attributes.previewResourceId) {
    return resourceNodeToMarkdown({
      type: "image",
      url: `/api/v1/resources/${encodeURIComponent(attributes.previewResourceId)}/blob`,
      alt: label,
    });
  }
  if (attributes.resourceId) {
    return resourceLinkToMarkdown(
      label,
      `/api/v1/resources/${encodeURIComponent(attributes.resourceId)}/blob`,
    );
  }
  return `[${label}]`;
};

export const listEmbeddedCanvasNodes = (doc: unknown): EmbeddedCanvasAttributes[] => {
  const nodes: EmbeddedCanvasAttributes[] = [];
  const visit = (value: unknown) => {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const item of value) visit(item);
      return;
    }
    const node = value as { type?: unknown; attrs?: unknown; content?: unknown };
    if (node.type === EMBEDDED_CANVAS_NODE_TYPE) {
      const normalized = normalizeEmbeddedCanvasAttributes(node.attrs ?? {});
      if (normalized) nodes.push(normalized);
      return;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) visit(child);
    }
  };
  visit(doc);
  return nodes;
};

export const listEmbeddedCanvasResourceIds = (doc: unknown): string[] => {
  const ids = new Set<string>();
  for (const attrs of listEmbeddedCanvasNodes(doc)) {
    if (attrs.resourceId) ids.add(attrs.resourceId);
    if (attrs.previewResourceId) ids.add(attrs.previewResourceId);
  }
  return [...ids];
};

export const EmbeddedCanvas = Node.create({
  name: EMBEDDED_CANVAS_NODE_TYPE,
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      kind: {
        default: "whiteboard",
        parseHTML: (element) => {
          const value = element.getAttribute("data-canvas-kind");
          return isEmbeddedCanvasKind(value) ? value : "whiteboard";
        },
        renderHTML: (attributes) => ({
          "data-canvas-kind": isEmbeddedCanvasKind(attributes.kind) ? attributes.kind : "whiteboard",
        }),
      },
      resourceId: {
        default: "",
        parseHTML: (element) => normalizeResourceId(element.getAttribute("data-resource-id")),
        renderHTML: (attributes) => {
          const id = normalizeResourceId(attributes.resourceId);
          return id ? { "data-resource-id": id } : {};
        },
      },
      previewResourceId: {
        default: "",
        parseHTML: (element) => normalizeResourceId(element.getAttribute("data-preview-resource-id")),
        renderHTML: (attributes) => {
          const id = normalizeResourceId(attributes.previewResourceId);
          return id ? { "data-preview-resource-id": id } : {};
        },
      },
      previewUrl: {
        default: "",
        parseHTML: (element) => normalizePreviewUrl(element.getAttribute("data-preview-url")),
        renderHTML: (attributes) => {
          const url = normalizePreviewUrl(attributes.previewUrl);
          return url ? { "data-preview-url": url } : {};
        },
      },
      title: {
        default: "",
        parseHTML: (element) => (element.getAttribute("data-canvas-title") || "").trim().slice(0, 500),
        renderHTML: (attributes) => {
          const title = typeof attributes.title === "string" ? attributes.title.trim().slice(0, 500) : "";
          return title ? { "data-canvas-title": title } : {};
        },
      },
      width: {
        default: null,
        parseHTML: (element) => normalizePositiveNumber(element.getAttribute("data-canvas-width"), 1, 10_000),
        renderHTML: (attributes) => {
          const width = normalizePositiveNumber(attributes.width, 1, 10_000);
          return width === null ? {} : { "data-canvas-width": String(width) };
        },
      },
      height: {
        default: null,
        parseHTML: (element) => normalizePositiveNumber(element.getAttribute("data-canvas-height"), 80, 4_000),
        renderHTML: (attributes) => {
          const height = normalizePositiveNumber(attributes.height, 80, 4_000);
          return height === null ? {} : { "data-canvas-height": String(height) };
        },
      },
      aspectRatio: {
        default: null,
        parseHTML: (element) => normalizePositiveNumber(element.getAttribute("data-canvas-aspect-ratio"), 0.1, 20),
        renderHTML: (attributes) => {
          const aspectRatio = normalizePositiveNumber(attributes.aspectRatio, 0.1, 20);
          return aspectRatio === null ? {} : { "data-canvas-aspect-ratio": String(aspectRatio) };
        },
      },
      texts: {
        default: [],
        parseHTML: (element) => normalizeTexts(element.getAttribute("data-canvas-texts")),
        renderHTML: (attributes) => {
          const texts = normalizeTexts(attributes.texts);
          return texts.length ? { "data-canvas-texts": JSON.stringify(texts) } : {};
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'figure[data-type="edgeever-embedded-canvas"]' }];
  },

  renderHTML({ HTMLAttributes, node }) {
    const attrs = normalizeEmbeddedCanvasAttributes(node.attrs) ?? {
      kind: "whiteboard" as const,
      resourceId: "",
      previewResourceId: "",
      previewUrl: "",
      title: "",
      width: null,
      height: null,
      aspectRatio: null,
      texts: [],
    };
    const label = attrs.title || defaultEmbeddedCanvasLabel(attrs.kind);
    const previewSrc = resolveEmbeddedCanvasPreviewSrc(attrs);
    const baseAttrs = mergeAttributes(HTMLAttributes, {
      "data-type": "edgeever-embedded-canvas",
      class: "edgeever-embedded-canvas",
      contenteditable: "false",
    });

    if (previewSrc) {
      return [
        "figure",
        baseAttrs,
        ["img", { src: previewSrc, alt: label }],
        ...(attrs.title ? [["figcaption", {}, attrs.title] as const] : []),
      ];
    }

    return [
      "figure",
      baseAttrs,
      ["figcaption", {}, label],
    ];
  },

  renderMarkdown: (node) => {
    const attrs = normalizeEmbeddedCanvasAttributes(node.attrs);
    return attrs ? embeddedCanvasFallbackMarkdown(attrs) : "";
  },
});
