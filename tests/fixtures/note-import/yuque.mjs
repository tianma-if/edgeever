import { deflateSync } from "node:zlib";
import { pack } from "it-tar";
import { TABLE_FIELD_LIMIT, TABLE_RECORD_LIMIT } from "@edgeever/shared/table";

export async function lakebookFixture(mode = "mixed") {
  const root = { uuid: "intro", type: "DOC", url: "intro", title: "Overview", level: 0 };
  const child = { uuid: "child", type: "DOC", url: "child", title: "Details", level: 1, parent_uuid: "intro" };
  const group = { uuid: "group", type: "TITLE", title: "Reports", level: 0 };
  const table = { uuid: "table", type: "DOC", url: "table", title: "Inventory", parent_uuid: "group", level: 1 };
  const empty = { uuid: "empty", type: "DOC", url: "empty", title: "Unavailable", level: 0 };
  const nodes = mode === "sheets" || mode === "tail" ? [group, table] : [root, child, group, table, empty];
  if (mode === "broken") child.parent_uuid = "absent";
  if (mode === "names") {
    root.title = "A: Notes";
    group.title = root.title;
    child.title = "_resources";
    nodes.unshift({ uuid: "reserved", type: "TITLE", title: ".git", level: 0 });
    root.parent_uuid = "reserved";
    root.level++;
    child.level++;
    group.parent_uuid = "reserved";
    group.level++;
    table.level++;
  }
  const tocYml = JSON.stringify([{ type: "META" }, ...nodes]);
  const card = (name, value) => '<card name="' + name + '" value="data:' + encodeURIComponent(JSON.stringify(value)) + '"></card>';
  let html = '<h2>Introduction</h2><p>First paragraph. <a href="https://example.invalid/kb/child">Read details</a></p>' +
    card("codeblock", { mode: "js", code: "const answer = 42;" }) +
    card("table", { html: "<table><tr><td>Key</td><td>Count</td></tr><tr><td>Alpha</td><td>17</td></tr></table>" }) +
    card("image", { src: "assets/dot.svg" }) + card("file", { url: "assets/file.txt", name: "Download" }) +
    '<a href="https://example.invalid/outside">External</a>' + card("unsupported", {});
  if (mode === "names") html = html.replace("https://example.invalid/kb/child", "/kb/child") + '<a href="1.md">Unknown</a>';
  const data = {
    0: { 0: { v: "First row" }, 1: { v: 0 }, 2: { v: { class: "select", value: ["Blue"] } } },
    2: { 0: { v: "=1+2" }, 1: { v: { class: "formula", formula: "=1+2", value: 999 } }, 2: { v: { class: "formula", formula: "=1/0" } } },
    3: { 0: { v: "00042" }, 1: { v: { class: "formula", value: 0 } }, 2: { v: { class: "formula", value: "#REF!" } } },
    4: { 0: { v: { class: "unknown" } }, 1: { v: 1.25 }, 2: { v: { class: "formula", value: false } } },
  };
  const sheets = [{ name: "Stock", data, mergeCells: {} }, { name: "Summary", data: { 0: { 0: { v: "Independent" } } } }];
  if (mode === "tail") {
    sheets[0].data[6] = { 4: { v: { class: "formula", value: null } } };
    sheets[1].data = { 0: { 0: { v: { class: "formula" } } } };
  }
  if (mode === "limits") {
    sheets[0].data = { [TABLE_RECORD_LIMIT - 1]: { [TABLE_FIELD_LIMIT - 1]: { v: 0 } } };
    sheets[1].data = { [TABLE_RECORD_LIMIT]: { 0: { v: 1 } } };
    sheets.push({ name: "Wide", data: { 0: { [TABLE_FIELD_LIMIT]: { v: 2 } } } });
  }
  const body = JSON.stringify({ format: "lakesheet", sheet: deflateSync(JSON.stringify(sheets)).toString("latin1") });
  const entries = [
    ["table.json", { doc: { slug: "table", type: "Sheet", format: "lakesheet", body } }],
    ["$meta.json", { meta: JSON.stringify({ book: { path: "https://example.invalid/kb", tocYml } }) }],
  ];
  if (mode !== "sheets" && mode !== "tail") entries.push(
    ["empty.json", { doc: { type: "Sheet", format: "lakesheet", body: "", body_draft: body } }],
    ["child.json", { doc: { type: "Doc", format: "lake", body_asl: '<p>Nested document. <a href="intro">Back</a></p>' } }],
    ["intro.json", { doc: { type: "Doc", format: "lake", body_asl: html, body_draft_asl: "<p>Secret draft</p>" } }],
    ["assets/file.txt", Buffer.from("Synthetic asset")],
    ["assets/dot.svg", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="48"><rect width="240" height="48" fill="#eef0f2"/><text x="24" y="30" font-size="16">Local image</text></svg>')],
  );
  const records = entries.map(([name, content]) => {
    const bytes = Buffer.isBuffer(content) ? content : Buffer.from(JSON.stringify(content));
    return { header: { name: "book/" + name, size: bytes.length }, body: [bytes] };
  });
  const chunks = [];
  for await (const part of pack()(records)) chunks.push(part.subarray());
  const file = new File(chunks, "Sample.lakebook");
  return [{ path: file.name, file }];
}
