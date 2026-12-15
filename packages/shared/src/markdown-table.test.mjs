import { expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import { Fragment, Slice } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { docToMarkdown, markdownToDoc } from "./content.ts";
import { createEdgeEverDocumentExtensions } from "./document-extensions.ts";
import { extractClipboardTable, parseHtmlTable, promoteFirstRowTableHeader } from "./markdown-table.ts";
import { createEdgeEverMarkdownMathematics } from "./mathematics-markdown.ts";

test("only attribute-free table cell br tokens become hard breaks, preserving the HTML boundary",()=>{
  const source='Outside <br> stays text.\n\n| Header<br>line | Other |\n| --- | --- |\n| **bold<br/>line** &lt;br&gt; `<br>` | <br onclick="bad()"><script>bad()</script> |';
  const doc=markdownToDoc(source),nodes=[];
  const walk=node=>{nodes.push(node);(node.content || []).forEach(walk);};walk(doc);
  expect(nodes.filter(node=>node.type==='hardBreak')).toHaveLength(2);
  expect(nodes.filter(node=>node.type==='text').map(node=>node.text).join('')).toContain('Outside <br> stays text.');
  expect(nodes.filter(node=>node.type==='text').map(node=>node.text).join('')).toContain('<br onclick="bad()"><script>bad()</script>');
  expect(nodes.find(node=>node.text==='<br>' && node.marks?.some(mark=>mark.type==='code'))).toBeDefined();
  const again=markdownToDoc(docToMarkdown(doc)),breaks=[];const collect=node=>{if(node.type==='hardBreak')breaks.push(node);(node.content || []).forEach(collect);};collect(again);
  expect(breaks).toHaveLength(2);
});

test("keeps unmerged tables as GFM pipe syntax while serializing merged tables as HTML and round-tripping losslessly", () => {
  const doc = {
    type: "doc",
    content: [
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Col A" }] }] },
              { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Col B" }] }] },
            ],
          },
          {
            type: "tableRow",
            content: [
              { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Plain 1" }] }] },
              { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Plain 2" }] }] },
            ],
          },
        ],
      },
      {
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              {
                type: "tableHeader",
                attrs: { colspan: 2, align: "center" },
                content: [{ type: "paragraph", content: [{ type: "text", text: "Grouped Header" }] }],
              },
            ],
          },
          {
            type: "tableRow",
            content: [
              {
                type: "tableCell",
                attrs: { rowspan: 2 },
                content: [{ type: "paragraph", content: [{ type: "text", text: "Span Row" }] }],
              },
              {
                type: "tableCell",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      { type: "text", text: "Bold", marks: [{ type: "bold" }] },
                      { type: "hardBreak" },
                      { type: "text", text: "Link", marks: [{ type: "link", attrs: { href: "https://example.com", title: null } }] },
                    ],
                  },
                  {
                    type: "taskList",
                    content: [
                      {
                        type: "taskItem",
                        attrs: { checked: true },
                        content: [{ type: "paragraph", content: [{ type: "text", text: "Done" }] }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            type: "tableRow",
            content: [
              {
                type: "tableCell",
                attrs: { align: "right" },
                content: [{ type: "paragraph", content: [{ type: "text", text: "Literal <script> & *md*" }] }],
              },
            ],
          },
        ],
      },
    ],
  };

  const markdown = docToMarkdown(doc);
  expect(markdown).toContain("| Col A   | Col B   |");
  expect(markdown).toContain('<th colspan="2" align="center">Grouped Header</th>');
  expect(markdown).toContain('<td rowspan="2">Span Row</td>');
  expect(markdown).toContain("Literal &lt;script&gt; &amp; *md*");
  expect(markdown.indexOf("<table>")).toBeGreaterThan(markdown.indexOf("| Col A"));

  const roundtripped = markdownToDoc(markdown);
  const tables = roundtripped.content.filter((node) => node.type === "table");
  expect(tables).toEqual(doc.content);
});

test("sanitizes untrusted HTML tables, clamps invalid rowspan, and ignores inline backtick <table>", () => {
  const source = [
    "Inline `<table>` stays literal.",
    "",
    '<table onclick="bad()" style="position:fixed">',
    "<colgroup><col width=\"100\"></colgroup>",
    "<tbody>",
    '<tr><th colspan="2" style="text-align: center; color: red" onclick="x()"><script>evil()</script>Title</th></tr>',
    '<tr><td rowspan="99"><a href="javascript:alert(1)">BadLink</a> <img src="javascript:alert(2)" /></td><td><a href="https://example.com">Safe</a></td></tr>',
    '<tr><td>Row 3</td></tr>',
    "</tbody>",
    "</table>",
  ].join("\n");

  const doc = markdownToDoc(source);
  expect(doc.content[0].type).toBe("paragraph");
  const table = doc.content.find((node) => node.type === "table");
  expect(table).toBeDefined();
  const header = table.content[0].content[0];
  expect(header.type).toBe("tableHeader");
  expect(header.attrs).toEqual({ colspan: 2, align: "center" });
  expect(JSON.stringify(header)).not.toContain("evil");
  const firstBodyCell = table.content[1].content[0];
  expect(firstBodyCell.attrs).toEqual({ rowspan: 2 });
  expect(JSON.stringify(firstBodyCell)).not.toContain("javascript:");
  const secondBodyCell = table.content[1].content[1];
  expect(secondBodyCell.content[0].content[0].marks[0]).toEqual({
    type: "link",
    attrs: { href: "https://example.com", title: null },
  });
});

test("keeps an HTML table with internal blank lines intact across long-note parse chunks", () => {
  const padding = Array.from({ length: 40 }, (_, i) => `Paragraph ${i}: ${"x".repeat(120)}`).join("\n\n");
  const htmlTable = [
    "<table>",
    "<tbody>",
    '<tr><td colspan="2"><pre><code class="language-ts">const a = 1;\n\nconst b = 2;</code></pre></td></tr>',
    "<tr><td>A</td><td>B</td></tr>",
    "</tbody>",
    "</table>",
  ].join("\n");

  const doc = markdownToDoc(`${padding}\n\n${htmlTable}\n\nAfter table.`);
  const table = doc.content.find((node) => node.type === "table");
  expect(table).toBeDefined();
  expect(table.content[0].content[0].attrs).toEqual({ colspan: 2 });
  expect(table.content[0].content[0].content[0]).toEqual({
    type: "codeBlock",
    attrs: { language: "ts" },
    content: [{ type: "text", text: "const a = 1;\n\nconst b = 2;" }],
  });
  expect(doc.content.at(-1).content[0].text).toBe("After table.");
});

test("extracts standalone Excel and WPS HTML tables while rejecting image-only or mixed-document HTML", () => {
  const excelHtml = `
    <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
    <head><style>td { color: red; }</style></head>
    <body>
    <table border="0" cellpadding="0" cellspacing="0">
    <!--StartFragment-->
      <col width="72" span="2" />
      <tr><td>Name</td><td>Score</td></tr>
      <tr><td>Alice<br>Class 1</td><td align="right">95</td></tr>
    <!--EndFragment-->
    </table>
    </body>
    </html>
  `;

  const extracted = extractClipboardTable(excelHtml);
  expect(extracted).not.toBeNull();
  expect(extracted?.rowCount).toBe(2);
  expect(extracted?.colCount).toBe(2);
  expect(extracted?.cellCount).toBe(4);
  expect(extracted?.hasHeader).toBe(false);
  expect(parseHtmlTable(excelHtml)).toEqual(extracted?.table);

  const promoted = promoteFirstRowTableHeader(extracted.table);
  expect(docToMarkdown({ type: "doc", content: [promoted] }).trim()).toBe([
    "| Name             | Score |",
    "| ---------------- | -----: |",
    "| Alice<br>Class 1 | 95    |",
  ].join("\n"));

  expect(extractClipboardTable('<table><tr><td><img src="https://example.com/chart.png" /></td></tr></table>')).toBeNull();
  expect(extractClipboardTable('<img src="https://example.com/photo.png" />')).toBeNull();
  expect(extractClipboardTable("<p>Intro</p><table><tr><td>A</td><td>B</td></tr></table>")).toBeNull();
});

test("keeps rowspan-across-header tables as td cells when promoting headers", () => {
  const merged = extractClipboardTable('<table><tr><td rowspan="2">Group</td><td>Item</td></tr><tr><td>Value</td></tr></table>');
  expect(merged).not.toBeNull();
  const promoted = promoteFirstRowTableHeader(merged.table);
  expect(promoted.content[0].content[0].type).toBe("tableCell");
});

test("EdgeEverTableKit transformPasted promotes row 0 outside tables and preserves cells inside tables", () => {
  const editor = new Editor({
    extensions: createEdgeEverDocumentExtensions({ mathematics: createEdgeEverMarkdownMathematics() }),
    content: { type: "doc", content: [{ type: "paragraph" }] },
  });

  try {
    const headerlessTableNode = editor.schema.nodeFromJSON({
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Name" }] }] },
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Score" }] }] },
          ],
        },
        {
          type: "tableRow",
          content: [
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "Alice" }] }] },
            { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "95" }] }] },
          ],
        },
      ],
    });
    const rawSlice = new Slice(Fragment.from(headerlessTableNode), 0, 0);
    const transformPasted = editor.extensionManager.plugins
      .map((plugin) => plugin.props.transformPasted)
      .find((fn) => typeof fn === "function");
    expect(transformPasted).toBeDefined();

    const outsideState = editor.state;
    const outsideSlice = transformPasted(rawSlice, { state: outsideState }, false);
    expect(outsideSlice.content.firstChild?.firstChild?.firstChild?.type.name).toBe("tableHeader");
    expect(transformPasted(rawSlice, { state: outsideState }, true).content.firstChild?.firstChild?.firstChild?.type.name).toBe("tableCell");

    const insideState = outsideState.apply(outsideState.tr.replaceSelection(outsideSlice));
    let bodyCellPos = -1;
    insideState.doc.descendants((node, pos) => {
      if (node.type.name === "tableCell" && node.textContent === "Alice") {
        bodyCellPos = pos + 2;
        return false;
      }
      return true;
    });
    expect(bodyCellPos).toBeGreaterThan(0);
    const insideSelectedState = insideState.apply(insideState.tr.setSelection(TextSelection.create(insideState.doc, bodyCellPos)));
    const insideSlice = transformPasted(rawSlice, { state: insideSelectedState }, false);
    expect(insideSlice.content.firstChild?.firstChild?.firstChild?.type.name).toBe("tableCell");
  } finally {
    editor.destroy();
  }
});
