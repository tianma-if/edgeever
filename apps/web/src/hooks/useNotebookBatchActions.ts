import { useCallback, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { MemoSummary, Notebook } from "@edgeever/shared";
import type { TolariaDuplicatePreview } from "@edgeever/client";
import { api } from "@/lib/api";
import type { EdgeEverRepository } from "@/lib/repository";
import {
  classifyNotebookScope,
  listNotebookScopeMemoSummaries,
  tagNotebookScope,
  type NotebookScopeBatchProgress,
  type NotebookScopeClassifySummary,
  type NotebookScopeTagsSummary,
} from "@/lib/notebook-batch-actions";
import { formatAiTagSuggestionError } from "@/lib/ai-tag-actions";

export type NotebookBatchAction = "duplicates" | "classify" | "tags";

export type NotebookBatchState = {
  action: NotebookBatchAction;
  notebookId: string | null;
  notebookName: string;
  phase: "loading" | "ready" | "running" | "done" | "error";
  noteCount?: number;
  duplicates?: TolariaDuplicatePreview;
  duplicateTrashed?: number;
  progress?: NotebookScopeBatchProgress;
  classify?: NotebookScopeClassifySummary;
  tags?: NotebookScopeTagsSummary;
  error?: string;
};

const emptyClassifySummary = (total = 0): NotebookScopeClassifySummary => ({
  total, completed: 0, moved: 0, unchanged: 0, failed: 0, errors: [], cancelled: false,
});
const emptyTagsSummary = (total = 0): NotebookScopeTagsSummary => ({
  total, completed: 0, updated: 0, unchanged: 0, failed: 0, errors: [], cancelled: false,
});

export const useNotebookBatchActions = ({
  repository,
  notebooks,
  locale,
  onRefresh,
  onNoteMoved,
}: {
  repository: EdgeEverRepository;
  notebooks: Notebook[];
  locale: string;
  onRefresh: () => Promise<unknown>;
  onNoteMoved?: (memoId: string, notebookId: string) => void;
}) => {
  const { t } = useTranslation();
  const [state, setState] = useState<NotebookBatchState | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const pendingNotesRef = useRef<{ action: "classify" | "tags"; memos: MemoSummary[] } | null>(null);

  const begin = () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    return controller;
  };
  const targetOf = (notebook?: Pick<Notebook, "id" | "name"> | null) => ({
    notebookId: notebook?.id ?? null,
    notebookName: notebook?.name ?? "",
  });
  const errorMessage = (error: unknown, fallback: string) =>
    error instanceof Error && error.message ? error.message : fallback;

  const openDuplicates = useCallback(async (notebook?: Pick<Notebook, "id" | "name"> | null) => {
    const controller = begin();
    const target = targetOf(notebook);
    pendingNotesRef.current = null;
    setState({ action: "duplicates", ...target, phase: "loading" });
    try {
      const duplicates = await api.getTolariaDuplicates(target.notebookId ?? undefined);
      if (controllerRef.current !== controller || controller.signal.aborted) return;
      setState((current) => current ? { ...current, duplicates, phase: "ready" } : current);
    } catch (error) {
      if (controllerRef.current !== controller || controller.signal.aborted) return;
      setState((current) => current ? {
        ...current,
        phase: "error",
        error: errorMessage(error, t("notebookBatch.failed")),
      } : current);
    }
  }, [t]);

  const confirmDuplicateCleanup = useCallback(async () => {
    if (!state || state.action !== "duplicates" || state.phase !== "ready" || !state.duplicates?.total) return;
    const memoIds = state.duplicates.groups.flatMap((group) => group.duplicates.map((memo) => memo.memoId));
    const notebookId = state.notebookId;
    if (!memoIds.length) return;
    const controller = begin();
    setState({ ...state, phase: "running" });
    try {
      const result = await api.trashTolariaDuplicates(memoIds, notebookId ?? undefined);
      if (controllerRef.current !== controller || controller.signal.aborted) return;
      setState((current) => current ? { ...current, phase: "done", duplicateTrashed: result.trashed } : current);
      try {
        await onRefresh();
      } catch {
        // The trash operation is already complete.
      }
    } catch (error) {
      if (controllerRef.current !== controller || controller.signal.aborted) return;
      setState((current) => current ? {
        ...current,
        phase: "error",
        error: errorMessage(error, t("notebookBatch.failed")),
      } : current);
    }
  }, [onRefresh, state, t]);

  const prepareScopeNotes = useCallback(async (
    action: "classify" | "tags",
    notebook?: Pick<Notebook, "id" | "name"> | null,
  ) => {
    const controller = begin();
    const target = targetOf(notebook);
    pendingNotesRef.current = null;
    setState({ action, ...target, phase: "loading" });
    try {
      const memos = await listNotebookScopeMemoSummaries({
        repository,
        notebooks,
        notebookId: target.notebookId,
        signal: controller.signal,
      });
      if (controllerRef.current !== controller || controller.signal.aborted) return;
      if (memos.length === 0) {
        setState({
          action,
          ...target,
          phase: "done",
          noteCount: 0,
          ...(action === "classify" ? { classify: emptyClassifySummary() } : { tags: emptyTagsSummary() }),
        });
        return;
      }
      pendingNotesRef.current = { action, memos };
      setState({ action, ...target, phase: "ready", noteCount: memos.length });
    } catch (error) {
      if (controllerRef.current !== controller || controller.signal.aborted) return;
      if (error instanceof DOMException && error.name === "AbortError") return;
      setState((current) => current ? {
        ...current,
        phase: "error",
        error: action === "tags"
          ? formatAiTagSuggestionError(error, (key) => t(key))
          : errorMessage(error, t("notebookBatch.failed")),
      } : current);
    }
  }, [notebooks, repository, t]);

  const openClassify = useCallback(async (notebook?: Pick<Notebook, "id" | "name"> | null) => {
    await prepareScopeNotes("classify", notebook);
  }, [prepareScopeNotes]);

  const openTags = useCallback(async (notebook?: Pick<Notebook, "id" | "name"> | null) => {
    await prepareScopeNotes("tags", notebook);
  }, [prepareScopeNotes]);

  const confirmClassify = useCallback(async () => {
    if (!state || state.action !== "classify" || state.phase !== "ready") return;
    const pending = pendingNotesRef.current;
    if (!pending || pending.action !== "classify") return;
    const controller = begin();
    pendingNotesRef.current = null;
    setState({ ...state, phase: "running", progress: { completed: 0, total: pending.memos.length, currentTitle: "" } });
    try {
      const summary = await classifyNotebookScope({
        repository,
        notebooks,
        notebookId: state.notebookId,
        memos: pending.memos,
        signal: controller.signal,
        onProgress: (progress) => {
          if (controllerRef.current !== controller || controller.signal.aborted) return;
          setState((current) => current?.action === "classify" ? { ...current, progress } : current);
        },
        onNoteMoved,
      });
      if (controllerRef.current !== controller) return;
      setState((current) => current ? { ...current, phase: "done", classify: summary } : current);
      if (summary.completed > 0) {
        try {
          await onRefresh();
        } catch {
          // Individual note moves remain queued even if refresh is unavailable.
        }
      }
    } catch (error) {
      if (controllerRef.current !== controller || controller.signal.aborted) return;
      setState((current) => current ? {
        ...current,
        phase: "error",
        error: errorMessage(error, t("notebookBatch.failed")),
      } : current);
    }
  }, [notebooks, onNoteMoved, onRefresh, repository, state, t]);

  const confirmTags = useCallback(async () => {
    if (!state || state.action !== "tags" || state.phase !== "ready") return;
    const pending = pendingNotesRef.current;
    if (!pending || pending.action !== "tags") return;
    const controller = begin();
    pendingNotesRef.current = null;
    setState({ ...state, phase: "running", progress: { completed: 0, total: pending.memos.length, currentTitle: "" } });
    try {
      const summary = await tagNotebookScope({
        repository,
        notebooks,
        notebookId: state.notebookId,
        memos: pending.memos,
        locale,
        signal: controller.signal,
        formatError: (error) => formatAiTagSuggestionError(error, (key) => t(key)),
        onProgress: (progress) => {
          if (controllerRef.current !== controller || controller.signal.aborted) return;
          setState((current) => current?.action === "tags" ? { ...current, progress } : current);
        },
      });
      if (controllerRef.current !== controller) return;
      setState((current) => current ? { ...current, phase: "done", tags: summary } : current);
      if (summary.completed > 0) {
        try {
          await onRefresh();
        } catch {
          // Individual tag updates remain queued even if refresh is unavailable.
        }
      }
    } catch (error) {
      if (controllerRef.current !== controller || controller.signal.aborted) return;
      setState((current) => current ? {
        ...current,
        phase: "error",
        error: formatAiTagSuggestionError(error, (key) => t(key)),
      } : current);
    }
  }, [locale, notebooks, onRefresh, repository, state, t]);

  const cancel = useCallback(() => {
    controllerRef.current?.abort();
  }, []);

  const close = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    pendingNotesRef.current = null;
    setState(null);
  }, []);

  return {
    state,
    openDuplicates,
    confirmDuplicateCleanup,
    openClassify,
    confirmClassify,
    openTags,
    confirmTags,
    cancel,
    close,
  };
};
