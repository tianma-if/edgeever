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

  test("an empty paragraph between adjacent code blocks survives without changing either block", () => {
    const first = codeBlock("  <root>\n\t<item />\n  </root>", "xml");
    const second = codeBlock("  if (ok) {\n    return 1;\n  }", "java");
    const markdown = docToMarkdown({ type: "doc", content: [first, { type: "paragraph" }, second] });

    expect(markdown).toBe("```xml\n  <root>\n\t<item />\n  </root>\n```\n\n\n```java\n  if (ok) {\n    return 1;\n  }\n```");

    const parsed = markdownToDoc(markdown);
    expect(parsed.content.map((node) => node.type)).toEqual(["codeBlock", "paragraph", "codeBlock"]);
    expect(parsed.content[0]).toEqual(first);
    expect(parsed.content[1].content ?? []).toEqual([]);
    expect(parsed.content[2]).toEqual(second);
    expect(docToMarkdown(parsed)).toBe(markdown);
  });

  test("the outer fence is longer than the longest inner one", () => {
    const block = codeBlock("`````\n````\nx\n````\n`````");
    expect(docToMarkdown({ type: "doc", content: [block] })).toStartWith("``````\n");
    expect(roundTrip([block])).toEqual([block]);
  });

  test("a longer fence keeps the language and description", () => {
    const block = codeBlock("```js\na\n```", "markdown");
    block.attrs.title = "a `b` c";
    expect(docToMarkdown({ type: "doc", content: [block] }))
      .toBe('````markdown title="a &#96;b&#96; c"\n```js\na\n```\n````');
    expect(roundTrip([block])).toEqual([block]);
  });

  test("repeated blank lines inside a longer fence are not expanded", () => {
    const block = codeBlock("```js\na\n\n\n\nb\n```\n\n\nend", "markdown");
    expect(roundTrip([block])).toEqual([block]);
  });

  test("blank lines after backticks in the middle of a line are not expanded", () => {
    const blocks = [codeBlock("a ``` b\n\n\n\nc"), codeBlock("a `````` b"), codeBlock("a\n\n\n\nb")];
    expect(roundTrip(blocks)).toEqual(blocks);
  });

  test("an unclosed longer run or struck-through code does not expose the next block", () => {
    const code = "a\n\n\n\nb";
    for (const intro of ["Use ```` here", "~~```npm i```~~"]) {
      const doc = markdownToDoc(`${intro}\n\n\`\`\`\n${code}\n\`\`\``);
      expect(doc.content.at(-1)).toEqual(codeBlock(code));
    }
  });

  test("a long unclosed run does not slow down parsing", () => {
    for (const mark of ["`", "~"]) {
      const markdown = `x ${mark.repeat(20_000)}\n${"a".repeat(500_000)}`;
      const start = performance.now();
      markdownToDoc(markdown);
      expect(performance.now() - start).toBeLessThan(1_000);
    }
  });

  test("ordinary code keeps the three-backtick fence", () => {
    expect(docToMarkdown({ type: "doc", content: [codeBlock("echo `date` ``", "sh")] }))
      .toBe("```sh\necho `date` ``\n```");
  });
});
