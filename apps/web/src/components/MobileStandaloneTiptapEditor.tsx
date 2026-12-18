import "katex/dist/katex.min.css";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { EditorContent, useEditor } from "@tiptap/react";
import { PdfAttachment } from "@/components/editor/PdfAttachment";
import { FileAttachment } from "@/components/editor/FileAttachment";
import Image from "@tiptap/extension-image";
import { mergeAttributes } from "@tiptap/core";
import Placeholder from "@tiptap/extension-placeholder";
import { ImageGallery, createEdgeEverDocumentExtensions, docToMarkdown, emptyDoc, getImageReferrerPolicy, isPdfAttachment, wrapDetailsContentHtml, type TiptapDoc } from "@edgeever/shared";
import { createEdgeEverMathematics } from "@edgeever/shared/mathematics";
import { createNativeImageGalleryView, NATIVE_IMAGE_GALLERY_CSS } from "@edgeever/shared/native-image-gallery";
import { NEW_IMAGE_WIDTH_PERCENT } from "@edgeever/shared/image-display";
import { insertUploadedResources } from "@/lib/resource-insertion";
import { getResourceInsertionTarget } from "@/lib/resource-insertion-target";
import { executeMobileBlockAction, getMobileEditorInputAttributes, getMobileEditorPlaceholder } from "@edgeever/shared/mobile-editor";
import { EdgeEverLink } from "@edgeever/shared/editor-link";
import { activateHeadingAnchorClick } from "@/lib/editor-heading-anchor";
import { createInlineFieldExtension } from "@/components/editor/InlineField";
import {
  MobileEditorFallback,
  MobileEditorHeader,
  MobileEditorNotebookButton,
  MobileEditorNotebookSheet,
  MobileEditorToolbar,
} from "@/components/MobileStandaloneEditorParts";
import { defaultLocale, normalizeLocale } from "@/i18n/locales";
import { compressImageForUpload } from "@/lib/image-compression";
import {
  getMobileEditorParams,
  getMobileEditorStatusClassName,
  uploadMobileEditorResource,
} from "@/lib/mobile-editor-standalone";
import { createMarkdownImagePasteRule } from "@/lib/markdown-image-paste";
import { preserveEmptyListIndentOnBackspace, wrapIndentedParagraphInList } from "@/lib/editor-shortcuts";
import { ThemeBlock } from "./ThemeBlock";
import { EditorTagPicker } from "./EditorTagPicker";
import { useMobileStandaloneEditorPersistence } from "./useMobileStandaloneEditorPersistence";
import { isLocalMemoId } from "@/lib/local-mirror";
import { api } from "@/lib/api";
import { memoShareQueryKey } from "@/lib/memo-share-query";

const ShareMemoDialog = lazy(() =>
  import("./dialogs/ShareMemoDialog").then((module) => ({ default: module.ShareMemoDialog })),
);

const ProtectedExternalImage = Image.extend({
  addPasteRules() {
    return [createMarkdownImagePasteRule(this.type)];
  },
  renderHTML({ HTMLAttributes }) {
    const referrerPolicy = getImageReferrerPolicy(HTMLAttributes.src);
    return [
      "img",
      mergeAttributes(
        this.options.HTMLAttributes,
        HTMLAttributes,
        referrerPolicy ? { referrerpolicy: referrerPolicy } : {},
      ),
    ];
  },
});

type MobileStandaloneTiptapEditorProps = {
  memoId?: string | null;
  onLeave?: () => void;
};

export const MobileStandaloneTiptapEditor = ({
  memoId: memoIdProp,
  onLeave,
}: MobileStandaloneTiptapEditorProps = {}) => {
  const params = useMemo(() => getMobileEditorParams(), []);
  const { t, i18n } = useTranslation();
  const memoId = memoIdProp ?? params.get("memoId");
  const locale = normalizeLocale(i18n.resolvedLanguage ?? i18n.language) ?? defaultLocale;
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const [, setToolbarVersion] = useState(0);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const onEditorDocUpdateRef = useRef<(doc: TiptapDoc) => void>(() => {});
  const [shareOpen, setShareOpen] = useState(false);

  const inlineFieldExtension = useMemo(() => createInlineFieldExtension(i18n.getFixedT(locale)), [i18n, locale]);
  const editor = useEditor({
    extensions: [
      ...createEdgeEverDocumentExtensions({
        mathematics: createEdgeEverMathematics(),
        starterKit: { link: false },
        image: ProtectedExternalImage.configure({
          allowBase64: false,
          inline: false,
        }),
        gallery: ImageGallery.extend({
          addNodeView() { return createNativeImageGalleryView(() => localeRef.current); },
        }),
        pdf: PdfAttachment,
        file: FileAttachment,
        table: { table: { renderWrapper: true } },
      }),
      EdgeEverLink,
      inlineFieldExtension,
      ThemeBlock,
      Placeholder.configure({
        placeholder: getMobileEditorPlaceholder(locale),
      }),
    ],
    content: emptyDoc(),
    editorProps: {
      attributes: getMobileEditorInputAttributes("edgeever-mobile-tiptap-content"),
      transformPastedHTML: (html) => wrapDetailsContentHtml(html),
      handleKeyDown: (view, event) => {
        if (event.key !== "Backspace" || !preserveEmptyListIndentOnBackspace(view.state, view.dispatch)) {
          return false;
        }
        event.preventDefault();
        return true;
      },
    },
    onUpdate: ({ editor: activeEditor }) => {
      onEditorDocUpdateRef.current(activeEditor.getJSON() as TiptapDoc);
    },
  });

  const {
    memo,
    memoRef,
    contentJsonRef,
    title,
    tagsText,
    saveState,
    error,
    setError,
    setSaveStateStable,
    notebookOptions,
    notebookUpdatePending,
    notebookSheetOpen,
    setNotebookSheetOpen,
    handleEditorDocUpdate,
    handleTitleChange,
    handleTagsChange,
    handleNotebookChange,
    loadTags,
    leavePage,
  } = useMobileStandaloneEditorPersistence({
    memoId,
    editor,
    onLeave,
  });

  const shareMemoId = memo && !isLocalMemoId(memo.id) ? memo.id : null;
  const shareStatusQuery = useQuery({
    queryKey: memoShareQueryKey(shareMemoId ?? ""),
    queryFn: () => {
      if (!shareMemoId) throw new Error("Memo share query requires a memo id");
      return api.getMemoShare(shareMemoId);
    },
    enabled: Boolean(shareMemoId),
    retry: false,
    staleTime: 30_000,
  });
  const isMemoShared = Boolean(shareStatusQuery.data?.share);

  onEditorDocUpdateRef.current = handleEditorDocUpdate;

  useEffect(() => {
    if (!editor) {
      return;
    }

    const refreshToolbar = () => setToolbarVersion((version) => version + 1);

    editor.on("selectionUpdate", refreshToolbar);
    editor.on("transaction", refreshToolbar);
    editor.on("focus", refreshToolbar);
    editor.on("blur", refreshToolbar);

    return () => {
      editor.off("selectionUpdate", refreshToolbar);
      editor.off("transaction", refreshToolbar);
      editor.off("focus", refreshToolbar);
      editor.off("blur", refreshToolbar);
    };
  }, [editor]);

  const handleResourceUpload = async (file?: File | null) => {
    const currentMemo = memoRef.current;
    if (!currentMemo || !editor || !file) {
      return;
    }

    setError(null);
    try {
      const isImage = file.type.startsWith("image/");
      setSaveStateStable(isImage ? "compressing" : "uploading");
      const uploadFile = isImage ? (await compressImageForUpload(file)).file : file;
      setSaveStateStable("uploading");
      const { resource } = await uploadMobileEditorResource(currentMemo.id, uploadFile);
      if (resource.kind === "image") {
        const target = getResourceInsertionTarget(editor.state.selection);
        editor.chain().focus().command(insertUploadedResources(target, [{
          type: "image",
          attrs: {
            src: resource.url,
            alt: file.name,
            title: file.name,
            width: NEW_IMAGE_WIDTH_PERCENT,
          },
        }], true)).run();
      } else if (isPdfAttachment(file.type, resource.filename || file.name)) {
        editor
          .chain()
          .focus()
          .insertContent({
            type: "paragraph",
            content: [{
              type: "edgeeverPdfAttachment",
              attrs: {
                url: resource.url,
                label: `附件：${resource.filename || file.name}`,
                filename: resource.filename || file.name,
                mimeType: resource.mimeType || file.type || "application/pdf",
                byteSize: resource.byteSize,
                displayMode: "compact",
              },
            }],
          })
          .run();
      } else {
        const filename = resource.filename || file.name;
        editor
          .chain()
          .focus()
          .insertContent({
            type: "paragraph",
            content: [{
              type: "edgeeverFileAttachment",
              attrs: {
                url: resource.url,
                label: `附件：${filename}`,
                filename,
                mimeType: file.type,
                byteSize: resource.byteSize,
              },
            }],
          })
          .run();
      }
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : t("editor.uploadState.fileFailed"));
      setSaveStateStable("error");
    }
  };

  const saveLabel =
    saveState === "loading"
      ? t("editor.loading")
      : saveState === "saving"
        ? t("editor.saveState.saving")
        : saveState === "compressing"
          ? t("editor.uploadState.compressing")
          : saveState === "uploading"
            ? t("editor.uploadState.uploading")
            : saveState === "dirty"
              ? t("editor.saveState.unsaved")
              : saveState === "saved"
                ? t("editor.saveState.saved")
                : saveState === "local-draft"
                  ? t("editor.saveState.unsaved")
                  : saveState === "leaving"
                    ? t("editor.backToList")
                    : saveState === "error"
                      ? t("editor.saveState.error")
                      : t("editor.saveState.saved");
  const statusClassName = getMobileEditorStatusClassName(saveState);
  const editorActionDisabled =
    !memo || !editor || saveState === "loading" || saveState === "compressing" || saveState === "uploading" || saveState === "leaving";
  const currentNotebookLabel =
    notebookOptions.find((notebook) => notebook.id === memo?.notebookId)?.name ?? t("editor.notebookFallback");
  const shareActionLabel = t(
    memo && isLocalMemoId(memo.id)
      ? "sharing.afterSync"
      : isMemoShared
        ? "sharing.manage"
        : "sharing.action",
  );
  const shareActionDisabled = !memo || saveState === "loading" || isLocalMemoId(memo.id);
  const activeListItemType = editor?.isActive("taskItem") ? "taskItem" : "listItem";
  const historyAvailable = (command: "undo" | "redo") => {
    if (!editor || editor.isDestroyed) return false;
    try {
      return editor.can().chain().focus()[command]().run();
    } catch {
      return false;
    }
  };
  const canWrapIndentedParagraph = Boolean(editor && wrapIndentedParagraphInList(editor.state, undefined));

  const fallbackMarkdown = memo ? docToMarkdown(contentJsonRef.current) : "";
  const runEditorCommand = (command: () => boolean) => {
    if (editorActionDisabled || !editor) {
      return;
    }

    command();
    editor.commands.focus();
  };

  return (
    <div className="mobile-editor-shell">
      <style>{NATIVE_IMAGE_GALLERY_CSS}</style>
      <MobileEditorHeader
        saveLabel={saveLabel}
        statusClassName={statusClassName}
        saveState={saveState}
        onLeave={() => void leavePage()}
        shareLabel={shareActionLabel}
        shareActive={isMemoShared}
        shareDisabled={shareActionDisabled}
        onShare={() => setShareOpen(true)}
      />

      <main className="mobile-editor-main">
        {error && <div className="mobile-editor-error">{error}</div>}
        <input
          className="mobile-editor-title"
          value={title}
          autoComplete="on"
          autoCorrect="on"
          inputMode="text"
          placeholder={t("common.untitledMemo")}
          onChange={(event) => handleTitleChange(event.target.value)}
        />
        <div className="mobile-editor-meta-row">
          <MobileEditorNotebookButton
            label={currentNotebookLabel}
            disabled={!memo || notebookUpdatePending || saveState === "loading" || notebookOptions.length === 0}
            onOpen={() => setNotebookSheetOpen(true)}
          />
          <EditorTagPicker
            contentMarkdown={fallbackMarkdown}
            disabled={!memo || saveState === "loading"}
            loadTags={loadTags}
            presentation="dialog"
            title={title}
            value={tagsText}
            onChange={handleTagsChange}
          />
        </div>

        <MobileEditorToolbar
          disabled={editorActionDisabled}
          undoAvailable={historyAvailable("undo")}
          redoAvailable={historyAvailable("redo")}
          boldActive={Boolean(editor?.isActive("bold"))}
          heading1Active={Boolean(editor?.isActive("heading", { level: 1 }))}
          heading2Active={Boolean(editor?.isActive("heading", { level: 2 }))}
          heading3Active={Boolean(editor?.isActive("heading", { level: 3 }))}
          bulletListActive={Boolean(editor?.isActive("bulletList"))}
          orderedListActive={Boolean(editor?.isActive("orderedList"))}
          taskListActive={Boolean(editor?.isActive("taskList"))}
          increaseListIndentAvailable={canWrapIndentedParagraph || Boolean(editor?.can().chain().focus().sinkListItem(activeListItemType).run())}
          decreaseListIndentAvailable={Boolean(editor?.can().chain().focus().liftListItem(activeListItemType).run())}
          blockquoteActive={Boolean(editor?.isActive("blockquote"))}
          codeBlockActive={Boolean(editor?.isActive("codeBlock"))}
          tableActive={Boolean(editor?.isActive("table"))}
          detailsActive={Boolean(editor?.isActive("details"))}
          locale={locale}
          onUndo={() => runEditorCommand(() => editor?.chain().focus().undo().run() ?? false)}
          onRedo={() => runEditorCommand(() => editor?.chain().focus().redo().run() ?? false)}
          onPickImage={() => imageInputRef.current?.click()}
          onToggleBold={() => runEditorCommand(() => executeMobileBlockAction(editor, "bold"))}
          onToggleHeading1={() => runEditorCommand(() => executeMobileBlockAction(editor, "heading1"))}
          onToggleHeading2={() => runEditorCommand(() => executeMobileBlockAction(editor, "heading2"))}
          onToggleHeading3={() => runEditorCommand(() => executeMobileBlockAction(editor, "heading3"))}
          onToggleBulletList={() => runEditorCommand(() => (
            editor ? wrapIndentedParagraphInList(editor.state, editor.view.dispatch, "bulletList") || editor.commands.toggleBulletList() : false
          ))}
          onToggleOrderedList={() => runEditorCommand(() => executeMobileBlockAction(editor, "orderedList"))}
          onToggleTaskList={() => runEditorCommand(() => (
            editor ? wrapIndentedParagraphInList(editor.state, editor.view.dispatch, "taskList") || editor.commands.toggleTaskList() : false
          ))}
          onIncreaseListIndent={() => runEditorCommand(() => (
            editor ? wrapIndentedParagraphInList(editor.state, editor.view.dispatch) || editor.commands.sinkListItem(activeListItemType) : false
          ))}
          onDecreaseListIndent={() => runEditorCommand(() => executeMobileBlockAction(editor, "decreaseListIndent"))}
          onToggleBlockquote={() => runEditorCommand(() => executeMobileBlockAction(editor, "blockquote"))}
          onToggleCodeBlock={() => runEditorCommand(() => executeMobileBlockAction(editor, "codeBlock"))}
          onInsertTable={() => runEditorCommand(() => executeMobileBlockAction(editor, "table"))}
          onToggleDetails={() => runEditorCommand(() => executeMobileBlockAction(editor, "details"))}
          onSetHorizontalRule={() => runEditorCommand(() => executeMobileBlockAction(editor, "horizontalRule"))}
        />
        <input
          ref={imageInputRef}
          type="file"
          accept="*/*"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void handleResourceUpload(file);
          }}
        />

        {notebookSheetOpen && (
          <MobileEditorNotebookSheet
            options={notebookOptions}
            selectedNotebookId={memo?.notebookId}
            updating={notebookUpdatePending}
            onClose={() => setNotebookSheetOpen(false)}
            onSelect={(notebookId) => void handleNotebookChange(notebookId)}
          />
        )}

        <div
          className="edgeever-mobile-tiptap-editor"
          onClickCapture={(event) => {
            activateHeadingAnchorClick(event, editor && !editor.isDestroyed ? editor.view : null);
          }}
        >
          <EditorContent editor={editor} />
        </div>

        {saveState === "error" && fallbackMarkdown && <MobileEditorFallback markdown={fallbackMarkdown} />}
      </main>
      {shareOpen && memo ? (
        <Suspense fallback={null}>
          <ShareMemoDialog memoId={memo.id} open={shareOpen} onOpenChange={setShareOpen} />
        </Suspense>
      ) : null}
    </div>
  );
};
