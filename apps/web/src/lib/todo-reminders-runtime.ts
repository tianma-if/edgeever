import type { TodoItemRecord } from "@edgeever/shared/todo-reminders";

const FIRED_STORAGE_PREFIX = "edgeever.todo-fired.v1.";
const SNOOZE_STORAGE_PREFIX = "edgeever.todo-snooze.v1.";
const DEFAULT_LOOKBACK_MS = 24 * 60 * 60 * 1000;
const MAX_FIRED_KEYS = 500;

export type DueTodoReminderTrigger = {
  item: TodoItemRecord;
  triggerKey: string;
  triggerAtMs: number;
  isSnoozed: boolean;
};

const readJsonRecord = (key: string): Record<string, number> => {
  if (typeof localStorage === "undefined") return {};
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return {};
    const clean: Record<string, number> = {};
    for (const [entryKey, value] of Object.entries(parsed)) {
      if (typeof value === "number" && Number.isFinite(value)) {
        clean[entryKey] = value;
      }
    }
    return clean;
  } catch {
    return {};
  }
};

const writeJsonRecord = (key: string, value: Record<string, number>) => {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota issues.
  }
};

export const readFiredTodoReminders = (scope: string): Record<string, number> =>
  readJsonRecord(`${FIRED_STORAGE_PREFIX}${scope}`);

export const markTodoReminderFired = (scope: string, triggerKey: string, firedAtMs = Date.now()) => {
  const existing = readFiredTodoReminders(scope);
  existing[triggerKey] = firedAtMs;
  const entries = Object.entries(existing);
  if (entries.length > MAX_FIRED_KEYS) {
    entries.sort((a, b) => a[1] - b[1]);
    const trimmed = Object.fromEntries(entries.slice(entries.length - MAX_FIRED_KEYS));
    writeJsonRecord(`${FIRED_STORAGE_PREFIX}${scope}`, trimmed);
    return;
  }
  writeJsonRecord(`${FIRED_STORAGE_PREFIX}${scope}`, existing);
};

export const readTodoSnoozes = (scope: string): Record<string, number> =>
  readJsonRecord(`${SNOOZE_STORAGE_PREFIX}${scope}`);

export const snoozeTodoReminder = (
  scope: string,
  todoKey: string,
  delayMs = 15 * 60 * 1000,
  nowMs = Date.now(),
): number => {
  const snoozeUntil = nowMs + delayMs;
  const snoozes = readTodoSnoozes(scope);
  snoozes[todoKey] = snoozeUntil;
  writeJsonRecord(`${SNOOZE_STORAGE_PREFIX}${scope}`, snoozes);
  return snoozeUntil;
};

export const clearTodoSnooze = (scope: string, todoKey: string) => {
  const snoozes = readTodoSnoozes(scope);
  if (!(todoKey in snoozes)) return;
  delete snoozes[todoKey];
  writeJsonRecord(`${SNOOZE_STORAGE_PREFIX}${scope}`, snoozes);
};

export const buildTodoReminderTriggerKey = (todoKey: string, timestampMs: number, isSnoozed = false) =>
  isSnoozed ? `${todoKey}@snooze:${timestampMs}` : `${todoKey}@${timestampMs}`;

export const collectDueTodoReminders = (
  items: TodoItemRecord[],
  options: {
    nowMs?: number;
    firedRecords?: Record<string, number>;
    snoozeRecords?: Record<string, number>;
    lookbackMs?: number;
  } = {},
): DueTodoReminderTrigger[] => {
  const nowMs = options.nowMs ?? Date.now();
  const lookbackMs = options.lookbackMs ?? DEFAULT_LOOKBACK_MS;
  const firedRecords = options.firedRecords ?? {};
  const snoozeRecords = options.snoozeRecords ?? {};
  const earliestAllowedMs = nowMs - lookbackMs;
  const triggers: DueTodoReminderTrigger[] = [];

  for (const item of items) {
    if (item.checked) continue;

    const snoozeUntil = snoozeRecords[item.todoKey];
    if (typeof snoozeUntil === "number" && Number.isFinite(snoozeUntil)) {
      if (snoozeUntil <= nowMs && snoozeUntil >= earliestAllowedMs) {
        const snoozeKey = buildTodoReminderTriggerKey(item.todoKey, snoozeUntil, true);
        if (!(snoozeKey in firedRecords)) {
          triggers.push({
            item,
            triggerKey: snoozeKey,
            triggerAtMs: snoozeUntil,
            isSnoozed: true,
          });
        }
      }
      continue;
    }

    if (!item.remind) continue;
    const remindMs = item.remind.timestampMs;
    if (remindMs > nowMs || remindMs < earliestAllowedMs) continue;

    const triggerKey = buildTodoReminderTriggerKey(item.todoKey, remindMs, false);
    if (triggerKey in firedRecords) continue;

    triggers.push({
      item,
      triggerKey,
      triggerAtMs: remindMs,
      isSnoozed: false,
    });
  }

  return triggers.sort((a, b) => a.triggerAtMs - b.triggerAtMs);
};
