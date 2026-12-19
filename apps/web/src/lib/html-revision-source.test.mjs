import { describe, expect, test } from "bun:test";
import { createHtmlDocument, serializeHtmlDocument } from "@edgeever/shared";
import { buildRevisionDiffRows } from "../../../../packages/shared/src/revision-diff.ts";
import { formatHtmlRevisionSource } from "./html-revision-source.ts";

describe("HTML revision history source formatting", () => {
  test("decodes stored HTML envelopes to the complete original source", () => {
    const source = [
      "<!doctype html>",
      "<html>",
      "<head><style>body { color: #16a06e; }</style></head>",
      "<body>",
      "  <h1>Version one</h1>",
      "  <script>",
      "    const value = '<b>not markup</b>';",
      "  </script>",
      "</body>",
      "</html>",
    ].join("\n");
    const envelope = serializeHtmlDocument(createHtmlDocument(source, 900));
    expect(formatHtmlRevisionSource(envelope)).toBe(source);
    expect(formatHtmlRevisionSource(envelope)).not.toContain("edgeever-html-v1:");
    expect(formatHtmlRevisionSource(envelope)).not.toContain("Version one\n\n");
  });

  test("diffs decoded HTML source on both sides when a script and style change", () => {
    const previous = "<!doctype html>\n<html>\n<head><style>.card{color:red}</style></head>\n<body>\n<main class=\"card\">Old</main>\n<script>const version = 1;</script>\n</body>\n</html>";
    const current = "<!doctype html>\n<html>\n<head><style>.card{color:green}</style></head>\n<body>\n<main class=\"card\">Old</main>\n<script>const version = 2;</script>\n</body>\n</html>";
    const left = formatHtmlRevisionSource(serializeHtmlDocument(createHtmlDocument(previous)));
    const right = formatHtmlRevisionSource(serializeHtmlDocument(createHtmlDocument(current)));
    const diff = buildRevisionDiffRows(left, right);

    expect(left).toBe(previous);
    expect(right).toBe(current);
    expect(diff.changed).toBe(2);
    const leftText = diff.leftRows.map((row) => row.text).join("\n");
    const rightText = diff.rightRows.map((row) => row.text).join("\n");
    expect(leftText).toContain("<style>.card{color:red}</style>");
    expect(rightText).toContain("<style>.card{color:green}</style>");
    expect(leftText).toContain("<script>const version = 1;</script>");
    expect(rightText).toContain("<script>const version = 2;</script>");
    expect(`${leftText}\n${rightText}`).not.toContain("edgeever-html-v1:");
    expect(diff.rightRows.find((row) => row.state === "changed")).toMatchObject({ lineNumber: 3, text: "<head><style>.card{color:green}</style></head>" });
  });

  test("falls back to the stripped readable projection for corrupt or non-HTML revisions", () => {
    const corrupt = "Readable fallback text\n\n<!-- edgeever-html-v1:bm90LWpzb24 -->";
    expect(formatHtmlRevisionSource(corrupt)).toBe("Readable fallback text");
    expect(formatHtmlRevisionSource(corrupt)).not.toContain("bm90LWpzb24");
    expect(formatHtmlRevisionSource("Plain old revision")).toBe("Plain old revision");
    expect(formatHtmlRevisionSource("")).toBe("");
  });
});
