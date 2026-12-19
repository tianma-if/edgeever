import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HtmlDocumentFrame } from "./HtmlDocumentFrame.tsx";
import { HTML_PREVIEW_CSP } from "../lib/html-preview";

const frameTagOf = (markup) => markup.match(/<iframe\b[^>]*>/)?.[0] ?? "";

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
    expect(markup).toContain("data-html-preview-fit=\"content\"");
    expect(markup).toContain('scrolling="no"');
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

  test("uses a layout-neutral ring instead of a border that would shrink the iframe viewport", () => {
    const markup = renderToStaticMarkup(createElement(HtmlDocumentFrame, { html: "<p>Ring</p>", height: 720, title: "Preview" }));
    const tag = frameTagOf(markup);
    expect(tag).toContain("ring-1");
    expect(tag).toContain("ring-slate-200");
    expect(tag).toContain("rounded-lg");
    expect(tag).not.toMatch(/\bborder(?:-[a-z]+)?\b/i);
    expect(tag).toContain('style="height:720px"');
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
    const tag = frameTagOf(markup);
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

  test("fills its container at 100% height without rounded corners or ring in focus fill mode", () => {
    const markup = renderToStaticMarkup(createElement(HtmlDocumentFrame, {
      html: "<!doctype html><html><body><h1>Fill</h1></body></html>", height: 720, title: "Focus preview", fit: "fill",
    }));
    const tag = frameTagOf(markup);
    expect(tag).toContain('data-html-preview-fit="fill"');
    expect(tag).not.toContain('scrolling="no"');
    expect(tag).toContain('style="height:100%"');
    expect(tag).toContain("h-full");
    expect(tag).toContain("w-full");
    expect(tag).toContain("rounded-none");
    expect(tag).toContain("ring-0");
    expect(tag).not.toContain("rounded-lg");
    expect(tag).not.toContain("ring-1");
    expect(tag).not.toContain("ring-slate-200");
    expect(markup).not.toContain('style="height:720px"');
  });

  test("lets caller classes override frame chrome through cn", () => {
    const markup = renderToStaticMarkup(createElement(HtmlDocumentFrame, {
      html: "<p>Override</p>", height: 720, title: "Override", fit: "fill", className: "custom-frame rounded-xl ring-2",
    }));
    const tag = frameTagOf(markup);
    expect(tag).toContain("custom-frame");
    expect(tag).toContain("rounded-xl");
    expect(tag).toContain("ring-2");
    expect(tag).not.toContain("rounded-none");
    expect(tag).not.toContain("ring-0");
  });

  test("keeps HTML rendering out of innerHTML and inside srcDoc only", () => {
    const source = readFileSync(new URL("./HtmlDocumentFrame.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    expect(source).not.toContain("dangerouslySetInnerHTML");
    expect(source).not.toContain("innerHTML");
    expect(source).not.toContain("outerHTML");
    expect(source).not.toContain("contentDocument");
    expect(source).toContain("srcDoc={srcDoc}");
    expect(source).toContain("sandbox={HTML_PREVIEW_IFRAME_SANDBOX}");
    expect(source).toContain("referrerPolicy=\"no-referrer\"");
  });

  test("accepts a measurement key without leaking it into iframe markup", () => {
    const markup = renderToStaticMarkup(createElement(HtmlDocumentFrame, {
      html: "<p>Keyed</p>", height: 720, title: "Keyed", measurementKey: "phone",
    }));
    expect(markup).toContain("<iframe");
    expect(markup).not.toContain("measurementKey");
  });

  test("resets the measured height and requests a fresh report when the preview layout key changes", () => {
    const source = readFileSync(new URL("./HtmlDocumentFrame.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    expect(source).toContain("measurementKey?: string | number;");
    expect(source).toContain("if (fit !== \"content\" || measurementKey === undefined) return undefined;");
    expect(source).toContain("widthResetPendingRef.current = true;");
    expect(source).toContain("previous.height === 0 ? previous : { html: htmlRef.current, height: 0 },");
    expect(source).toContain("widthResetPendingRef.current = false;");
    expect(source).toContain("requestMeasuredHeight();");
    expect(source).toContain("}, [fit, measurementKey, requestMeasuredHeight]);");
  });

  test("registers the source-checked message listener in layout, ignores null/zero-width/fill frames, resets on widen, and requests on load", () => {
    const source = readFileSync(new URL("./HtmlDocumentFrame.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
    expect(source).toContain("import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from \"react\"");
    expect(source).toContain("typeof window === \"undefined\" ? useEffect : useLayoutEffect");
    expect(source).toContain("useIsomorphicLayoutEffect(() => {");
    expect(source).toContain("if (fit !== \"content\") return undefined;");
    expect(source).toContain("window.addEventListener(\"message\", handleMessage)");
    expect(source).toContain("window.removeEventListener(\"message\", handleMessage)");
    expect(source).toContain("const frameWindow = frame?.contentWindow;");
    expect(source).toContain("if (!frameWindow || event.source !== frameWindow) return;");
    expect(source).toContain("if (widthResetPendingRef.current || frame.clientWidth <= 0) return;");
    expect(source).toContain("const nextHeight = parseHtmlPreviewHeightMessage(event.data);");
    expect(source).toContain("if (nextHeight === null) return;");
    expect(source).toContain("if (fit !== \"content\") return;");
    expect(source).toContain("iframeRef.current?.contentWindow?.postMessage({ type: HTML_PREVIEW_HEIGHT_REQUEST_TYPE }, \"*\")");
    expect(source).toContain("scrolling={fit === \"content\" ? \"no\" : undefined}");
    expect(source).toContain("onLoad={requestMeasuredHeight}");
    expect(source).toContain("setMeasurement({ html, height: 0 });");
    expect(source).toContain("}, [html]);");
    expect(source).toContain("new ResizeObserver(");
    expect(source).toContain("const WIDTH_SHRINK_RESET_THRESHOLD_PX = 18;");
    expect(source).toContain("const shrunkSignificantly = nextWidth < prevWidth - WIDTH_SHRINK_RESET_THRESHOLD_PX;");
    expect(source).toContain("observer.disconnect();");
    expect(source).toContain("const reportedHeight = measurement.html === html ? measurement.height : 0;");
    expect(source).toContain("resolveHtmlPreviewFrameHeight(height, reportedHeight)");
    expect(source).toContain("fit === \"fill\" ? \"100%\"");
    expect(source).not.toContain("allow-same-origin");
  });
});
