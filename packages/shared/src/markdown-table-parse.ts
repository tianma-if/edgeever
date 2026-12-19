import type { JSONContent } from "@tiptap/core";
import { normalizeAttachmentByteSize } from "./attachment-metadata";
import { EMPTY_EXTERNAL_LINK_NODE_TYPE } from "./empty-external-link";
import { FILE_ATTACHMENT_NODE_TYPE, resolveFileDisplayMode } from "./file-attachment";
import { parseHtmlImageWidth, parseImageAlignment } from "./image-alignment";
import { getImageLink } from "./image-link";
import {
  htmlAttribute,
  isAllowedCellHref,
  parseSpan,
  parseTableAlign,
  supportedImageSource,
  type TableAlign,
} from "./markdown-table-serialize";
import { BLOCK_MATH_NODE_TYPE, INLINE_MATH_NODE_TYPE } from "./mathematics-markdown";
import { PDF_ATTACHMENT_NODE_TYPE, resolvePdfDisplayMode } from "./pdf-attachment";

type HtmlTextNode = { type: "text"; data: string };
type HtmlElement = {
  type: "tag";
  name: string;
  attribs: Record<string, string>;
  children: HtmlNode[];
};
type HtmlNode = HtmlTextNode | HtmlElement;
type TextMark = { type: string; attrs?: Record<string, unknown> };

const DROPPED_HTML_TAGS = new Set(["script", "style", "iframe", "object", "embed", "noscript", "template"]);
const METADATA_HTML_TAGS = new Set(["head", "meta", "link", "title", "base"]);
const UNWRAPPABLE_CLIPBOARD_CONTAINERS = new Set([
  "html",
  "body",
  "div",
  "google-sheets-html-origin",
  "section",
  "main",
  "article",
  "center",
  "span",
]);
const VOID_HTML_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
const RAW_TEXT_HTML_TAGS = new Set(["script", "style"]);
const BLOCK_ELEMENT_TAGS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "ul", "ol", "pre", "hr", "div"]);

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
};

const decodeHtmlEntities = (value: string): string =>
  value.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (match, dec, hex, named) => {
    if (dec) {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    if (hex) {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    const replacement = NAMED_HTML_ENTITIES[String(named ?? "").toLowerCase()];
    return replacement ?? match;
  });

const parseTagAttributes = (rawAttrs: string): Record<string, string> => {
  const attribs: Record<string, string> = {};
  const attrPattern = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=>]+)))?/g;
  for (const match of rawAttrs.matchAll(attrPattern)) {
    const name = match[1]?.toLowerCase();
    if (!name) continue;
    const rawValue = match[2] ?? match[3] ?? match[4] ?? "";
    attribs[name] = decodeHtmlEntities(rawValue);
  }
  return attribs;
};

const findClosingTagEnd = (source: string, openTagStart: number): number => {
  let quote: string | null = null;
  for (let index = openTagStart + 1; index < source.length; index += 1) {
    const ch = source[index]!;
    if (quote) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ">") return index + 1;
  }
  return -1;
};

const parseHtmlFragment = (html: string): HtmlNode[] => {
  const root: HtmlElement = { type: "tag", name: "root", attribs: {}, children: [] };
  const stack: HtmlElement[] = [root];
  let index = 0;

  const pushText = (raw: string) => {
    if (!raw) return;
    stack[stack.length - 1]!.children.push({ type: "text", data: decodeHtmlEntities(raw) });
  };

  const closeTag = (name: string) => {
    for (let pos = stack.length - 1; pos >= 1; pos -= 1) {
      if (stack[pos]!.name === name) {
        stack.length = pos;
        return;
      }
    }
  };

  while (index < html.length) {
    const lt = html.indexOf("<", index);
    if (lt < 0) {
      pushText(html.slice(index));
      break;
    }
    if (lt > index) {
      pushText(html.slice(index, lt));
    }

    if (html.startsWith("<!--", lt)) {
      const commentEnd = html.indexOf("-->", lt + 4);
      index = commentEnd < 0 ? html.length : commentEnd + 3;
      continue;
    }

    if (html.startsWith("<!", lt) || html.startsWith("<?", lt)) {
      const declEnd = html.indexOf(">", lt + 2);
      index = declEnd < 0 ? html.length : declEnd + 1;
      continue;
    }

    const tagEnd = findClosingTagEnd(html, lt);
    if (tagEnd < 0) {
      pushText(html.slice(lt));
      break;
    }

    const inside = html.slice(lt + 1, tagEnd - 1).trim();
    index = tagEnd;
    if (!inside) continue;

    if (inside.startsWith("/")) {
      const closeName = /^\/([a-z0-9:-]+)/i.exec(inside)?.[1]?.toLowerCase();
      if (closeName) closeTag(closeName);
      continue;
    }

    const openMatch = /^([a-z0-9:-]+)([\s\S]*)$/i.exec(inside);
    if (!openMatch) continue;
    const tagName = openMatch[1]!.toLowerCase();
    const selfClosing = /\/\s*$/.test(openMatch[2] ?? "");
    const rawAttrText = (openMatch[2] ?? "").replace(/\/\s*$/, "");

    if (tagName === "td" || tagName === "th") {
      for (let pos = stack.length - 1; pos >= 1; pos -= 1) {
        const current = stack[pos]!.name;
        if (current === "tr" || current === "table") break;
        if (current === "td" || current === "th") {
          stack.length = pos;
          break;
        }
      }
    } else if (tagName === "tr") {
      for (let pos = stack.length - 1; pos >= 1; pos -= 1) {
        const current = stack[pos]!.name;
        if (current === "table" || current === "thead" || current === "tbody" || current === "tfoot") break;
        if (current === "tr") {
          stack.length = pos;
          break;
        }
      }
    }

    if (RAW_TEXT_HTML_TAGS.has(tagName) && !selfClosing) {
      const closePattern = new RegExp(`</${tagName}\\s*>`, "i");
      const closeMatch = closePattern.exec(html.slice(index));
      index = closeMatch ? index + closeMatch.index + closeMatch[0].length : html.length;
      continue;
    }

    const element: HtmlElement = {
      type: "tag",
      name: tagName,
      attribs: parseTagAttributes(rawAttrText),
      children: [],
    };
    stack[stack.length - 1]!.children.push(element);
    if (!selfClosing && !VOID_HTML_TAGS.has(tagName)) {
      stack.push(element);
    }
  }

  return root.children;
};

const readCellAlignFromAttrs = (attribs: Record<string, string>): TableAlign | null => {
  const style = attribs.style ?? "";
  const styleMatch = /(?:^|;)\s*text-align\s*:\s*([a-z]+)/i.exec(style);
  return parseTableAlign(styleMatch?.[1] ?? attribs.align);
};

export const findBalancedTableHtml = (source: string): { raw: string; tableHtml: string } | null => {
  const leading = /^[ ]{0,3}(?=<table(?:\s|>))/i.exec(source);
  if (!leading) return null;

  const start = leading[0].length;
  let depth = 0;
  let index = start;

  while (index < source.length) {
    const lt = source.indexOf("<", index);
    if (lt < 0) return null;

    if (source.startsWith("<!--", lt)) {
      const commentEnd = source.indexOf("-->", lt + 4);
      if (commentEnd < 0) return null;
      index = commentEnd + 3;
      continue;
    }

    const openMatch = /^<table(?=\s|>|\/)/i.exec(source.slice(lt));
    if (openMatch) {
      const tagEnd = findClosingTagEnd(source, lt);
      if (tagEnd < 0) return null;
      if (!/\/\s*>$/.test(source.slice(lt, tagEnd))) {
        depth += 1;
      } else if (depth === 0) {
        return null;
      }
      index = tagEnd;
      continue;
    }

    const closeMatch = /^<\/table\s*>/i.exec(source.slice(lt));
    if (closeMatch) {
      depth -= 1;
      const closeEnd = lt + closeMatch[0].length;
      if (depth === 0) {
        const trailing = /^[ \t]*\n?/.exec(source.slice(closeEnd))?.[0] ?? "";
        return {
          raw: source.slice(0, closeEnd + trailing.length),
          tableHtml: source.slice(start, closeEnd),
        };
      }
      if (depth < 0) return null;
      index = closeEnd;
      continue;
    }

    index = lt + 1;
  }

  return null;
};

const isHtmlElement = (node: HtmlNode): node is HtmlElement => node.type === "tag";

const isHtmlText = (node: HtmlNode): node is HtmlTextNode => node.type === "text";

const collectHtmlText = (nodes: HtmlNode[]): string =>
  nodes.map((node) => {
    if (isHtmlText(node)) return node.data;
    if (isHtmlElement(node) && !DROPPED_HTML_TAGS.has(node.name)) {
      if (node.name === "br") return "\n";
      return collectHtmlText(node.children);
    }
    return "";
  }).join("");

const normalizeInlineWhitespace = (nodes: JSONContent[]): JSONContent[] => {
  const cleaned = nodes.filter((node) => !(node.type === "text" && (!node.text || node.text === "")));
  if (cleaned.length === 0) return [];

  const first = cleaned[0]!;
  if (first.type === "text" && typeof first.text === "string") {
    const trimmed = first.text.replace(/^ +/, "");
    if (!trimmed) {
      cleaned.shift();
    } else {
      cleaned[0] = { ...first, text: trimmed };
    }
  }

  if (cleaned.length === 0) return [];
  const lastIndex = cleaned.length - 1;
  const last = cleaned[lastIndex]!;
  if (last.type === "text" && typeof last.text === "string") {
    const trimmed = last.text.replace(/ +$/, "");
    if (!trimmed) {
      cleaned.pop();
    } else {
      cleaned[lastIndex] = { ...last, text: trimmed };
    }
  }
  return cleaned;
};

const parseImageFromHtmlElement = (
  element: HtmlElement,
  linkOverride?: { href: string; title: string | null } | null,
): JSONContent | null => {
  const src = element.attribs.src?.trim() ?? "";
  if (!supportedImageSource(src)) return null;

  const alignment = parseImageAlignment(element.attribs["data-image-align"]);
  const rawTag = `<img ${Object.entries(element.attribs).map(([k, v]) => htmlAttribute(k, v)).join(" ")} />`;
  const width = parseHtmlImageWidth(rawTag);
  const link = linkOverride ?? getImageLink({
    href: element.attribs["data-image-link-href"] ?? "",
    title: element.attribs["data-image-link-title"] ?? null,
  });

  const attrs: Record<string, unknown> = { src };
  if (element.attribs.alt) attrs.alt = element.attribs.alt;
  if (element.attribs.title) attrs.title = element.attribs.title;
  if (alignment) attrs.alignment = alignment;
  if (width !== null) attrs.width = width;
  if (link) attrs.link = link;
  return { type: "image", attrs };
};

const withMark = (marks: TextMark[], mark: TextMark): TextMark[] =>
  marks.some((existing) => existing.type === mark.type) ? marks : [...marks, mark];

const parseInlineHtmlNodes = (nodes: HtmlNode[], marks: TextMark[] = []): JSONContent[] => {
  const result: JSONContent[] = [];

  for (const node of nodes) {
    if (isHtmlText(node)) {
      const collapsed = node.data.replace(/[ \t\r\n\f]+/g, " ");
      if (!collapsed) continue;
      const textNode: JSONContent = { type: "text", text: collapsed };
      if (marks.length > 0) textNode.marks = marks;
      result.push(textNode);
      continue;
    }

    if (!isHtmlElement(node)) continue;
    const tag = node.name.toLowerCase();
    if (DROPPED_HTML_TAGS.has(tag)) continue;

    if (tag === "br") {
      result.push({ type: "hardBreak" });
      continue;
    }
    if (tag === "strong" || tag === "b") {
      result.push(...parseInlineHtmlNodes(node.children, withMark(marks, { type: "bold" })));
      continue;
    }
    if (tag === "em" || tag === "i") {
      result.push(...parseInlineHtmlNodes(node.children, withMark(marks, { type: "italic" })));
      continue;
    }
    if (tag === "s" || tag === "del" || tag === "strike") {
      result.push(...parseInlineHtmlNodes(node.children, withMark(marks, { type: "strike" })));
      continue;
    }
    if (tag === "u") {
      result.push(...parseInlineHtmlNodes(node.children, withMark(marks, { type: "underline" })));
      continue;
    }
    if (tag === "code") {
      result.push(...parseInlineHtmlNodes(node.children, withMark(marks, { type: "code" })));
      continue;
    }
    if (tag === "a") {
      const href = node.attribs.href?.trim() ?? "";
      const title = node.attribs.title?.trim() || null;
      if (node.attribs["data-edgeever-empty-link"] === "true" && isAllowedCellHref(href)) {
        result.push({ type: EMPTY_EXTERNAL_LINK_NODE_TYPE, attrs: { href, title } });
        continue;
      }
      if (!isAllowedCellHref(href)) {
        result.push(...parseInlineHtmlNodes(node.children, marks));
        continue;
      }
      const nonWhitespace = node.children.filter((child) => !(isHtmlText(child) && !child.data.trim()));
      if (nonWhitespace.length === 1 && isHtmlElement(nonWhitespace[0]!) && nonWhitespace[0]!.name === "img") {
        const linkedImage = parseImageFromHtmlElement(nonWhitespace[0]!, { href, title });
        if (linkedImage) {
          result.push(linkedImage);
          continue;
        }
      }
      result.push(...parseInlineHtmlNodes(node.children, withMark(marks, {
        type: "link",
        attrs: { href, title },
      })));
      continue;
    }
    if (tag === "img") {
      const image = parseImageFromHtmlElement(node);
      if (image) result.push(image);
      continue;
    }
    if (tag === "span") {
      const dataType = node.attribs["data-type"];
      if (dataType === "inline-math") {
        result.push({
          type: INLINE_MATH_NODE_TYPE,
          attrs: { latex: node.attribs["data-latex"] ?? "" },
        });
        continue;
      }
      if (dataType === "edgeever-pdf-attachment") {
        result.push({
          type: PDF_ATTACHMENT_NODE_TYPE,
          attrs: {
            url: node.attribs["data-pdf-url"] ?? "",
            label: node.attribs["data-pdf-label"] ?? "PDF",
            filename: node.attribs["data-pdf-name"] ?? "",
            mimeType: node.attribs["data-pdf-mime-type"] ?? "application/pdf",
            byteSize: normalizeAttachmentByteSize(node.attribs["data-pdf-byte-size"]),
            displayMode: resolvePdfDisplayMode(node.attribs["data-pdf-display-mode"]),
          },
        });
        continue;
      }
      if (dataType === "edgeever-file-attachment") {
        result.push({
          type: FILE_ATTACHMENT_NODE_TYPE,
          attrs: {
            url: node.attribs["data-file-url"] ?? "",
            label: node.attribs["data-file-label"] ?? "Attachment",
            filename: node.attribs["data-file-name"] ?? "",
            mimeType: node.attribs["data-file-mime-type"] ?? "",
            byteSize: normalizeAttachmentByteSize(node.attribs["data-file-byte-size"]),
            displayMode: resolveFileDisplayMode(node.attribs["data-file-display-mode"]),
          },
        });
        continue;
      }
    }

    result.push(...parseInlineHtmlNodes(node.children, marks));
  }

  return result;
};

const parseParagraphNode = (nodes: HtmlNode[]): JSONContent => {
  const content = normalizeInlineWhitespace(parseInlineHtmlNodes(nodes));
  return content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" };
};

const isBlockElement = (node: HtmlNode): node is HtmlElement => {
  if (!isHtmlElement(node)) return false;
  const tag = node.name.toLowerCase();
  if (BLOCK_ELEMENT_TAGS.has(tag)) return true;
  // Linked image blocks or standalone block images inside a multi-block cell stay paragraph-wrapped cleanly.
  return false;
};

const parseListItemElement = (li: HtmlElement): { isTask: boolean; checked: boolean; content: JSONContent[] } => {
  let isTask = li.attribs["data-type"] === "taskItem" || typeof li.attribs["data-checked"] === "string";
  let checked = li.attribs["data-checked"] === "true";

  const filteredChildren: HtmlNode[] = [];
  for (const child of li.children) {
    if (isHtmlElement(child) && child.name === "input" && child.attribs.type === "checkbox") {
      isTask = true;
      checked = "checked" in child.attribs;
      continue;
    }
    filteredChildren.push(child);
  }

  const parsedBlocks = parseCellBlocks(filteredChildren);
  if (parsedBlocks[0]?.type !== "paragraph") {
    parsedBlocks.unshift({ type: "paragraph" });
  }
  return { isTask, checked, content: parsedBlocks };
};

const parseListElement = (list: HtmlElement, ordered: boolean): JSONContent | null => {
  const items = list.children.filter((child): child is HtmlElement => isHtmlElement(child) && child.name === "li");
  if (items.length === 0) return null;

  const parsedItems = items.map(parseListItemElement);
  const isTaskList = !ordered && (list.attribs["data-type"] === "taskList" || parsedItems.some((item) => item.isTask));

  if (isTaskList) {
    return {
      type: "taskList",
      content: parsedItems.map((item) => ({
        type: "taskItem",
        attrs: { checked: item.checked },
        content: item.content,
      })),
    };
  }

  if (ordered) {
    const start = parseSpan(list.attribs.start, 100000);
    return {
      type: "orderedList",
      ...(start > 1 ? { attrs: { start } } : {}),
      content: parsedItems.map((item) => ({ type: "listItem", content: item.content })),
    };
  }

  return {
    type: "bulletList",
    content: parsedItems.map((item) => ({ type: "listItem", content: item.content })),
  };
};

function parseCellBlocks(nodes: HtmlNode[]): JSONContent[] {
  const blocks: JSONContent[] = [];
  let inlineBuffer: HtmlNode[] = [];

  const flushInline = () => {
    if (inlineBuffer.length === 0) return;
    const onlyWhitespace = inlineBuffer.every((node) => isHtmlText(node) && !node.data.trim());
    if (!onlyWhitespace) {
      blocks.push(parseParagraphNode(inlineBuffer));
    }
    inlineBuffer = [];
  };

  for (const node of nodes) {
    if (isHtmlElement(node) && DROPPED_HTML_TAGS.has(node.name.toLowerCase())) continue;

    if (!isBlockElement(node)) {
      inlineBuffer.push(node);
      continue;
    }

    flushInline();
    const tag = node.name.toLowerCase();
    switch (tag) {
      case "p":
        blocks.push(parseParagraphNode(node.children));
        break;
      case "h1":
      case "h2":
      case "h3":
      case "h4":
      case "h5":
      case "h6": {
        const level = Number(tag.slice(1));
        const content = normalizeInlineWhitespace(parseInlineHtmlNodes(node.children));
        blocks.push({
          type: "heading",
          attrs: { level },
          ...(content.length > 0 ? { content } : {}),
        });
        break;
      }
      case "blockquote": {
        const inner = parseCellBlocks(node.children);
        blocks.push({
          type: "blockquote",
          content: inner.length > 0 ? inner : [{ type: "paragraph" }],
        });
        break;
      }
      case "ul": {
        const list = parseListElement(node, false);
        if (list) blocks.push(list);
        break;
      }
      case "ol": {
        const list = parseListElement(node, true);
        if (list) blocks.push(list);
        break;
      }
      case "pre": {
        const codeChild = node.children.find((child): child is HtmlElement => isHtmlElement(child) && child.name === "code");
        const className = codeChild?.attribs.class ?? node.attribs.class ?? "";
        const langMatch = /\blanguage-([a-z0-9_-]+)/i.exec(className);
        const text = collectHtmlText(codeChild ? codeChild.children : node.children).replace(/^\n|\n$/g, "");
        blocks.push({
          type: "codeBlock",
          ...(langMatch?.[1] ? { attrs: { language: langMatch[1] } } : {}),
          ...(text ? { content: [{ type: "text", text }] } : {}),
        });
        break;
      }
      case "hr":
        blocks.push({ type: "horizontalRule" });
        break;
      case "div":
        if (node.attribs["data-type"] === "block-math") {
          blocks.push({
            type: BLOCK_MATH_NODE_TYPE,
            attrs: { latex: node.attribs["data-latex"] ?? "" },
          });
        } else {
          blocks.push(...parseCellBlocks(node.children));
        }
        break;
      default:
        break;
    }
  }

  flushInline();
  return blocks.length > 0 ? blocks : [{ type: "paragraph" }];
}

const collectRowElements = (tableElement: HtmlElement): HtmlElement[] => {
  const rows: HtmlElement[] = [];
  for (const child of tableElement.children) {
    if (!isHtmlElement(child)) continue;
    const tag = child.name.toLowerCase();
    if (tag === "tr") {
      rows.push(child);
      continue;
    }
    if (tag === "thead" || tag === "tbody" || tag === "tfoot") {
      for (const grandChild of child.children) {
        if (isHtmlElement(grandChild) && grandChild.name.toLowerCase() === "tr") {
          rows.push(grandChild);
        }
      }
    }
  }
  return rows;
};

const findFirstTableElement = (nodes: HtmlNode[]): HtmlElement | null => {
  for (const node of nodes) {
    if (!isHtmlElement(node)) continue;
    if (node.name.toLowerCase() === "table") return node;
    const nested = findFirstTableElement(node.children);
    if (nested) return nested;
  }
  return null;
};

const parseHtmlTableElement = (tableElement: HtmlElement): JSONContent | null => {
  const rawRows = collectRowElements(tableElement)
    .map((rowElement) =>
      rowElement.children.filter(
        (cell): cell is HtmlElement =>
          isHtmlElement(cell) && (cell.name.toLowerCase() === "th" || cell.name.toLowerCase() === "td"),
      ),
    )
    .filter((cells) => cells.length > 0);

  if (rawRows.length === 0) return null;

  const totalRows = rawRows.length;
  const parsedRows: JSONContent[] = rawRows.map((cells, rowIndex) => ({
    type: "tableRow",
    content: cells.map((cell) => {
      const type = cell.name.toLowerCase() === "th" ? "tableHeader" : "tableCell";
      const colspan = parseSpan(cell.attribs.colspan, 100);
      const rowspan = parseSpan(cell.attribs.rowspan, totalRows - rowIndex);
      const align = readCellAlignFromAttrs(cell.attribs);
      const attrs: Record<string, unknown> = {};
      if (colspan > 1) attrs.colspan = colspan;
      if (rowspan > 1) attrs.rowspan = rowspan;
      if (align) attrs.align = align;
      return {
        type,
        ...(Object.keys(attrs).length > 0 ? { attrs } : {}),
        content: parseCellBlocks(cell.children),
      };
    }),
  }));

  return { type: "table", content: parsedRows };
};

export const parseHtmlTable = (tableHtml: string): JSONContent | null => {
  const nodes = parseHtmlFragment(tableHtml);
  const tableElement = findFirstTableElement(nodes);
  if (!tableElement) return null;
  return parseHtmlTableElement(tableElement);
};

const unwrapStandaloneTableElement = (nodes: HtmlNode[]): HtmlElement | null => {
  const meaningful = nodes.filter((node) => {
    if (isHtmlText(node)) {
      return node.data.replace(/\u00a0/g, " ").trim().length > 0;
    }
    if (!isHtmlElement(node)) return false;
    const tag = node.name.toLowerCase();
    return !DROPPED_HTML_TAGS.has(tag) && !METADATA_HTML_TAGS.has(tag);
  });

  if (meaningful.length !== 1) return null;
  const only = meaningful[0]!;
  if (!isHtmlElement(only)) return null;
  const tag = only.name.toLowerCase();
  if (tag === "table") return only;
  if (UNWRAPPABLE_CLIPBOARD_CONTAINERS.has(tag)) {
    return unwrapStandaloneTableElement(only.children);
  }
  return null;
};

const isImageOnlyTableElement = (tableElement: HtmlElement): boolean => {
  let hasImage = false;
  let hasCellText = false;

  const visit = (nodes: HtmlNode[], inCell: boolean) => {
    for (const node of nodes) {
      if (isHtmlText(node)) {
        if (inCell && node.data.replace(/\u00a0/g, " ").trim().length > 0) {
          hasCellText = true;
        }
        continue;
      }
      if (!isHtmlElement(node)) continue;
      const tag = node.name.toLowerCase();
      if (DROPPED_HTML_TAGS.has(tag)) continue;
      if (tag === "img" || tag === "v:imagedata" || tag === "svg") {
        hasImage = true;
      }
      visit(node.children, inCell || tag === "td" || tag === "th");
    }
  };

  visit(tableElement.children, false);
  return hasImage && !hasCellText;
};

export type ClipboardTableExtraction = {
  table: JSONContent;
  rowCount: number;
  colCount: number;
  cellCount: number;
  hasHeader: boolean;
};

/** Extract a standalone clipboard HTML table (e.g. from Excel or WPS), skipping image-only wrappers. */
export const extractClipboardTable = (html: string): ClipboardTableExtraction | null => {
  if (!html || !/<table(?:\s|>|\/)/i.test(html)) return null;
  const tableElement = unwrapStandaloneTableElement(parseHtmlFragment(html));
  if (!tableElement || isImageOnlyTableElement(tableElement)) return null;

  const table = parseHtmlTableElement(tableElement);
  const rows = Array.isArray(table?.content) ? table.content : [];
  if (!table || rows.length === 0) return null;

  let colCount = 0;
  let cellCount = 0;
  let hasHeader = false;
  for (const row of rows) {
    const cells = Array.isArray(row.content) ? row.content : [];
    cellCount += cells.length;
    let rowCols = 0;
    for (const cell of cells) {
      if (cell.type === "tableHeader") hasHeader = true;
      rowCols += parseSpan(cell.attrs?.colspan, 100);
    }
    if (rowCols > colCount) colCount = rowCols;
  }

  return {
    table,
    rowCount: rows.length,
    colCount,
    cellCount,
    hasHeader,
  };
};
