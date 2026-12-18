import { describe, expect, test } from "bun:test";
import { Base64 } from "js-base64";
import {
  HTML_DOCUMENT_DEFAULT_HEIGHT,
  HTML_DOCUMENT_MAX_HEIGHT,
  HTML_DOCUMENT_MAX_SOURCE_LENGTH,
  HTML_DOCUMENT_MIN_HEIGHT,
  createHtmlDocument,
  createHtmlStarter,
  getHtmlSummary,
  hasHtmlDocumentMarker,
  htmlDocumentPlainText,
  htmlFallbackMarkdown,
  parseHtmlDocument,
  serializeHtmlDocument,
  stripHtmlDocumentMarker,
} from "./index.ts";

describe("HTML note document", () => {
  test("round-trips complete HTML exactly and leaves a readable, marker-free fallback", () => {
    const html = [
      "<!doctype html>",
      "<html><head><title>Interactive page</title><style>body { color: red; }</style></head>",
      "<body><!-- edgeever-html-v1:not-the-real-marker -->",
      "<h1>Hello &amp; welcome</h1>",
      "<p>Readable *summary* text.</p>",
      "<script>window.answer = 42; /* </script> stays encoded */</script>",
      "</body></html>",
    ].join("\n");
    const document = createHtmlDocument(html, 960);
    const markdown = serializeHtmlDocument(document);
    expect(hasHtmlDocumentMarker(markdown)).toBe(true);
    expect(getHtmlSummary(markdown)).toEqual({ html: true });
    expect(getHtmlSummary("ordinary note")).toEqual({ html: false });
    expect(parseHtmlDocument(markdown)).toEqual(document);
    const fallback = htmlFallbackMarkdown(document);
    expect(fallback).toContain("Hello & welcome");
    expect(fallback).toContain("Readable \\*summary\\* text.");
    expect(fallback).not.toContain("<h1>");
    expect(fallback).not.toContain("window.answer");
    expect(fallback).not.toContain("color: red");
    expect(stripHtmlDocumentMarker(markdown)).toBe(fallback);
    expect(markdown).toContain("<!-- edgeever-html-v1:");
  });

  test("defaults to a useful height and rejects invalid source, heights, and envelopes", () => {
    expect(createHtmlDocument("<p>Default</p>").height).toBe(HTML_DOCUMENT_DEFAULT_HEIGHT);
    expect(HTML_DOCUMENT_DEFAULT_HEIGHT).toBeGreaterThanOrEqual(600);
    expect(() => createHtmlDocument("")).toThrow();
    expect(() => createHtmlDocument("<p>x</p>", HTML_DOCUMENT_MIN_HEIGHT - 1)).toThrow();
    expect(() => createHtmlDocument("<p>x</p>", HTML_DOCUMENT_MAX_HEIGHT + 1)).toThrow();
    expect(() => createHtmlDocument("<p>x</p>", 600.5)).toThrow();
    expect(parseHtmlDocument("<!-- edgeever-html-v1:not-valid-json -->")).toBeNull();
    expect(parseHtmlDocument("regular note")).toBeNull();
    expect(() => createHtmlDocument("x".repeat(HTML_DOCUMENT_MAX_SOURCE_LENGTH + 1))).toThrow();
    expect(() => createHtmlDocument("中".repeat(600_000))).toThrow("too large");
  });

  test("extracts searchable plain text without executable/style content", () => {
    const text = htmlDocumentPlainText("<style>.x{}</style><script>alert(1)</script><h1>A &amp; B</h1><p>第二段</p>");
    expect(text).toContain("A & B");
    expect(text).toContain("第二段");
    expect(text).not.toContain("alert");
    expect(text).not.toContain(".x");
  });

  test("keeps unclosed scripts, styles, and template content out of plain text", () => {
    const text = htmlDocumentPlainText("<h1>Kept</h1><script>const secret = 1</script><style>.closed{}</style><p>Tail</p><script>alert(2)");
    expect(text).toContain("Kept");
    expect(text).toContain("Tail");
    expect(text).not.toContain("secret");
    expect(text).not.toContain(".closed");
    expect(text).not.toContain("alert(2)");
    expect(htmlDocumentPlainText("<p>Visible</p><style>.unclosed{color:red}")).toBe("Visible");
    expect(htmlDocumentPlainText("<p>Visible</p><template><span>hidden</span>")).toBe("Visible");
    expect(htmlDocumentPlainText("<p>Before</p><svg><text>shape label</text></svg><p>After</p>")).toBe("Before\nAfter");
  });

  test("round-trips a large inline-script document without attachment resources", () => {
    const html = `<!doctype html><html><head><style>.card{display:block}</style></head><body><h1>大文档</h1><script>const payload = ${JSON.stringify("x".repeat(132_000))};</script></body></html>`;
    const document = createHtmlDocument(html, 840);
    const markdown = serializeHtmlDocument(document);
    expect(markdown.length).toBeGreaterThan(132_000);
    expect(parseHtmlDocument(markdown)).toEqual(document);
    expect(markdown).not.toContain("res_");
  });

  test("starter HTML escapes localized text", () => {
    const html = createHtmlStarter("A < B", "Tom & Jerry");
    expect(html).toContain("A &lt; B");
    expect(html).toContain("Tom &amp; Jerry");
    expect(parseHtmlDocument(serializeHtmlDocument(createHtmlDocument(html)))).not.toBeNull();
  });

  test("round-trips uppercase doctypes, Chinese, quotes, marker-shaped comments, and comment closers exactly", () => {
    const html = [
      "<!DOCTYPE HTML>",
      "<html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><title>标题 \"引号\" & '单引号'</title></head>",
      "<body><!-- edgeever-html-v1:not-the-real-marker -->",
      "<p data-attr=\"a --> b\">正文：中文、引号、emoji 🍜、--&gt;、&amp; &lt;</p>",
      "<script>const fake = \"<!-- edgeever-html-v1:fake -->\";</script>",
      "</body></html>",
    ].join("\n");
    const document = createHtmlDocument(html, 1000);
    const markdown = serializeHtmlDocument(document);
    expect(markdown.match(/<!-- edgeever-html-v1:/g)).toHaveLength(1);
    expect(markdown.slice(markdown.lastIndexOf("<!--"))).toBe(
      `<!-- edgeever-html-v1:${Base64.encodeURI(JSON.stringify(document))} -->`,
    );
    expect(markdown).not.toContain("const fake");
    expect(markdown).not.toContain("data-attr");
    expect(markdown).not.toContain("not-the-real-marker");
    const fallback = htmlFallbackMarkdown(document);
    expect(fallback).toContain("正文：中文、引号、emoji 🍜");
    expect(fallback).not.toContain("-->");
    expect(parseHtmlDocument(markdown)).toEqual(document);
  });

  test("rejects malformed base64, JSON, schema versions, and field shapes while defaulting optional fields", () => {
    const envelope = (value) => `<!-- edgeever-html-v1:${Base64.encodeURI(JSON.stringify(value))} -->`;
    expect(parseHtmlDocument("<!-- edgeever-html-v1:abc=def -->")).toBeNull();
    expect(parseHtmlDocument("<!-- edgeever-html-v1:!!!! -->")).toBeNull();
    expect(parseHtmlDocument(`<!-- edgeever-html-v1:${Base64.encodeURI("{not-json")} -->`)).toBeNull();
    expect(parseHtmlDocument(envelope(null))).toBeNull();
    expect(parseHtmlDocument(envelope({ schemaVersion: 2, html: "<p>x</p>", height: 720 }))).toBeNull();
    expect(parseHtmlDocument(envelope({ schemaVersion: "1", html: "<p>x</p>", height: 720 }))).toBeNull();
    expect(parseHtmlDocument(envelope({ schemaVersion: 1, html: "", height: 720 }))).toBeNull();
    expect(parseHtmlDocument(envelope({ schemaVersion: 1, html: 42, height: 720 }))).toBeNull();
    for (const height of [239, 2401, 720.5, "720", null]) {
      expect(parseHtmlDocument(envelope({ schemaVersion: 1, html: "<p>x</p>", height }))).toBeNull();
    }
    expect(parseHtmlDocument(envelope({ html: "<p>默认</p>" }))).toEqual({
      schemaVersion: 1,
      html: "<p>默认</p>",
      height: HTML_DOCUMENT_DEFAULT_HEIGHT,
    });
    expect(parseHtmlDocument(envelope({ schemaVersion: 1, html: "<p>x</p>", height: 240, extra: "ignored" }))).toEqual({
      schemaVersion: 1,
      html: "<p>x</p>",
      height: 240,
    });
    expect(createHtmlDocument("<p>x</p>", HTML_DOCUMENT_MIN_HEIGHT).height).toBe(HTML_DOCUMENT_MIN_HEIGHT);
    expect(createHtmlDocument("<p>x</p>", HTML_DOCUMENT_MAX_HEIGHT).height).toBe(HTML_DOCUMENT_MAX_HEIGHT);
    for (const height of [Number.NaN, Number.POSITIVE_INFINITY, "720"]) {
      expect(() => createHtmlDocument("<p>x</p>", height)).toThrow();
    }
  });

  test("enforces the encoded envelope size guard at the exact boundary", () => {
    const largestChineseSource = "中".repeat(374_986);
    const document = createHtmlDocument(largestChineseSource, HTML_DOCUMENT_DEFAULT_HEIGHT);
    const markdown = serializeHtmlDocument(document);
    expect(parseHtmlDocument(markdown)).toEqual(document);

    const oneCodePointTooLarge = { schemaVersion: 1, html: "中".repeat(374_987), height: HTML_DOCUMENT_DEFAULT_HEIGHT };
    expect(() => createHtmlDocument(oneCodePointTooLarge.html, oneCodePointTooLarge.height)).toThrow("too large");
    expect(() => serializeHtmlDocument(oneCodePointTooLarge)).toThrow("too large");
    expect(parseHtmlDocument(`<!-- edgeever-html-v1:${"A".repeat(1_500_001)} -->`)).toBeNull();

    const largestAsciiSource = "x".repeat(HTML_DOCUMENT_MAX_SOURCE_LENGTH);
    expect(createHtmlDocument(largestAsciiSource).html).toHaveLength(HTML_DOCUMENT_MAX_SOURCE_LENGTH);
    expect(() => createHtmlDocument("x".repeat(HTML_DOCUMENT_MAX_SOURCE_LENGTH + 1))).toThrow();
  });

  test("reads a single mid-body marker and strips markers for display; write guards reject duplicates", () => {
    const first = createHtmlDocument("<p>第一页</p>", 720);
    const second = createHtmlDocument("<p>第二页</p>", 840);
    const markerOf = (document) => serializeHtmlDocument(document).match(/<!-- edgeever-html-v1:[A-Za-z0-9_-]+ -->/)[0];
    const firstMarker = markerOf(first);
    const secondMarker = markerOf(second);

    const middle = `前缀正文\n\n${firstMarker}\n\n后缀正文`;
    expect(hasHtmlDocumentMarker(middle)).toBe(true);
    expect(getHtmlSummary(middle)).toEqual({ html: true });
    expect(parseHtmlDocument(middle)).toEqual(first);
    expect(stripHtmlDocumentMarker(middle)).toBe("前缀正文\n\n\n\n后缀正文");

    const multiple = `甲\n\n${firstMarker}\n\n乙\n\n${secondMarker}\n\n丙`;
    // These low-level helpers are also used for display/sanitising; every write path rejects notes with more than one marker.
    expect(parseHtmlDocument(multiple)).toEqual(first);
    expect(stripHtmlDocumentMarker(multiple)).toBe("甲\n\n\n\n乙\n\n\n\n丙");
    expect(stripHtmlDocumentMarker(multiple)).not.toContain("edgeever-html-v1");

    expect(hasHtmlDocumentMarker(null)).toBe(false);
    expect(hasHtmlDocumentMarker(undefined)).toBe(false);
    expect(getHtmlSummary(null)).toEqual({ html: false });
    expect(hasHtmlDocumentMarker("普通正文提到 edgeever-html-v1 但没有注释标记")).toBe(false);
  });

  test("drops closed and unclosed raw-text blocks and comments from plain text and fallback Markdown", () => {
    const closed = htmlDocumentPlainText(
      "<p>可见</p><SCRIPT>closedScript()</SCRIPT><style>.closedStyle{}</style>"
      + "<noscript>closedNoScript</noscript><template><p>closedTemplate</p></template>"
      + "<svg><text>closedSvg</text></svg><p>尾部</p>",
    );
    expect(closed).toBe("可见\n尾部");
    for (const secret of ["closedScript", "closedStyle", "closedNoScript", "closedTemplate", "closedSvg"]) {
      expect(closed).not.toContain(secret);
    }

    const cases = [
      ["<p>正文</p><script>const leakedScript = 1;", "正文", "leakedScript"],
      ["<p>正文</p><style>.leakedStyle { color: red }", "正文", "leakedStyle"],
      ["<p>正文</p><svg><text>leakedSvg</text>", "正文", "leakedSvg"],
      ["<p>正文</p><!-- 未闭合注释 leakedComment", "正文", "leakedComment"],
      ["<p>正文</p><script>hidden()</script><p>中段</p><style>.tailStyle{}", "正文\n中段", "tailStyle"],
    ];
    for (const [source, expected, secret] of cases) {
      const text = htmlDocumentPlainText(source);
      expect(text).toBe(expected);
      expect(text).not.toContain(secret);
      expect(htmlFallbackMarkdown({ html: source })).toBe(expected);
    }

    expect(htmlFallbackMarkdown({ html: "<script>only()</script>" })).toBe("");
    expect(serializeHtmlDocument(createHtmlDocument("<script>only()</script>"))).toMatch(
      /^<!-- edgeever-html-v1:[A-Za-z0-9_-]+ -->$/,
    );
  });

  test("requires exact marker spacing across has/parse/strip and strips unclosed markers", () => {
    const canonical = serializeHtmlDocument(createHtmlDocument("<p>Exact</p>", 720));
    const encoded = canonical.match(/<!-- edgeever-html-v1:([A-Za-z0-9_-]+) -->/)?.[1];
    expect(encoded).toBeTruthy();

    for (const variant of [
      `<!--edgeever-html-v1:${encoded}-->`,
      `<!--  edgeever-html-v1:${encoded} -->`,
      `<!-- edgeever-html-v1:${encoded}-->`,
      `<!-- edgeever-html-v1:${encoded}  -->`,
      `<!--\nedgeever-html-v1:${encoded}\n-->`,
      `<!-- edgeever-html-v1:${encoded}\n-->`,
    ]) {
      expect(hasHtmlDocumentMarker(variant)).toBe(variant.startsWith("<!-- edgeever-html-v1:"));
      expect(parseHtmlDocument(variant)).toBeNull();
      if (!variant.startsWith("<!-- edgeever-html-v1:")) {
        expect(stripHtmlDocumentMarker(`keep\n\n${variant}`)).toBe(`keep\n\n${variant}`);
      }
    }

    const unclosed = `Readable prefix\n\n<!-- edgeever-html-v1:${encoded}`;
    expect(hasHtmlDocumentMarker(unclosed)).toBe(true);
    expect(parseHtmlDocument(unclosed)).toBeNull();
    expect(stripHtmlDocumentMarker(unclosed)).toBe("Readable prefix");
  });
});
