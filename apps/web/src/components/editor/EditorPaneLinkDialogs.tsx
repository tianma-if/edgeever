import { lazy, Suspense, type MutableRefObject } from "react";
import { CircleAlert, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { DeferredToolLoading } from "@/components/DeferredToolLoading";
import type { LoadTargetMemoHeadings } from "./note-link-headings";
import type { useEditorLinkInteractions } from "./useEditorLinkInteractions";
import type { useEditorLinkAndMathDialogs } from "./useEditorLinkAndMathDialogs";

const ExternalLinkDialog = lazy(() =>
  import("@/components/dialogs/ExternalLinkDialog").then((module) => ({ default: module.ExternalLinkDialog })),
);
const MathFormulaDialog = lazy(() =>
  import("@/components/dialogs/MathFormulaDialog").then((module) => ({ default: module.MathFormulaDialog })),
);
const EditorNoteLinkPicker = lazy(() =>
  import("./EditorNoteLinkPicker").then((module) => ({ default: module.EditorNoteLinkPicker })),
);

type EditorPaneLinkDialogsProps = {
  memoId: string;
  useMarkdownSourceEditor: boolean;
  useMobilePlainTextEditor: boolean;
  linkDialogs: ReturnType<typeof useEditorLinkAndMathDialogs>;
  linkInteractions: ReturnType<typeof useEditorLinkInteractions>;
  loadTargetMemoHeadingsRef: MutableRefObject<LoadTargetMemoHeadings>;
};

export const EditorPaneLinkDialogs = ({
  memoId,
  useMarkdownSourceEditor,
  useMobilePlainTextEditor,
  linkDialogs,
  linkInteractions,
  loadTargetMemoHeadingsRef,
}: EditorPaneLinkDialogsProps) => {
  const { t } = useTranslation();
  const {
    externalLinkDialogOpen,
    setExternalLinkDialogOpen,
    externalLinkDraft,
    applyExternalLink,
    applyBookmarkCard,
    removeExternalLink,
    mathFormulaOpen,
    setMathFormulaOpen,
    mathFormulaDraft,
    handleApplyMathFormula,
    handleRemoveMathFormula,
  } = linkDialogs;
  const {
    noteLinkNotice,
    setNoteLinkNotice,
    noteLinkPickerOpen,
    setNoteLinkPickerOpen,
    noteLinkQuery,
    setNoteLinkQuery,
    noteLinkResultsQuery,
    noteLinkValidatingMemoId,
    setNoteLinkValidatingMemoId,
    noteLinkPickerError,
    setNoteLinkPickerError,
    insertMemoLink,
  } = linkInteractions;
  const noteLinkResultsLoading = noteLinkResultsQuery.isLoading;
  const noteLinkResultsMemos = noteLinkResultsQuery.data?.memos ?? [];

  return (
    <>
      {externalLinkDialogOpen && (
        <Suspense fallback={<DeferredToolLoading />}>
          <ExternalLinkDialog
            open={externalLinkDialogOpen}
            onOpenChange={setExternalLinkDialogOpen}
            initialHref={externalLinkDraft.href}
            initialText={externalLinkDraft.text}
            showTextField={externalLinkDraft.showTextField}
            canRemove={externalLinkDraft.canRemove}
            onApply={applyExternalLink}
            onApplyBookmark={
              !useMarkdownSourceEditor && !useMobilePlainTextEditor
                ? applyBookmarkCard
                : undefined
            }
            onRemove={removeExternalLink}
          />
        </Suspense>
      )}
      {mathFormulaOpen && (
        <Suspense fallback={<DeferredToolLoading />}>
          <MathFormulaDialog
            open={mathFormulaOpen}
            draft={mathFormulaDraft}
            onOpenChange={setMathFormulaOpen}
            onApply={handleApplyMathFormula}
            onRemove={handleRemoveMathFormula}
          />
        </Suspense>
      )}
      {noteLinkNotice && (
        <div
          role="alert"
          className="absolute left-3 right-3 top-14 z-30 flex max-w-xl items-center gap-2 rounded-lg border border-amber-200/90 bg-amber-50/95 px-3 py-2 text-xs font-medium text-amber-900 shadow-lg backdrop-blur sm:left-5 sm:right-auto dark:border-amber-900/70 dark:bg-amber-950/90 dark:text-amber-200"
        >
          <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{noteLinkNotice}</span>
          <button
            type="button"
            className="rounded p-0.5 text-amber-700 hover:bg-amber-200/50 dark:text-amber-300 dark:hover:bg-amber-900/50"
            aria-label={t("noteLinkPicker.close")}
            onClick={() => setNoteLinkNotice(null)}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}
      {noteLinkPickerOpen && (
        <Suspense fallback={<DeferredToolLoading />}>
          <EditorNoteLinkPicker
            query={noteLinkQuery}
            isLoading={noteLinkResultsLoading}
            memos={noteLinkResultsMemos}
            currentMemoId={memoId}
            validatingMemoId={noteLinkValidatingMemoId}
            errorMessage={noteLinkPickerError}
            onQueryChange={(nextQuery) => {
              setNoteLinkPickerError(null);
              setNoteLinkQuery(nextQuery);
            }}
            onClose={() => {
              setNoteLinkPickerOpen(false);
              setNoteLinkPickerError(null);
              setNoteLinkValidatingMemoId(null);
            }}
            onInsert={(target, heading) => {
              void insertMemoLink(target, heading);
            }}
            onLoadHeadings={(target) => loadTargetMemoHeadingsRef.current(target)}
          />
        </Suspense>
      )}
    </>
  );
};
