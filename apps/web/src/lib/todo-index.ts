import { docToMarkdown, type MemoDetail, type MemoSummary } from "@edgeever/shared";
import {
  extractTodoItemsFromMemo,
  toggleTaskItemCheckedInDoc,
  type TodoItemRecord,
} from "@edgeever/shared/todo-reminders";
import { createClientUuid } from "@/lib/client-id";
import { localDb } from "@/lib/local-db";
import { hasLocalMirrorData, isLocalMirrorInitialized } from "@/lib/local-mirror";
import type { EdgeEverRepository } from "@/lib/repository";
import type { RepositoryMutationEvent } from "@/lib/repository-events";

const STORAGE_PREFIX = "edgeever.todo-index.v1.";
const MAX_SEARCH_PAGES = 5;
const SEARCH_PAGE_SIZE = 100;
const DETAIL_FETCH_CONCURRENCY = 4;

type CachedMemoTodoEntry = {
  revision: number;
  updatedAt: string;
  todos: TodoItemRecord[];
};

type CachedTodoIndex = {
  memos: Record<string, CachedMemoTodoEntry>;
};

const memoryCache = new Map<string, CachedTodoIndex>();

const storageKey = (scope: string) => `${STORAGE_PREFIX}${scope}`;

const readCache = (scope: string): CachedTodoIndex => {
  const existing = memoryCache.get(scope);
  if (existing) return existing;
  if (typeof localStorage === "undefined") {
    const empty = { memos: {} };
    memoryCache.set(scope, empty);
    return empty;
  }
  try {
    const raw = localStorage.getItem(storageKey(scope));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CachedTodoIndex>;
      if (parsed && typeof parsed.memos === "object" && parsed.memos) {
        const loaded: CachedTodoIndex = { memos: parsed.memos };
        memoryCache.set(scope, loaded);
        return loaded;
      }
    }
  } catch {
    // Ignore corrupted cache and rebuild from repository.
  }
  const empty = { memos: {} };
  memoryCache.set(scope, empty);
  return empty;
};

const writeCache = (scope: string, next: CachedTodoIndex) => {
  memoryCache.set(scope, next);
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(storageKey(scope), JSON.stringify(next));
  } catch {
    // Ignore storage quota errors; memory cache still holds the latest index.
  }
};

export const clearTodoIndexCache = (scope?: string) => {
  if (scope) {
    memoryCache.delete(scope);
    if (typeof localStorage !== "undefined") {
      try {
        localStorage.removeItem(storageKey(scope));
      } catch {
        // Ignore storage errors.
      }
    }
    return;
  }
  memoryCache.clear();
};

export const getCachedTodoItems = (scope: string): TodoItemRecord[] => {
  const cache = readCache(scope);
  return Object.values(cache.memos).flatMap((entry) => entry.todos);
};

export const applyMemoMutationToTodoCache = (
  scope: string,
  event: RepositoryMutationEvent,
): TodoItemRecord[] | null => {
  if (event.type === "note.deleted") {
    const current = readCache(scope);
    if (!(event.noteId in current.memos)) return null;
    const nextMemos = { ...current.memos };
    delete nextMemos[event.noteId];
    const next = { memos: nextMemos };
    writeCache(scope, next);
    return Object.values(next.memos).flatMap((entry) => entry.todos);
  }

  if (event.type === "note.created" || event.type === "note.updated") {
    const memo = event.note;
    const current = readCache(scope);
    const nextMemos = { ...current.memos };
    if (memo.isDeleted) {
      delete nextMemos[memo.id];
    } else {
      const todos = extractTodoItemsFromMemo(memo);
      if (todos.length > 0) {
        nextMemos[memo.id] = {
          revision: memo.revision,
          updatedAt: memo.updatedAt,
          todos,
        };
      } else {
        delete nextMemos[memo.id];
      }
    }
    const next = { memos: nextMemos };
    writeCache(scope, next);
    return Object.values(next.memos).flatMap((entry) => entry.todos);
  }

  return null;
};

const listCandidateMemos = async (
  repository: Pick<EdgeEverRepository, "listMemos">,
  query: string,
): Promise<MemoSummary[]> => {
  const results: MemoSummary[] = [];
  let cursor: string | null = null;
  let offset = 0;

  for (let page = 0; page < MAX_SEARCH_PAGES; page++) {
    const response = await repository.listMemos({
      q: query,
      trash: false,
      includeTotal: false,
      limit: SEARCH_PAGE_SIZE,
      cursor,
      offset,
    });
    results.push(...response.memos);
    if (response.memos.length < SEARCH_PAGE_SIZE) break;
    if (response.nextCursor) {
      cursor = response.nextCursor;
    } else {
      offset += response.memos.length;
    }
  }

  return results;
};

const isDesktopRuntime = () =>
  typeof window !== "undefined" && Boolean(window.edgeeverDesktop?.isAvailable);

const indexMemoDetails = (scope: string, memos: MemoDetail[]): TodoItemRecord[] => {
  const nextMemos: Record<string, CachedMemoTodoEntry> = {};
  for (const memo of memos) {
    if (memo.isDeleted) continue;
    const todos = extractTodoItemsFromMemo(memo);
    if (todos.length > 0) {
      nextMemos[memo.id] = {
        revision: memo.revision,
        updatedAt: memo.updatedAt,
        todos,
      };
    }
  }
  writeCache(scope, { memos: nextMemos });
  return Object.values(nextMemos).flatMap((entry) => entry.todos);
};

export const refreshTodoIndex = async (
  repository: Pick<EdgeEverRepository, "listMemos" | "getMemo" | "listTodoMemos">,
  scope: string,
): Promise<TodoItemRecord[]> => {
  // Desktop stores notes in the SQLite sidecar, not IndexedDB localMirror.
  // Never fall back to stale IndexedDB records when running in Desktop.
  if (repository.listTodoMemos) {
    const { memos } = await repository.listTodoMemos();
    return indexMemoDetails(scope, memos);
  }

  if (!isDesktopRuntime() && (await isLocalMirrorInitialized(scope) || await hasLocalMirrorData(scope))) {
    const localMemos = await localDb.memos.where("scope").equals(scope).toArray();
    return indexMemoDetails(scope, localMemos);
  }

  const [dueSummaries, remindSummaries] = await Promise.all([
    listCandidateMemos(repository, "due::"),
    listCandidateMemos(repository, "remind::"),
  ]);

  const candidates = new Map<string, MemoSummary>();
  for (const summary of [...dueSummaries, ...remindSummaries]) {
    if (!summary.isDeleted) candidates.set(summary.id, summary);
  }

  const previous = readCache(scope);
  const nextMemos: Record<string, CachedMemoTodoEntry> = {};
  const toFetch: MemoSummary[] = [];

  for (const summary of candidates.values()) {
    const cached = previous.memos[summary.id];
    if (cached && cached.revision === summary.revision && cached.updatedAt === summary.updatedAt) {
      nextMemos[summary.id] = cached;
    } else {
      toFetch.push(summary);
    }
  }

  for (let i = 0; i < toFetch.length; i += DETAIL_FETCH_CONCURRENCY) {
    const batch = toFetch.slice(i, i + DETAIL_FETCH_CONCURRENCY);
    const details = await Promise.all(
      batch.map((summary) =>
        repository.getMemo(summary.id, false).then((res) => res.memo).catch(() => null),
      ),
    );
    for (const memo of details) {
      if (!memo || memo.isDeleted) continue;
      const todos = extractTodoItemsFromMemo(memo);
      if (todos.length > 0) {
        nextMemos[memo.id] = {
          revision: memo.revision,
          updatedAt: memo.updatedAt,
          todos,
        };
      }
    }
  }

  writeCache(scope, { memos: nextMemos });
  return Object.values(nextMemos).flatMap((entry) => entry.todos);
};

export const toggleTodoChecked = async (
  repository: Pick<EdgeEverRepository, "getMemo" | "updateMemo">,
  scope: string,
  item: TodoItemRecord,
): Promise<MemoDetail> => {
  const { memo } = await repository.getMemo(item.memoId, false);
  const latestItems = extractTodoItemsFromMemo(memo);
  const matched =
    latestItems.find((candidate) => candidate.todoKey === item.todoKey)
    ?? latestItems[item.occurrenceIndex]
    ?? null;
  const targetIndex = matched ? matched.occurrenceIndex : item.occurrenceIndex;
  const nextChecked = !item.checked;
  const { doc, changed } = toggleTaskItemCheckedInDoc(memo.contentJson, targetIndex, nextChecked);
  if (!changed) return memo;

  const contentMarkdown = docToMarkdown(doc);
  const result = await repository.updateMemo(memo, {
    expectedRevision: memo.revision,
    expectedContentHash: memo.contentHash,
    editSessionId: createClientUuid(),
    title: memo.title ?? "",
    contentJson: doc,
    contentMarkdown,
    tags: memo.tags,
  });
  applyMemoMutationToTodoCache(scope, { type: "note.updated", note: result.memo });
  return result.memo;
};
