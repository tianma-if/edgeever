import { describe, expect, test } from "bun:test";
import { docToMarkdown, markdownToDoc } from "./content.ts";

const codeBlock = (text, language = null) => ({ type: "codeBlock", attrs: { language }, content: [{ type: "text", text }] });
const roundTrip = (content) => markdownToDoc(docToMarkdown({ type: "doc", content })).content;

describe("code block Markdown fences", () => {
  test("a code block that contains a fence survives a save and reload", () => {
    const block = codeBlock("Intro\n\n```js\nconst a = 1;\n```\n\nOutro", "markdown");

    expect(docToMarkdown({ type: "doc", content: [block] }))
      .toBe("````markdown\nIntro\n\n```js\nconst a = 1;\n```\n\nOutro\n````");
    expect(roundTrip([block])).toEqual([block]);
  });

  test("the outer fence is longer than the longest inner one", () => {
    const block = codeBlock("`````\n````\nx\n````\n`````");
    expect(docToMarkdown({ type: "doc", content: [block] })).toStartWith("``````\n");
    expect(roundTrip([block])).toEqual([block]);
  });

  test("repeated blank lines inside a longer fence are not expanded", () => {
    const block = codeBlock("```js\na\n\n\n\nb\n```\n\n\nend", "markdown");
    expect(roundTrip([block])).toEqual([block]);
  });

  test("ordinary code keeps the three-backtick fence", () => {
    expect(docToMarkdown({ type: "doc", content: [codeBlock("echo `date` ```", "sh")] }))
      .toBe("```sh\necho `date` ```\n```");
  });
});
