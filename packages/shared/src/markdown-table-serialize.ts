import type { JSONContent } from "@tiptap/core";
import { isAllowedUri } from "@tiptap/extension-link";
import { normalizeAttachmentByteSize } from "./attachment-metadata";
import { EMPTY_EXTERNAL_LINK_NODE_TYPE } from "./empty-external-link";
import { FILE_ATTACHMENT_NODE_TYPE, resolveFileDisplayMode } from "./file-attachment";
import { alignedImageToHtml, parseImageAlignment } from "./image-alignment";
import { parseImageWidth } from "./image-display";
import { getImageLink } from "./image-link";
import { BLOCK_MATH_NODE_TYPE } from "./mathematics-markdown";
import { PDF_ATTACHMENT_NODE_TYPE, resolvePdfDisplayMode } from "./pdf-attachment";

export type TableAlign = "left" | "center" | "right";

export const escapeHtmlText = (value: string) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");

export const escapeHtmlAttr = (value: string) =>
  escapeHtmlText(value).replaceAll('"', "&quot;");

export const htmlAttribute = (name: string, value: string) => `${name}="${escapeHtmlAttr(value)}"`;

export const parseSpan = (value: unknown, max: number): number => {
  const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return 1;
  return Math.min(Math.trunc(parsed), max);
};

export const parseTableAlign = (value: unknown): TableAlign | null => {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return normalized === "left" || normalized === "center" || normalized === "right" ? normalized : null;
};

export const isAllowedCellHref = (value: unknown): value is string => {
  if (typeof value !== "string") return false;
  const href = value.trim();
  // oxlint-disable-next-line no-control-regex -- rejects URLs with control characters or whitespace
  if (!href || /[\u0000-\u0020]/.test(href)) return false;
  if (/^(?:javascript|vbscript|data):/i.test(href)) return false;
  if (href.startsWith("#") || (href.startsWith("/") && !href.startsWith("//"))) return true;
  return Boolean(isAllowedUri(href));
};

export const supportedImageSource = (value: unknown): value is string => {
  if (typeof value !== "string") return false;
  const source = value.trim();
  // oxlint-disable-next-line no-control-regex -- rejects image sources with control characters or whitespace
  if (!source || /[\u0000-\u0020]/.test(source)) return false;
  return /^(?:https?:\/\/|edgeever-resource:\/\/|edgeever-staged:\/\/|\/(?!\/))/i.test(source);
};

export const hasMergedTableCells = (node: JSONContent): boolean => {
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
