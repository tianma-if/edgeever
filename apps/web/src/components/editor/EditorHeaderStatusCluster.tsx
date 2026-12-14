import { useEffect, useMemo, useState, type MutableRefObject } from "react";
import type { Editor } from "@tiptap/react";
import {
  countMemoCharacters,
  countProseMirrorMemoCharacters,
  markdownToDoc,
  resolveMemoContentDoc,
  type MemoDetail,
} from "@edgeever/shared";
import * as m from "motion/react-m";
import { Check, CircleAlert, LoaderCircle, Pencil } from "lucide-react";
import { useTranslation } from "react-i18next";
import { IconTooltip } from "@/components/editor/EditorPaneChrome";
import { isEditorReady } from "@/components/editor/editor-pane-helpers";
import type { EditorSavePhase } from "@/components/editor/useEditorSaveStatus";
import { statusSettleMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import {
  resolveMarkdownModeContent,
  type MarkdownModeSnapshot,
} from "@/components/editor/editor-mode-content";

type EditorHeaderStatusClusterProps = {
  editor: Editor | null;
  memo: MemoDetail | null;
  hydratedEditorMemoId: string | null;
  useMarkdownSourceEditor: boolean;
  markdownSource: string;
  markdownModeSnapshotRef: MutableRefObject<MarkdownModeSnapshot | null>;
  useMobilePlainTextEditor: boolean;
  mobilePlainText: string;
  imageUploadState: "idle" | "compressing" | "uploading" | "error";
  uploadProgressText: string | null;
  uploadConfirmedLabel: string | null;
  saveState: EditorSavePhase;
  hasUnsavedChanges: boolean;
  saveLabel: string;
  saveStateClassName: string;
  mobileStatusLabel: string;
  mobileStatusClassName: string;
  saveStatusReason: string | null;
};

export const EditorHeaderStatusCluster = ({
  editor,
  memo,
  hydratedEditorMemoId,
  useMarkdownSourceEditor,
  markdownSource,
  markdownModeSnapshotRef,
  useMobilePlainTextEditor,
  mobilePlainText,
  imageUploadState,
  uploadProgressText,
  uploadConfirmedLabel,
  saveState,
  hasUnsavedChanges,
  saveLabel,
  saveStateClassName,
  mobileStatusLabel,
  mobileStatusClassName,
  saveStatusReason,
}: EditorHeaderStatusClusterProps) => {
  const { t } = useTranslation();
  const useLiveRichCount = !useMarkdownSourceEditor && !useMobilePlainTextEditor && isEditorReady(editor);

  const [richCharacterCount, setRichCharacterCount] = useState<number>(() =>
    useLiveRichCount && isEditorReady(editor)
      ? countProseMirrorMemoCharacters(editor.state.doc)
      : 0,
  );

  useEffect(() => {
    if (!useLiveRichCount || !isEditorReady(editor)) {
      return;
    }

    let lastDoc = editor.state.doc;
    const syncCount = () => {
      const nextCount = countProseMirrorMemoCharacters(lastDoc);
      setRichCharacterCount((current) => (current === nextCount ? current : nextCount));
    };

    syncCount();

    const handleTransaction = () => {
      if (!isEditorReady(editor)) return;
      const nextDoc = editor.state.doc;
      if (nextDoc === lastDoc) return;
      lastDoc = nextDoc;
      syncCount();
    };

    editor.on("transaction", handleTransaction);
    return () => {
      editor.off("transaction", handleTransaction);
    };
  }, [editor, hydratedEditorMemoId, memo?.id, memo?.revision, useLiveRichCount]);

  const fallbackCharacterCount = useMemo(() => {
    if (useLiveRichCount) return 0;
    if (useMobilePlainTextEditor) {
      return countMemoCharacters(markdownToDoc(mobilePlainText));
    }
    if (useMarkdownSourceEditor) {
      return countMemoCharacters(
        resolveMarkdownModeContent(markdownModeSnapshotRef.current, memo?.id, markdownSource),
      );
    }
    const contentJson = memo ? resolveMemoContentDoc(memo.contentJson, memo.contentMarkdown) : null;
    return countMemoCharacters(contentJson);
  }, [markdownModeSnapshotRef, markdownSource, memo, mobilePlainText, useLiveRichCount, useMarkdownSourceEditor, useMobilePlainTextEditor]);

  const characterCount = useLiveRichCount ? richCharacterCount : fallbackCharacterCount;
  const savedQuietly = saveState !== "saving"
    && saveState !== "error"
    && saveState !== "conflict"
    && saveState !== "queued"
    && !hasUnsavedChanges;
  const saveStatusLabel = `${saveLabel} · ${t("editor.characterCount", { count: characterCount })}`;

  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <span className="hidden shrink-0 whitespace-nowrap text-xs tabular-nums text-slate-400 sm:inline">
        {t("editor.characterCount", { count: characterCount })}
      </span>
      {(imageUploadState !== "idle" || Boolean(uploadConfirmedLabel)) && (
        <span
          className={cn(
            "hidden rounded-md px-2 py-1 text-xs font-medium md:inline-flex",
            imageUploadState === "error"
              ? "bg-rose-50 text-rose-700"
              : imageUploadState === "idle" && uploadConfirmedLabel
                ? "bg-emerald-50 text-emerald-700"
                : "bg-slate-100 text-slate-700",
          )}
        >
          {imageUploadState === "error"
            ? t("editor.uploadState.fileFailed")
            : imageUploadState === "compressing"
              ? t("editor.uploadState.imageCompressing")
              : imageUploadState === "uploading"
                ? uploadProgressText ?? t("editor.uploadState.fileUploading")
                : uploadConfirmedLabel}
        </span>
      )}
      <IconTooltip label={saveStatusReason ? `${saveStatusLabel}. ${saveStatusReason}` : saveStatusLabel}>
        <m.span
          key={`${saveState}-${String(hasUnsavedChanges)}`}
          tabIndex={0}
          className={cn(
            "hidden items-center gap-1 rounded-md text-xs font-medium sm:inline-flex",
            savedQuietly ? "px-1 text-slate-400" : cn("px-1.5 py-0.5", saveStateClassName),
          )}
          role="status"
          aria-live="polite"
          aria-label={saveStatusReason ? `${saveStatusLabel}. ${saveStatusReason}` : saveStatusLabel}
          {...statusSettleMotion}
        >
          {saveState === "saving" ? (
            <LoaderCircle className="h-3 w-3 animate-spin" aria-hidden="true" />
          ) : saveState === "error" || saveState === "conflict" || saveState === "queued" ? (
            <CircleAlert className="h-3 w-3" aria-hidden="true" />
          ) : hasUnsavedChanges ? (
            <Pencil className="h-3 w-3" aria-hidden="true" />
          ) : (
            <Check className="h-3 w-3" aria-hidden="true" />
          )}
          {savedQuietly ? null : saveLabel}
        </m.span>
      </IconTooltip>
      <IconTooltip label={saveStatusReason ? `${mobileStatusLabel}. ${saveStatusReason}` : mobileStatusLabel}>
        <m.span
          key={`${imageUploadState}-${saveState}-${String(hasUnsavedChanges)}`}
          tabIndex={0}
          className={cn(
            "inline-flex max-w-[5.5rem] truncate rounded-full px-2 py-1 text-xs font-medium sm:hidden",
            mobileStatusClassName,
          )}
          role="status"
          aria-live="polite"
          aria-label={saveStatusReason ? `${mobileStatusLabel}. ${saveStatusReason}` : mobileStatusLabel}
          {...statusSettleMotion}
        >
          {mobileStatusLabel}
        </m.span>
      </IconTooltip>
    </div>
  );
};
