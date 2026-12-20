import type { MemoSummary, TableViewSort } from "@edgeever/shared";
import type { MemoFilterMode, MemoSortMode } from "./app-helpers";

export const operators = {
  notebook: ["belongs", "outside", "inbox"],
  tag: ["contains", "excludes", "empty"],
  kind: ["equals", "differs"],
  pinned: ["pinned", "unpinned"],
  title: ["contains", "excludes"],
} as const;
export type Rule = { field: keyof typeof operators; op: string; value: string };
export type Category = {
  id: string;
  name?: string;
  hidden?: boolean;
  rules: Rule[];
  any?: boolean;
  filter?: MemoFilterMode;
  sort?: MemoSortMode;
  sorts?: TableViewSort[];
};
export const defaultCategories: Category[] = [
  { id: "all", rules: [] },
  { id: "recent", rules: [] },
  { id: "pinned", rules: [{ field: "pinned", op: "pinned", value: "" }] },
  { id: "inbox", rules: [{ field: "notebook", op: "inbox", value: "" }] },
];

export type CategoryQuery = {
  rules: Rule[];
  any?: boolean;
  inboxId: string | null;
  visited?: Record<string, number>;
  sorts?: TableViewSort[];
  paths?: Record<string, string>;
  visitTimes?: Record<string, number>;
};

export function matchesCategory(memo: MemoSummary, query: CategoryQuery) {
  if (query.visited) return Object.hasOwn(query.visited, memo.id);
  const matches = ({ field, op, value }: Rule) => {
    switch (field) {
      case "notebook":
        if (op === "inbox") return memo.notebookId === query.inboxId;
        return (memo.notebookId === value) === (op === "belongs");
      case "tag":
        if (op === "empty") return !memo.tags.length;
        return memo.tags.some(tag => tag.toLocaleLowerCase() === value.toLocaleLowerCase()) === (op === "contains");
      case "title":
        return (memo.title ?? "").toLocaleLowerCase().includes(value.toLocaleLowerCase()) === (op === "contains");
      case "pinned":
        return memo.isPinned === (op === "pinned");
      case "kind": {
        return (noteKind(memo) === value) === (op === "equals");
      }
    }
  };
  return query.any ? query.rules.some(matches) : query.rules.every(matches);
}

export const noteKind = (memo: MemoSummary) => memo.structuredTable ? "table" : memo.whiteboard ? "whiteboard" : memo.poster ? "poster"
  : memo.infographic ? "infographic" : memo.videoNote ? "video" : memo.diagramKind ?? "document";

export function categorySorts(category: Category): TableViewSort[] {
  if (category.sorts) return category.sorts;
  if (category.id === "recent") return [{ fieldId: "visited", direction: "desc" }];
  if (!category.sort) return [];
  const [fieldId, direction] = category.sort.split("-");
  return [{ fieldId, direction: direction === "asc" ? "asc" : "desc" }];
}

export function sortCategory<T extends MemoSummary>(memos: T[], category: CategoryQuery) {
  const value = (memo: T, field: string) => {
    switch (field) {
      case "notebook": return category.paths![memo.notebookId] ?? "";
      case "tags": return memo.tags.join(", ");
      case "updated": return memo.updatedAt;
      case "created": return memo.createdAt;
      case "visited": return (category.visited ?? category.visitTimes)?.[memo.id];
      case "pinned": return Number(memo.isPinned);
      case "kind": return noteKind(memo);
      case "excerpt": return memo.excerpt;
      case "title": return memo.title ?? "";
    }
  };
  const sorts = category.sorts ?? [];
  if (!sorts.length && category.visited) {
    const times = category.visited;
    return memos.sort((a, b) => times[b.id] - times[a.id]);
  }
  if (!sorts.length) return memos;
  const collator = new Intl.Collator(undefined, { numeric: true });
  return memos.sort((a, b) => {
    for (const { fieldId, direction } of sorts) {
      const left = value(a, fieldId);
      const right = value(b, fieldId);
      if (left === right) continue;
      if (left === undefined) return 1;
      if (right === undefined) return -1;
      const order = typeof left === "number" && typeof right === "number"
        ? left - right : collator.compare(String(left), String(right));
      if (order) return direction === "asc" ? order : -order;
    }
    return a.id.localeCompare(b.id);
  });
}
