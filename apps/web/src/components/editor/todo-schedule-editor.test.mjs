import { describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import { createEdgeEverDocumentExtensions } from "@edgeever/shared";
import { createEdgeEverMathematics } from "@edgeever/shared/mathematics";
import { ensureTestWindowDom } from "../../lib/restore-test-global.mjs";
import { buildTaskScheduleTransaction, readTaskScheduleFromDoc } from "./todo-schedule-editor.ts";

const createTestEditor = (content) => {
  ensureTestWindowDom();
  return new Editor({
    extensions: createEdgeEverDocumentExtensions({
      mathematics: createEdgeEverMathematics(),
    }),
    content,
  });
};

describe("todo schedule editor helpers", () => {
  test("reads and updates due/remind fields while preserving bold marks and other inline fields", () => {
    const editor = createTestEditor({
      type: "doc",
      content: [
        {
          type: "taskList",
          content: [
            {
              type: "taskItem",
              attrs: { checked: false },
              content: [
                {
                  type: "paragraph",
                  content: [
                    { type: "text", text: "重要任务", marks: [{ type: "bold" }] },
                    { type: "text", text: " [priority:: high] [due:: 2026-12-10]" },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });

    try {
      expect(readTaskScheduleFromDoc(editor.state.doc, 3)).toEqual({
        due: "2026-12-10",
        remind: null,
      });

      const tr = buildTaskScheduleTransaction(editor.state, 3, {
        due: "2026-12-12 16:00",
        remind: "2026-12-12 15:45",
      });
      expect(tr).not.toBeNull();
      editor.view.dispatch(tr);

      expect(readTaskScheduleFromDoc(editor.state.doc, 3)).toEqual({
        due: "2026-12-12 16:00",
        remind: "2026-12-12 15:45",
      });

      const json = editor.getJSON();
      const paragraphContent = json.content[0].content[0].content[0].content;
      expect(paragraphContent[0]).toEqual({ type: "text", text: "重要任务", marks: [{ type: "bold" }] });
      const fullText = paragraphContent.map((node) => node.text).join("");
      expect(fullText).toBe("重要任务 [priority:: high] [due:: 2026-12-12 16:00] [remind:: 2026-12-12 15:45]");

      const clearTr = buildTaskScheduleTransaction(editor.state, 3, {
        due: null,
        remind: null,
      });
      editor.view.dispatch(clearTr);
      const clearedText = editor.getJSON().content[0].content[0].content[0].content.map((node) => node.text).join("");
      expect(clearedText).toBe("重要任务 [priority:: high]");
    } finally {
      editor.destroy();
    }
  });
});
