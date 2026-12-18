import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HtmlDocumentFrame } from "./HtmlDocumentFrame.tsx";
import { HTML_PREVIEW_CSP } from "../lib/html-preview";

describe("HtmlDocumentFrame", () => {
  test("uses an opaque-origin sandbox and embeds the HTML only through srcdoc", () => {
    const source = "<!doctype html><html><body><script>document.body.dataset.ran='yes'</script><h1>Hello</h1></body></html>";
    const markup = renderToStaticMarkup(createElement(HtmlDocumentFrame, { html: source, height: 900, title: "HTML note preview" }));
    expect(markup).toContain("<iframe");
    expect(markup).toContain('sandbox="allow-scripts"');
    expect(markup).not.toContain("allow-same-origin");
    expect(markup).not.toContain("allow-top-navigation");
    expect(markup).not.toContain("allow-popups");
    expect(markup).not.toContain("allow-forms");
    expect(markup.toLowerCase()).toContain("srcdoc=");
    expect(markup).toContain("data-html-preview-iframe=\"true\"");
    expect(markup).toContain("height:900px");
    expect(markup).toContain("HTML note preview");
    expect(markup).toContain("Content-Security-Policy");
    expect(markup).not.toContain("<h1>Hello</h1>");
    expect(markup.match(/<script/gi)).toBeNull();
  });

  test("renders no dangerous innerHTML and keeps the CSP constant intact", () => {
    const markup = renderToStaticMarkup(createElement(HtmlDocumentFrame, { html: "<p>Safe</p>", height: 100, title: "Preview" }));
    expect(markup).toContain("height:240px");
    expect(markup).not.toContain("dangerouslySetInnerHTML");
    expect(HTML_PREVIEW_CSP).toContain("connect-src 'none'");
  });
  test.each([
    [100, 240], [239, 240], [240, 240], [720, 720], [900, 900],
    [239.4, 240], [900.4, 900], [900.5, 901], [2400, 2400],
    [2400.4, 2400], [2400.5, 2400], [2401, 2400], [99999, 2400],
    [-100, 240], [Number.NaN, 720], [Number.POSITIVE_INFINITY, 720],
    [Number.NEGATIVE_INFINITY, 720], [undefined, 720], [null, 720],
  ])("normalizes preview height %p to %p", (height, expected) => {
    const markup = renderToStaticMarkup(createElement(HtmlDocumentFrame, {
      html: "<p>Height</p>", height, title: "Height",
    }));
    expect(markup).toContain('style="height:' + expected + 'px"');
  });

  test("renders one sandboxed srcdoc iframe with exact attributes and escapes hostile input", () => {
    const hostile = "\"><script>parent.alert(1)</script></iframe><img src=x onerror=alert(1)>";
    const markup = renderToStaticMarkup(createElement(HtmlDocumentFrame, {
      html: hostile, height: 720, title: '" onload="x',
    }));
    expect(markup.match(/<iframe\b/g)).toHaveLength(1);
    expect(markup.match(/<\/iframe>/g)).toHaveLength(1);
    const tag = markup.match(/<iframe\b[^>]*>/)?.[0] ?? "";
    expect(tag).toContain('sandbox="allow-scripts"');
    expect(tag).toContain('referrerPolicy="no-referrer"');
    const attributeNames = Array.from(tag.matchAll(/ ([A-Za-z][A-Za-z-]*)="/g), (match) => match[1].toLowerCase());
    expect(attributeNames).toContain("srcdoc");
    expect(attributeNames).not.toContain("src");
    expect(attributeNames).not.toContain("allow");
    expect(attributeNames).not.toContain("allowfullscreen");
    expect(tag.match(/sandbox="([^"]*)"/)?.[1]).toBe("allow-scripts");
    expect(markup).not.toMatch(/<script\b/i);
    expect(markup).not.toMatch(/<img\b/i);
    expect(markup).toContain("&lt;script&gt;");
    expect(markup).toContain("&lt;/iframe&gt;");
  });

  test("keeps HTML rendering out of innerHTML and inside srcDoc only", () => {
    const source = readFileSync(new URL("./HtmlDocumentFrame.tsx", import.meta.url), "utf8");
    expect(source).not.toContain("dangerouslySetInnerHTML");
    expect(source).not.toContain("innerHTML");
    expect(source).not.toContain("outerHTML");
    expect(source).toContain("srcDoc={srcDoc}");
    expect(source).toContain("sandbox={HTML_PREVIEW_IFRAME_SANDBOX}");
    expect(source).toContain("referrerPolicy=\"no-referrer\"");
  });
});
