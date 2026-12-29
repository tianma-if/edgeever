import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { Editor } from "@tiptap/react";
import { docToMarkdown, markdownToDoc, type MemoDetail, type ResolvedNoteProse, type TiptapDoc } from "@edgeever/shared";
import { useMermaidTheme } from "@/components/ThemeProvider";
import type { MemoDocumentActionRequest } from "@/lib/app-helpers";
import { copyTextToClipboard } from "@/lib/clipboard";
import { notePrintAppearanceFromProse } from "@/lib/note-print-appearance";
import { openNotePrintPreview, serializeNoteDocumentForPrint } from "@/lib/note-print";
import { formatDateTime, parseTagsText } from "@/lib/utils";
import type { ShareNoteImageSource } from "@/components/dialogs/ShareNoteImageDialog";
import { dispatchMemoDocumentAction, resolveEditorExportContent } from "./editor-document-actions";
import { isEditorReady, type MobilePlainTextElement } from "./editor-pane-helpers";
import type { MarkdownSourceEditorRef } from "./MarkdownSourceEditor";
import {
  captureMarkdownImageSelection,
  captureMobilePlainTextSelection,
  captureRichImageSelection,
  imageSelectionDocument,
  selectionToMarkdown,
  type NoteImageSelection,
} from "./note-image-selection";

export type WechatCopyState = "idle" | "copying" | "copied" | "error";

export const useEditorDocumentActions = ({
  canShareMemo,
  documentActionRequest,
  editor,
  editorInstanceMemoKey,
  editorIsHydratedForCurrentMemo,
  effectiveReadOnly,
  getMobilePlainTextValue,
  hydratedEditorMemoId,
  markdownSource,
  markdownSourceEditorRef,
  mobileTextAreaRef,
  memo,
  noteProse,
  notebookName,
  onDocumentActionConsumed,
  onSaveAsTemplate,
  tagsText,
  title,
  useMarkdownSourceEditor,
  useMobilePlainTextEditor,
}: {
  canShareMemo: boolean;
  documentActionRequest?: MemoDocumentActionRequest | null;
  editor: Editor | null;
  editorInstanceMemoKey: string | null;
  editorIsHydratedForCurrentMemo: boolean;
  effectiveReadOnly: boolean;
  getMobilePlainTextValue: () => string;
  hydratedEditorMemoId: string | null;
  markdownSource: string;
  markdownSourceEditorRef: RefObject<MarkdownSourceEditorRef | null>;
  mobileTextAreaRef?: RefObject<MobilePlainTextElement | null>;
  memo: MemoDetail | null;
  noteProse: ResolvedNoteProse;
  notebookName: string;
  onDocumentActionConsumed?: (requestId: number) => void;
  onSaveAsTemplate: (memo: MemoDetail, name: string) => Promise<void>;
  tagsText: string;
  title: string;
  useMarkdownSourceEditor: boolean;
  useMobilePlainTextEditor: boolean;
}) => {
  const { t, i18n } = useTranslation();
  const { mermaidTheme } = useMermaidTheme();
  const [shareOpen, setShareOpen] = useState(false);
  const [imageShareSource, setImageShareSource] = useState<ShareNoteImageSource | null>(null);
  const menuSelection = useRef<NoteImageSelection | null>(null);
  const [hasSelectionInMoreMenu, setHasSelectionInMoreMenu] = useState(false);
  const [markdownCopyNotice, setMarkdownCopyNotice] = useState<"copied" | "error" | null>(null);
  const markdownCopyTimerRef = useRef<number | null>(null);
  const [wechatCopyState, setWechatCopyState] = useState<WechatCopyState>("idle");
  const [wechatCopyError, setWechatCopyError] = useState<string | null>(null);
  const wechatCopyPendingRef = useRef(false);
  const wechatCopyResetTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (wechatCopyResetTimerRef.current !== null) {
      window.clearTimeout(wechatCopyResetTimerRef.current);
    }
    if (markdownCopyTimerRef.current !== null) {
      window.clearTimeout(markdownCopyTimerRef.current);
    }
  }, []);

  const flashMarkdownCopyNotice = useCallback((status: "copied" | "error") => {
    if (markdownCopyTimerRef.current !== null) {
      window.clearTimeout(markdownCopyTimerRef.current);
    }
    setMarkdownCopyNotice(status);
    markdownCopyTimerRef.current = window.setTimeout(() => setMarkdownCopyNotice(null), 2200);
  }, []);

  const resolveExportContent = useCallback(
    () => resolveEditorExportContent({
      editor,
      getMobilePlainTextValue,
      markdownSource,
      useMarkdownSourceEditor,
      useMobilePlainTextEditor,
    }),
    [editor, getMobilePlainTextValue, markdownSource, useMarkdownSourceEditor, useMobilePlainTextEditor],
  );

  const handleCopyToWeChat = useCallback(async () => {
    if (!isEditorReady(editor) || wechatCopyPendingRef.current) {
      return;
    }

    wechatCopyPendingRef.current = true;
    if (wechatCopyResetTimerRef.current !== null) {
      window.clearTimeout(wechatCopyResetTimerRef.current);
    }
    setWechatCopyState("copying");
    setWechatCopyError(null);
    try {
      const { copyEditorToWeChat, copyMarkdownToWeChat } = await import("@/lib/wechat-copy");
      if (useMarkdownSourceEditor) {
        await copyMarkdownToWeChat(markdownSource);
      } else {
        await copyEditorToWeChat(editor);
      }
      setWechatCopyState("copied");
      wechatCopyResetTimerRef.current = window.setTimeout(() => setWechatCopyState("idle"), 2200);
    } catch (error) {
      const { publishImageErrorMessage } = await import("@/lib/publish-image-host");
      setWechatCopyError(publishImageErrorMessage(error));
      setWechatCopyState("error");
      wechatCopyResetTimerRef.current = window.setTimeout(() => setWechatCopyState("idle"), 8000);
    } finally {
      wechatCopyPendingRef.current = false;
    }
  }, [editor, markdownSource, useMarkdownSourceEditor]);

  const handleExportPdf = useCallback((preopenedWindow?: Window | null) => {
    const content = resolveExportContent();
    if (!isEditorReady(editor) || !content || !memo) {
      return;
    }

    if (preopenedWindow === null) {
      window.alert(t("editor.pdfExport.popupBlocked"));
      return;
    }

    const opened = openNotePrintPreview(
      {
        title: title.trim() || t("common.untitledMemo"),
        notebook: notebookName,
        tags: parseTagsText(tagsText),
        updatedAt: formatDateTime(memo.updatedAt),
        html: serializeNoteDocumentForPrint(editor, content.document),
        language: i18n.resolvedLanguage ?? i18n.language,
        appearance: notePrintAppearanceFromProse(noteProse, mermaidTheme),
        labels: {
          close: t("editor.pdfExport.close"),
          error: t("editor.pdfExport.error"),
          hint: t("editor.pdfExport.hint"),
          preparing: t("editor.pdfExport.preparing"),
          print: t("editor.pdfExport.print"),
          ready: t("editor.pdfExport.ready"),
        },
      },
      preopenedWindow ?? undefined,
    );

    if (!opened) {
      window.alert(t("editor.pdfExport.popupBlocked"));
    }
  }, [editor, i18n.language, i18n.resolvedLanguage, memo, mermaidTheme, noteProse, notebookName, resolveExportContent, t, tagsText, title]);

  const handleCopyMarkdown = useCallback(async () => {
    const content = resolveExportContent();
    if (!content || !memo) {
      flashMarkdownCopyNotice("error");
      return;
    }
    const copied = await copyTextToClipboard(content.markdown).catch(() => false);
    flashMarkdownCopyNotice(copied ? "copied" : "error");
  }, [flashMarkdownCopyNotice, memo, resolveExportContent]);

  const handleCopySelectedMarkdown = useCallback(async (fromMenu = false) => {
    const captured = fromMenu
      ? menuSelection.current
      : useMobilePlainTextEditor
        ? captureMobilePlainTextSelection(mobileTextAreaRef?.current ?? null)
        : useMarkdownSourceEditor
          ? captureMarkdownImageSelection(markdownSourceEditorRef.current)
          : isEditorReady(editor)
            ? captureRichImageSelection(editor)
            : null;
    const markdown = selectionToMarkdown(captured);
    if (!markdown) {
      flashMarkdownCopyNotice("error");
      return;
    }
    const copied = await copyTextToClipboard(markdown).catch(() => false);
    flashMarkdownCopyNotice(copied ? "copied" : "error");
  }, [editor, flashMarkdownCopyNotice, markdownSourceEditorRef, mobileTextAreaRef, useMarkdownSourceEditor, useMobilePlainTextEditor]);

  const handleExportMarkdown = useCallback(() => {
    const content = resolveExportContent();
    if (!content || !memo) {
      return;
    }

    void import("@/lib/note-markdown-export").then(({ buildSingleNoteMarkdown, downloadMarkdownFile }) => {
      downloadMarkdownFile(buildSingleNoteMarkdown(content.markdown, title, parseTagsText(tagsText)), title, t("common.untitledMemo"));
    });
  }, [memo, notebookName, resolveExportContent, t, tagsText, title]);

  const handleExportHtml = useCallback(async () => {
    const content = resolveExportContent();
    if (!isEditorReady(editor) || !content || !memo) {
      return;
    }

    try {
      const [{ downloadNoteHtmlFile, getHtmlImageEmbedNoticeKind }, { NOTE_HTML_FULL_STYLES }] = await Promise.all([
        import("@/lib/note-html-export"),
        import("@/lib/note-html-export-assets"),
      ]);
      const { images } = await downloadNoteHtmlFile({
        bodyHtml: serializeNoteDocumentForPrint(editor, content.document),
        title: title.trim() || t("common.untitledMemo"),
        notebook: notebookName,
        tags: parseTagsText(tagsText),
        updatedAt: formatDateTime(memo.updatedAt),
        language: i18n.resolvedLanguage ?? i18n.language,
        fallbackTitle: t("common.untitledMemo"),
        styles: NOTE_HTML_FULL_STYLES,
      });

      const noticeKind = getHtmlImageEmbedNoticeKind(images);
      if (noticeKind === "partial") {
        window.alert(t("editor.htmlExport.imageEmbedPartial", {
          embedded: images.embedded,
          total: images.total,
          failed: images.failed,
        }));
      } else if (noticeKind === "failed-all") {
        window.alert(t("editor.htmlExport.imageEmbedFailed", {
          total: images.total,
        }));
      }
    } catch {
      window.alert(t("editor.htmlExport.error"));
    }
  }, [editor, i18n.language, i18n.resolvedLanguage, memo, notebookName, resolveExportContent, t, tagsText, title]);

  useLayoutEffect(() => {
    menuSelection.current = null;
    setHasSelectionInMoreMenu(false);
    setImageShareSource(null);
  }, [editorInstanceMemoKey]);

  const handleMoreMenuOpenChange = (open: boolean) => {
    menuSelection.current = null;
    if (!open || !editorIsHydratedForCurrentMemo) {
      setHasSelectionInMoreMenu(false);
      return;
    }
    if (useMobilePlainTextEditor) {
      menuSelection.current = captureMobilePlainTextSelection(mobileTextAreaRef?.current ?? null);
      setHasSelectionInMoreMenu(Boolean(selectionToMarkdown(menuSelection.current)));
      return;
    }
    if (!isEditorReady(editor)) {
      setHasSelectionInMoreMenu(false);
      return;
    }
    menuSelection.current = useMarkdownSourceEditor
      ? captureMarkdownImageSelection(markdownSourceEditorRef.current)
      : captureRichImageSelection(editor);
    setHasSelectionInMoreMenu(Boolean(selectionToMarkdown(menuSelection.current)));
  };

  const openImageShare = useCallback((selection: NoteImageSelection | null) => {
    if (!isEditorReady(editor) || !memo || !editorIsHydratedForCurrentMemo) return;
    const content = resolveExportContent();
    if (!content) return;
    const selectedDoc = selection && imageSelectionDocument(selection);
    setImageShareSource({
      bodyHtml: serializeNoteDocumentForPrint(editor, content.document),
      selectionBodyHtml: selectedDoc ? serializeNoteDocumentForPrint(editor, selectedDoc) : undefined,
      title: title.trim() || t("common.untitledMemo"),
      notebook: notebookName,
      tags: parseTagsText(tagsText),
      updatedAt: formatDateTime(memo.updatedAt),
      language: i18n.resolvedLanguage ?? i18n.language,
      fallbackTitle: t("common.untitledMemo"),
    });
  }, [editor, editorIsHydratedForCurrentMemo, i18n.language, i18n.resolvedLanguage, memo, notebookName, resolveExportContent, t, tagsText, title]);

  const handleSaveAsTemplate = useCallback(() => {
    if (!memo || effectiveReadOnly) {
      return;
    }

    const name = window.prompt(t("templates.templateNamePrompt"), memo.title || "");
    if (!name?.trim()) {
      return;
    }

    const currentMarkdown = useMobilePlainTextEditor
      ? getMobilePlainTextValue()
      : isEditorReady(editor)
        ? docToMarkdown(editor.getJSON() as TiptapDoc)
        : memo.contentMarkdown;
    const currentTemplateMemo: MemoDetail = {
      ...memo,
      title,
      tags: parseTagsText(tagsText),
      contentJson: markdownToDoc(currentMarkdown),
      contentMarkdown: currentMarkdown,
    };
    void onSaveAsTemplate(currentTemplateMemo, name.trim());
  }, [editor, effectiveReadOnly, getMobilePlainTextValue, memo, onSaveAsTemplate, t, tagsText, title, useMobilePlainTextEditor]);

  useEffect(() => {
    if (
      !documentActionRequest ||
      documentActionRequest.memoId !== memo?.id ||
      hydratedEditorMemoId !== memo.id ||
      !isEditorReady(editor)
    ) {
      return;
    }

    onDocumentActionConsumed?.(documentActionRequest.id);
    dispatchMemoDocumentAction(
      documentActionRequest.action,
      {
        exportHtml: () => void handleExportHtml(),
        exportMarkdown: handleExportMarkdown,
        exportPdf: handleExportPdf,
        saveAsTemplate: handleSaveAsTemplate,
        share: () => {
          if (canShareMemo) setShareOpen(true);
        },
        shareImage: () => openImageShare(null),
        copyWeChat: () => void handleCopyToWeChat(),
      },
      documentActionRequest.printWindow,
    );
  }, [
    canShareMemo,
    documentActionRequest,
    editor,
    handleCopyToWeChat,
    handleExportHtml,
    handleExportMarkdown,
    handleExportPdf,
    openImageShare,
    handleSaveAsTemplate,
    hydratedEditorMemoId,
    memo,
    onDocumentActionConsumed,
  ]);

  return {
    handleCopyMarkdown,
    handleCopySelectedMarkdown,
    handleCopyToWeChat,
    handleExportHtml,
    handleExportMarkdown,
    handleExportPdf,
    handleMoreMenuOpenChange,
    hasSelectionInMoreMenu,
    markdownCopyNotice,
    handleOpenImageShare: () => openImageShare(menuSelection.current),
    handleSaveAsTemplate,
    imageShareSource,
    handleImageShareOpenChange: (open: boolean) => {
      if (!open) setImageShareSource(null);
    },
    setShareOpen,
    shareOpen,
    wechatCopyState,
    wechatCopyError,
  };
};
