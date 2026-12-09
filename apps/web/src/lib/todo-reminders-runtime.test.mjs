import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { restoreTestGlobal } from "./restore-test-global.mjs";
import {
  buildTodoReminderTriggerKey,
  clearTodoSnooze,
  collectDueTodoReminders,
  markTodoReminderFired,
  readFiredTodoReminders,
  readTodoSnoozes,
  snoozeTodoReminder,
} from "./todo-reminders-runtime.ts";

const originalLocalStorage = globalThis.localStorage;
const storageMap = new Map();
const mockStorage = {
  getItem: (key) => storageMap.get(key) ?? null,
  setItem: (key, value) => { storageMap.set(key, String(value)); },
  removeItem: (key) => { storageMap.delete(key); },
};
globalThis.localStorage = mockStorage;

const SCOPE = "test-todo-runtime";

const makeTodoItem = (overrides = {}) => ({
  todoKey: "memo-1:call alice#0",
  memoId: "memo-1",
  notebookId: "nb-1",
  memoTitle: "Weekly",
  memoRevision: 1,
  memoUpdatedAt: "2026-12-09T01:00:00.000Z",
  occurrenceIndex: 0,
  checked: false,
  rawText: "Call Alice [due:: 2026-12-09 10:30] [remind:: 2026-12-09 10:00]",
  cleanText: "Call Alice",
  due: { raw: "2026-12-09 10:30", date: "2026-12-09", time: "10:30", hasTime: true, timestampMs: new Date(2026, 11, 9, 10, 30, 0, 0).getTime() },
  remind: { raw: "2026-12-09 10:00", date: "2026-12-09", time: "10:00", hasTime: true, timestampMs: new Date(2026, 11, 9, 10, 0, 0, 0).getTime() },
  ...overrides,
});

describe("todo reminders runtime", () => {
  beforeEach(() => {
    storageMap.clear();
  });

  afterAll(() => {
    restoreTestGlobal("localStorage", originalLocalStorage, mockStorage);
  });

  test("triggers due reminders once within lookback window and skips checked or already-fired items", () => {
    const remindTime = new Date(2026, 11, 9, 10, 0, 0, 0).getTime();
    const item = makeTodoItem();
    const doneItem = makeTodoItem({ todoKey: "memo-1:done#0", checked: true });
    const ancientItem = makeTodoItem({
      todoKey: "memo-1:old#0",
      remind: { raw: "2026-12-01 10:00", date: "2026-12-01", time: "10:00", hasTime: true, timestampMs: new Date(2026, 11, 1, 10, 0, 0, 0).getTime() },
    });
    const futureItem = makeTodoItem({
      todoKey: "memo-1:future#0",
      remind: { raw: "2026-12-09 12:00", date: "2026-12-09", time: "12:00", hasTime: true, timestampMs: new Date(2026, 11, 9, 12, 0, 0, 0).getTime() },
    });

    const nowMs = remindTime + 60_000;
    const due = collectDueTodoReminders([item, doneItem, ancientItem, futureItem], {
      nowMs,
      firedRecords: readFiredTodoReminders(SCOPE),
      snoozeRecords: readTodoSnoozes(SCOPE),
    });

    expect(due).toHaveLength(1);
    expect(due[0]?.triggerKey).toBe(buildTodoReminderTriggerKey(item.todoKey, remindTime, false));

    markTodoReminderFired(SCOPE, due[0].triggerKey, nowMs);
    const secondCheck = collectDueTodoReminders([item], {
      nowMs: nowMs + 30_000,
      firedRecords: readFiredTodoReminders(SCOPE),
      snoozeRecords: readTodoSnoozes(SCOPE),
    });
    expect(secondCheck).toHaveLength(0);
  });

  test("supports snoozing and re-firing when snooze deadline elapses", () => {
    const item = makeTodoItem();
    const nowMs = new Date(2026, 11, 9, 10, 5, 0, 0).getTime();
    const snoozeUntil = snoozeTodoReminder(SCOPE, item.todoKey, 15 * 60_000, nowMs);

    expect(
      collectDueTodoReminders([item], {
        nowMs: nowMs + 5 * 60_000,
        firedRecords: readFiredTodoReminders(SCOPE),
        snoozeRecords: readTodoSnoozes(SCOPE),
      }),
    ).toHaveLength(0);

    const snoozedDue = collectDueTodoReminders([item], {
      nowMs: snoozeUntil + 1_000,
      firedRecords: readFiredTodoReminders(SCOPE),
      snoozeRecords: readTodoSnoozes(SCOPE),
    });
    expect(snoozedDue).toHaveLength(1);
    expect(snoozedDue[0]?.isSnoozed).toBe(true);

    markTodoReminderFired(SCOPE, snoozedDue[0].triggerKey, snoozeUntil + 1_000);
    clearTodoSnooze(SCOPE, item.todoKey);
    expect(readTodoSnoozes(SCOPE)).toEqual({});
  });
});
