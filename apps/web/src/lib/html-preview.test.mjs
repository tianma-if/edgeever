import { describe, expect, test } from "bun:test";
import { HTML_PREVIEW_CSP, HTML_PREVIEW_IFRAME_SANDBOX, buildHtmlPreviewSrcdoc } from "./html-preview.ts";

const REQUIRED_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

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
    expect(srcdoc).toBe('<!DOCTYPE html>' + meta + html.slice('<!DOCTYPE html>'.length));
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
    expect(buildHtmlPreviewSrcdoc(html)).toBe(prefix + meta + html.slice(prefix.length));
    expect(buildHtmlPreviewSrcdoc("<h1>片段</h1>")).toBe(meta + "<h1>片段</h1>");
    expect(buildHtmlPreviewSrcdoc("正文 <!doctype html> 不是开头的 doctype")).toBe(meta + "正文 <!doctype html> 不是开头的 doctype");
    const authorMetaFirst = '<meta http-equiv="Content-Security-Policy" content="default-src *"><!doctype html><p>x</p>';
    expect(buildHtmlPreviewSrcdoc(authorMetaFirst)).toBe(meta + authorMetaFirst);
  });
});
