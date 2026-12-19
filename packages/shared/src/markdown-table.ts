import type {
  JSONContent,
  MarkdownLexerConfiguration,
  MarkdownParseHelpers,
  MarkdownParseResult,
  MarkdownRendererHelpers,
  MarkdownToken,
  RenderContext,
} from "@tiptap/core";
import { TableKit } from "@tiptap/extension-table";
import { Fragment, type Node as ProseMirrorNode, Slice } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { isInTable } from "@tiptap/pm/tables";
import { openBlockSource } from "./markdown-block-start";
import {
  extractClipboardTable,
  findBalancedTableHtml,
  parseHtmlTable,
  type ClipboardTableExtraction,
} from "./markdown-table-parse";
import {
  hasMergedTableCells,
  parseSpan,
  renderMergedTableHtml,
} from "./markdown-table-serialize";

export { extractClipboardTable, parseHtmlTable, renderMergedTableHtml };
export type { ClipboardTableExtraction };

// GFM cells use <br> for line breaks, including our own table serializer.
// Recognize only this attribute-free token inside cells; arbitrary HTML and
// literal tags inside text/code keep the normal Markdown safety boundary.
const cellTokens = (tokens: MarkdownToken[]): MarkdownToken[] => tokens.map((token) =>
  token.type === "html" && /^<br\s*\/?>$/i.test(token.raw || "")
    ? { type: "br", raw: token.raw }
    : token.tokens ? { ...token, tokens: cellTokens(token.tokens) } : token,
);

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
