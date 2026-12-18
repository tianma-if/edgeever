import { describe, expect, test } from "bun:test";
import {
  HTML_PREVIEW_CSP,
  HTML_PREVIEW_HEIGHT_MESSAGE_TYPE,
  HTML_PREVIEW_HEIGHT_REQUEST_TYPE,
  HTML_PREVIEW_IFRAME_SANDBOX,
  HTML_PREVIEW_MAX_AUTO_HEIGHT,
  buildHtmlPreviewSrcdoc,
  clampHtmlPreviewReportedHeight,
  normalizeHtmlPreviewMinHeight,
  parseHtmlPreviewHeightMessage,
  resolveHtmlPreviewFrameHeight,
} from "./html-preview.ts";

const REQUIRED_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
const CSP_META = `<meta http-equiv="Content-Security-Policy" content="${HTML_PREVIEW_CSP}">`;
const HEIGHT_SCRIPT = buildHtmlPreviewSrcdoc("").slice(CSP_META.length);

describe("HTML preview sandbox policy", () => {
  test("allows only inline-script execution, never same-origin", () => {
    expect(HTML_PREVIEW_IFRAME_SANDBOX).toBe("allow-scripts");
    expect(HTML_PREVIEW_IFRAME_SANDBOX).not.toContain("allow-same-origin");
    expect(HTML_PREVIEW_IFRAME_SANDBOX).not.toContain("allow-top-navigation");
    expect(HTML_PREVIEW_IFRAME_SANDBOX).not.toContain("allow-popups");
    expect(HTML_PREVIEW_IFRAME_SANDBOX).not.toContain("allow-forms");
  });

  test("denies network access and keeps required directives exact", () => {
    expect(HTML_PREVIEW_CSP).toBe(REQUIRED_CSP);
  });

  test("keeps finite height message constants and a bounded auto-height ceiling", () => {
    expect(HTML_PREVIEW_HEIGHT_MESSAGE_TYPE).toBe("edgeever:html-preview-height");
    expect(HTML_PREVIEW_HEIGHT_REQUEST_TYPE).toBe("edgeever:html-preview-height-request");
    expect(HTML_PREVIEW_MAX_AUTO_HEIGHT).toBe(100_000);
    expect(Number.isFinite(HTML_PREVIEW_MAX_AUTO_HEIGHT)).toBe(true);
    expect(HTML_PREVIEW_MAX_AUTO_HEIGHT).toBeGreaterThan(2400);
  });

  test("puts the policy before every author meta tag without changing the document source", () => {
    const html = "<!doctype html>\n<html><head><meta http-equiv=\"Content-Security-Policy\" content=\"default-src *\"><script>console.log(1)</script></head><body>Hi</body></html>";
    const srcdoc = buildHtmlPreviewSrcdoc(html);
    expect(srcdoc).toStartWith("<!doctype html><meta http-equiv=\"Content-Security-Policy\"");
    expect(srcdoc.indexOf(HTML_PREVIEW_CSP)).toBeLessThan(srcdoc.indexOf("default-src *"));
    expect(srcdoc).toContain("<script>console.log(1)</script>");
    expect(srcdoc).toContain("<html><head>");
  });

  test("handles fragments and leading whitespace without breaking their doctype", () => {
    expect(buildHtmlPreviewSrcdoc("<h1>Hello</h1>")).toStartWith("<meta http-equiv=\"Content-Security-Policy\"");
    expect(buildHtmlPreviewSrcdoc("  <!DOCTYPE html><html></html>")).toStartWith("  <!DOCTYPE html><meta http-equiv=\"Content-Security-Policy\"");
  });

  test("keeps the policy ahead of every author meta and rejects looser author policies", () => {
    const meta = '<meta http-equiv="Content-Security-Policy" content="' + HTML_PREVIEW_CSP + '">';
    const author = '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src *; script-src \'unsafe-eval\' https:">';
    const html = '<!DOCTYPE html><html><head>' + author + '<title>作者页面</title></head><body><p>正文</p></body></html>';
    const srcdoc = buildHtmlPreviewSrcdoc(html);
    expect(srcdoc).toBe('<!DOCTYPE html>' + meta + HEIGHT_SCRIPT + html.slice('<!DOCTYPE html>'.length));
    const policyIndex = srcdoc.indexOf(HTML_PREVIEW_CSP);
    expect(policyIndex).toBeGreaterThan(-1);
    expect(policyIndex).toBeLessThan(srcdoc.indexOf('<meta charset="utf-8">'));
    expect(policyIndex).toBeLessThan(srcdoc.indexOf("default-src *"));
    expect(srcdoc.indexOf("<html>")).toBeGreaterThan(policyIndex);
    expect(srcdoc).toContain("default-src *");
    expect(HTML_PREVIEW_CSP).not.toContain("unsafe-eval");
    expect(HTML_PREVIEW_CSP).not.toContain("*");
    expect(HTML_PREVIEW_CSP).not.toContain("http:");
    expect(HTML_PREVIEW_CSP).not.toContain("https:");
  });

  test("preserves author bytes verbatim after a leading doctype and handles fragments", () => {
    const meta = '<meta http-equiv="Content-Security-Policy" content="' + HTML_PREVIEW_CSP + '">';
    const html = "  <!DoCtYpE html>\n<!-- 作者注释 --><html><head><meta charset='utf-8'></head><body><p title=\"a>b\">中文 '引号' --></p><script>if (a < b && c > d) {}</script></body></html>";
    const prefix = "  <!DoCtYpE html>";
    expect(buildHtmlPreviewSrcdoc(html)).toBe(prefix + meta + HEIGHT_SCRIPT + html.slice(prefix.length));
    expect(buildHtmlPreviewSrcdoc("<h1>片段</h1>")).toBe(meta + HEIGHT_SCRIPT + "<h1>片段</h1>");
    expect(buildHtmlPreviewSrcdoc("正文 <!doctype html> 不是开头的 doctype")).toBe(meta + HEIGHT_SCRIPT + "正文 <!doctype html> 不是开头的 doctype");
    const authorMetaFirst = '<meta http-equiv="Content-Security-Policy" content="default-src *"><!doctype html><p>x</p>';
    expect(buildHtmlPreviewSrcdoc(authorMetaFirst)).toBe(meta + HEIGHT_SCRIPT + authorMetaFirst);
  });

  test("injects one bounded inline reporting script between CSP and all author bytes", () => {
    const html = '<!doctype html><html lang="zh-CN"><head><title>作者</title><script>window.authorRan = true</script></head><body><h1>正文</h1></body></html>';
    const doctype = "<!doctype html>";
    const srcdoc = buildHtmlPreviewSrcdoc(html);
    const prefix = doctype + CSP_META + HEIGHT_SCRIPT;
    expect(srcdoc).toBe(prefix + html.slice(doctype.length));

    expect(srcdoc.split(HEIGHT_SCRIPT)).toHaveLength(2);
    expect(HEIGHT_SCRIPT.match(/<script\b/g)).toHaveLength(1);
    expect(HEIGHT_SCRIPT.match(/<\/script>/g)).toHaveLength(1);
    expect(HEIGHT_SCRIPT).toStartWith("<script>");
    expect(HEIGHT_SCRIPT).toEndWith("</script>");

    const policyIndex = srcdoc.indexOf(CSP_META);
    const scriptIndex = srcdoc.indexOf(HEIGHT_SCRIPT);
    const authorIndex = srcdoc.indexOf("<html");
    expect(policyIndex).toBe(doctype.length);
    expect(scriptIndex).toBe(doctype.length + CSP_META.length);
    expect(scriptIndex).toBeLessThan(authorIndex);
    expect(srcdoc.indexOf("window.authorRan = true")).toBeGreaterThan(scriptIndex);
    expect(srcdoc.endsWith(html.slice(doctype.length))).toBe(true);
    expect(srcdoc.slice(prefix.length)).toBe(html.slice(doctype.length));
  });

  test("reports only height via postMessage and keeps the injected script off the network", () => {
    expect(HEIGHT_SCRIPT).toContain(HTML_PREVIEW_HEIGHT_MESSAGE_TYPE);
    expect(HEIGHT_SCRIPT).toContain(HTML_PREVIEW_HEIGHT_REQUEST_TYPE);
    expect(HEIGHT_SCRIPT).toContain("window.parent.postMessage({ type: TYPE, height: height }, \"*\")");
    expect(HEIGHT_SCRIPT).toContain("event.source !== window.parent");
    expect(HEIGHT_SCRIPT).toContain("send(true)");
    expect(HEIGHT_SCRIPT).toContain("ResizeObserver");
    expect(HEIGHT_SCRIPT).toContain("MutationObserver");
    expect(HEIGHT_SCRIPT).toContain("DOMContentLoaded");
    expect(HEIGHT_SCRIPT).toContain("document.fonts");
    expect(HEIGHT_SCRIPT).toContain("addEventListener(\"resize\"");
    expect(HEIGHT_SCRIPT).toContain("if ((window.innerWidth || 0) <= 0) return 0;");
    expect(HEIGHT_SCRIPT).toContain("if (scrollHeight > viewport + 1) return clampHeight(Math.max(scrollHeight, bottom));");
    expect(HEIGHT_SCRIPT).not.toContain("allow-same-origin");
    expect(HEIGHT_SCRIPT).not.toContain("allow-scripts");
    expect(HEIGHT_SCRIPT).not.toMatch(/<script\b[^>]*\bsrc\s*=/i);
    expect(HEIGHT_SCRIPT).not.toMatch(/fetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/i);
    expect(HEIGHT_SCRIPT).not.toMatch(/\beval\s*\(|new\s+Function|import\s*\(/);
    expect(HEIGHT_SCRIPT).not.toMatch(/https?:\/\//i);
    expect(HEIGHT_SCRIPT).not.toContain("innerHTML");
    expect(HEIGHT_SCRIPT).not.toContain("outerHTML");
  });
});

describe("HTML preview height normalization and message validation", () => {
  test.each([
    [100, 240], [239, 240], [240, 240], [720, 720], [900, 900],
    [239.4, 240], [900.4, 900], [900.5, 901], [2400, 2400],
    [2400.4, 2400], [2400.5, 2400], [2401, 2400], [99999, 2400],
    [-100, 240], [Number.NaN, 720], [Number.POSITIVE_INFINITY, 720],
    [Number.NEGATIVE_INFINITY, 720], [undefined, 720], [null, 720],
    ["900", 720], [{}, 720],
  ])("normalizes stored minimum height %p to %p", (height, expected) => {
    expect(normalizeHtmlPreviewMinHeight(height)).toBe(expected);
  });

  test.each([
    [0, null], [-1, null], [-100, null], [Number.NaN, null],
    [Number.POSITIVE_INFINITY, null], [Number.NEGATIVE_INFINITY, null],
    ["900", null], ["", null], [null, null], [undefined, null], [{}, null], [[], null],
    [1, 1], [0.2, 1], [720, 720], [900.4, 901], [900.5, 901],
    [HTML_PREVIEW_MAX_AUTO_HEIGHT - 0.2, HTML_PREVIEW_MAX_AUTO_HEIGHT],
    [HTML_PREVIEW_MAX_AUTO_HEIGHT, HTML_PREVIEW_MAX_AUTO_HEIGHT],
    [HTML_PREVIEW_MAX_AUTO_HEIGHT + 0.1, HTML_PREVIEW_MAX_AUTO_HEIGHT],
    [9_999_999, HTML_PREVIEW_MAX_AUTO_HEIGHT],
  ])("clamps reported height %p to %p", (value, expected) => {
    expect(clampHtmlPreviewReportedHeight(value)).toBe(expected);
  });

  test("parses only the fixed height-report message shape", () => {
    expect(parseHtmlPreviewHeightMessage({ type: HTML_PREVIEW_HEIGHT_MESSAGE_TYPE, height: 1234 })).toBe(1234);
    expect(parseHtmlPreviewHeightMessage({ type: HTML_PREVIEW_HEIGHT_MESSAGE_TYPE, height: 1234.2, extra: "ignored" })).toBe(1235);
    expect(parseHtmlPreviewHeightMessage({ type: HTML_PREVIEW_HEIGHT_MESSAGE_TYPE, height: 9_999_999 })).toBe(HTML_PREVIEW_MAX_AUTO_HEIGHT);
    expect(parseHtmlPreviewHeightMessage({ type: HTML_PREVIEW_HEIGHT_MESSAGE_TYPE, height: 0 })).toBeNull();
    expect(parseHtmlPreviewHeightMessage({ type: HTML_PREVIEW_HEIGHT_MESSAGE_TYPE, height: -50 })).toBeNull();
    expect(parseHtmlPreviewHeightMessage({ type: HTML_PREVIEW_HEIGHT_MESSAGE_TYPE, height: Number.NaN })).toBeNull();
    expect(parseHtmlPreviewHeightMessage({ type: HTML_PREVIEW_HEIGHT_MESSAGE_TYPE, height: "1234" })).toBeNull();
    expect(parseHtmlPreviewHeightMessage({ type: HTML_PREVIEW_HEIGHT_MESSAGE_TYPE })).toBeNull();
    expect(parseHtmlPreviewHeightMessage({ type: HTML_PREVIEW_HEIGHT_REQUEST_TYPE, height: 500 })).toBeNull();
    expect(parseHtmlPreviewHeightMessage({ type: "other", height: 500 })).toBeNull();
    expect(parseHtmlPreviewHeightMessage(null)).toBeNull();
    expect(parseHtmlPreviewHeightMessage(undefined)).toBeNull();
    expect(parseHtmlPreviewHeightMessage("edgeever:html-preview-height")).toBeNull();
    expect(parseHtmlPreviewHeightMessage(720)).toBeNull();
    expect(parseHtmlPreviewHeightMessage([])).toBeNull();
  });

  test("resolves frame height as the greater of stored minimum and bounded reported height", () => {
    expect(resolveHtmlPreviewFrameHeight(900, 0)).toBe(900);
    expect(resolveHtmlPreviewFrameHeight(900, null)).toBe(900);
    expect(resolveHtmlPreviewFrameHeight(900, 2000)).toBe(2000);
    expect(resolveHtmlPreviewFrameHeight(2400, 500)).toBe(2400);
    expect(resolveHtmlPreviewFrameHeight(100, 300)).toBe(300);
    expect(resolveHtmlPreviewFrameHeight(Number.NaN, 1200)).toBe(1200);
    expect(resolveHtmlPreviewFrameHeight(720, 1_000_000)).toBe(HTML_PREVIEW_MAX_AUTO_HEIGHT);
    expect(resolveHtmlPreviewFrameHeight(720, "900")).toBe(720);
    expect(resolveHtmlPreviewFrameHeight(720, 1000.2)).toBe(1001);
  });
});
