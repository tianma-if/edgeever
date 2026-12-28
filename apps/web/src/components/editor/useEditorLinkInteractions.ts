import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
} from "react";
import { useQuery } from "@tanstack/react-query";
import type { Editor } from "@tiptap/react";
import type { TFunction } from "i18next";
import {
  BOOKMARK_CARD_NODE_TYPE,
  EMBEDDED_CANVAS_NODE_TYPE,
  createMemoLinkHref,
  extractDocHeadingAnchors,
  getMemoDisplayTitle,
  parseMemoLinkHref,
  parseMemoLinkTarget,
  resolveMemoContentDoc,
  type MemoDetail,
  type MemoSummary,
} from "@edgeever/shared";
import { getAttachmentResourceId } from "@/lib/attachment-links";
import { activateHeadingAnchorClick, parseHeadingAnchorHref } from "@/lib/editor-heading-anchor";
import {
  EDITOR_LINK_OPEN_MODE_CHANGED_EVENT,
  getStoredEditorLinkOpenMode,
  shouldOpenInternalNoteLink,
  shouldShowEditorLinkOpenHint,
  type EditorLinkOpenMode,
} from "@/lib/editor-link-click";
import {
  classifyNoteLinkLookupError,
  type NoteLinkInvalidReason,
  type NoteLinkResolution,
} from "@/lib/note-link-validation";
import type { EdgeEverRepository } from "@/lib/repository";
import {
  appendTrailingParagraphAtDocumentEnd,
  clearNodeSelectionAtDocumentEnd,
} from "@/lib/resource-insertion-target";
import {
  getAttachmentHoverTarget,
  isInsideAttachmentHoverRegion,
  resolveAttachmentMenuFilename,
} from "./attachment-resource-menu";
import type { NoteLinkHintPosition } from "./EditorPaneChrome";
import { requestAutoEditNextEmbeddedCanvas } from "./EmbeddedCanvasNode";
import {
  formatNoteHeadingLinkText,
  type LoadTargetMemoHeadings,
} from "./note-link-headings";
import {
  resolveInvalidReasonLabel,
  type NoteReferenceCardLabels,
} from "./NoteReferenceCardExtension";
import {
  IMAGE_MENU_HIDE_EVENT,
  IMAGE_MENU_SHOW_EVENT,
  IMAGE_PREVIEW_SHOW_EVENT,
  type ImageMenuRequestDetail,
  type ImagePreviewRequestDetail,
} from "./ResizableImage";
import {
  getEditorNavigableLinkFromEventTarget,
  getNoteLinkFromEventTarget,
  getNoteLinkHintPosition,
  getNoteReferenceCardActionFromEventTarget,
  getNoteReferenceCardFromEventTarget,
  isEditorReady,
} from "./editor-pane-helpers";
import type { ResourceMenuTarget } from "./useEditorResourceActions";

type UseEditorLinkInteractionsParams = {
  editor: Editor | null;
  editorRef: MutableRefObject<Editor | null>;
  memoId: string | null;
  memoRef: MutableRefObject<MemoDetail | null>;
  repository: EdgeEverRepository;
  repositoryRef: MutableRefObject<EdgeEverRepository>;
  effectiveReadOnly: boolean;
  isMobileViewport: boolean;
  isMarkdownMode: boolean;
  useMarkdownSourceEditor: boolean;
  useMobilePlainTextEditor: boolean;
  desktopReadingProtection: boolean;
  noteReferenceCardLabels: NoteReferenceCardLabels;
  validateTargetForInsert: (target: MemoSummary) => Promise<NoteLinkResolution>;
  retryNoteCard: (targetMemoId: string) => Promise<void>;
  onOpenMemo?: (memoId: string, options?: { heading?: string | null }) => void;
  editorCanvasInteractionVersionRef: MutableRefObject<number>;
  openNoteLinkPickerRef: MutableRefObject<() => void>;
  insertEmbeddedWhiteboardRef: MutableRefObject<() => void>;
  validateSuggestedNoteTargetRef: MutableRefObject<(item: MemoSummary) => Promise<boolean>>;
  loadTargetMemoHeadingsRef: MutableRefObject<LoadTargetMemoHeadings>;
  onBookmarkUrlPastedRef: MutableRefObject<(memoId: string | null, url: string | null) => void>;
  resourceMenuTarget: ResourceMenuTarget | null;
  showResourceMenu: (target: ResourceMenuTarget) => void;
  hideResourceMenu: () => void;
  resetResourceActions: () => void;
  setImagePreview: (detail: ImagePreviewRequestDetail | null) => void;
  t: TFunction;
};

export function useEditorLinkInteractions({
  editor,
  editorRef,
  memoId,
  memoRef,
  repository,
  repositoryRef,
  effectiveReadOnly,
  isMobileViewport,
  isMarkdownMode,
  useMarkdownSourceEditor,
  useMobilePlainTextEditor,
  desktopReadingProtection,
  noteReferenceCardLabels,
  validateTargetForInsert,
  retryNoteCard,
  onOpenMemo,
  editorCanvasInteractionVersionRef,
  openNoteLinkPickerRef,
  insertEmbeddedWhiteboardRef,
  validateSuggestedNoteTargetRef,
  loadTargetMemoHeadingsRef,
  onBookmarkUrlPastedRef,
  resourceMenuTarget,
  showResourceMenu,
  hideResourceMenu,
  resetResourceActions,
  setImagePreview,
  t,
}: UseEditorLinkInteractionsParams) {
  const [noteLinkPickerOpen, setNoteLinkPickerOpen] = useState(false);
  const [noteLinkQuery, setNoteLinkQuery] = useState("");
  const [noteLinkValidatingMemoId, setNoteLinkValidatingMemoId] = useState<string | null>(null);
  const [noteLinkPickerError, setNoteLinkPickerError] = useState<string | null>(null);
  const [noteLinkNotice, setNoteLinkNotice] = useState<string | null>(null);
  const noteLinkNoticeTimerRef = useRef<number | null>(null);
  const [noteLinkHintPosition, setNoteLinkHintPosition] = useState<NoteLinkHintPosition | null>(null);
  const noteLinkHintVisibleRef = useRef(false);
  noteLinkHintVisibleRef.current = noteLinkHintPosition !== null;
  const resourceMenuHideTimerRef = useRef<number | null>(null);

  const openNoteLinkPicker = useCallback(() => {
    setNoteLinkPickerError(null);
    setNoteLinkValidatingMemoId(null);
    setNoteLinkPickerOpen(true);
  }, []);
  openNoteLinkPickerRef.current = openNoteLinkPicker;

  useEffect(() => {
    if (!desktopReadingProtection) return;
    setNoteLinkPickerOpen(false);
    setNoteLinkPickerError(null);
    setNoteLinkValidatingMemoId(null);
  }, [desktopReadingProtection]);

  const showNoteLinkNotice = useCallback((message: string) => {
    setNoteLinkNotice(message);
    if (noteLinkNoticeTimerRef.current !== null) {
      window.clearTimeout(noteLinkNoticeTimerRef.current);
    }
    noteLinkNoticeTimerRef.current = window.setTimeout(() => {
      noteLinkNoticeTimerRef.current = null;
      setNoteLinkNotice(null);
    }, 4000);
  }, []);

  useEffect(() => () => {
    if (noteLinkNoticeTimerRef.current !== null) {
      window.clearTimeout(noteLinkNoticeTimerRef.current);
    }
  }, []);

  const getNoteLinkInsertBlockedMessage = useCallback((resolution: Exclude<NoteLinkResolution, { status: "valid" }>) => {
    if (resolution.status === "offline") return t("noteLinkPicker.insertFailedOffline");
    if (resolution.reason === "deleted") return t("noteLinkPicker.insertFailedDeleted");
    if (resolution.reason === "forbidden") return t("noteLinkPicker.insertFailedForbidden");
    return t("noteLinkPicker.insertFailedUnavailable");
  }, [t]);

  const clearNoteLinkHint = useCallback(() => {
    if (noteLinkHintVisibleRef.current) {
      setNoteLinkHintPosition(null);
    }
  }, []);

  const noteLinkModifier = useMemo(
    () => (typeof navigator !== "undefined" && /mac|iphone|ipad|ipod/i.test(navigator.platform) ? "⌘" : "Ctrl"),
    [],
  );

  const [editorLinkOpenMode, setEditorLinkOpenMode] = useState<EditorLinkOpenMode>(() =>
    getStoredEditorLinkOpenMode(),
  );

  useEffect(() => {
    const syncMode = () => setEditorLinkOpenMode(getStoredEditorLinkOpenMode());
    const onPreferenceChanged = (event: Event) => {
      const detail = (event as CustomEvent<EditorLinkOpenMode>).detail;
      if (detail === "click" || detail === "modifier") {
        setEditorLinkOpenMode(detail);
        return;
      }
      syncMode();
    };
    window.addEventListener(EDITOR_LINK_OPEN_MODE_CHANGED_EVENT, onPreferenceChanged);
    window.addEventListener("storage", syncMode);
    return () => {
      window.removeEventListener(EDITOR_LINK_OPEN_MODE_CHANGED_EVENT, onPreferenceChanged);
      window.removeEventListener("storage", syncMode);
    };
  }, []);

  const noteLinkResultsQuery = useQuery({
    queryKey: ["memo-link-search", noteLinkQuery],
    queryFn: () => repository.listMemos({ q: noteLinkQuery, limit: 20, includeTotal: false }),
    enabled: noteLinkPickerOpen,
  });

  validateSuggestedNoteTargetRef.current = async (target: MemoSummary) => {
    const validation = await validateTargetForInsert(target);
    if (validation.status !== "valid") {
      showNoteLinkNotice(getNoteLinkInsertBlockedMessage(validation));
      return false;
    }
    return true;
  };

  loadTargetMemoHeadingsRef.current = async (target: MemoSummary) => {
    try {
      const { memo: detail } = await repositoryRef.current.getMemo(target.id, true);
      if (detail.isDeleted) {
        return {
          ok: false,
          error: getNoteLinkInsertBlockedMessage({ status: "invalid", reason: "deleted" }),
        };
      }
      if (
        detail.structuredTable
        || detail.diagramKind
        || detail.infographic
        || detail.poster
        || detail.whiteboard
        || detail.videoNote
      ) {
        return { ok: true, headings: [] };
      }
      const doc = resolveMemoContentDoc(detail.contentJson, detail.contentMarkdown);
      return { ok: true, headings: extractDocHeadingAnchors(doc) };
    } catch (error) {
      return {
        ok: false,
        error: getNoteLinkInsertBlockedMessage(classifyNoteLinkLookupError(error)),
      };
    }
  };

  const insertMemoLink = useCallback(async (target: MemoSummary, heading?: string | null) => {
    if (!isEditorReady(editor) || effectiveReadOnly || target.id === memoId) {
      return;
    }

    const activeMemoId = memoId;
    setNoteLinkPickerError(null);
    setNoteLinkValidatingMemoId(target.id);
    const validation = await validateTargetForInsert(target);
    setNoteLinkValidatingMemoId((current) => (current === target.id ? null : current));

    if (!isEditorReady(editor) || memoRef.current?.id !== activeMemoId) {
      return;
    }
    if (validation.status !== "valid") {
      setNoteLinkPickerError(getNoteLinkInsertBlockedMessage(validation));
      return;
    }

    const { from, to } = editor.state.selection;
    const selectedText = editor.state.doc.textBetween(from, to, " ").trim();
    const displayTitle = getMemoDisplayTitle(validation.memo.title ?? target.title, t("common.untitledMemo"));
    editor
      .chain()
      .focus()
      .insertContent({
        type: "text",
        text: selectedText || formatNoteHeadingLinkText(displayTitle, heading),
        marks: [{ type: "link", attrs: { href: createMemoLinkHref(validation.memo.id, heading), class: "edgeever-note-link" } }],
      })
      .run();
    setNoteLinkPickerOpen(false);
    setNoteLinkPickerError(null);
    setNoteLinkQuery("");
  }, [editor, effectiveReadOnly, getNoteLinkInsertBlockedMessage, memoId, memoRef, t, validateTargetForInsert]);

  insertEmbeddedWhiteboardRef.current = () => {
    if (!isEditorReady(editor) || effectiveReadOnly || useMarkdownSourceEditor || useMobilePlainTextEditor) {
      return;
    }
    requestAutoEditNextEmbeddedCanvas();
    editor
      .chain()
      .focus()
      .insertContent([
        { type: EMBEDDED_CANVAS_NODE_TYPE, attrs: { kind: "whiteboard" } },
        { type: "paragraph" },
      ])
      .run();
  };

  const [pastedBookmarkPrompt, setPastedBookmarkPrompt] = useState<{ memoId: string; url: string } | null>(null);
  const pastedBookmarkDismissTimerRef = useRef<number | null>(null);

  onBookmarkUrlPastedRef.current = (targetMemoId, url) => {
    if (targetMemoId && url) {
      setPastedBookmarkPrompt({ memoId: targetMemoId, url });
      if (pastedBookmarkDismissTimerRef.current !== null) {
        window.clearTimeout(pastedBookmarkDismissTimerRef.current);
      }
      pastedBookmarkDismissTimerRef.current = window.setTimeout(() => {
        setPastedBookmarkPrompt((current) => (current?.url === url ? null : current));
      }, 8000);
    } else {
      setPastedBookmarkPrompt(null);
    }
  };

  useEffect(() => {
    setPastedBookmarkPrompt(null);
  }, [memoId]);

  useEffect(() => () => {
    if (pastedBookmarkDismissTimerRef.current !== null) {
      window.clearTimeout(pastedBookmarkDismissTimerRef.current);
    }
  }, []);

  const convertPastedUrlToBookmarkCard = useCallback(() => {
    const prompt = pastedBookmarkPrompt;
    setPastedBookmarkPrompt(null);
    if (!prompt || !isEditorReady(editor) || effectiveReadOnly || memoRef.current?.id !== prompt.memoId) {
      return;
    }
    let replaced = false;
    editor.state.doc.descendants((node, pos) => {
      if (replaced || node.type.name !== "paragraph") return true;
      const text = node.textContent.trim();
      const hasMatchingLink = text === prompt.url || (() => {
        let matched = false;
        node.forEach((child) => {
          if (child.isText && child.marks.some((mark) => mark.type.name === "link" && mark.attrs?.href === prompt.url)) {
            matched = true;
          }
        });
        return matched && text.length > 0 && text.length <= 2000 && !/\s/.test(text);
      })();
      if (!hasMatchingLink) return false;
      editor
        .chain()
        .focus()
        .insertContentAt(
          { from: pos, to: pos + node.nodeSize },
          [
            { type: BOOKMARK_CARD_NODE_TYPE, attrs: { url: prompt.url } },
            { type: "paragraph" },
          ],
        )
        .run();
      replaced = true;
      return false;
    });
  }, [editor, effectiveReadOnly, memoRef, pastedBookmarkPrompt]);

  const cancelResourceMenuHide = useCallback(() => {
    if (resourceMenuHideTimerRef.current !== null) {
      window.clearTimeout(resourceMenuHideTimerRef.current);
      resourceMenuHideTimerRef.current = null;
    }
  }, []);

  const scheduleResourceMenuHide = useCallback(() => {
    cancelResourceMenuHide();
    resourceMenuHideTimerRef.current = window.setTimeout(() => {
      resourceMenuHideTimerRef.current = null;
      hideResourceMenu();
    }, 160);
  }, [cancelResourceMenuHide, hideResourceMenu]);

  useEffect(() => {
    const showImageMenu = (event: Event) => {
      const detail = (event as CustomEvent<ImageMenuRequestDetail>).detail;
      if (!detail?.element) return;
      if (isMobileViewport && !detail.actionsElement) return;
      cancelResourceMenuHide();
      const rect = detail.element.getBoundingClientRect();
      showResourceMenu({
        ...detail,
        kind: "image",
        position: {
          left: rect.left + rect.width / 2,
          top: rect.bottom + 8,
          placement: "below",
        },
      });
    };
    const hideImageMenu = () => scheduleResourceMenuHide();
    window.addEventListener(IMAGE_MENU_SHOW_EVENT, showImageMenu);
    window.addEventListener(IMAGE_MENU_HIDE_EVENT, hideImageMenu);
    return () => {
      window.removeEventListener(IMAGE_MENU_SHOW_EVENT, showImageMenu);
      window.removeEventListener(IMAGE_MENU_HIDE_EVENT, hideImageMenu);
    };
  }, [cancelResourceMenuHide, isMobileViewport, scheduleResourceMenuHide, showResourceMenu]);

  useEffect(() => {
    const showImagePreview = (event: Event) => {
      const detail = (event as CustomEvent<ImagePreviewRequestDetail>).detail;
      if (!detail?.url) return;
      setImagePreview(detail);
    };
    window.addEventListener(IMAGE_PREVIEW_SHOW_EVENT, showImagePreview);
    return () => window.removeEventListener(IMAGE_PREVIEW_SHOW_EVENT, showImagePreview);
  }, [setImagePreview]);

  useEffect(() => {
    setImagePreview(null);
  }, [memoId, setImagePreview]);

  const showAttachmentMenu = useCallback((target: EventTarget | null) => {
    if (isMobileViewport) return false;
    const hover = getAttachmentHoverTarget(target);
    if (!hover) return false;

    const href = hover.link.getAttribute("href") || "";
    cancelResourceMenuHide();
    clearNoteLinkHint();
    showResourceMenu({
      kind: "attachment",
      element: hover.toolbar ?? undefined,
      url: href,
      filename: resolveAttachmentMenuFilename(hover, href),
      resourceId: getAttachmentResourceId(href),
      position: hover.toolbar ? { left: 0, top: 0, placement: "above" } : getNoteLinkHintPosition(hover.link),
    });
    return true;
  }, [cancelResourceMenuHide, clearNoteLinkHint, isMobileViewport, showResourceMenu]);

  const showEditorLinkOpenHint = useCallback((target: EventTarget | null) => {
    const link = getEditorNavigableLinkFromEventTarget(target);
    if (!link) {
      clearNoteLinkHint();
      return;
    }

    const href = link.getAttribute("href");
    if (parseMemoLinkHref(href) || parseHeadingAnchorHref(href)) {
      clearNoteLinkHint();
      return;
    }

    if (!shouldShowEditorLinkOpenHint(Boolean(editor?.isEditable), isMobileViewport, editorLinkOpenMode)) {
      return;
    }

    setNoteLinkHintPosition(getNoteLinkHintPosition(link));
  }, [clearNoteLinkHint, editor?.isEditable, editorLinkOpenMode, isMobileViewport]);

  const handleEditorMouseOver = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    if (showAttachmentMenu(event.target)) return;
    showEditorLinkOpenHint(event.target);
  }, [showAttachmentMenu, showEditorLinkOpenHint]);

  const handleEditorMouseOut = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    const attachmentHover = getAttachmentHoverTarget(event.target);
    if (attachmentHover) {
      if (isInsideAttachmentHoverRegion(attachmentHover, event.relatedTarget)) return;
      scheduleResourceMenuHide();
      return;
    }

    const link = getEditorNavigableLinkFromEventTarget(event.target);
    if (!link || (event.relatedTarget instanceof Node && link.contains(event.relatedTarget))) {
      return;
    }
    clearNoteLinkHint();
  }, [clearNoteLinkHint, scheduleResourceMenuHide]);

  const handleEditorClickCapture = useCallback((event: ReactMouseEvent<HTMLDivElement>) => {
    const noteCardAction = getNoteReferenceCardActionFromEventTarget(event.target);
    if (noteCardAction) {
      event.preventDefault();
      event.stopPropagation();
      setNoteLinkHintPosition(null);
      if (noteCardAction.dataset.noteCardAction === "retry") {
        const targetMemoId = noteCardAction.dataset.noteCardMemoId;
        if (targetMemoId) void retryNoteCard(targetMemoId);
      } else if (noteCardAction.dataset.noteCardAction === "remove") {
        const pos = Number(noteCardAction.dataset.noteCardPos);
        const size = Number(noteCardAction.dataset.noteCardSize);
        if (
          Number.isInteger(pos)
          && Number.isInteger(size)
          && pos >= 0
          && size > 0
          && isEditorReady(editor)
          && !effectiveReadOnly
        ) {
          const node = editor.state.doc.nodeAt(pos);
          if (node && node.type.name === "paragraph" && node.nodeSize === size) {
            editor.chain().focus().deleteRange({ from: pos, to: pos + size }).run();
          }
        }
      }
      return;
    }

    const noteCard = getNoteReferenceCardFromEventTarget(event.target);
    if (noteCard) {
      const cardMemoId = noteCard.dataset.noteCardMemoId ?? null;
      const cardStatus = noteCard.dataset.noteCardStatus;
      if (cardStatus === "invalid") {
        event.preventDefault();
        event.stopPropagation();
        setNoteLinkHintPosition(null);
        const reason = (noteCard.dataset.noteCardReason ?? null) as NoteLinkInvalidReason | null;
        showNoteLinkNotice(resolveInvalidReasonLabel(reason, noteReferenceCardLabels));
        return;
      }
      if (shouldOpenInternalNoteLink(event, cardMemoId)) {
        event.preventDefault();
        event.stopPropagation();
        setNoteLinkHintPosition(null);
        const cardHeading = noteCard.dataset.noteCardHeading ?? null;
        onOpenMemo?.(cardMemoId as string, cardHeading ? { heading: cardHeading } : undefined);
        return;
      }
    }

    const noteLink = getNoteLinkFromEventTarget(event.target);
    const memoTarget = parseMemoLinkTarget(noteLink?.getAttribute("href"));
    if (shouldOpenInternalNoteLink(event, memoTarget?.memoId ?? null)) {
      event.preventDefault();
      event.stopPropagation();
      setNoteLinkHintPosition(null);
      onOpenMemo?.(memoTarget!.memoId, memoTarget?.heading ? { heading: memoTarget.heading } : undefined);
      return;
    }

    if (activateHeadingAnchorClick(event, editor && !editor.isDestroyed ? editor.view : null)) {
      setNoteLinkHintPosition(null);
      return;
    }

    if (event.button === 0 && !event.ctrlKey && !event.metaKey) {
      showEditorLinkOpenHint(event.target);

      const target = event.target;
      const proseMirror = event.currentTarget.querySelector<HTMLElement>(".ProseMirror");
      const targetElement = target instanceof Element ? target : null;
      const inEditorColumn = target === proseMirror
        || target === event.currentTarget
        || Boolean(targetElement?.closest("[data-editor-column]"));
      const clickedEmptyCanvas = target === proseMirror || (
        target instanceof Node &&
        proseMirror !== null &&
        !proseMirror.contains(target) &&
        inEditorColumn
      );
      if (clickedEmptyCanvas) {
        editorCanvasInteractionVersionRef.current += 1;
        const lastBlock = proseMirror
          ? Array.from(proseMirror.children).reverse().find((child) => (
            !child.classList.contains("ProseMirror-gapcursor")
            && !child.classList.contains("ProseMirror-trailingBreak")
          ))
          : null;
        const clickedBelowDocumentContent = Boolean(
          proseMirror
          && event.clientY > (lastBlock?.getBoundingClientRect().bottom ?? proseMirror.getBoundingClientRect().bottom),
        );
        const isInteractiveTarget = Boolean(
          targetElement?.closest("button, a, input, textarea, select, [role='button'], [role='menu'], [role='dialog']"),
        );
        if (
          !effectiveReadOnly
          && isEditorReady(editor)
          && editor.isEditable
          && clickedBelowDocumentContent
          && !isInteractiveTarget
        ) {
          if (appendTrailingParagraphAtDocumentEnd(editor)) {
            editor.view.focus();
            return;
          }
        }
        if (
          target === event.currentTarget &&
          !isMobileViewport &&
          !effectiveReadOnly &&
          isEditorReady(editor) &&
          editor.isEditable &&
          editor.isEmpty &&
          proseMirror &&
          event.clientY >= proseMirror.getBoundingClientRect().bottom
        ) {
          editor.view.focus();
          return;
        }
        // This handler runs in capture phase, before ProseMirror translates the
        // click coordinates into a selection. In a desktop WebView that later
        // selection can map the empty area beside/below a block image back onto
        // the image, undoing an immediate clear. Reconcile after ProseMirror's
        // click handling has completed instead.
        window.requestAnimationFrame(() => {
          const activeEditor = editorRef.current;
          if (activeEditor !== editor || !isEditorReady(activeEditor)) {
            return;
          }
          if (clearNodeSelectionAtDocumentEnd(activeEditor)) {
            activeEditor.commands.focus();
          }
        });
      }
    }
  }, [
    editor,
    editorCanvasInteractionVersionRef,
    editorRef,
    effectiveReadOnly,
    isMobileViewport,
    noteReferenceCardLabels,
    onOpenMemo,
    retryNoteCard,
    showEditorLinkOpenHint,
    showNoteLinkNotice,
  ]);

  const handleEditorFocusCapture = useCallback((event: ReactFocusEvent<HTMLDivElement>) => {
    if (showAttachmentMenu(event.target)) return;
    showEditorLinkOpenHint(event.target);
  }, [showAttachmentMenu, showEditorLinkOpenHint]);

  const handleEditorBlurCapture = useCallback((event: ReactFocusEvent<HTMLDivElement>) => {
    if (!getEditorNavigableLinkFromEventTarget(event.relatedTarget)) {
      setNoteLinkHintPosition(null);
    }
  }, []);

  useEffect(() => {
    if (!noteLinkHintPosition) {
      return;
    }

    const hideHint = () => setNoteLinkHintPosition(null);
    window.addEventListener("resize", hideHint);
    window.addEventListener("scroll", hideHint, true);
    return () => {
      window.removeEventListener("resize", hideHint);
      window.removeEventListener("scroll", hideHint, true);
    };
  }, [noteLinkHintPosition]);

  useEffect(() => {
    if (!resourceMenuTarget) return;
    if (resourceMenuTarget.kind === "image" && resourceMenuTarget.actionsElement) return;
    const hideMenu = () => hideResourceMenu();
    window.addEventListener("resize", hideMenu);
    window.addEventListener("scroll", hideMenu, true);
    return () => {
      window.removeEventListener("resize", hideMenu);
      window.removeEventListener("scroll", hideMenu, true);
    };
  }, [hideResourceMenu, resourceMenuTarget]);

  useEffect(() => {
    setNoteLinkHintPosition(null);
    resetResourceActions();
  }, [memoId, isMarkdownMode, resetResourceActions]);

  useEffect(() => () => {
    if (resourceMenuHideTimerRef.current !== null) {
      window.clearTimeout(resourceMenuHideTimerRef.current);
    }
  }, []);

  return {
    noteLinkPickerOpen,
    setNoteLinkPickerOpen,
    noteLinkQuery,
    setNoteLinkQuery,
    noteLinkValidatingMemoId,
    setNoteLinkValidatingMemoId,
    noteLinkPickerError,
    setNoteLinkPickerError,
    noteLinkNotice,
    setNoteLinkNotice,
    noteLinkHintPosition,
    noteLinkModifier,
    noteLinkResultsQuery,
    openNoteLinkPicker,
    insertMemoLink,
    pastedBookmarkPrompt,
    setPastedBookmarkPrompt,
    convertPastedUrlToBookmarkCard,
    cancelResourceMenuHide,
    scheduleResourceMenuHide,
    handleEditorMouseOver,
    handleEditorMouseOut,
    handleEditorClickCapture,
    handleEditorFocusCapture,
    handleEditorBlurCapture,
  };
}
