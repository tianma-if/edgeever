import { useEffect, useRef, useState } from "react";
import { CheckCircle2, FolderInput, Loader2, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api, ApiRequestError } from "@/lib/api";
import type { NotebookMoveOption } from "@/lib/app-helpers";
import { parseTagsText } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

export type NotebookClassificationCandidate = { id: string; name: string; path: string };

export const isInboxNotebookOption = (option: { id: string; name?: string; slug?: string | null }) => {
  const id = option.id.trim();
  return option.slug === "inbox" || id === "nb_inbox" || id.endsWith("_inbox") || option.name?.trim() === "等待分类";
};

export const buildNotebookClassificationCandidates = (
  options: readonly (Pick<NotebookMoveOption, "id" | "name" | "depth"> & { slug?: string | null })[],
): NotebookClassificationCandidate[] => {
  const stack: string[] = [];
  return options.flatMap((option) => {
    const id = option.id.trim();
    if (!id) return [];
    stack.length = Math.max(0, option.depth);
    stack[option.depth] = option.name;
    if (isInboxNotebookOption(option)) return [];
    const path = stack.slice(0, option.depth + 1).filter(Boolean).join(" / ");
    return [{ id, name: option.name, path: path || option.name }];
  });
};

const classificationErrorKeys: Record<string, string> = {
  decision_model_not_configured: "editor.notebookClassifier.configure",
  decision_model_credentials_rejected: "editor.notebookClassifier.credentialsRejected",
  decision_model_credentials_unavailable: "editor.notebookClassifier.credentialsUnavailable",
  ai_credentials_unavailable: "editor.notebookClassifier.credentialsUnavailable",
  decision_model_rate_limited: "editor.notebookClassifier.rateLimited",
  ai_notebook_classification_no_notebooks: "editor.notebookClassifier.noNotebooks",
  ai_notebook_classification_too_many_notebooks: "editor.notebookClassifier.tooManyNotebooks",
  decision_model_invalid_response: "editor.notebookClassifier.invalidResponse",
  decision_model_prepare_invalid: "editor.notebookClassifier.invalidResponse",
  decision_model_network_failed: "editor.notebookClassifier.networkFailed",
  decision_model_request_rejected: "editor.notebookClassifier.failed",
  decision_model_request_failed: "editor.notebookClassifier.failed",
};

export const notebookClassificationErrorKey = (error: unknown) => {
  if (error instanceof ApiRequestError && error.code && Object.hasOwn(classificationErrorKeys, error.code)) {
    return classificationErrorKeys[error.code]!;
  }
  return null;
};

type ClassifierStatus =
  | { kind: "idle" }
  | { kind: "classifying" }
  | { kind: "success"; message: string }
  | { kind: "error"; message: string };

export const EditorNotebookClassifier = ({
  contentMarkdown,
  disabled,
  notebookOptions,
  selectedNotebookId,
  tagsText,
  title,
  onNotebookChange,
}: {
  contentMarkdown: string;
  disabled: boolean;
  notebookOptions: NotebookMoveOption[];
  selectedNotebookId: string;
  tagsText: string;
  title: string;
  onNotebookChange: (notebookId: string) => void;
}) => {
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<ClassifierStatus>({ kind: "idle" });
  const controllerRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    controllerRef.current?.abort();
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  useEffect(() => {
    if (!controllerRef.current) return;
    controllerRef.current.abort();
    setStatus({ kind: "idle" });
  }, [title, contentMarkdown, tagsText, selectedNotebookId]);

  const resetLater = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setStatus({ kind: "idle" });
      timerRef.current = null;
    }, 4000);
  };

  const classify = async () => {
    if (disabled || status.kind === "classifying") return;
    const candidates = buildNotebookClassificationCandidates(notebookOptions);
    if (!candidates.length) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setStatus({ kind: "classifying" });
    try {
      const result = await api.classifyNotebookWithDecisionModel({
        title,
        contentMarkdown,
        tags: parseTagsText(tagsText),
        locale: i18n.resolvedLanguage ?? i18n.language,
        notebooks: candidates.map(({ id, path }) => ({ id, path })),
      }, controller.signal);
      if (controller.signal.aborted) return;
      const target = candidates.find((candidate) => candidate.id === result.notebookId);
      if (!target) throw new ApiRequestError("decision model chose an unknown notebook.", 502, "decision_model_invalid_response");
      const unchanged = target.id === selectedNotebookId;
      if (!unchanged) onNotebookChange(target.id);
      controllerRef.current = null;
      setStatus({
        kind: "success",
        message: t(unchanged ? "editor.notebookClassifier.unchanged" : "editor.notebookClassifier.success", {
          name: target.path,
        }),
      });
      resetLater();
    } catch (error) {
      if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) return;
      const key = notebookClassificationErrorKey(error);
      const message = key
        ? t(key)
        : error instanceof Error
          ? error.message || t("editor.notebookClassifier.failed")
          : t("editor.notebookClassifier.failed");
      setStatus({ kind: "error", message });
      resetLater();
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  };

  const label = status.kind === "classifying"
    ? t("editor.notebookClassifier.classifying")
    : status.kind === "success" || status.kind === "error"
      ? status.message
      : t("editor.notebookClassifier.title");
  const busy = status.kind === "classifying";
  const canClassify = buildNotebookClassificationCandidates(notebookOptions).length > 0;

  return (
    <TooltipProvider delayDuration={0} skipDelayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            disabled={disabled || busy || !canClassify || (!title.trim() && !contentMarkdown.trim())}
            className={status.kind === "error"
              ? "edgeever-editor-notebook-classifier inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-rose-700 outline-none transition hover:bg-rose-50 focus-visible:ring-2 focus-visible:ring-rose-500/20 disabled:opacity-50"
              : status.kind === "success"
                ? "edgeever-editor-notebook-classifier inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-900 outline-none transition focus-visible:ring-2 focus-visible:ring-slate-400/30 disabled:opacity-50"
                : "edgeever-editor-notebook-classifier inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-600 outline-none transition hover:bg-slate-100 hover:text-slate-950 focus-visible:ring-2 focus-visible:ring-slate-400/30 disabled:opacity-50"}
            aria-label={label}
            onClick={() => void classify()}
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : status.kind === "error" ? (
              <TriangleAlert className="h-3.5 w-3.5" aria-hidden="true" />
            ) : status.kind === "success" ? (
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <FolderInput className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-[min(24rem,calc(100vw-2rem))] break-words">
          {label}
        </TooltipContent>
      </Tooltip>
      <span className="sr-only" aria-live="polite">{busy || status.kind === "success" || status.kind === "error" ? label : ""}</span>
    </TooltipProvider>
  );
};
