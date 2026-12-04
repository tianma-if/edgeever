import { expect, test } from "bun:test";
import { convertImportHtml } from "./html";

test("Evernote code blocks from older clients become fenced code", () => {
  const enml = `<en-note><div style="box-sizing: border-box; font-family: Monaco, Menlo, Consolas, monospace;-en-codeblock:true;">`
    + `<div>for i in range(3):</div><div>&nbsp; &nbsp; print(i * 2)</div><div>x = [a_b, *rest]</div></div></en-note>`;

  expect(convertImportHtml(enml)).toBe("```\nfor i in range(3):\n\u00a0 \u00a0 print(i * 2)\nx = [a_b, *rest]\n```");
});
