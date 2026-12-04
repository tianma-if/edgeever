import { expect, test } from "bun:test";
import { convertImportHtml } from "./html";

test("Evernote code blocks from older clients become fenced code", () => {
  const enml = `<en-note><div style="box-sizing: border-box; font-family: Monaco, Menlo, Consolas, monospace;-en-codeblock:true;">`
    + `<div>for i in range(3):</div><div>&nbsp; &nbsp; print(i * 2)</div><div>x = [a_b, *rest]</div></div></en-note>`;

  expect(convertImportHtml(enml)).toBe("```\nfor i in range(3):\n    print(i * 2)\nx = [a_b, *rest]\n```");
});

test("Evernote strikethrough is kept", () => {
  const enml = `<en-note><div><s>done</s> <del>removed</del> <strike>old</strike> `
    + `<span style="color: rgb(0, 0, 0); text-decoration: line-through;">$20</span> $15</div></en-note>`;

  expect(convertImportHtml(enml)).toBe("~~done~~ ~~removed~~ ~~old~~ ~~$20~~ $15");
});

test("nested strikethrough is marked once", () => {
  const enml = `<en-note><div><span style="text-decoration: line-through;"><s>nested</s></span></div>`
    + `<div><del><span style="text-decoration:line-through">both</span> ways</del></div></en-note>`;

  expect(convertImportHtml(enml)).toBe("~~nested~~\n\n~~both ways~~");
});
