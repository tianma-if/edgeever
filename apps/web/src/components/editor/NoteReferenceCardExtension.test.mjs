import { describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { ensureTestWindowDom } from "../../lib/restore-test-global.mjs";
import {
  buildNoteReferenceCardDecorations,
  collectStandaloneNoteCardIds,
  findStandaloneNoteLinkParagraphs,
} from "./NoteReferenceCardExtension.ts";

const labels = {
  linkedNoteFallback: "引用笔记",
  loading: "正在校验笔记链接...",
  unavailable: "目标笔记不可访问",
  deleted: "目标笔记已移入回收站，不可访问",
  forbidden: "无权访问目标笔记",
  offline: "离线状态，暂无法校验链接",
  retry: "重新校验",
  remove: "移除笔记引用",
};

const createEditorWithDoc = (content) => {
  ensureTestWindowDom();
  return new Editor({
    extensions: [StarterKit],
    content,
  });
};

describe("note reference card extension", () => {
  test("detects standalone note links while ignoring inline links, external links, and list items", () => {
    const editor = createEditorWithDoc({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Roadmap", marks: [{ type: "link", attrs: { href: "#memo=memo_roadmap" } }] },
          ],
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "See " },
            { type: "text", text: "Inline Note", marks: [{ type: "link", attrs: { href: "#memo=memo_inline" } }] },
            { type: "text", text: " for details." },
          ],
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "External", marks: [{ type: "link", attrs: { href: "https://example.com" } }] },
          ],
        },
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  content: [
                    { type: "text", text: "List Note", marks: [{ type: "link", attrs: { href: "#memo=memo_list" } }] },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: "blockquote",
          content: [
            {
              type: "paragraph",
              content: [
                { type: "text", text: "  " },
                { type: "text", text: "Quoted Ref", marks: [{ type: "link", attrs: { href: "#memo=memo_quoted" } }] },
              ],
            },
          ],
        },
      ],
    });

    try {
      const matches = findStandaloneNoteLinkParagraphs(editor.state.doc);
      expect(matches.map((item) => item.memoId)).toEqual(["memo_roadmap", "memo_quoted"]);
      expect(collectStandaloneNoteCardIds(editor.state.doc)).toEqual(["memo_roadmap", "memo_quoted"]);
    } finally {
      editor.destroy();
    }
  });

  test("builds distinct decorations for valid, invalid, and offline note cards without native title tooltips", async () => {
    const editor = createEditorWithDoc({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Valid Note", marks: [{ type: "link", attrs: { href: "#memo=memo_valid" } }] },
          ],
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Deleted Note", marks: [{ type: "link", attrs: { href: "#memo=memo_deleted" } }] },
          ],
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Offline Note", marks: [{ type: "link", attrs: { href: "#memo=memo_offline" } }] },
          ],
        },
      ],
    });

    try {
      const decorations = buildNoteReferenceCardDecorations(editor.state.doc, {
        resolutions: {
          memo_valid: {
            status: "valid",
            memo: {
              id: "memo_valid",
              notebookId: "nb_work",
              title: "Valid Note",
              excerpt: "Quarterly summary",
              updatedAt: "2026-12-10T00:00:00.000Z",
            },
          },
          memo_deleted: {
            status: "invalid",
            reason: "deleted",
          },
          memo_offline: {
            status: "offline",
          },
        },
        notebookNames: new Map([["nb_work", "Work"]]),
        labels,
        editable: true,
        validationEnabled: true,
      });

      const found = decorations.find();
      const nodeDecorations = found.filter((item) => item.type?.attrs?.["data-note-card"] === "true");
      expect(nodeDecorations.map((item) => ({
        id: item.type.attrs["data-note-card-memo-id"],
        status: item.type.attrs["data-note-card-status"],
        reason: item.type.attrs["data-note-card-reason"] ?? null,
      }))).toEqual([
        { id: "memo_valid", status: "valid", reason: null },
        { id: "memo_deleted", status: "invalid", reason: "deleted" },
        { id: "memo_offline", status: "offline", reason: null },
      ]);

      const { parseHTML } = await import("linkedom");
      const { document: fakeDoc } = parseHTML("<!doctype html><html><body></body></html>");
      const fakeView = { dom: { ownerDocument: fakeDoc } };
      const widgets = found
        .filter((item) => typeof item.type?.toDOM === "function")
        .map((item) => item.type.toDOM(fakeView, () => 0));
      const html = widgets.map((el) => el.outerHTML).join("\n");

      expect(html).toContain("Work · Quarterly summary");
      expect(html).toContain("目标笔记已移入回收站，不可访问");
      expect(html).toContain("离线状态，暂无法校验链接");
      expect(html).toContain('data-note-card-action="retry"');
      expect(html).toContain('data-note-card-action="remove"');
      expect(html).not.toContain(" title=");
    } finally {
      editor.destroy();
    }
  });

  test("preserves heading anchor metadata on standalone section reference cards", async () => {
    const editor = createEditorWithDoc({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Handbook · Deployment",
              marks: [{ type: "link", attrs: { href: "#memo=memo_book&heading=Deployment" } }],
            },
          ],
        },
      ],
    });

    try {
      const matches = findStandaloneNoteLinkParagraphs(editor.state.doc);
      expect(matches).toHaveLength(1);
      expect(matches[0]).toMatchObject({ memoId: "memo_book", heading: "Deployment" });

      const decorations = buildNoteReferenceCardDecorations(editor.state.doc, {
        resolutions: {
          memo_book: {
            status: "valid",
            memo: {
              id: "memo_book",
              notebookId: "nb_docs",
              title: "Handbook",
              excerpt: "Server manual",
              updatedAt: "2026-12-10T00:00:00.000Z",
            },
          },
        },
        notebookNames: new Map([["nb_docs", "Docs"]]),
        labels,
        editable: false,
        validationEnabled: true,
      });

      const found = decorations.find();
      const nodeDecoration = found.find((item) => item.type?.attrs?.["data-note-card"] === "true");
      expect(nodeDecoration.type.attrs["data-note-card-heading"]).toBe("Deployment");

      const { parseHTML } = await import("linkedom");
      const { document: fakeDoc } = parseHTML("<!doctype html><html><body></body></html>");
      const fakeView = { dom: { ownerDocument: fakeDoc } };
      const html = found
        .filter((item) => typeof item.type?.toDOM === "function")
        .map((item) => item.type.toDOM(fakeView, () => 0).outerHTML)
        .join("\n");
      expect(html).toContain("# Deployment · Docs · Server manual");
    } finally {
      editor.destroy();
    }
  });
});
