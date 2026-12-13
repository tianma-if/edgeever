import { describe, expect, test } from "bun:test";
import {
  collectMemoLinkIds,
  createMemoLinkHref,
  extractDocHeadingAnchors,
  parseMemoLinkHref,
  parseMemoLinkTarget,
} from "./note-links.ts";
import { docToMarkdown, markdownToDoc } from "./content.ts";

describe("stable memo links", () => {
  test("round trips a memo id through the internal link format", () => {
    const href = createMemoLinkHref("memo/中文 1");

    expect(href).toBe("#memo=memo%2F%E4%B8%AD%E6%96%87%201");
    expect(parseMemoLinkHref(href)).toBe("memo/中文 1");
    expect(parseMemoLinkTarget(href)).toEqual({ memoId: "memo/中文 1", heading: null });
  });

  test("round trips optional heading anchors including special characters", () => {
    const href = createMemoLinkHref("memo_guide", "C++ 安装 & 配置");

    expect(href).toBe("#memo=memo_guide&heading=C%2B%2B%20%E5%AE%89%E8%A3%85%20%26%20%E9%85%8D%E7%BD%AE");
    expect(parseMemoLinkHref(href)).toBe("memo_guide");
    expect(parseMemoLinkTarget(href)).toEqual({ memoId: "memo_guide", heading: "C++ 安装 & 配置" });
    expect(createMemoLinkHref("memo_guide", "   ")).toBe("#memo=memo_guide");
    expect(parseMemoLinkTarget("#memo=memo_guide#安装")).toEqual({ memoId: "memo_guide", heading: "安装" });
  });

  test("rejects unrelated links", () => {
    expect(parseMemoLinkHref("https://example.com")).toBeNull();
    expect(parseMemoLinkHref("#memo=")).toBeNull();
    expect(parseMemoLinkTarget("#memo=&heading=intro")).toBeNull();
  });

  test("reads memo ids and headings from resolved hash URLs", () => {
    expect(parseMemoLinkHref("/#memo=memo_flow")).toBe("memo_flow");
    expect(parseMemoLinkHref("http://127.0.0.1:5173/#memo=memo_flow")).toBe("memo_flow");
    expect(parseMemoLinkHref("http://127.0.0.1:5173/#memo=memo%2F%E4%B8%AD")).toBe("memo/中");
    expect(parseMemoLinkTarget("http://127.0.0.1:5173/#memo=memo_flow&heading=%E7%AE%80%E4%BB%8B")).toEqual({
      memoId: "memo_flow",
      heading: "简介",
    });
  });

  test("restores the memo_ prefix when a model drops it from the hash", () => {
    expect(parseMemoLinkHref("#memo=04833dc5c42d4286800f13be0405f099")).toBe("memo_04833dc5c42d4286800f13be0405f099");
    expect(parseMemoLinkHref("#memo=memo_04833dc5c42d4286800f13be0405f099")).toBe("memo_04833dc5c42d4286800f13be0405f099");
    expect(parseMemoLinkTarget("#memo=04833dc5c42d4286800f13be0405f099&heading=Summary")).toEqual({
      memoId: "memo_04833dc5c42d4286800f13be0405f099",
      heading: "Summary",
    });
  });

  test("preserves memo links with and without headings in Markdown", () => {
    const markdown = "查看 [项目笔记](#memo=memo_project) 与 [部署章节](#memo=memo_project&heading=%E9%83%A8%E7%BD%B2)。";
    const doc = markdownToDoc(markdown);

    expect(doc.content[0]?.content?.[1]).toMatchObject({
      type: "text",
      text: "项目笔记",
      marks: [{ type: "link", attrs: { href: "#memo=memo_project" } }],
    });
    expect(doc.content[0]?.content?.[3]).toMatchObject({
      type: "text",
      text: "部署章节",
      marks: [{ type: "link", attrs: { href: "#memo=memo_project&heading=%E9%83%A8%E7%BD%B2" } }],
    });
    expect(docToMarkdown(doc)).toBe(markdown);
    expect(collectMemoLinkIds(doc)).toEqual(["memo_project"]);
  });

  test("extracts non-empty headings with levels from Tiptap documents", () => {
    const doc = markdownToDoc("# 简介\n\n正文\n\n##   \n\n### 安装与部署\n\n> #### 引用标题");
    expect(extractDocHeadingAnchors(doc)).toEqual([
      { level: 1, text: "简介" },
      { level: 3, text: "安装与部署" },
      { level: 4, text: "引用标题" },
    ]);
  });

  test("collects unique referenced memo ids from link marks", () => {
    const doc = markdownToDoc("[项目](#memo=memo_project) 和 [项目副本](#memo=memo_project) 及 [待办](#memo=memo_todo)");

    expect(collectMemoLinkIds(doc)).toEqual(["memo_project", "memo_todo"]);
  });
});
