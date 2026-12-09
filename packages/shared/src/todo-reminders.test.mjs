import { describe, expect, test } from "bun:test";
import {
  classifyTodoStatus,
  compareTodoItems,
  computeReminderValue,
  extractInlineTodoSchedule,
  extractTodoItemsFromDoc,
  extractTodoItemsFromMarkdown,
  extractTodoItemsFromMemo,
  parseTodoDateTime,
  toggleTaskItemCheckedInDoc,
  upsertTaskInlineSchedule,
} from "./todo-reminders.ts";

describe("todo reminders parser & helpers", () => {
  test("parses valid date-only and date-time values in local time and rejects invalid calendar dates", () => {
    const dateOnly = parseTodoDateTime("2026-12-10");
    expect(dateOnly).not.toBeNull();
    expect(dateOnly?.hasTime).toBe(false);
    expect(dateOnly?.raw).toBe("2026-12-10");
    expect(new Date(dateOnly.timestampMs).getHours()).toBe(23);
    expect(new Date(dateOnly.timestampMs).getMinutes()).toBe(59);

    const dateTime = parseTodoDateTime("2026-12-10 14:30");
    expect(dateTime).not.toBeNull();
    expect(dateTime?.hasTime).toBe(true);
    expect(dateTime?.date).toBe("2026-12-10");
    expect(dateTime?.time).toBe("14:30");

    expect(parseTodoDateTime("2026-02-30")).toBeNull();
    expect(parseTodoDateTime("2026-12-10 25:00")).toBeNull();
    expect(parseTodoDateTime("not-a-date")).toBeNull();
  });

  test("computes reminder offset cleanly across day boundaries", () => {
    expect(computeReminderValue("2026-12-10 00:10", 15)).toBe("2026-12-09 23:55");
    expect(computeReminderValue("2026-12-10", 60)).toBe("2026-12-10 08:00");
  });

  test("extracts and upserts due/remind fields while keeping other inline fields intact", () => {
    const parsed = extractInlineTodoSchedule("提交周报 [priority:: high] [due:: 2026-12-10 18:00] [remind:: 2026-12-10 17:45]");
    expect(parsed.cleanText).toBe("提交周报 [priority:: high]");
    expect(parsed.due?.raw).toBe("2026-12-10 18:00");
    expect(parsed.remind?.raw).toBe("2026-12-10 17:45");

    expect(
      upsertTaskInlineSchedule("提交周报 [priority:: high] [due:: 2026-12-10]", {
        due: "2026-12-11 10:00",
        remind: "2026-12-11 09:45",
      }),
    ).toBe("提交周报 [priority:: high] [due:: 2026-12-11 10:00] [remind:: 2026-12-11 09:45]");

    expect(
      upsertTaskInlineSchedule("提交周报 [due:: 2026-12-11 10:00] [remind:: 2026-12-11 09:45]", {
        due: null,
        remind: null,
      }),
    ).toBe("提交周报");
  });

  test("extracts task items from Tiptap doc, skipping code blocks and inline code", () => {
    const doc = {
      type: "doc",
      content: [
        {
          type: "codeBlock",
          content: [{ type: "text", text: "- [ ] fake [due:: 2026-12-10]" }],
        },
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
                    { type: "text", text: "准备汇报 " },
                    { type: "text", text: "`ignored`", marks: [{ type: "code" }] },
                    { type: "text", text: " [due:: 2026-12-10 15:00] [remind:: 2026-12-10 14:45]" },
                  ],
                },
                {
                  type: "taskList",
                  content: [
                    {
                      type: "taskItem",
                      attrs: { checked: true },
                      content: [{ type: "paragraph", content: [{ type: "text", text: "子任务 [due:: 2026-12-09]" }] }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const items = extractTodoItemsFromDoc(doc);
    expect(items).toHaveLength(2);
    expect(items[0]?.cleanText).toBe("准备汇报");
    expect(items[0]?.checked).toBe(false);
    expect(items[0]?.due?.raw).toBe("2026-12-10 15:00");
    expect(items[0]?.remind?.raw).toBe("2026-12-10 14:45");
    expect(items[1]?.cleanText).toBe("子任务");
    expect(items[1]?.checked).toBe(true);

    const toggled = toggleTaskItemCheckedInDoc(doc, 0, true);
    expect(toggled.changed).toBe(true);
    expect(extractTodoItemsFromDoc(toggled.doc)[0]?.checked).toBe(true);
    expect(extractTodoItemsFromDoc(toggled.doc)[1]?.checked).toBe(true);
  });

  test("extracts markdown task items outside code fences", () => {
    const md = [
      "```md",
      "- [ ] code fence task [due:: 2026-12-10]",
      "```",
      "- [ ] 真实待办 [due:: 2026-12-12 09:00]",
      "- [x] 已完成待办 [remind:: 2026-12-08 10:00]",
    ].join("\n");

    const items = extractTodoItemsFromMarkdown(md);
    expect(items).toHaveLength(2);
    expect(items[0]?.cleanText).toBe("真实待办");
    expect(items[0]?.checked).toBe(false);
    expect(items[1]?.cleanText).toBe("已完成待办");
    expect(items[1]?.checked).toBe(true);
  });

  test("classifies and sorts overdue, today, upcoming, unscheduled, and completed tasks", () => {
    const nowMs = new Date(2026, 11, 9, 10, 0, 0, 0).getTime();
    const memoBase = {
      id: "memo_1",
      notebookId: "nb_1",
      title: "Work",
      revision: 3,
      updatedAt: "2026-12-09T02:00:00.000Z",
    };
    const items = extractTodoItemsFromMemo({
      ...memoBase,
      contentMarkdown: [
        "- [x] Done [due:: 2026-12-09 09:00]",
        "- [ ] Later [due:: 2026-12-11]",
        "- [ ] Overdue [due:: 2026-12-08 18:00]",
        "- [ ] Today all day [due:: 2026-12-09]",
        "- [ ] Plain task",
      ].join("\n"),
    });

    expect(items.map((item) => classifyTodoStatus(item, nowMs))).toEqual([
      "completed",
      "upcoming",
      "overdue",
      "today",
      "unscheduled",
    ]);

    const sorted = [...items].sort((a, b) => compareTodoItems(a, b, nowMs));
    expect(sorted.map((item) => item.cleanText)).toEqual([
      "Overdue",
      "Today all day",
      "Later",
      "Plain task",
      "Done",
    ]);
  });
});
