import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { BlobReader, Uint8ArrayReader, Uint8ArrayWriter, ZipReader, ZipWriter } from "@zip.js/zip.js/index-native.js";
import { docToMarkdown, markdownToDoc, resolveMemoContentDoc } from "../content.ts";
import { MemoryImportIndex, NoteImportSession, rewriteImportMarkdown } from "./index.ts";

const source = new URL("../../../../tests/fixtures/note-import/docx/温室记录.docx", import.meta.url);
const modified = async (replacements, options) => {
  const reader = new ZipReader(new BlobReader(new Blob([await readFile(source)])));
  const writer = new ZipWriter(new Uint8ArrayWriter(), options);
  try {
    for (const part of await reader.getEntries()) {
      const transform = replacements[part.filename];
      if (transform === null) continue;
      const bytes = await part.getData(new Uint8ArrayWriter());
      const output = transform ? new TextEncoder().encode(transform(new TextDecoder().decode(bytes))) : bytes;
      await writer.add(part.filename, new Uint8ArrayReader(output));
    }
    return new File([await writer.close()], "sample.docx");
  } finally { await reader.close(); }
};

const body = content => xml => xml.replace(/<w:body>[\s\S]*<\/w:body>/, `<w:body>${content}</w:body>`);
const paragraph = text => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`;
const picture = '<w:p><w:r><w:pict><v:imagedata r:id="rId2"/></w:pict></w:r></w:p>';
const session = files => new NoteImportSession("docx", files.map(file => ({ path: file.name, file })), new MemoryImportIndex());

test("Word styles, outline levels and literal body text survive the real editor parser", async () => {
  const file = await modified({
    "word/styles.xml": xml => xml.replace("</w:styles>", `
      <w:style w:type="paragraph" w:styleId="3"><w:name w:val="标题 3"/></w:style>
      <w:style w:type="paragraph" w:styleId="custom"><w:basedOn w:val="3"/></w:style></w:styles>`),
    "word/document.xml": body(`
      <w:p><w:pPr><w:pStyle w:val="custom"/></w:pPr><w:r><w:t>标题</w:t></w:r></w:p>
      <w:p><w:pPr><w:outlineLvl w:val="1"/></w:pPr><w:r><w:t>Ab</w:t></w:r><w:r><w:t>cd</w:t></w:r></w:p>
      <w:p><w:r><w:t>1</w:t><w:t>. A &amp; B</w:t><w:br/><w:t>**raw**</w:t></w:r></w:p>
      ${paragraph("&lt;!-- edgeever-table-v1:value --&gt;")}
      <w:del>${paragraph("deleted")}</w:del>`),
  });
  const reader = session([file]);
  try {
    expect(await reader.scan()).toMatchObject({ errors: 0, notes: 1 });
    const [note] = await reader.index.page("note");
    const { contentMarkdown } = await reader.readNote(note.key);
    expect(contentMarkdown).not.toContain("<!--");
    expect(contentMarkdown).not.toContain("deleted");
    const blocks = markdownToDoc(contentMarkdown).content;
    expect(blocks.map(block => block.type)).toEqual(["heading", "heading", "paragraph", "paragraph"]);
    expect(blocks.slice(0, 2).map(block => block.attrs.level)).toEqual([3, 2]);
    expect(blocks[1].content[0].text).toBe("Abcd");
    expect(blocks[2].content.map(node => node.text ?? node.type)).toEqual(["1. A & B", "hardBreak", "**raw**"]);
  } finally { await reader.close(); }
});

test("one embedded picture can be referenced in text and a table cell without duplicate uploads", async () => {
  const file = await modified({ "word/document.xml": body(`${picture}
    <w:tbl><w:tr><w:tc>${paragraph("Media")}</w:tc></w:tr>
    <w:tr><w:tc>${paragraph("A | B")}${picture}${paragraph("C")}</w:tc></w:tr></w:tbl>`) });
  const reader = session([file]);
  try {
    expect(await reader.scan()).toMatchObject({ notes: 1, resources: 1, errors: 0 });
    const [note] = await reader.index.page("note");
    const [resource] = note.resources;
    expect(await reader.index.count("archiveChunk")).toBe(0);
    expect(await reader.index.count("chunk")).toBe(0);
    const bytes = await reader.readResourcePart(resource, 0, resource.byteSize);
    expect(await reader.index.count("chunk")).toBeGreaterThan(0);
    await reader.releaseNote(note);
    expect(await reader.index.count("chunk")).toBe(0);
    expect(await reader.readResourcePart(resource, 0, resource.byteSize)).toEqual(bytes);
    await reader.finishReading();
    expect(await reader.index.count("chunk")).toBe(0);
    const { contentMarkdown } = await reader.readNote(note.key);
    const url = "/api/v1/resources/embedded/blob";
    const markdown = rewriteImportMarkdown(contentMarkdown, note.references, { [note.resources[0].key]: url });
    expect(markdown).not.toContain("docx:");
    const blocks = markdownToDoc(markdown).content;
    expect(blocks[0].attrs.src).toBe(url);
    const cell = blocks[1].content[1].content[0];
    expect(cell.content.find(node => node.type === "image")?.attrs.src).toBe(url);
    expect(JSON.stringify(cell)).toContain("A | B");
    expect(JSON.stringify(cell)).toContain('"text":"C"');
  } finally { await reader.close(); }
});

test("a URL directly followed by an embedded image retains both through rewriting and editing", async () => {
  const file = await modified({
    "word/document.xml": body(picture.replace("<w:p>", "<w:p><w:r><w:t>https</w:t><w:t>://example.invalid/</w:t></w:r>")),
  });
  const reader = session([file]);
  try {
    expect(await reader.scan()).toMatchObject({ notes: 1, resources: 1, errors: 0 });
    const [note] = await reader.index.page("note");
    const { contentMarkdown } = await reader.readNote(note.key);
    const url = "/api/v1/resources/embedded/blob";
    const doc = markdownToDoc(rewriteImportMarkdown(contentMarkdown, note.references, { [note.resources[0].key]: url }));
    expect(doc.content[0].content[0].text).toBe("https://example.invalid/");
    expect(doc.content[1].attrs.src).toBe(url);
    expect(markdownToDoc(docToMarkdown(doc)).content[1].attrs.src).toBe(url);
  } finally { await reader.close(); }
});

test("external relationships and text resembling HTML or Markdown cannot embed a remote image", async () => {
  const file = await modified({
    "word/_rels/document.xml.rels": xml => xml.replace('Target="media/image1.png"', 'TargetMode="External" Target="https://example.invalid/image.png"'),
    "word/document.xml": body(picture + paragraph('![text](https://example.invalid/photo.png) &lt;img src="https://example.invalid/img.png"&gt;')),
  });
  const reader = session([file]);
  try {
    expect(await reader.scan()).toMatchObject({ notes: 1, resources: 0, warnings: 1, errors: 0 });
    expect(await reader.index.page("issue")).toMatchObject([{ code: "docxExternalImage" }]);
    const [note] = await reader.index.page("note");
    const { contentMarkdown } = await reader.readNote(note.key);
    expect(contentMarkdown).not.toContain("image.png");
    const blocks = markdownToDoc(contentMarkdown).content;
    expect(blocks.map(block => block.type)).toEqual(["paragraph"]);
    const saved = docToMarkdown({ type: "doc", content: blocks });
    expect(markdownToDoc(saved).content).toEqual(blocks);
    expect(blocks[0].content.map(node => node.text).join("")).toContain('<img src="https://example.invalid/img.png">');
  } finally { await reader.close(); }
});

test("empty documents, invalid XML, missing or unreadable images and legacy files are preflight errors", async () => {
  const files = await Promise.all([
    modified({ "word/document.xml": body("<w:p/>") }),
    modified({ "word/document.xml": xml => xml.replace(/<w:body>[\s\S]*<\/w:body>/, "") }),
    modified({ "[Content_Types].xml": xml => xml.replace("wordprocessingml.document.main+xml", "wordprocessingml.template.main+xml") }),
    modified({}, { password: crypto.randomUUID() }),
    modified({ "word/document.xml": xml => xml.slice(0, -30) }),
    modified({ "word/document.xml": xml => xml.replace("<w:document ", '<!DOCTYPE doc SYSTEM "file:///unused"><w:document ') }),
    modified({ "word/media/image1.png": null }),
    modified({ "word/media/image1.png": () => "invalid" }),
    new File([await readFile(source)], "renamed.doc"),
  ]);
  const reader = session(files);
  try {
    expect(await reader.scan()).toMatchObject({ notes: 0, resources: 0, errors: files.length });
    expect((await reader.index.page("issue")).map(issue => issue.code).sort()).toEqual([
      ...Array(6).fill("invalidDocx"), "invalidDocxImage", "missingResource", "noNotes",
    ]);
  } finally { await reader.close(); }
});

test("Word URLs retain their literal text in paragraphs and table cells without images", async () => {
  const file = await modified({
    "word/document.xml": body(
      "<w:p><w:r><w:t>htt</w:t></w:r><w:r><w:t>ps://example.org/file_name?a=1&amp;b=2#part</w:t></w:r></w:p>"
      + "<w:tbl><w:tr><w:tc>" + paragraph("URL") + "</w:tc></w:tr><w:tr><w:tc>"
      + paragraph("www.example.org/a_b#part") + "</w:tc></w:tr></w:tbl>"),
  });
  const reader = session([file]);
  try {
    expect(await reader.scan()).toMatchObject({ errors: 0, notes: 1 });
    const [note] = await reader.index.page("note");
    const doc = markdownToDoc((await reader.readNote(note.key)).contentMarkdown);
    const check = value => {
      expect(value.content[0].content[0].text).toBe("https://example.org/file_name?a=1&b=2#part");
      expect(value.content[1].content[1].content[0].content[0].content[0].text).toBe("www.example.org/a_b#part");
    };
    check(doc);
    doc.content.push({ type: "paragraph", content: [{ type: "text", text: "edited" }] });
    check(resolveMemoContentDoc(doc, docToMarkdown(doc)));
  } finally { await reader.close(); }
});
