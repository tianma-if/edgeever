import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { useEditor, type Editor } from "@tiptap/react";
import type { useEditorExtensionSetup } from "./useEditorExtensionSetup";
import Placeholder from "@tiptap/extension-placeholder";
import type { TFunction } from "i18next";
import {
  createEdgeEverDocumentExtensions,
  parseMemoLinkTarget,
  resolveMemoContentDoc,
  stripExternalTextStyleHtml,
  wrapDetailsContentHtml,
  type MemoDetail,
} from "@edgeever/shared";
import { EdgeEverLink } from "@edgeever/shared/editor-link";
import {
  AI_SPACE_SHORTCUT_CHANGED_EVENT,
  readAiSpaceShortcutPreference,
} from "@/lib/ai-space-shortcut-preference";
import { isPrimaryModifierPressed } from "@/lib/app-helpers";
import { codeBlockLowlight, EdgeEverCodeBlock } from "@/lib/code-block";
import { editorClipboardTextSerializer } from "@/lib/editor-clipboard";
import { activateHeadingAnchorClick } from "@/lib/editor-heading-anchor";
import {
  resolveEditorLinkRequireModifier,
  shouldOpenEditorLink,
} from "@/lib/editor-link-click";
import {
  applyHeadingLevelShortcut,
  applyPlainTextTab,
  getAiSlashCommandStart,
  headingShortcutLevelFromEvent,
  preserveEmptyListIndentOnBackspace,
  shouldOpenAiFromSpace,
} from "@/lib/editor-shortcuts";
import {
  extractStandaloneBookmarkPasteUrl,
  pasteBlockMarkdown,
  pasteExternalVideoEmbed,
  shouldPreferClipboardTableOverFiles,
} from "@/lib/markdown-text-paste";
import { ThemeBlock } from "@/components/ThemeBlock";
import { ActiveHeadingIndicator } from "./active-heading-indicator";
import { getAttachmentLinkFromEventTarget } from "./attachment-resource-menu";
import { FileAttachment } from "./FileAttachment";
import { EditableImageGallery } from "./ImageGallery";
import { ImageUploadPlaceholderExtension } from "./image-upload-placeholder";
import { PdfAttachment } from "./PdfAttachment";
import { ResizableImage } from "./ResizableImage";
import {
  getResourceFilesFromDataTransfer,
  handleResourceFileDrop,
  isEditorReady,
  MOBILE_EDITOR_QUERY,
} from "./editor-pane-helpers";
import {
  editorStateSignatureChanged,
  getEditorStateSignature,
} from "./editor-state-signature";

type UseEditorTiptapInstanceParams = {
  memo: MemoDetail | null;
  memoRef: MutableRefObject<MemoDetail | null>;
  editorRef: MutableRefObject<Editor | null>;
  effectiveReadOnly: boolean;
  editorIsHydratedForCurrentMemo: boolean;
  spellcheckEnabled: boolean;
  aiSpaceShortcutEnabledRef: MutableRefObject<boolean>;
  shouldBypassHeadingZeroForFocusZoomRef: MutableRefObject<() => boolean>;
  openAiAssistantRef: MutableRefObject<() => void>;
  openExternalLinkDialogRef: MutableRefObject<() => void>;
  openNoteSearchFromSelectionRef: MutableRefObject<(text: string, showReplace?: boolean) => void>;
  onBookmarkUrlPastedRef: MutableRefObject<(memoId: string | null, url: string | null) => void>;
  insertResourceFiles: (files: File[], insertPos?: number) => boolean;
  onOpenMemo?: (memoId: string, options?: { heading?: string | null }) => void;
  extensionSetup: ReturnType<typeof useEditorExtensionSetup>;
  setEditorContentVersion: Dispatch<SetStateAction<number>>;
  setEditorStateVersion: Dispatch<SetStateAction<number>>;
  t: TFunction;
};

export function useEditorTiptapInstance({
  memo,
  memoRef,
  editorRef,
  effectiveReadOnly,
  editorIsHydratedForCurrentMemo,
  spellcheckEnabled,
  aiSpaceShortcutEnabledRef,
  shouldBypassHeadingZeroForFocusZoomRef,
  openAiAssistantRef,
  openExternalLinkDialogRef,
  openNoteSearchFromSelectionRef,
  onBookmarkUrlPastedRef,
  insertResourceFiles,
  onOpenMemo,
  extensionSetup,
  setEditorContentVersion,
  setEditorStateVersion,
  t,
}: UseEditorTiptapInstanceParams) {
  const {
    mathematicsExtensions,
    pluginEmbedExtension,
    videoEmbedExtension,
    bookmarkCardExtension,
    embeddedCanvasExtension,
    inlineFieldExtension,
    slashCommandExtension,
    noteLinkSuggestionExtension,
    noteReferenceCardExtension,
  } = extensionSetup;
  const editor = useEditor({
    extensions: [
      ...createEdgeEverDocumentExtensions({
        mathematics: mathematicsExtensions,
        codeBlock: false,
        starterKit: {
          codeBlock: false,
          link: false,
          dropcursor: { color: "#16A06E", width: 2 },
          trailingNode: false,
        },
        image: false,
        gallery: EditableImageGallery,
        pdf: PdfAttachment,
        file: FileAttachment,
        pluginEmbed: pluginEmbedExtension,
        videoEmbed: videoEmbedExtension,
        bookmarkCard: bookmarkCardExtension,
        embeddedCanvas: embeddedCanvasExtension,
        table: { table: { renderWrapper: true } },
      }),
      EdgeEverLink.configure({ openOnClick: false }),
      inlineFieldExtension,
      EdgeEverCodeBlock.configure({ lowlight: codeBlockLowlight, defaultLanguage: "plaintext" }),
      ThemeBlock,
      ResizableImage.configure({
        allowBase64: false,
        inline: false,
      }),
      ImageUploadPlaceholderExtension,
      ActiveHeadingIndicator,
      Placeholder.configure({
        placeholder: () => aiSpaceShortcutEnabledRef.current
          ? t("editor.placeholder")
          : t("editor.placeholderCommands"),
      }),
      slashCommandExtension,
      noteLinkSuggestionExtension,
      noteReferenceCardExtension,
    ],
    content: memo
      ? resolveMemoContentDoc(memo.contentJson, memo.contentMarkdown)
      : { type: "doc", content: [{ type: "paragraph" }] },
    editable: Boolean(memo && !effectiveReadOnly && editorIsHydratedForCurrentMemo),
    editorProps: {
      clipboardTextSerializer: editorClipboardTextSerializer,
      attributes: {
        class: "edgeever-note-rich-editor prose prose-slate max-w-none focus:outline-none min-h-[240px] lg:min-h-[180px]",
        spellcheck: spellcheckEnabled ? "true" : "false",
      },
      handleKeyDown: (view, event) => {
        if (view.editable) {
          const headingLevel = headingShortcutLevelFromEvent(event);
          if (headingLevel === 0 && shouldBypassHeadingZeroForFocusZoomRef.current()) {
            return false;
          }
          if (
            headingLevel !== null
            && applyHeadingLevelShortcut(view.state, view.dispatch, headingLevel)
          ) {
            event.preventDefault();
            return true;
          }
        }

        const { selection } = view.state;
        const currentNode = selection.$from.parent;
        if (event.key === "Backspace" && preserveEmptyListIndentOnBackspace(view.state, view.dispatch)) {
          event.preventDefault();
          return true;
        }

        if (event.key === "Tab" && applyPlainTextTab(view.state, view.dispatch, event.shiftKey)) {
          event.preventDefault();
          return true;
        }

        if (aiSpaceShortcutEnabledRef.current && shouldOpenAiFromSpace({
          altKey: event.altKey,
          ctrlKey: event.ctrlKey,
          isComposing: event.isComposing,
          isEmptyParagraph: currentNode.type.name === "paragraph" && currentNode.content.size === 0,
          key: event.key,
          keyCode: event.keyCode,
          metaKey: event.metaKey,
          repeat: event.repeat,
          selectionEmpty: selection.empty,
          shiftKey: event.shiftKey,
        })) {
          event.preventDefault();
          window.requestAnimationFrame(() => openAiAssistantRef.current());
          return true;
        }

        const shortcutKey = event.key.toLowerCase();
        // Command on Apple, Control elsewhere. Control stays free for macOS text movement.
        if (isPrimaryModifierPressed(event) && !event.altKey && !event.shiftKey && shortcutKey === "k") {
          event.preventDefault();
          openExternalLinkDialogRef.current();
          return true;
        }

        if (
          (shortcutKey !== "f" && shortcutKey !== "h") ||
          !isPrimaryModifierPressed(event) ||
          event.altKey ||
          (shortcutKey === "f" && event.shiftKey)
        ) {
          return false;
        }

        const { from, to } = selection;
        if (from === to) {
          return false;
        }

        const selectedText = view.state.doc.textBetween(from, to, "\n").trim();
        if (!selectedText) {
          return false;
        }

        event.preventDefault();
        openNoteSearchFromSelectionRef.current(selectedText, shortcutKey === "h");
        return true;
      },
      handleTextInput: (view, from, to, text) => {
        if (from !== to) return false;
        const resolved = view.state.doc.resolve(from);
        if (resolved.parent.type.name !== "paragraph") return false;
        const textBefore = view.state.doc.textBetween(resolved.start(), from, "\n", "\n");
        const commandStart = getAiSlashCommandStart({
          caretPosition: from,
          insertedText: text,
          textBefore,
        });
        if (commandStart === null) return false;

        view.dispatch(view.state.tr.delete(commandStart, from));
        window.requestAnimationFrame(() => openAiAssistantRef.current());
        return true;
      },
      handleClick: (_view, _pos, event) => {
        const target = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
        if (!target) {
          return false;
        }

        // Attachment chips use the resource action menu — never treat as a plain hyperlink open.
        if (getAttachmentLinkFromEventTarget(target)) {
          return false;
        }

        // In-note `#heading` links scroll inside this note. They must not open a new window.
        if (activateHeadingAnchorClick(event, _view)) {
          return true;
        }

        // Read preference/viewport at click time so settings changes apply without remounting the editor.
        const isMobile =
          typeof window !== "undefined" && window.matchMedia(MOBILE_EDITOR_QUERY).matches;
        const requireModifier = resolveEditorLinkRequireModifier(isMobile);
        if (!shouldOpenEditorLink(event, _view.editable, { requireModifier })) {
          return false;
        }

        const href = target.getAttribute("href");
        const memoTarget = parseMemoLinkTarget(href);
        event.preventDefault();
        if (memoTarget) {
          onOpenMemo?.(memoTarget.memoId, memoTarget.heading ? { heading: memoTarget.heading } : undefined);
        } else if (href) {
          window.open(target.href, "_blank", "noopener,noreferrer");
        }
        return true;
      },
      transformPastedHTML: (html) => wrapDetailsContentHtml(stripExternalTextStyleHtml(html)),
      handlePaste: (view, event) => {
        const files = getResourceFilesFromDataTransfer(event.clipboardData);

        if (files.length === 0 || shouldPreferClipboardTableOverFiles(event.clipboardData, files)) {
          if (pasteExternalVideoEmbed(view, event.clipboardData)) return true;
          const bookmarkPasteUrl = extractStandaloneBookmarkPasteUrl(view, event.clipboardData);
          const handledBlock = pasteBlockMarkdown(view, event.clipboardData);
          if (bookmarkPasteUrl && !handledBlock && memoRef.current?.id) {
            onBookmarkUrlPastedRef.current(memoRef.current.id, bookmarkPasteUrl);
          } else {
            onBookmarkUrlPastedRef.current(null, null);
          }
          return handledBlock;
        }

        event.preventDefault();
        insertResourceFiles(files);
        return true;
      },
      handleDrop: (view, event) => handleResourceFileDrop(view, event, insertResourceFiles),
    },
  }, [
    // Keep one TipTap view for the pane lifetime. A newly created memo already
    // reuses this instance across local→durable id remaps; switching notes now
    // also reuses it and resets undo history via resetEditorDocument.
  ]);

  useEffect(() => {
    editorRef.current = editor;
    return () => {
      if (editorRef.current === editor) {
        editorRef.current = null;
      }
    };
  }, [editor, editorRef]);

  useEffect(() => {
    const syncPreference = (event?: Event) => {
      const detail = event && event.type === AI_SPACE_SHORTCUT_CHANGED_EVENT
        ? (event as CustomEvent<boolean>).detail
        : undefined;
      aiSpaceShortcutEnabledRef.current = typeof detail === "boolean"
        ? detail
        : readAiSpaceShortcutPreference();
      if (isEditorReady(editor)) {
        editor.view.dispatch(editor.state.tr);
      }
    };
    window.addEventListener(AI_SPACE_SHORTCUT_CHANGED_EVENT, syncPreference);
    window.addEventListener("storage", syncPreference);
    return () => {
      window.removeEventListener(AI_SPACE_SHORTCUT_CHANGED_EVENT, syncPreference);
      window.removeEventListener("storage", syncPreference);
    };
  }, [aiSpaceShortcutEnabledRef, editor]);

  useEffect(() => {
    if (!isEditorReady(editor)) {
      return;
    }

    const refreshCharacterCount = () => setEditorContentVersion((version) => version + 1);
    editor.on("update", refreshCharacterCount);

    return () => {
      editor.off("update", refreshCharacterCount);
    };
  }, [editor, setEditorContentVersion]);

  useEffect(() => {
    if (!isEditorReady(editor)) {
      return;
    }

    // selectionUpdate and transaction both fire for one change, and
    // meta-only transactions fire transaction without changing the
    // selection or document. Bump only when the signature the consumers
    // read actually changed, so the pane does not re-render per keystroke.
    let lastSignature: string | null = null;
    const refreshToolbar = () => {
      const signature = getEditorStateSignature(editor);
      if (!editorStateSignatureChanged(lastSignature, signature)) return;
      lastSignature = signature;
      setEditorStateVersion((version) => version + 1);
    };
    editor.on("selectionUpdate", refreshToolbar);
    editor.on("transaction", refreshToolbar);

    return () => {
      editor.off("selectionUpdate", refreshToolbar);
      editor.off("transaction", refreshToolbar);
    };
  }, [editor, setEditorStateVersion]);

  return editor;
}
