import type { TiptapDoc, TiptapNode, TiptapTextNode } from "./content";

export type ParsedTodoDateTime = {
  raw: string;
  date: string;
  time: string | null;
  hasTime: boolean;
  timestampMs: number;
};

export type ExtractedDocTodoItem = {
  occurrenceIndex: number;
  checked: boolean;
  rawText: string;
  cleanText: string;
  due: ParsedTodoDateTime | null;
  remind: ParsedTodoDateTime | null;
};

export type TodoItemRecord = ExtractedDocTodoItem & {
  todoKey: string;
  memoId: string;
  notebookId: string;
  memoTitle: string | null;
  memoRevision: number;
  memoUpdatedAt: string;
};

export type TodoScheduleStatus = "completed" | "overdue" | "today" | "upcoming" | "unscheduled";

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATE_TIME_RE = /^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})$/;
const TODO_INLINE_FIELD_RE = /\[(due|remind)::\s*([^\]]*?)\]/gi;
const MARKDOWN_TASK_RE = /^\s*(?:[-*+]\s+)\[([ xX])\]\s*(.*)$/;
const FENCE_RE = /^\s*(`{3,}|~{3,})/;

const pad2 = (value: number) => String(value).padStart(2, "0");

export const formatLocalDateString = (date: Date): string =>
  `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

export const formatLocalTimeString = (date: Date): string =>
  `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;

export const formatTodoScheduleValue = (date: string, time?: string | null): string => {
  const cleanDate = date.trim();
  const cleanTime = time?.trim() ?? "";
  return cleanTime ? `${cleanDate} ${cleanTime}` : cleanDate;
};

export const parseTodoDateTime = (
  rawValue: string,
  options?: { defaultHour?: number; defaultMinute?: number; defaultSecond?: number; defaultMs?: number },
): ParsedTodoDateTime | null => {
  const trimmed = rawValue.trim();
  if (!trimmed) return null;

  const timeMatch = DATE_TIME_RE.exec(trimmed);
  if (timeMatch) {
    const year = Number(timeMatch[1]);
    const month = Number(timeMatch[2]);
    const day = Number(timeMatch[3]);
    const hour = Number(timeMatch[4]);
    const minute = Number(timeMatch[5]);
    if (hour > 23 || minute > 59) return null;
    const candidate = new Date(year, month - 1, day, hour, minute, 0, 0);
    if (
      candidate.getFullYear() !== year
      || candidate.getMonth() !== month - 1
      || candidate.getDate() !== day
      || candidate.getHours() !== hour
      || candidate.getMinutes() !== minute
    ) {
      return null;
    }
    const date = `${timeMatch[1]}-${timeMatch[2]}-${timeMatch[3]}`;
    const time = `${timeMatch[4]}:${timeMatch[5]}`;
    return {
      raw: `${date} ${time}`,
      date,
      time,
      hasTime: true,
      timestampMs: candidate.getTime(),
    };
  }

  const dateMatch = DATE_ONLY_RE.exec(trimmed);
  if (!dateMatch) return null;
  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = options?.defaultHour ?? 23;
  const minute = options?.defaultMinute ?? 59;
  const second = options?.defaultSecond ?? 59;
  const ms = options?.defaultMs ?? 999;
  const candidate = new Date(year, month - 1, day, hour, minute, second, ms);
  if (
    candidate.getFullYear() !== year
    || candidate.getMonth() !== month - 1
    || candidate.getDate() !== day
  ) {
    return null;
  }
  const date = `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`;
  return {
    raw: date,
    date,
    time: null,
    hasTime: false,
    timestampMs: candidate.getTime(),
  };
};

export const computeReminderValue = (dueValue: string, offsetMinutes: number): string | null => {
  const parsed = parseTodoDateTime(dueValue, {
    defaultHour: 9,
    defaultMinute: 0,
    defaultSecond: 0,
    defaultMs: 0,
  });
  if (!parsed) return null;
  const reminderDate = new Date(parsed.timestampMs - offsetMinutes * 60_000);
  return `${formatLocalDateString(reminderDate)} ${formatLocalTimeString(reminderDate)}`;
};

export const extractInlineTodoSchedule = (
  text: string,
): { cleanText: string; due: ParsedTodoDateTime | null; remind: ParsedTodoDateTime | null } => {
  let due: ParsedTodoDateTime | null = null;
  let remind: ParsedTodoDateTime | null = null;
  const cleanText = text
    .replace(TODO_INLINE_FIELD_RE, (full, rawKey: string, rawVal: string) => {
      const key = rawKey.toLowerCase();
      if (key === "due") {
        const parsed = parseTodoDateTime(rawVal, { defaultHour: 23, defaultMinute: 59, defaultSecond: 59, defaultMs: 999 });
        if (parsed) {
          due = parsed;
          return "";
        }
      } else if (key === "remind") {
        const parsed = parseTodoDateTime(rawVal, { defaultHour: 9, defaultMinute: 0, defaultSecond: 0, defaultMs: 0 });
        if (parsed) {
          remind = parsed;
          return "";
        }
      }
      return full;
    })
    .replace(/\s{2,}/g, " ")
    .trim();

  return { cleanText, due, remind };
};

export const upsertTaskInlineSchedule = (
  text: string,
  schedule: { due?: string | null; remind?: string | null },
): string => {
  const updateDue = schedule.due !== undefined;
  const updateRemind = schedule.remind !== undefined;

  let stripped = text.replace(TODO_INLINE_FIELD_RE, (full, rawKey: string) => {
    const key = rawKey.toLowerCase();
    if (key === "due" && updateDue) return "";
    if (key === "remind" && updateRemind) return "";
    return full;
  });

  stripped = stripped.replace(/\s{2,}/g, " ").trim();

  const additions: string[] = [];
  if (updateDue && schedule.due?.trim()) {
    additions.push(`[due:: ${schedule.due.trim()}]`);
  }
  if (updateRemind && schedule.remind?.trim()) {
    additions.push(`[remind:: ${schedule.remind.trim()}]`);
  }

  if (!additions.length) return stripped;
  return stripped ? `${stripped} ${additions.join(" ")}` : additions.join(" ");
};

const isCodeTextNode = (node: TiptapTextNode) =>
  Boolean(node.marks?.some((mark) => mark.type === "code"));

const collectParagraphText = (node: TiptapNode | TiptapTextNode): string => {
  if (node.type === "text") {
    const textNode = node as TiptapTextNode;
    return isCodeTextNode(textNode) ? "" : textNode.text;
  }
  if (node.type === "codeBlock" || node.type === "hardBreak") {
    return node.type === "hardBreak" ? " " : "";
  }
  const container = node as TiptapNode;
  if (!Array.isArray(container.content)) return "";
  return container.content.map(collectParagraphText).join("");
};

const extractTaskItemOwnText = (taskItem: TiptapNode): string => {
  if (!Array.isArray(taskItem.content)) return "";
  const parts: string[] = [];
  for (const child of taskItem.content) {
    if (child.type === "taskList" || child.type === "bulletList" || child.type === "orderedList") {
      continue;
    }
    if (child.type === "text") {
      const textNode = child as TiptapTextNode;
      if (!isCodeTextNode(textNode)) parts.push(textNode.text);
      continue;
    }
    const text = collectParagraphText(child).trim();
    if (text) parts.push(text);
  }
  return parts.join(" ").trim();
};

export const extractTodoItemsFromDoc = (doc: TiptapDoc | null | undefined): ExtractedDocTodoItem[] => {
  if (!doc || !Array.isArray(doc.content)) return [];
  const items: ExtractedDocTodoItem[] = [];

  const walk = (node: TiptapNode | TiptapTextNode) => {
    if (node.type === "text" || node.type === "codeBlock") return;
    const container = node as TiptapNode;
    if (container.type === "taskItem") {
      const checked = Boolean((container.attrs as { checked?: unknown } | undefined)?.checked);
      const rawText = extractTaskItemOwnText(container);
      const { cleanText, due, remind } = extractInlineTodoSchedule(rawText);
      items.push({
        occurrenceIndex: items.length,
        checked,
        rawText,
        cleanText,
        due,
        remind,
      });
    }
    if (Array.isArray(container.content)) {
      for (const child of container.content) {
        walk(child);
      }
    }
  };

  for (const child of doc.content) {
    walk(child);
  }
  return items;
};

export const extractTodoItemsFromMarkdown = (markdown: string): ExtractedDocTodoItem[] => {
  if (!markdown) return [];
  const items: ExtractedDocTodoItem[] = [];
  let activeFence: { char: string; length: number } | null = null;

  for (const line of markdown.split(/\r?\n/)) {
    const fenceMatch = FENCE_RE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1];
      if (!activeFence) {
        activeFence = { char: marker[0], length: marker.length };
        continue;
      }
      if (marker[0] === activeFence.char && marker.length >= activeFence.length) {
        activeFence = null;
        continue;
      }
    }
    if (activeFence) continue;

    const match = MARKDOWN_TASK_RE.exec(line);
    if (!match) continue;
    const checked = match[1].toLowerCase() === "x";
    const rawText = match[2].trim();
    const { cleanText, due, remind } = extractInlineTodoSchedule(rawText);
    items.push({
      occurrenceIndex: items.length,
      checked,
      rawText,
      cleanText,
      due,
      remind,
    });
  }

  return items;
};

const normalizeTodoKeyPart = (value: string) =>
  value.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 80);

export const extractTodoItemsFromMemo = (memo: {
  id: string;
  notebookId: string;
  title: string | null;
  revision: number;
  updatedAt: string;
  isDeleted?: boolean;
  contentJson?: TiptapDoc | null;
  contentMarkdown?: string | null;
}): TodoItemRecord[] => {
  if (memo.isDeleted) return [];
  const rawItems = memo.contentJson && Array.isArray(memo.contentJson.content) && memo.contentJson.content.length > 0
    ? extractTodoItemsFromDoc(memo.contentJson)
    : extractTodoItemsFromMarkdown(memo.contentMarkdown ?? "");

  const seenCounts = new Map<string, number>();
  return rawItems.map((item) => {
    const base = normalizeTodoKeyPart(item.cleanText || item.rawText || `task-${item.occurrenceIndex}`);
    const rank = seenCounts.get(base) ?? 0;
    seenCounts.set(base, rank + 1);
    return {
      ...item,
      todoKey: `${memo.id}:${base}#${rank}`,
      memoId: memo.id,
      notebookId: memo.notebookId,
      memoTitle: memo.title ?? null,
      memoRevision: memo.revision,
      memoUpdatedAt: memo.updatedAt,
    };
  });
};

export const toggleTaskItemCheckedInDoc = (
  doc: TiptapDoc,
  occurrenceIndex: number,
  nextChecked?: boolean,
): { doc: TiptapDoc; changed: boolean } => {
  let currentIndex = 0;
  let changed = false;

  const cloneAndToggle = (node: TiptapNode): TiptapNode => {
    if (node.type === "codeBlock") return node;
    let updatedNode = node;
    if (node.type === "taskItem") {
      const idx = currentIndex++;
      if (idx === occurrenceIndex) {
        const existing = Boolean((node.attrs as { checked?: unknown } | undefined)?.checked);
        const resolved = nextChecked ?? !existing;
        if (resolved !== existing) {
          changed = true;
          updatedNode = {
            ...node,
            attrs: { ...node.attrs, checked: resolved },
          };
        }
      }
    }
    if (!Array.isArray(updatedNode.content)) return updatedNode;
    let contentChanged = false;
    const nextContent = updatedNode.content.map((child) => {
      if (child.type === "text") return child;
      const nextChild = cloneAndToggle(child as TiptapNode);
      if (nextChild !== child) contentChanged = true;
      return nextChild;
    });
    if (!contentChanged) return updatedNode;
    return { ...updatedNode, content: nextContent };
  };

  const nextContent = doc.content.map((child) => cloneAndToggle(child));
  if (!changed) return { doc, changed: false };
  return {
    doc: { ...doc, content: nextContent },
    changed: true,
  };
};

export const getTodoTargetTimestamp = (item: Pick<ExtractedDocTodoItem, "due" | "remind">): number | null => {
  if (item.remind && item.due) return Math.min(item.remind.timestampMs, item.due.timestampMs);
  return item.remind?.timestampMs ?? item.due?.timestampMs ?? null;
};

export const classifyTodoStatus = (
  item: Pick<ExtractedDocTodoItem, "checked" | "due" | "remind">,
  nowMs = Date.now(),
): TodoScheduleStatus => {
  if (item.checked) return "completed";
  const primary = item.due ?? item.remind;
  if (!primary) return "unscheduled";

  const todayStr = formatLocalDateString(new Date(nowMs));
  const dueMs = item.due?.timestampMs ?? null;
  const remindMs = item.remind?.timestampMs ?? null;

  if (dueMs !== null) {
    if (dueMs < nowMs) return "overdue";
    if (item.due?.date === todayStr) return "today";
    if (item.remind?.date === todayStr) return "today";
    return "upcoming";
  }

  if (remindMs !== null) {
    if (remindMs < nowMs) return "overdue";
    if (item.remind?.date === todayStr) return "today";
    return "upcoming";
  }

  return "unscheduled";
};

const STATUS_RANK: Record<TodoScheduleStatus, number> = {
  overdue: 0,
  today: 1,
  upcoming: 2,
  unscheduled: 3,
  completed: 4,
};

export const compareTodoItems = (
  left: TodoItemRecord,
  right: TodoItemRecord,
  nowMs = Date.now(),
): number => {
  const leftStatus = classifyTodoStatus(left, nowMs);
  const rightStatus = classifyTodoStatus(right, nowMs);
  if (STATUS_RANK[leftStatus] !== STATUS_RANK[rightStatus]) {
    return STATUS_RANK[leftStatus] - STATUS_RANK[rightStatus];
  }

  const leftTarget = getTodoTargetTimestamp(left);
  const rightTarget = getTodoTargetTimestamp(right);
  if (leftTarget !== null && rightTarget !== null && leftTarget !== rightTarget) {
    return leftStatus === "completed" ? rightTarget - leftTarget : leftTarget - rightTarget;
  }
  if (leftTarget !== null && rightTarget === null) return -1;
  if (leftTarget === null && rightTarget !== null) return 1;

  return right.memoUpdatedAt.localeCompare(left.memoUpdatedAt) || left.occurrenceIndex - right.occurrenceIndex;
};
