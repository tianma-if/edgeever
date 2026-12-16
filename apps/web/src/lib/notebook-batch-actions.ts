import type { MemoSummary, Notebook, TagSummary } from "@edgeever/shared";
import { getNotebookDescendantIds, normalizeTags } from "@edgeever/shared";
import type { EdgeEverRepository } from "./repository";
import { api } from "./api";
import { getNotebookMoveOptions } from "./app-helpers";
import { buildNotebookClassificationCandidates } from "./notebook-classification";
import { mapWithConcurrency } from "./note-link-validation";
import { suggestTagsForNote } from "./ai-tag-actions";
import { readAiSidebarSource } from "./desktop-acp";

export type NotebookScopeBatchProgress = { completed: number; total: number; currentTitle: string };

export type NotebookScopeClassifySummary = {
  total: number;
  completed: number;
  moved: number;
  unchanged: number;
  failed: number;
  errors: string[];
  cancelled: boolean;
};

export type NotebookScopeTagsSummary = {
  total: number;
  completed: number;
  updated: number;
  unchanged: number;
  failed: number;
  errors: string[];
  cancelled: boolean;
};

export const listNotebookScopeMemoSummaries = async ({
  repository,
  notebooks,
  notebookId,
  signal,
}: {
  repository: Pick<EdgeEverRepository, "listMemos">;
  notebooks: Notebook[];
  notebookId: string | null;
  signal?: AbortSignal;
}): Promise<MemoSummary[]> => {
  const scopeIds = notebookId ? getNotebookDescendantIds(notebooks, notebookId) : undefined;
  const byId = new Map<string, MemoSummary>();
  let offset = 0;
  let cursor: string | null | undefined;
  for (;;) {
    signal?.throwIfAborted();
    const page = await repository.listMemos({
      ...(notebookId ? { notebookId, notebookIds: scopeIds } : {}),
      includeTotal: false,
      sort: "updated-desc",
      limit: 200,
      offset,
      ...(cursor ? { cursor } : {}),
    });
    for (const memo of page.memos) byId.set(memo.id, memo);
    if (!page.nextCursor || page.memos.length === 0) break;
    offset += page.memos.length;
    cursor = page.nextCursor;
  }
  return [...byId.values()];
};

export const classifyNotebookScope = async ({
  repository,
  notebooks,
  notebookId,
  memos: inputMemos,
  signal,
  classify = api.classifyNotebookWithJev,
  onProgress,
  onNoteMoved,
}: {
  repository: Pick<EdgeEverRepository, "listMemos" | "getMemo" | "moveMemos">;
  notebooks: Notebook[];
  notebookId: string | null;
  memos?: MemoSummary[];
  signal?: AbortSignal;
  classify?: typeof api.classifyNotebookWithJev;
  onProgress?: (progress: NotebookScopeBatchProgress) => void;
  onNoteMoved?: (memoId: string, notebookId: string) => void;
}): Promise<NotebookScopeClassifySummary> => {
  const memos = inputMemos ?? await listNotebookScopeMemoSummaries({ repository, notebooks, notebookId, signal });
  const candidates = buildNotebookClassificationCandidates(getNotebookMoveOptions(notebooks))
    .map(({ id, path }) => ({ id, path }));
  const summary: NotebookScopeClassifySummary = {
    total: memos.length,
    completed: 0,
    moved: 0,
    unchanged: 0,
    failed: 0,
    errors: [],
    cancelled: false,
  };
  onProgress?.({ completed: 0, total: memos.length, currentTitle: memos[0]?.title ?? "" });
  await mapWithConcurrency(memos, 2, async (memoSummary) => {
    if (signal?.aborted) {
      summary.cancelled = true;
      return;
    }
    let processed = false;
    try {
      const { memo } = await repository.getMemo(memoSummary.id);
      if (signal?.aborted) {
        summary.cancelled = true;
        return;
      }
      const result = await classify({
        title: memo.title ?? "",
        contentMarkdown: memo.contentMarkdown,
        tags: memo.tags,
        currentNotebookId: memo.notebookId,
        notebooks: candidates,
      }, signal);
      if (signal?.aborted) {
        summary.cancelled = true;
        return;
      }
      if (result.notebookId === memo.notebookId) {
        summary.unchanged++;
      } else {
        await repository.moveMemos({ memoIds: [memo.id], notebookId: result.notebookId });
        summary.moved++;
        onNoteMoved?.(memo.id, result.notebookId);
      }
      processed = true;
    } catch (error) {
      if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        summary.cancelled = true;
        return;
      }
      summary.failed++;
      if (summary.errors.length < 5) {
        summary.errors.push(error instanceof Error ? error.message : String(error));
      }
      processed = true;
    } finally {
      if (processed) {
        summary.completed++;
        onProgress?.({
          completed: summary.completed,
          total: summary.total,
          currentTitle: memoSummary.title ?? "",
        });
      }
    }
  });
  return summary;
};

export const tagNotebookScope = async ({
  repository,
  notebooks,
  notebookId,
  memos: inputMemos,
  locale,
  signal,
  suggestTags = suggestTagsForNote,
  formatError = (error) => error instanceof Error ? error.message : String(error),
  onProgress,
  onMemoUpdated,
}: {
  repository: Pick<EdgeEverRepository, "listMemos" | "getMemo" | "listTags" | "updateMemo">;
  notebooks: Notebook[];
  notebookId: string | null;
  memos?: MemoSummary[];
  locale?: string;
  signal?: AbortSignal;
  suggestTags?: typeof suggestTagsForNote;
  formatError?: (error: unknown) => string;
  onProgress?: (progress: NotebookScopeBatchProgress) => void;
  onMemoUpdated?: (memoId: string) => void;
}): Promise<NotebookScopeTagsSummary> => {
  const memos = inputMemos ?? await listNotebookScopeMemoSummaries({ repository, notebooks, notebookId, signal });
  let tagsPromise: Promise<{ tags: TagSummary[] }> | null = null;
  const loadTags = () => {
    tagsPromise ??= repository.listTags();
    return tagsPromise;
  };
  const summary: NotebookScopeTagsSummary = {
    total: memos.length,
    completed: 0,
    updated: 0,
    unchanged: 0,
    failed: 0,
    errors: [],
    cancelled: false,
  };
  const concurrency = readAiSidebarSource() === "local" ? 1 : 2;
  onProgress?.({ completed: 0, total: memos.length, currentTitle: memos[0]?.title ?? "" });
  await mapWithConcurrency(memos, concurrency, async (memoSummary) => {
    if (signal?.aborted) {
      summary.cancelled = true;
      return;
    }
    let processed = false;
    try {
      const { memo } = await repository.getMemo(memoSummary.id);
      if (signal?.aborted) {
        summary.cancelled = true;
        return;
      }
      const result = await suggestTags({
        title: memo.title ?? "",
        contentMarkdown: memo.contentMarkdown,
        currentTags: memo.tags,
        locale,
        loadTags,
        signal,
      });
      if (signal?.aborted) {
        summary.cancelled = true;
        return;
      }
      const existing = new Set(memo.tags.map((tag) => tag.toLocaleLowerCase()));
      const additions = result.suggestions
        .map((suggestion) => suggestion.name)
        .filter((name) => !existing.has(name.toLocaleLowerCase()));
      const mergedTags = normalizeTags([...memo.tags, ...additions]);
      if (mergedTags.length === memo.tags.length) {
        summary.unchanged++;
      } else {
        await repository.updateMemo(memo, {
          expectedRevision: memo.revision,
          expectedContentHash: memo.contentHash,
          editSessionId: `batch-tags:${crypto.randomUUID()}`,
          title: memo.title ?? "",
          contentJson: memo.contentJson,
          contentMarkdown: memo.contentMarkdown,
          tags: mergedTags,
        });
        summary.updated++;
        onMemoUpdated?.(memo.id);
      }
      processed = true;
    } catch (error) {
      if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        summary.cancelled = true;
        return;
      }
      summary.failed++;
      if (summary.errors.length < 5) summary.errors.push(formatError(error));
      processed = true;
    } finally {
      if (processed) {
        summary.completed++;
        onProgress?.({
          completed: summary.completed,
          total: summary.total,
          currentTitle: memoSummary.title ?? "",
        });
      }
    }
  });
  return summary;
};
