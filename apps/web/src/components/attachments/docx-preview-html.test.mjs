import { expect, test } from "bun:test";
import { buildDocxPreviewHtml } from "./docx-preview-html.ts";

test("keeps document styling inside a restricted preview document", () => {
  const html = buildDocxPreviewHtml("<style>.docx { color: red }</style>", "<p>Draft</p>");
  expect(html).toContain("default-src 'none'");
  expect(html).toContain("script-src 'none'");
  expect(html).toContain("connect-src 'none'");
  expect(html).toContain("img-src data:");
  expect(html).toContain("<p>Draft</p>");
});

test("disables selection inside locked DOCX previews", () => {
  const html = buildDocxPreviewHtml("<style>.docx { color: red }</style>", "<p>Draft</p>", true);
  expect(html).toContain("html,body,body *{user-select:none!important;-webkit-user-select:none!important}");
});

test("leaves selection enabled for ordinary DOCX previews", () => {
  const html = buildDocxPreviewHtml("<style>.docx { color: red }</style>", "<p>Draft</p>");
  expect(html).not.toContain("user-select:none");
});
