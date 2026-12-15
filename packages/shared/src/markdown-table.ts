import type {
  JSONContent,
  MarkdownLexerConfiguration,
  MarkdownParseHelpers,
  MarkdownParseResult,
  MarkdownRendererHelpers,
  MarkdownToken,
  RenderContext,
} from "@tiptap/core";
import { isAllowedUri } from "@tiptap/extension-link";
import { TableKit } from "@tiptap/extension-table";
import { Fragment, type Node as ProseMirrorNode, Slice } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { isInTable } from "@tiptap/pm/tables";
import { normalizeAttachmentByteSize } from "./attachment-metadata";
import { EMPTY_EXTERNAL_LINK_NODE_TYPE } from "./empty-external-link";
import { FILE_ATTACHMENT_NODE_TYPE, resolveFileDisplayMode } from "./file-attachment";
import { alignedImageToHtml, parseHtmlImageWidth, parseImageAlignment } from "./image-alignment";
import { parseImageWidth } from "./image-display";
import { getImageLink } from "./image-link";
import { openBlockSource } from "./markdown-block-start";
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
type TableAlign = "left" | "center" | "right";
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

// GFM cells use <br> for line breaks, including our own table serializer.
// Recognize only this attribute-free token inside cells; arbitrary HTML and
// literal tags inside text/code keep the normal Markdown safety boundary.
const cellTokens = (tokens: MarkdownToken[]): MarkdownToken[] => tokens.map((token) =>
  token.type === "html" && /^<br\s*\/?>$/i.test(token.raw || "")
    ? { type: "br", raw: token.raw }
    : token.tokens ? { ...token, tokens: cellTokens(token.tokens) } : token,
);

const escapeHtmlText = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

const escapeHtmlAttr = (value: string) =>
  escapeHtmlText(value).replaceAll('"', "&quot;");

const htmlAttribute = (name: string, value: string) => `${name}="${escapeHtmlAttr(value)}"`;

const parseSpan = (value: unknown, max: number): number => {
  const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.min(Math.trunc(parsed), max);
};

const parseTableAlign = (value: unknown): TableAlign | null => {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return normalized === "left" || normalized === "center" || normalized === "right" ? normalized : null;
};

const readCellAlignFromAttrs = (attribs: Record<string, string>): TableAlign | null => {
  const style = attribs.style ?? "";
  const styleMatch = /(?:^|;)\s*text-align\s*:\s*([a-z]+)/i.exec(style);
  return parseTableAlign(styleMatch?.[1] ?? attribs.align);
};

const isAllowedCellHref = (value: unknown): value is string => {
  if (typeof value !== "string") return false;
  const href = value.trim();
  // oxlint-disable-next-line no-control-regex -- rejects URLs with control characters or whitespace
  if (!href || /[\u0000-\u0020]/.test(href)) return false;
  if (/^(?:javascript|vbscript|data):/i.test(href)) return false;
  if (href.startsWith("#") || (href.startsWith("/") && !href.startsWith("//"))) return true;
  return Boolean(isAllowedUri(href));
};

const supportedImageSource = (value: unknown): value is string => {
  if (typeof value !== "string") return false;
  const source = value.trim();
  // oxlint-disable-next-line no-control-regex -- rejects image sources with control characters or whitespace
  if (!source || /[\u0000-\u0020]/.test(source)) return false;
  return /^(?:https?:\/\/|edgeever-resource:\/\/|edgeever-staged:\/\/|\/(?!\/))/i.test(source);
};

const hasMergedTableCells = (node: JSONContent): boolean => {
  const rows = Array.isArray(node.content) ? node.content : [];
  return rows.some((row) => {
    const cells = Array.isArray(row.content) ? row.content : [];
    return cells.some((cell) =>
      parseSpan(cell.attrs?.colspan, 100) > 1 || parseSpan(cell.attrs?.rowspan, 500) > 1,
    );
  });
};

const collectPlainText = (node: JSONContent | undefined): string => {
  if (!node) return "";
  if (typeof node.text === "string") return node.text;
  if (!Array.isArray(node.content)) return "";
  return node.content.map((child) => collectPlainText(child)).join("");
};

const serializeImageToHtml = (node: JSONContent): string => {
  const src = typeof node.attrs?.src === "string" ? node.attrs.src.trim() : "";
  if (!supportedImageSource(src)) return "";
  if (parseImageAlignment(node.attrs?.alignment)) return alignedImageToHtml(node);

  const attrs = [htmlAttribute("src", src)];
  const alt = typeof node.attrs?.alt === "string" ? node.attrs.alt : "";
  const title = typeof node.attrs?.title === "string" ? node.attrs.title : "";
  const width = parseImageWidth(node.attrs?.width);
  const link = getImageLink(node.attrs?.link);
  if (alt) attrs.push(htmlAttribute("alt", alt));
  if (title) attrs.push(htmlAttribute("title", title));
  if (width !== null) attrs.push(htmlAttribute("width", `${width}%`));
  if (link) {
    attrs.push(htmlAttribute("data-image-link-href", link.href));
    if (link.title) attrs.push(htmlAttribute("data-image-link-title", link.title));
  }
  const img = `<img ${attrs.join(" ")} />`;
  return link && isAllowedCellHref(link.href)
    ? `<a ${htmlAttribute("href", link.href)}${link.title ? ` ${htmlAttribute("title", link.title)}` : ""}>${img}</a>`
    : img;
};

const serializeTextWithMarks = (node: JSONContent): string => {
  let html = escapeHtmlText(typeof node.text === "string" ? node.text : "");
  const marks = Array.isArray(node.marks) ? node.marks : [];
  const hasCode = marks.some((mark) => mark.type === "code");
  const hasUnderline = marks.some((mark) => mark.type === "underline");
  const hasStrike = marks.some((mark) => mark.type === "strike");
  const hasItalic = marks.some((mark) => mark.type === "italic");
  const hasBold = marks.some((mark) => mark.type === "bold");
  const linkMark = marks.find((mark) => mark.type === "link" && isAllowedCellHref(mark.attrs?.href));

  if (hasCode) html = `<code>${html}</code>`;
  if (hasUnderline) html = `<u>${html}</u>`;
  if (hasStrike) html = `<s>${html}</s>`;
  if (hasItalic) html = `<em>${html}</em>`;
  if (hasBold) html = `<strong>${html}</strong>`;
  if (linkMark) {
    const href = String(linkMark.attrs?.href ?? "").trim();
    const title = typeof linkMark.attrs?.title === "string" ? linkMark.attrs.title : "";
    html = `<a ${htmlAttribute("href", href)}${title ? ` ${htmlAttribute("title", title)}` : ""}>${html}</a>`;
  }
  return html;
};

const serializeInlineNodes = (nodes: JSONContent[] | undefined): string => {
  if (!Array.isArray(nodes) || nodes.length === 0) return "";
  return nodes.map((node) => {
    switch (node.type) {
      case "text":
        return serializeTextWithMarks(node);
      case "hardBreak":
        return "<br>";
      case "inlineMath":
        return `<span ${htmlAttribute("data-type", "inline-math")} ${htmlAttribute("data-latex", String(node.attrs?.latex ?? ""))}></span>`;
      case "image":
        return serializeImageToHtml(node);
      case EMPTY_EXTERNAL_LINK_NODE_TYPE: {
        const href = node.attrs?.href;
        if (!isAllowedCellHref(href)) return "";
        const title = typeof node.attrs?.title === "string" && node.attrs.title
          ? ` ${htmlAttribute("title", node.attrs.title)}`
          : "";
        return `<a ${htmlAttribute("href", href.trim())}${title} data-edgeever-empty-link="true"></a>`;
      }
      case PDF_ATTACHMENT_NODE_TYPE: {
        const attrs = [
          htmlAttribute("data-type", "edgeever-pdf-attachment"),
          htmlAttribute("data-pdf-url", String(node.attrs?.url ?? "")),
          htmlAttribute("data-pdf-label", String(node.attrs?.label ?? "PDF")),
          htmlAttribute("data-pdf-name", String(node.attrs?.filename ?? "")),
          htmlAttribute("data-pdf-mime-type", String(node.attrs?.mimeType ?? "application/pdf")),
          htmlAttribute("data-pdf-display-mode", resolvePdfDisplayMode(node.attrs?.displayMode)),
        ];
        const byteSize = normalizeAttachmentByteSize(node.attrs?.byteSize);
        if (byteSize !== null) attrs.push(htmlAttribute("data-pdf-byte-size", String(byteSize)));
        return `<span ${attrs.join(" ")}></span>`;
      }
      case FILE_ATTACHMENT_NODE_TYPE: {
        const attrs = [
          htmlAttribute("data-type", "edgeever-file-attachment"),
          htmlAttribute("data-file-url", String(node.attrs?.url ?? "")),
          htmlAttribute("data-file-label", String(node.attrs?.label ?? "Attachment")),
          htmlAttribute("data-file-name", String(node.attrs?.filename ?? "")),
          htmlAttribute("data-file-mime-type", String(node.attrs?.mimeType ?? "")),
          htmlAttribute("data-file-display-mode", resolveFileDisplayMode(node.attrs?.displayMode)),
        ];
        const byteSize = normalizeAttachmentByteSize(node.attrs?.byteSize);
        if (byteSize !== null) attrs.push(htmlAttribute("data-file-byte-size", String(byteSize)));
        return `<span ${attrs.join(" ")}></span>`;
      }
      default:
        return escapeHtmlText(collectPlainText(node));
    }
  }).join("");
};

const serializeListItemBlocks = (blocks: JSONContent[] | undefined): string => {
  if (!Array.isArray(blocks) || blocks.length === 0) return "";
  if (blocks.length === 1 && blocks[0]?.type === "paragraph") {
    return serializeInlineNodes(blocks[0].content);
  }
  return blocks.map((block) => serializeBlockNode(block)).join("");
};

const serializeBlockNode = (node: JSONContent): string => {
  switch (node.type) {
    case "paragraph":
      return `<p>${serializeInlineNodes(node.content)}</p>`;
    case "heading": {
      const level = parseSpan(node.attrs?.level, 6);
      return `<h${level}>${serializeInlineNodes(node.content)}</h${level}>`;
    }
    case "blockquote":
      return `<blockquote>${(node.content ?? []).map(serializeBlockNode).join("")}</blockquote>`;
    case "bulletList":
      return `<ul>${(node.content ?? []).map((item) => `<li>${serializeListItemBlocks(item.content)}</li>`).join("")}</ul>`;
    case "orderedList": {
      const start = parseSpan(node.attrs?.start, 100000);
      const startAttr = start > 1 ? ` ${htmlAttribute("start", String(start))}` : "";
      return `<ol${startAttr}>${(node.content ?? []).map((item) => `<li>${serializeListItemBlocks(item.content)}</li>`).join("")}</ol>`;
    }
    case "taskList":
      return `<ul data-type="taskList">${(node.content ?? []).map((item) => {
        const checked = item.attrs?.checked === true ? "true" : "false";
        return `<li data-type="taskItem" data-checked="${checked}">${serializeListItemBlocks(item.content)}</li>`;
      }).join("")}</ul>`;
    case "codeBlock": {
      const lang = typeof node.attrs?.language === "string" ? node.attrs.language.trim() : "";
      const classAttr = lang ? ` ${htmlAttribute("class", `language-${lang}`)}` : "";
      return `<pre><code${classAttr}>${escapeHtmlText(collectPlainText(node))}</code></pre>`;
    }
    case "horizontalRule":
      return "<hr>";
    case BLOCK_MATH_NODE_TYPE:
      return `<div ${htmlAttribute("data-type", "block-math")} ${htmlAttribute("data-latex", String(node.attrs?.latex ?? ""))}></div>`;
    case "image":
      return serializeImageToHtml(node);
    default: {
      const text = collectPlainText(node);
      return text ? `<p>${escapeHtmlText(text)}</p>` : "";
    }
  }
};

const serializeCellContent = (cell: JSONContent): string => {
  const blocks = Array.isArray(cell.content) ? cell.content : [];
  if (blocks.length === 0) return "";
  if (blocks.length === 1 && blocks[0]?.type === "paragraph") {
    return serializeInlineNodes(blocks[0].content);
  }
  return blocks.map(serializeBlockNode).join("");
};

const serializeRowHtml = (row: JSONContent): string => {
  const cells = Array.isArray(row.content) ? row.content : [];
  const renderedCells = cells.map((cell) => {
    const tag = cell.type === "tableHeader" ? "th" : "td";
    const attrs: string[] = [];
    const colspan = parseSpan(cell.attrs?.colspan, 100);
    const rowspan = parseSpan(cell.attrs?.rowspan, 500);
    const align = parseTableAlign(cell.attrs?.align);
    if (colspan > 1) attrs.push(htmlAttribute("colspan", String(colspan)));
    if (rowspan > 1) attrs.push(htmlAttribute("rowspan", String(rowspan)));
    if (align) attrs.push(htmlAttribute("align", align));
    const attrPrefix = attrs.length > 0 ? ` ${attrs.join(" ")}` : "";
    return `<${tag}${attrPrefix}>${serializeCellContent(cell)}</${tag}>`;
  });
  return `<tr>${renderedCells.join("")}</tr>`;
};

const isHeaderOnlyRow = (row: JSONContent): boolean => {
  const cells = Array.isArray(row.content) ? row.content : [];
  return cells.length > 0 && cells.every((cell) => cell.type === "tableHeader");
};

export const renderMergedTableHtml = (node: JSONContent): string => {
  const rows = Array.isArray(node.content) ? node.content : [];
  if (rows.length === 0) return "";

  let headerCount = 0;
  while (headerCount < rows.length && isHeaderOnlyRow(rows[headerCount]!)) {
    headerCount += 1;
  }

  const sections: string[] = [];
  if (headerCount > 0) {
    sections.push(`<thead>\n${rows.slice(0, headerCount).map(serializeRowHtml).join("\n")}\n</thead>`);
  }
  if (headerCount < rows.length) {
    sections.push(`<tbody>\n${rows.slice(headerCount).map(serializeRowHtml).join("\n")}\n</tbody>`);
  }
  return `<table>\n${sections.join("\n")}\n</table>`;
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

const findBalancedTableHtml = (source: string): { raw: string; tableHtml: string } | null => {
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

/** Promote row 0 to header cells for headerless unmerged-header tables so GFM Markdown stays clean. */
export const promoteFirstRowTableHeader = (tableNode: JSONContent): JSONContent => {
  if (tableNode.type !== "table") return tableNode;
  const rows = Array.isArray(tableNode.content) ? tableNode.content : [];
  if (rows.length === 0) return tableNode;

  const hasHeader = rows.some((row) =>
    Array.isArray(row.content) && row.content.some((cell) => cell.type === "tableHeader"),
  );
  if (hasHeader) return tableNode;

  const firstRow = rows[0]!;
  const firstCells = Array.isArray(firstRow.content) ? firstRow.content : [];
  if (firstCells.length === 0) return tableNode;
  if (firstCells.some((cell) => parseSpan(cell.attrs?.rowspan, 500) > 1)) return tableNode;

  return {
    ...tableNode,
    content: [
      {
        ...firstRow,
        content: firstCells.map((cell) =>
          cell.type === "tableCell" ? { ...cell, type: "tableHeader" } : cell,
        ),
      },
      ...rows.slice(1),
    ],
  };
};

const promoteFirstRowTableHeaderInProseMirror = (tableNode: ProseMirrorNode): ProseMirrorNode => {
  const { schema } = tableNode.type;
  const headerType = schema.nodes.tableHeader;
  const cellType = schema.nodes.tableCell;
  if (!headerType || !cellType || tableNode.childCount === 0) return tableNode;

  let hasHeader = false;
  tableNode.descendants((node) => {
    if (node.type === headerType) {
      hasHeader = true;
      return false;
    }
    return node.type.name === "tableRow";
  });
  if (hasHeader) return tableNode;

  const firstRow = tableNode.firstChild!;
  if (firstRow.type.name !== "tableRow" || firstRow.childCount === 0) return tableNode;
  for (let index = 0; index < firstRow.childCount; index += 1) {
    if (Number(firstRow.child(index).attrs.rowspan ?? 1) > 1) return tableNode;
  }

  const promotedCells: ProseMirrorNode[] = [];
  for (let index = 0; index < firstRow.childCount; index += 1) {
    const cell = firstRow.child(index);
    promotedCells.push(
      cell.type === cellType
        ? headerType.create(cell.attrs, cell.content, cell.marks)
        : cell,
    );
  }
  const rows: ProseMirrorNode[] = [firstRow.type.create(firstRow.attrs, promotedCells, firstRow.marks)];
  for (let index = 1; index < tableNode.childCount; index += 1) {
    rows.push(tableNode.child(index));
  }
  return tableNode.type.create(tableNode.attrs, rows, tableNode.marks);
};

const mapFragmentTables = (
  fragment: Fragment,
  transformTable: (tableNode: ProseMirrorNode) => ProseMirrorNode,
): Fragment => {
  let changed = false;
  const children: ProseMirrorNode[] = [];
  for (let index = 0; index < fragment.childCount; index += 1) {
    const child = fragment.child(index);
    if (child.type.name === "table") {
      const nextTable = transformTable(child);
      if (nextTable !== child) changed = true;
      children.push(nextTable);
      continue;
    }
    if (!child.isLeaf && child.childCount > 0) {
      const nextContent = mapFragmentTables(child.content, transformTable);
      if (nextContent !== child.content) {
        changed = true;
        children.push(child.copy(nextContent));
        continue;
      }
    }
    children.push(child);
  }
  return changed ? Fragment.fromArray(children) : fragment;
};

const TABLE_PASTE_HEADER_PLUGIN_KEY = new PluginKey("edgeeverTablePasteHeader");

const createTablePasteHeaderPlugin = () =>
  new Plugin({
    key: TABLE_PASTE_HEADER_PLUGIN_KEY,
    props: {
      transformPasted(slice, view, plainText) {
        if (plainText || isInTable(view.state)) return slice;
        const nextContent = mapFragmentTables(slice.content, promoteFirstRowTableHeaderInProseMirror);
        if (nextContent === slice.content) return slice;
        return new Slice(nextContent, slice.openStart, slice.openEnd);
      },
    },
  });

export const EdgeEverTableKit = TableKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map((extension) => {
      if (extension.name !== "table") return extension;
      const parentParseMarkdown = extension.config.parseMarkdown!;
      const parentRenderMarkdown = extension.config.renderMarkdown!;
      const parentTokenizer = extension.config.markdownTokenizer!;
      return extension.extend({
        addProseMirrorPlugins() {
          const parentPlugins = (this as { parent?: () => Plugin[] }).parent?.() ?? [];
          return [...parentPlugins, createTablePasteHeaderPlugin()];
        },
        parseMarkdown(token: MarkdownToken, helpers: MarkdownParseHelpers): MarkdownParseResult {
          const htmlTable = (token as MarkdownToken & { htmlTable?: JSONContent }).htmlTable;
          if (htmlTable) {
            return htmlTable;
          }
          const cell = (value: { tokens: MarkdownToken[] }) => ({ ...value, tokens: cellTokens(value.tokens) });
          return parentParseMarkdown.call(this as never, {
            ...token,
            header: token.header?.map(cell),
            rows: token.rows?.map((row: Array<{ tokens: MarkdownToken[] }>) => row.map(cell)),
          }, helpers);
        },
        renderMarkdown(node: JSONContent, helpers: MarkdownRendererHelpers, context: RenderContext): string {
          if (hasMergedTableCells(node)) {
            return renderMergedTableHtml(node);
          }
          return parentRenderMarkdown.call(this as never, node, helpers, context);
        },
        markdownTokenizer: {
          name: parentTokenizer.name,
          level: parentTokenizer.level,
          start(src: string) {
            const pipeStart = typeof parentTokenizer.start === "function" ? parentTokenizer.start(src) : -1;
            if (pipeStart === 0) return 0;
            const open = openBlockSource(src);
            const htmlMatch = /^[ ]{0,3}<table(?:\s|>)/im.exec(open);
            const htmlStart = htmlMatch ? htmlMatch.index : -1;
            if (pipeStart < 0) return htmlStart;
            return htmlStart < 0 ? pipeStart : Math.min(pipeStart, htmlStart);
          },
          tokenize(src: string, tokens: MarkdownToken[], helper: MarkdownLexerConfiguration) {
            const htmlBlock = findBalancedTableHtml(src);
            if (htmlBlock) {
              const htmlTable = parseHtmlTable(htmlBlock.tableHtml);
              if (htmlTable) {
                return {
                  type: "table",
                  raw: htmlBlock.raw,
                  htmlTable,
                };
              }
            }
            return parentTokenizer.tokenize.call(this, src, tokens, helper);
          },
        },
      });
    });
  },
});
