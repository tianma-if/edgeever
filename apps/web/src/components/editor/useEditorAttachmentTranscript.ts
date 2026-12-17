import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from "react";
import type { Editor } from "@tiptap/react";
import type { TFunction } from "i18next";
import type { MemoDetail } from "@edgeever/shared";
import { SpeechProviderReachabilityError } from "@/lib/speech-transcription-error";
import { insertTranscriptAfterAttachment } from "./attachment-editor-range";
import type { AttachmentTranscript, AttachmentTranscriptContextValue } from "./AttachmentTranscriptContext";
import type { ResourceMenuTarget } from "./useEditorResourceActions";

type UseEditorAttachmentTranscriptOptions = {
  memoId: string | undefined;
  isMarkdownMode: boolean;
  editor: Editor | null;
  editorRef: MutableRefObject<Editor | null>;
  memoRef: MutableRefObject<MemoDetail | null>;
  effectiveReadOnly: boolean;
  useMarkdownSourceEditor: boolean;
  useMobilePlainTextEditor: boolean;
  hideResourceMenu: () => void;
  t: TFunction;
};

export const useEditorAttachmentTranscript = ({
  memoId,
  isMarkdownMode,
  editor,
  editorRef,
  memoRef,
  effectiveReadOnly,
  useMarkdownSourceEditor,
  useMobilePlainTextEditor,
  hideResourceMenu,
  t,
}: UseEditorAttachmentTranscriptOptions) => {
  const [attachmentTranscript, setAttachmentTranscript] = useState<AttachmentTranscript | null>(null);
  const attachmentTranscriptAbortRef = useRef<AbortController | null>(null);
  const retryLocalFileRef = useRef<File | undefined>(undefined);

  useEffect(() => {
    setAttachmentTranscript(null);
    retryLocalFileRef.current = undefined;
  }, [memoId, isMarkdownMode]);

  useEffect(() => () => {
    attachmentTranscriptAbortRef.current?.abort();
    attachmentTranscriptAbortRef.current = null;
  }, [memoId, isMarkdownMode]);

  const handleResourceTranscribe = useCallback(async (target: ResourceMenuTarget, localFile?: File) => {
    const currentMemoId = memoRef.current?.id;
    if (!currentMemoId || target.kind !== "attachment" || (!target.resourceId && !localFile)) return;
    attachmentTranscriptAbortRef.current?.abort();
    const controller = new AbortController();
    attachmentTranscriptAbortRef.current = controller;
    retryLocalFileRef.current = localFile;
    hideResourceMenu();
    setAttachmentTranscript({ memoId: currentMemoId, target, text: "", loading: true, completedSegments: 0, error: null });
    try {
      const { transcribeMediaBlob, transcribeNoteResource } = await import("@/lib/transcribe-note-resource");
      const onProgress = (completedSegments: number) => {
        if (attachmentTranscriptAbortRef.current !== controller) return;
        setAttachmentTranscript((current) => current?.memoId === currentMemoId && current.target === target
          ? { ...current, completedSegments }
          : current);
      };
      const result = localFile
        ? await transcribeMediaBlob(localFile, controller.signal, { onProgress })
        : await transcribeNoteResource(currentMemoId, target.resourceId!, controller.signal, onProgress);
      if (attachmentTranscriptAbortRef.current !== controller) return;
      const activeEditor = editorRef.current;
      if (result.text.trim() && activeEditor?.isEditable && memoRef.current?.id === currentMemoId) {
        try {
          if (insertTranscriptAfterAttachment(
            activeEditor,
            target,
            result.text,
            t("speechTranscription.resultTitle"),
            target.element,
          )) {
            retryLocalFileRef.current = undefined;
            setAttachmentTranscript(null);
            return;
          }
        } catch {
          // Keep the recognized text available in the inline card if insertion fails.
        }
      }
      setAttachmentTranscript((current) => current?.memoId === currentMemoId && current.target === target
        ? {
          ...current,
          text: result.text,
          loading: false,
          error: result.text.trim() ? null : t("speechTranscription.recognizeFailed"),
        }
        : current);
    } catch (error) {
      if (attachmentTranscriptAbortRef.current !== controller || controller.signal.aborted) return;
      setAttachmentTranscript((current) => current?.memoId === currentMemoId && current.target === target
        ? {
          ...current,
          loading: false,
          error: error instanceof SpeechProviderReachabilityError
            ? t(error.platform === "browser"
              ? "speechTranscription.browserDirectUnavailable"
              : "speechTranscription.desktopDirectUnavailable")
            : error instanceof Error ? error.message : t("speechTranscription.recognizeFailed"),
        }
        : current);
    } finally {
      if (attachmentTranscriptAbortRef.current === controller) attachmentTranscriptAbortRef.current = null;
    }
  }, [editorRef, hideResourceMenu, memoRef, t]);

  const dismissAttachmentTranscript = useCallback(() => {
    attachmentTranscriptAbortRef.current?.abort();
    attachmentTranscriptAbortRef.current = null;
    retryLocalFileRef.current = undefined;
    setAttachmentTranscript(null);
  }, []);

  const retryAttachmentTranscript = useCallback(() => {
    if (attachmentTranscript) void handleResourceTranscribe(attachmentTranscript.target, retryLocalFileRef.current);
  }, [attachmentTranscript, handleResourceTranscribe]);

  const insertAttachmentTranscript = useCallback(() => {
    const activeEditor = editorRef.current;
    if (!activeEditor?.isEditable || !attachmentTranscript?.text
      || attachmentTranscript.memoId !== memoRef.current?.id) return;
    if (insertTranscriptAfterAttachment(
      activeEditor,
      attachmentTranscript.target,
      attachmentTranscript.text,
      t("speechTranscription.resultTitle"),
      attachmentTranscript.target.element,
    )) setAttachmentTranscript(null);
  }, [attachmentTranscript, editorRef, memoRef, t]);

  const attachmentTranscriptContext = useMemo<AttachmentTranscriptContextValue>(() => ({
    transcript: attachmentTranscript?.memoId === memoId ? attachmentTranscript : null,
    canInsert: Boolean(editor?.isEditable && !effectiveReadOnly && !useMarkdownSourceEditor && !useMobilePlainTextEditor),
    onDismiss: dismissAttachmentTranscript,
    onRetry: retryAttachmentTranscript,
    onInsert: insertAttachmentTranscript,
  }), [
    attachmentTranscript,
    dismissAttachmentTranscript,
    editor?.isEditable,
    effectiveReadOnly,
    insertAttachmentTranscript,
    memoId,
    retryAttachmentTranscript,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor,
  ]);

  return {
    handleResourceTranscribe,
    attachmentTranscriptContext,
  };
};
