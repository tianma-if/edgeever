import type { MobileEditorToolbarActionId } from "@edgeever/shared/mobile-editor";

type ToolbarSvgNode =
  | { tag: "path"; attrs: Record<string, string> }
  | { tag: "rect"; attrs: Record<string, string> }
  | { tag: "circle"; attrs: Record<string, string> };

type ToolbarIconSpec =
  | { kind: "text"; text: string }
  | { kind: "svg"; size: number; strokeWidth: number; nodes: readonly ToolbarSvgNode[] };

const SVG_NS = "http://www.w3.org/2000/svg";

const TOOLBAR_ICON_SPECS: Record<MobileEditorToolbarActionId, ToolbarIconSpec> = {
  undo: {
    kind: "svg",
    size: 18,
    strokeWidth: 2,
    nodes: [
      { tag: "path", attrs: { d: "M9 14 4 9l5-5" } },
      { tag: "path", attrs: { d: "M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11" } },
    ],
  },
  redo: {
    kind: "svg",
    size: 18,
    strokeWidth: 2,
    nodes: [
      { tag: "path", attrs: { d: "m15 14 5-5-5-5" } },
      { tag: "path", attrs: { d: "M20 9H9.5A5.5 5.5 0 0 0 4 14.5A5.5 5.5 0 0 0 9.5 20H13" } },
    ],
  },
  image: {
    kind: "svg",
    size: 18,
    strokeWidth: 2,
    nodes: [
      { tag: "path", attrs: { d: "M16 5h6" } },
      { tag: "path", attrs: { d: "M19 2v6" } },
      { tag: "path", attrs: { d: "M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5" } },
      { tag: "path", attrs: { d: "m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" } },
      { tag: "circle", attrs: { cx: "9", cy: "9", r: "2" } },
    ],
  },
  bold: {
    kind: "svg",
    size: 17,
    strokeWidth: 2.4,
    nodes: [{ tag: "path", attrs: { d: "M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8" } }],
  },
  heading1: { kind: "text", text: "H1" },
  heading2: { kind: "text", text: "H2" },
  heading3: { kind: "text", text: "H3" },
  bulletList: {
    kind: "svg",
    size: 18,
    strokeWidth: 2.2,
    nodes: [{ tag: "path", attrs: { d: "M3 5h.01M3 12h.01M3 19h.01M8 5h13M8 12h13M8 19h13" } }],
  },
  orderedList: {
    kind: "svg",
    size: 18,
    strokeWidth: 2.1,
    nodes: [{ tag: "path", attrs: { d: "M10 6h11M10 12h11M10 18h11M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1" } }],
  },
  taskList: {
    kind: "svg",
    size: 18,
    strokeWidth: 2.1,
    nodes: [
      { tag: "rect", attrs: { height: "6", rx: "1", width: "6", x: "3", y: "3" } },
      { tag: "path", attrs: { d: "m4.5 6 1 1 2-2M13 6h8" } },
      { tag: "rect", attrs: { height: "6", rx: "1", width: "6", x: "3", y: "15" } },
      { tag: "path", attrs: { d: "M13 18h8" } },
    ],
  },
  increaseListIndent: {
    kind: "svg",
    size: 18,
    strokeWidth: 2.1,
    nodes: [
      { tag: "path", attrs: { d: "M4 5h16M4 12h10M4 19h16" } },
      { tag: "path", attrs: { d: "m14 9 3 3-3 3" } },
    ],
  },
  decreaseListIndent: {
    kind: "svg",
    size: 18,
    strokeWidth: 2.1,
    nodes: [
      { tag: "path", attrs: { d: "M4 5h16M10 12h10M4 19h16" } },
      { tag: "path", attrs: { d: "m10 9-3 3 3 3" } },
    ],
  },
  blockquote: {
    kind: "svg",
    size: 17,
    strokeWidth: 2.2,
    nodes: [
      { tag: "path", attrs: { d: "M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z" } },
      { tag: "path", attrs: { d: "M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z" } },
    ],
  },
  codeBlock: {
    kind: "svg",
    size: 17,
    strokeWidth: 2.1,
    nodes: [{ tag: "path", attrs: { d: "m8 8-4 4 4 4M16 8l4 4-4 4M13 6l-2 12" } }],
  },
  table: {
    kind: "svg",
    size: 17,
    strokeWidth: 2.1,
    nodes: [
      { tag: "rect", attrs: { height: "16", rx: "2", width: "18", x: "3", y: "4" } },
      { tag: "path", attrs: { d: "M3 10h18M9 4v16M15 4v16" } },
    ],
  },
  details: {
    kind: "svg",
    size: 17,
    strokeWidth: 2.1,
    nodes: [{ tag: "path", attrs: { d: "m6 9 6 6 6-6" } }],
  },
  horizontalRule: {
    kind: "svg",
    size: 18,
    strokeWidth: 2.4,
    nodes: [{ tag: "path", attrs: { d: "M5 12h14" } }],
  },
};

export function createToolbarButtonIcon(actionId: MobileEditorToolbarActionId): SVGSVGElement | HTMLSpanElement {
  const spec = TOOLBAR_ICON_SPECS[actionId];
  if (spec.kind === "text") {
    const span = document.createElement("span");
    span.className = "toolbar-text-icon";
    span.textContent = spec.text;
    return span;
  }
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none");
  svg.setAttribute("width", String(spec.size));
  svg.setAttribute("height", String(spec.size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", String(spec.strokeWidth));
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  for (const node of spec.nodes) {
    const el = document.createElementNS(SVG_NS, node.tag);
    for (const [key, value] of Object.entries(node.attrs)) {
      el.setAttribute(key, value);
    }
    svg.appendChild(el);
  }
  return svg;
}
