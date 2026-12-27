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

test("Evernote nested lists stay under their parent item", () => {
  const enml = `<en-note><ol><li><div>Fruit</div></li><ul><li><div>Apple</div></li><ul><li><div>Red</div></li></ul><li><div>Pear</div></li></ul>`
    + `<li><div>Bread</div></li></ol></en-note>`;

  expect(convertImportHtml(enml).split("\n").filter(line => line.trim())).toEqual([
    "1.  Fruit", "    -   Apple", "        -   Red", "    -   Pear", "2.  Bread",
  ]);
});

test("Evernote nested checklists keep their level and state", () => {
  const enml = `<en-note><ul style="--en-todo:true;"><li style="--en-checked:false;"><div>Pack</div></li>`
    + `<ul style="--en-todo:true;"><li style="--en-checked:true;"><div>Passport</div></li></ul>`
    + `<li style="--en-checked:true;"><div>Book</div></li></ul></en-note>`;

  expect(convertImportHtml(enml).split("\n").filter(line => line.trim())).toEqual([
    "-   [ ] Pack", "    -   [x] Passport", "-   [x] Book",
  ]);
});

test("a list after an empty Evernote item does not become a code block", () => {
  const enml = `<en-note><ul><li><div><br/></div></li><ul><li><div>Apple</div></li></ul></ul></en-note>`;

  expect(convertImportHtml(enml)).toMatch(/^-   Apple$/m);
});
