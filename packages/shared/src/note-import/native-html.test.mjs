import { describe, expect, test } from "bun:test";
import { createHtmlDocument, parseHtmlDocument, serializeHtmlDocument, HTML_DOCUMENT_MAX_SOURCE_LENGTH } from "../html.ts";
import { MemoryImportIndex } from "./index-store.ts";
import { NoteImportSession } from "./session.ts";
import { importsIntoNotebook } from "./types.ts";

const createSession = (files, index = new MemoryImportIndex()) =>
  new NoteImportSession("html", files.map(({ path, file }) => ({ path, file })), index);

describe("native HTML import", () => {
  test("imports .html and .htm files as canonical HTML notes with exact source", async () => {
    const source = [
      "<!DOCTYPE html>",
      "<html lang=\"zh-CN\">",
      "<head><style>body { color: #16a06e; }</style></head>",
      "<body>",
      "  <h1>原始页面 &amp; 标题</h1>",
      "  <!-- edgeever-html-v1:not-a-real-envelope -->",
      "  <script>",
      "    if (1 < 2) console.log('keep exact source');",
      "  </script>",
      "</body>",
      "</html>",
    ].join("\r\n");
    const legacy = "<p>Legacy .htm page</p>";
    const index = new MemoryImportIndex();
    const session = createSession([
      { path: "Landing.HTML", file: new File([source], "Landing.HTML") },
      { path: "legacy.htm", file: new File([legacy], "legacy.htm") },
    ], index);
    try {
      expect(importsIntoNotebook("html")).toBe(true);
      expect(await session.scan()).toMatchObject({ format: "html", notes: 2, notebooks: 0, resources: 0, errors: 0, warnings: 0 });
      const notes = await index.page("note");
      expect(notes.map((note) => ({ path: note.path, title: note.title, resources: note.resources, references: note.references }))).toEqual([
        { path: "Landing.HTML", title: "Landing", resources: [], references: undefined },
        { path: "legacy.htm", title: "legacy", resources: [], references: undefined },
      ]);
      const first = await session.readNote(notes[0].key);
      const second = await session.readNote(notes[1].key);
      expect(first.note.resources).toEqual([]);
      expect(first.note.references).toBeUndefined();
      expect(first.contentMarkdown).toBe(serializeHtmlDocument(createHtmlDocument(source)));
      expect(second.contentMarkdown).toBe(serializeHtmlDocument(createHtmlDocument(legacy)));
      expect(parseHtmlDocument(first.contentMarkdown)).toEqual({ schemaVersion: 1, html: source, height: 720 });
      expect(parseHtmlDocument(second.contentMarkdown)).toEqual({ schemaVersion: 1, html: legacy, height: 720 });
      expect(first.contentMarkdown).not.toContain("<h1>原始页面");
      expect(first.contentMarkdown).toContain("<!-- edgeever-html-v1:");
    } finally {
      await session.close();
    }
  });

  test("strips a UTF-8 BOM without changing the rest of the HTML source", async () => {
    const source = "<!doctype html>\n<html><body><p>Keep  spacing and & entities</p></body></html>";
    const session = createSession([{ path: "bom.html", file: new File([`\uFEFF${source}`], "bom.html") }]);
    try {
      expect(await session.scan()).toMatchObject({ notes: 1, errors: 0 });
      const [note] = await session.index.page("note");
      const document = await session.readNote(note.key);
      expect(parseHtmlDocument(document.contentMarkdown)).toEqual({ schemaVersion: 1, html: source, height: 720 });
    } finally {
      await session.close();
    }
  });

  test("reports invalidHtml for empty, oversized, unreadable and unsupported files while keeping valid notes", async () => {
    const unreadable = {
      name: "unreadable.html",
      size: 10,
      slice() { throw new Error("read failed"); },
    };
    const oversizedSource = `<p>${"x".repeat(HTML_DOCUMENT_MAX_SOURCE_LENGTH)}</p>`;
    const oversizedEnvelope = `<p>${"字".repeat(520_000)}</p>`;
    const index = new MemoryImportIndex();
    const session = createSession([
      { path: "valid.html", file: new File(["<p>valid</p>"], "valid.html") },
      { path: "empty.html", file: new File([""], "empty.html") },
      { path: "whitespace.htm", file: new File(["  \n\t "], "whitespace.htm") },
      { path: "too-many-characters.html", file: new File([oversizedSource], "too-many-characters.html") },
      { path: "too-large-envelope.htm", file: new File([oversizedEnvelope], "too-large-envelope.htm") },
      { path: "notes.txt", file: new File(["<p>wrong extension</p>"], "notes.txt") },
      { path: "unreadable.html", file: unreadable },
    ], index);
    try {
      expect(await session.scan()).toMatchObject({ notes: 1, notebooks: 0, resources: 0, errors: 6, warnings: 0 });
      const issues = await index.page("issue", 0, 20);
      expect(issues.map((issue) => issue.severity)).toEqual(Array(6).fill("error"));
      expect(issues.map((issue) => issue.code)).toEqual(Array(6).fill("invalidHtml"));
      expect(issues.map((issue) => issue.path).sort()).toEqual([
        "empty.html",
        "notes.txt",
        "too-large-envelope.htm",
        "too-many-characters.html",
        "unreadable.html",
        "whitespace.htm",
      ]);
      const [note] = await index.page("note");
      expect(note.path).toBe("valid.html");
      expect((await session.readNote(note.key)).contentMarkdown).toBe(serializeHtmlDocument(createHtmlDocument("<p>valid</p>")));
    } finally {
      await session.close();
    }
  });
});
