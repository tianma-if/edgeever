import { CheckCircle2, CopyX, FolderInput, LoaderCircle, Tags, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { NotebookBatchState } from "@/hooks/useNotebookBatchActions";

const actionKeys = {
  duplicates: "notebookBatch.cleanupDuplicates",
  classify: "notebookBatch.smartClassify",
  tags: "notebookBatch.smartTags",
} as const;

const ActionIcon = ({ action }: { action: NotebookBatchState["action"] }) => {
  if (action === "duplicates") return <CopyX className="h-4 w-4" />;
  if (action === "classify") return <FolderInput className="h-4 w-4" />;
  return <Tags className="h-4 w-4" />;
};

export const NotebookBatchActionDialog = ({
  state,
  onConfirmDuplicates,
  onConfirmClassify,
  onConfirmTags,
  onCancel,
  onClose,
}: {
  state: NotebookBatchState | null;
  onConfirmDuplicates: () => void;
  onConfirmClassify: () => void;
  onConfirmTags: () => void;
  onCancel: () => void;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  if (!state) return null;
  const targetName = state.notebookName || t("notebookBatch.allNotebooks");
  const running = state.phase === "loading" || state.phase === "running";
  const progress = state.progress;
  const progressPercent = progress?.total ? Math.min(100, Math.round((progress.completed / progress.total) * 100)) : 0;
  const errors = state.classify?.errors ?? state.tags?.errors ?? [];

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="grid-cols-1 min-w-0 sm:max-w-xl">
        <DialogHeader className="min-w-0">
          <DialogTitle className="flex items-center gap-2">
            <ActionIcon action={state.action} />
            {t(actionKeys[state.action])} · {targetName}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {t(actionKeys[state.action])} · {targetName}
          </DialogDescription>
        </DialogHeader>

        <div className="min-w-0 space-y-4 text-xs text-slate-600">
          {state.action === "duplicates" ? (
            <>
              {state.phase === "loading" || state.phase === "running" ? (
                <p className="flex items-center gap-2" role="status">
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                  {t(state.phase === "loading" ? "noteImport.checkingDuplicates" : "noteImport.cleaningDuplicates")}
                </p>
              ) : null}
              {state.phase === "ready" && state.duplicates ? (
                <div className="space-y-2">
                  <p className="font-medium text-slate-900">
                    {state.duplicates.total
                      ? t("noteImport.duplicateSummary", {
                          groups: state.duplicates.groups.length,
                          count: state.duplicates.total,
                        })
                      : t("noteImport.noDuplicates")}
                  </p>
                  {state.duplicates.groups.length ? (
                    <ul className="max-h-40 min-w-0 space-y-1 overflow-y-auto rounded-lg border border-border/60 bg-muted/20 p-3 text-muted-foreground">
                      {state.duplicates.groups.slice(0, 8).map((group, index) => (
                        <li key={`${group.title}-${group.sourceUpdatedAt ?? ""}-${index}`} className="max-w-full min-w-0 truncate">
                          {group.title || t("noteImport.duplicateUntitled")} · {group.duplicates.length}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
              {state.phase === "done" ? (
                <p className="flex items-center gap-2 font-medium text-emerald-700" role="status">
                  <CheckCircle2 className="h-4 w-4" />
                  {t("noteImport.duplicatesTrashed", { count: state.duplicateTrashed ?? 0 })}
                </p>
              ) : null}
            </>
          ) : null}

          {state.action === "classify" || state.action === "tags" ? (
            <>
              {state.phase === "ready" ? (
                <p className="rounded-lg border border-border/60 bg-muted/20 p-3 leading-5 text-slate-700">
                  {t(state.action === "classify" ? "notebookBatch.confirmClassify" : "notebookBatch.confirmTags", {
                    count: state.noteCount ?? 0,
                  })}
                </p>
              ) : null}
              {state.phase === "loading" ? (
                <p className="flex items-center gap-2" role="status">
                  <LoaderCircle className="h-4 w-4 animate-spin" />
                  {t("notebookBatch.loadingNotes")}
                </p>
              ) : null}
              {state.phase === "running" ? (
                <div className="min-w-0 space-y-2.5 overflow-hidden rounded-lg border border-border/60 bg-muted/20 p-4" role="status" aria-live="polite">
                  <div className="flex min-w-0 items-center justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-2 font-medium text-slate-900">
                      <LoaderCircle className="h-4 w-4 animate-spin" />
                      {t(state.action === "classify" ? "notebookBatch.classifying" : "notebookBatch.tagging")}
                    </span>
                    <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                      {progress?.completed ?? 0} / {progress?.total ?? 0}
                    </span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted">
                    <div className="h-full bg-primary transition-[width] duration-200" style={{ width: `${progressPercent}%` }} />
                  </div>
                  {progress?.currentTitle ? <p className="max-w-full min-w-0 truncate font-mono text-muted-foreground">{progress.currentTitle}</p> : null}
                </div>
              ) : null}
              {state.phase === "done" && state.action === "classify" && state.classify ? (
                <p className={state.classify.failed ? "font-medium text-amber-700" : "font-medium text-emerald-700"} role="status">
                  {state.classify.cancelled
                    ? t("notebookBatch.cancelled", { completed: state.classify.completed, total: state.classify.total })
                    : state.classify.total === 0
                      ? t("notebookBatch.noNotes")
                      : t("notebookBatch.classifyDone", {
                          moved: state.classify.moved,
                          unchanged: state.classify.unchanged,
                          failed: state.classify.failed,
                        })}
                </p>
              ) : null}
              {state.phase === "done" && state.action === "tags" && state.tags ? (
                <p className={state.tags.failed ? "font-medium text-amber-700" : "font-medium text-emerald-700"} role="status">
                  {state.tags.cancelled
                    ? t("notebookBatch.cancelled", { completed: state.tags.completed, total: state.tags.total })
                    : state.tags.total === 0
                      ? t("notebookBatch.noNotes")
                      : t("notebookBatch.tagsDone", {
                          updated: state.tags.updated,
                          unchanged: state.tags.unchanged,
                          failed: state.tags.failed,
                        })}
                </p>
              ) : null}
              {errors.length ? (
                <ul className="min-w-0 space-y-1 rounded-lg border border-amber-200 bg-amber-50/60 p-3 text-amber-900">
                  {errors.map((message, index) => <li key={index} className="break-words">{message}</li>)}
                </ul>
              ) : null}
            </>
          ) : null}

          {state.phase === "error" ? (
            <p className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50/60 p-3 font-medium text-rose-700" role="alert">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="break-words">{state.error || t("notebookBatch.failed")}</span>
            </p>
          ) : null}
        </div>

        <DialogFooter className="min-w-0 gap-2">
          {state.action === "duplicates" && state.phase === "ready" ? (
            <>
              <Button type="button" variant="outline" size="sm" onClick={onClose}>{t("common.cancel")}</Button>
              {state.duplicates?.total ? (
                <Button type="button" variant="solid" size="sm" onClick={onConfirmDuplicates}>
                  {t("noteImport.moveDuplicatesToTrash")}
                </Button>
              ) : null}
            </>
          ) : (state.action === "classify" || state.action === "tags") && state.phase === "ready" ? (
            <>
              <Button type="button" variant="outline" size="sm" onClick={onClose}>{t("common.cancel")}</Button>
              <Button
                type="button"
                variant="solid"
                size="sm"
                onClick={state.action === "classify" ? onConfirmClassify : onConfirmTags}
              >
                {t("notebookBatch.start")}
              </Button>
            </>
          ) : running ? (
            <Button type="button" variant="outline" size="sm" onClick={onCancel}>{t("common.cancel")}</Button>
          ) : (
            <Button type="button" variant="solid" size="sm" onClick={onClose}>{t("common.close")}</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
