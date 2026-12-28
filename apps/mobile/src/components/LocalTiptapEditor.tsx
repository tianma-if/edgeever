'use dom';

import "katex/dist/katex.min.css";
import Placeholder from "@tiptap/extension-placeholder";
import { EditorContent, Extension, useEditor, useEditorState } from "@tiptap/react";
import { EdgeEverLink } from "@edgeever/shared/editor-link";
import {
  DIAGRAM_CANVAS_DARK,
  DIAGRAM_CANVAS_LIGHT,
  ImageGallery,
  MEMO_CONTENT_STYLE,
  NativeAttachmentMetadata,
  TABLE_ROW_HEIGHTS,
  createEdgeEverDocumentExtensions,
  createNativeUnsupportedContentExtensions,
  prepareNativeEditorContent,
  wrapDetailsContentHtml,
  type DiagramDocument,
  type TableRowHeight,
} from "@edgeever/shared";
import { createEdgeEverMathematics } from "@edgeever/shared/mathematics";
import { PHONE_IMAGE_FILL_CSS } from "@edgeever/shared/image-display";
import {
  MOBILE_EDITOR_TOOLBAR_ACTIONS,
  clearMobileEditorUndoHistory,
  executeMobileBlockAction,
  getMobileEditorCopy,
  getMobileEditorInputAttributes,
  getMobileEditorPlaceholder,
  getMobileEditorToolbarActionLabel,
  getMobileEditorToolbarActiveState,
  getMobileEditorToolbarLabel,
  resolveEditorFocusPosition,
  type MobileEditorToolbarActionId,
  type MobileViewerBodyFocusTarget,
} from "@edgeever/shared/mobile-editor";
import { useDOMImperativeHandle } from "expo/dom";
import { createNativeImageGalleryView } from "@edgeever/shared/native-image-gallery";
import { createNativeVideoPreviewExtension } from "@edgeever/shared/native-video-preview";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { resolveMobileAttachmentContent } from "../lib/mobile-attachment-content";
import { getMobileAudioRecorderActionLabel } from "../lib/mobile-audio-recorder";
import { createMobileNoteSearchHighlightPlugin } from "../lib/mobile-note-search";
import { createMobileDiagramImageBridge } from "../lib/mobile-diagram-images";
import { getEditorChromeStyles } from "./local-tiptap/editor-chrome-styles";
import {
  MermaidRenderRuntime,
  ReadOnlyX6Diagram,
  createMobileCodeBlockExtension,
} from "./local-tiptap/mermaid-and-codeblock";
import { createProtectedImageExtension } from "./local-tiptap/protected-image-extension";
import {
  getPersistableEditorDoc,
  handleMobileResourceEvent,
  resolveImageSources,
} from "./local-tiptap/resource-helpers";
import { MobileSelectionAiPanel } from "./local-tiptap/selection-ai-panel";
import { MOBILE_TOOLBAR_ICONS, MicIcon, SparklesIcon, ToolbarButton } from "./local-tiptap/toolbar-icons";
import {
  CHANGE_IDLE_MS,
  TRANSIENT_IMAGE_UPLOAD_META,
  type EditorDoc,
  type LocalTiptapEditorProps,
  type MermaidRendererProps,
} from "./local-tiptap/types";
import { useLocalTiptapAiSelection } from "./local-tiptap/use-local-tiptap-ai";
import { useLocalTiptapCommands } from "./local-tiptap/use-local-tiptap-commands";
import {
  scrollEditorPositionIntoView,
  useLocalTiptapOutline,
  useLocalTiptapSlashMenu,
  useLocalTiptapViewerGestures,
  useLocalTiptapViewportSelection,
} from "./local-tiptap/use-local-tiptap-interactions";

const ignoreSearchResult = async () => undefined;

export default function LocalTiptapEditor(props: LocalTiptapEditorProps | MermaidRendererProps) {
  return props.mode === "mermaid-renderer"
    ? <MermaidRenderRuntime {...props} />
    : <LocalTiptapEditorImpl {...props} />;
}

function LocalTiptapEditorImpl(props: LocalTiptapEditorProps) {
  const isViewer = props.mode === "viewer";
  const [previewHeight, setPreviewHeight] = useState<TableRowHeight>();
  const height = isViewer && props.tableRowHeight ? previewHeight ?? props.tableRowHeight : undefined;
  const heights = props.locale === "zh-CN" ? ["行高", "低", "中等", "高", "超高", "自适应"]
    : props.locale === "zh-TW" ? ["列高", "低", "中等", "高", "超高", "自適應"]
    : ["Row height", "Low", "Medium", "High", "Extra high", "Auto"];
  const isViewerRef = useRef(isViewer);
  isViewerRef.current = isViewer;
  const visualDiagram = useMemo(() => {
    if (props.mode !== "viewer" || !props.visualDiagramJson) return null;
    try {
      return JSON.parse(props.visualDiagramJson) as DiagramDocument;
    } catch {
      return null;
    }
  }, [props.mode, props.mode === "viewer" ? props.visualDiagramJson : undefined]);
  const autoFocus = props.mode === "viewer" ? false : Boolean(props.autoFocus);
  const aiPromptsJson = props.mode === "viewer" ? "[]" : (props.aiPromptsJson ?? "[]");
  const startedAtRef = useRef(performance.now());
  const changeTimerRef = useRef<number | null>(null);
  const initialNativeDocRef = useRef<EditorDoc>(props.content);
  const baselineSnapshotRef = useRef<string | null>(null);
  const hasLocalMutationRef = useRef(false);
  const imageUploadInFlightRef = useRef(false);
  const pendingImageSelectionRef = useRef<{ from: number; to: number } | null>(null);
  const onChangeRef = useRef(props.mode === "viewer" ? undefined : props.onChange);
  const onLoadResourceRef = useRef(props.onLoadResource);
  const onLoadVideoThumbnailRef = useRef(props.onLoadVideoThumbnail);
  const onResourcePressRef = useRef(props.onResourcePress);
  const onImagePreviewRef = useRef(props.mode === "viewer" ? props.onImagePreview : undefined);
  const onVideoPreviewRef = useRef(props.onVideoPreview);
  const onDoublePressRef = useRef(props.mode === "viewer" ? props.onDoublePress : undefined);
  const onTapPressRef = useRef(props.mode === "viewer" ? props.onTapPress : undefined);
  const tapToEditRef = useRef(props.mode === "viewer" && Boolean(props.tapToEdit));
  const onPickImageRef = useRef(props.mode === "viewer" ? undefined : props.onPickImage);
  const onRecordAudioRef = useRef(props.mode === "viewer" ? undefined : props.onRecordAudio);
  const onAiRequestRef = useRef(props.mode === "viewer" ? undefined : props.onAiRequest);
  const onAiCancelRef = useRef(props.mode === "viewer" ? undefined : props.onAiCancel);
  const onReadyRef = useRef(props.onReady ?? (async () => undefined));
  const onSearchResultRef = useRef(props.onSearchResult ?? ignoreSearchResult);
  const onOutlineChangeRef = useRef(props.onOutlineChange);
  const onReaderScrollRef = useRef(props.onReaderScroll);
  const onImageExportEventRef = useRef(props.onImageExportEvent);
  const searchStateRef = useRef({ activeIndex: -1, query: "" });
  const shellRef = useRef<HTMLDivElement | null>(null);

  onChangeRef.current = props.mode === "viewer" ? undefined : props.onChange;
  onLoadResourceRef.current = props.onLoadResource;
  onLoadVideoThumbnailRef.current = props.onLoadVideoThumbnail;
  onResourcePressRef.current = props.onResourcePress;
  onImagePreviewRef.current = props.mode === "viewer" ? props.onImagePreview : undefined;
  onVideoPreviewRef.current = props.onVideoPreview;
  onDoublePressRef.current = props.mode === "viewer" ? props.onDoublePress : undefined;
  onTapPressRef.current = props.mode === "viewer" ? props.onTapPress : undefined;
  tapToEditRef.current = props.mode === "viewer" && Boolean(props.tapToEdit);
  onPickImageRef.current = props.mode === "viewer" ? undefined : props.onPickImage;
  onRecordAudioRef.current = props.mode === "viewer" ? undefined : props.onRecordAudio;
  onAiRequestRef.current = props.mode === "viewer" ? undefined : props.onAiRequest;
  onAiCancelRef.current = props.mode === "viewer" ? undefined : props.onAiCancel;
  onReadyRef.current = props.onReady ?? (async () => undefined);
  onSearchResultRef.current = props.onSearchResult ?? ignoreSearchResult;
  onOutlineChangeRef.current = props.onOutlineChange;
  onReaderScrollRef.current = props.onReaderScroll;
  onImageExportEventRef.current = props.onImageExportEvent;

  const canPreviewImages = Boolean(isViewer && props.onImagePreview);
  const diagramImages = useMemo(() => createMobileDiagramImageBridge(
    (source) => onLoadResourceRef.current(source),
    canPreviewImages ? (payload) => void onImagePreviewRef.current?.(payload) : undefined,
  ), [canPreviewImages]);
  const protectedImageExtension = useMemo(
    () => createProtectedImageExtension(
      props.baseUrl,
      props.locale,
      (source) => onLoadResourceRef.current(source),
      {
        readOnly: () => isViewerRef.current,
        // NodeView binds ⋯ / image taps directly — Android WebView often drops
        // click after pointerdown preventDefault, so PM handleClick is not enough.
        onResourcePress: (targetJson) => onResourcePressRef.current?.(targetJson),
        onImagePreview: (payloadJson) => onImagePreviewRef.current?.(payloadJson),
      },
    ),
    [props.baseUrl, props.locale],
  );
  const diagramViewer = isViewer && Boolean(props.mode === "viewer" && props.visualDiagramNote);
  const mermaidCodeBlockExtension = useMemo(
    () => createMobileCodeBlockExtension(props.locale, props.theme, diagramViewer),
    [diagramViewer, props.locale, props.theme],
  );
  const videoPreviewExtension = useMemo(
    () => createNativeVideoPreviewExtension({
      loadThumbnail: (targetJson) => onLoadVideoThumbnailRef.current?.(targetJson) ?? Promise.resolve(null),
      onPlay: (targetJson) => {
        if (onVideoPreviewRef.current) {
          return onVideoPreviewRef.current(targetJson);
        }
        return onResourcePressRef.current?.(targetJson);
      },
      onContextAction: (targetJson) => onResourcePressRef.current?.(targetJson),
      getPlayLabel: (filename) =>
        props.locale === "zh-CN" || props.locale === "zh-TW"
          ? `播放视频：${filename}`
          : `Play video: ${filename}`,
    }),
    [props.locale],
  );
  const searchHighlightExtension = useMemo(
    () => Extension.create({
      name: "edgeeverMobileNoteSearchHighlight",
      addProseMirrorPlugins() {
        return [createMobileNoteSearchHighlightPlugin({
          getActiveIndex: () => searchStateRef.current.activeIndex,
          getQuery: () => searchStateRef.current.query,
        })];
      },
    }),
    [],
  );

  const editor = useEditor({
    editable: !isViewer,
    // Focus only after the DOM view reports ready. Initial TipTap autofocus plus
    // the Android bridge retry raced each other and could leave the WebView stuck.
    autofocus: false,
    extensions: [
      ...createEdgeEverDocumentExtensions({
        mathematics: createEdgeEverMathematics(),
        starterKit: { codeBlock: false, link: false },
        codeBlock: false,
        image: protectedImageExtension,
        gallery: ImageGallery.extend({
          addNodeView() { return createNativeImageGalleryView(() => props.locale); },
        }),
        pdf: false,
        file: false,
        pluginEmbed: false,
        table: { table: { renderWrapper: true } },
      }),
      EdgeEverLink.configure({ openOnClick: false }),
      NativeAttachmentMetadata,
      videoPreviewExtension,
      mermaidCodeBlockExtension,
      searchHighlightExtension,
      ...createNativeUnsupportedContentExtensions(),
      Placeholder.configure({
        placeholder: () => (isViewerRef.current ? "" : getMobileEditorPlaceholder(props.locale)),
      }),
    ],
    content: prepareNativeEditorContent(
      resolveImageSources(resolveMobileAttachmentContent(props.content), props.baseUrl),
      props.locale,
    ),
    editorProps: {
      attributes: getMobileEditorInputAttributes(
        isViewer ? "edgeever-editor-content edgeever-viewer-content" : "edgeever-editor-content",
      ),
      transformPastedHTML: (html) => wrapDetailsContentHtml(html),
      handleDOMEvents: {
        // Intercept attachment anchors before ProseMirror's later click phase so
        // the embedded file:// WebView never follows relative resource URLs.
        click: (_view, event) => handleMobileResourceEvent(event, onResourcePressRef.current, {
          allowImagePreview: isViewerRef.current,
          allowVideoPreview: isViewerRef.current,
          onImagePreview: onImagePreviewRef.current,
          onVideoPreview: onVideoPreviewRef.current,
        }),
        contextmenu: (_view, event) => handleMobileResourceEvent(event, onResourcePressRef.current, {
          allowImagePreview: false,
          allowVideoPreview: false,
          onImagePreview: onImagePreviewRef.current,
        }),
      },
    },
    onUpdate: ({ editor: activeEditor, transaction }) => {
      if (isViewerRef.current || !onChangeRef.current) {
        return;
      }
      if (transaction.getMeta(TRANSIENT_IMAGE_UPLOAD_META)) {
        return;
      }
      if (!transaction.docChanged) {
        return;
      }
      const nextPersistable = getPersistableEditorDoc(activeEditor.getJSON() as EditorDoc, props.baseUrl);
      const nextSnapshot = JSON.stringify(nextPersistable);
      if (
        !hasLocalMutationRef.current
        && baselineSnapshotRef.current !== null
        && nextSnapshot === baselineSnapshotRef.current
      ) {
        return;
      }
      hasLocalMutationRef.current = true;
      if (changeTimerRef.current !== null) {
        window.clearTimeout(changeTimerRef.current);
      }
      changeTimerRef.current = window.setTimeout(() => {
        changeTimerRef.current = null;
        void onChangeRef.current?.(getPersistableEditorDoc(activeEditor.getJSON() as EditorDoc, props.baseUrl));
      }, CHANGE_IDLE_MS);
    },
  });

  const {
    aiPrompts,
    aiPanel,
    setAiPanel,
    aiSelectionHint,
    aiUndoFingerprint,
    closeAiPanel,
    runAiSelectionRequest,
    pushAiStreamEvent,
    stopAiSelectionRequest,
    applyAiSelectionDraft,
    undoAiSelectionDraft,
    requestOpenAiForSelection,
  } = useLocalTiptapAiSelection({
    aiPromptsJson,
    baseUrl: props.baseUrl,
    editor,
    isViewer,
    locale: props.locale,
    onAiCancelRef,
    onAiRequestRef,
  });

  const aiSelectionTrigger = useLocalTiptapViewportSelection({
    editor,
    isViewer,
    onAiRequestRef,
  });

  useLocalTiptapViewerGestures({
    editor,
    isViewer,
    isViewerRef,
    onDoublePressRef,
    onReaderScrollRef,
    onTapPressRef,
    tapToEditRef,
    visualDiagram,
  });

  const { scrollToHeading } = useLocalTiptapOutline({
    editor,
    isViewer,
    onOutlineChangeRef,
    visualDiagram,
  });

  const {
    flush,
    setContent,
    search,
    replaceAll,
    beginImageUpload,
    cancelImageUpload,
    completeImageUpload,
    finishImageBatch,
    appendAttachment,
    renameResource,
    removeResource,
    exportImage,
  } = useLocalTiptapCommands({
    baseUrl: props.baseUrl,
    baselineSnapshotRef,
    changeTimerRef,
    editor,
    hasLocalMutationRef,
    initialNativeDocRef,
    isViewer,
    isViewerRef,
    locale: props.locale,
    onChangeRef,
    onImageExportEventRef,
    onSearchResultRef,
    pendingImageSelectionRef,
    searchStateRef,
  });

  useDOMImperativeHandle(
    props.ref,
    () => ({
      beginImageUpload,
      cancelImageUpload,
      completeImageUpload,
      finishImageBatch,
      appendAttachment,
      setContent,
      flush,
      focusEnd: () => {
        if (!isViewer && editor && !editor.isDestroyed) {
          editor.commands.focus("end");
          window.requestAnimationFrame(() => {
            scrollEditorPositionIntoView(editor, editor.state.selection.head);
          });
        }
      },
      removeResource,
      renameResource,
      replaceAll,
      search,
      scrollToHeading,
      pushAiStreamEvent,
      exportImage,
    }),
    [appendAttachment, beginImageUpload, cancelImageUpload, completeImageUpload, finishImageBatch, editor, exportImage, flush, isViewer, pushAiStreamEvent, removeResource, renameResource, replaceAll, scrollToHeading, search, setContent],
  );

  useEffect(() => {
    if (!editor || editor.isDestroyed) {
      return;
    }
    editor.setEditable(!isViewer);
    editor.view.dom.classList.toggle("edgeever-viewer-content", isViewer);
    baselineSnapshotRef.current = JSON.stringify(
      getPersistableEditorDoc(editor.getJSON() as EditorDoc, props.baseUrl),
    );
    hasLocalMutationRef.current = false;
  }, [editor, isViewer, props.baseUrl]);

  useEffect(() => {
    if (!editor) {
      return;
    }

    void onReadyRef.current(Math.round(performance.now() - startedAtRef.current));
    const handlePageHide = () => flush();
    const handleBlur = () => {
      if (changeTimerRef.current !== null) {
        flush();
      }
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flush();
      }
    };
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("blur", handleBlur);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("blur", handleBlur);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (changeTimerRef.current !== null) {
        window.clearTimeout(changeTimerRef.current);
      }
    };
  }, [editor, flush]);

  const parsedInitialBodyTarget = useMemo<MobileViewerBodyFocusTarget | null>(() => {
    if (!props.initialBodyTargetJson) {
      return null;
    }
    try {
      const parsed = JSON.parse(props.initialBodyTargetJson) as Partial<MobileViewerBodyFocusTarget>;
      if (typeof parsed?.pos === "number" && Number.isFinite(parsed.pos)) {
        return {
          pos: parsed.pos,
          textOffset: typeof parsed.textOffset === "number" && Number.isFinite(parsed.textOffset) ? parsed.textOffset : 0,
          viewportOffsetY: typeof parsed.viewportOffsetY === "number" && Number.isFinite(parsed.viewportOffsetY) ? parsed.viewportOffsetY : undefined,
          scrollTop: typeof parsed.scrollTop === "number" && Number.isFinite(parsed.scrollTop) ? parsed.scrollTop : undefined,
        };
      }
    } catch {
      // Ignore malformed body focus target payloads.
    }
    return null;
  }, [props.initialBodyTargetJson]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || isViewer || !autoFocus) {
      return;
    }
    const focusAtTarget = (isRetry: boolean) => {
      if (editor.isDestroyed) {
        return;
      }
      if (!editor.isEditable) {
        editor.setEditable(true);
      }
      if (parsedInitialBodyTarget) {
        if (isRetry && editor.isFocused) {
          scrollEditorPositionIntoView(editor, editor.state.selection.head);
          return;
        }
        const targetPos = resolveEditorFocusPosition(editor, parsedInitialBodyTarget);
        editor.commands.focus(targetPos, { scrollIntoView: false });
        window.requestAnimationFrame(() => {
          if (!editor.isDestroyed) {
            scrollEditorPositionIntoView(editor, editor.state.selection.head);
          }
        });
        return;
      }
      if (!isRetry || !editor.isFocused) {
        editor.commands.focus("end");
      }
    };
    const focusFrame = window.requestAnimationFrame(() => focusAtTarget(false));
    // The DOM view can report ready one bridge turn before Android attaches
    // its input connection. Keep the HTML selection ready for the native IME
    // handoff without delaying the editor's first visible frame.
    const focusRetry = window.setTimeout(() => focusAtTarget(true), 120);
    return () => {
      window.cancelAnimationFrame(focusFrame);
      window.clearTimeout(focusRetry);
    };
  }, [autoFocus, editor, isViewer, parsedInitialBodyTarget]);

  // Keep the viewer in sync when the parent swaps memo content.
  useEffect(() => {
    if (!editor || editor.isDestroyed || !isViewer) {
      return;
    }
    initialNativeDocRef.current = props.content;
    const next = prepareNativeEditorContent(
      resolveImageSources(resolveMobileAttachmentContent(props.content), props.baseUrl),
      props.locale,
    );
    const current = JSON.stringify(editor.getJSON());
    const incoming = JSON.stringify(next);
    if (current !== incoming) {
      editor.commands.setContent(next, { emitUpdate: false });
      clearMobileEditorUndoHistory(editor);
    }
    baselineSnapshotRef.current = JSON.stringify(
      getPersistableEditorDoc(editor.getJSON() as EditorDoc, props.baseUrl),
    );
    hasLocalMutationRef.current = false;
  }, [editor, isViewer, props.baseUrl, props.content, props.locale]);

  const toolbarState = useEditorState({
    editor,
    selector: ({ editor: activeEditor }) => getMobileEditorToolbarActiveState(activeEditor),
  });
  const historyState = useEditorState({
    editor,
    selector: ({ editor: activeEditor }) => {
      if (!activeEditor) return 0;
      const available = (command: "undo" | "redo") => {
        try {
          return activeEditor.can().chain().focus()[command]().run();
        } catch {
          return false;
        }
      };
      return (available("undo") ? 1 : 0) | (available("redo") ? 2 : 0);
    },
  });

  const insertImage = useCallback(async () => {
    if (isViewer || !editor || imageUploadInFlightRef.current || !onPickImageRef.current) {
      return;
    }

    imageUploadInFlightRef.current = true;
    pendingImageSelectionRef.current = {
      from: editor.state.selection.from,
      to: editor.state.selection.to,
    };

    try {
      await onPickImageRef.current();
    } finally {
      pendingImageSelectionRef.current = null;
      imageUploadInFlightRef.current = false;
    }
  }, [editor, isViewer]);

  const triggerRecordAudio = useCallback(async () => {
    if (isViewer || !editor || imageUploadInFlightRef.current || !onRecordAudioRef.current) {
      return;
    }

    imageUploadInFlightRef.current = true;
    try {
      await onRecordAudioRef.current();
    } finally {
      imageUploadInFlightRef.current = false;
    }
  }, [editor, isViewer]);

  const { slashMenu, slashItems, slashSelectedIndex, runSlashCommand } = useLocalTiptapSlashMenu({
    editor,
    insertImage,
    isViewer,
    locale: props.locale,
    shellRef,
  });

  const activeListItemType = editor?.isActive("taskItem") ? "taskItem" : "listItem";
  const toolbarHandlers: Record<MobileEditorToolbarActionId, () => void> = {
    undo: () => editor?.chain().focus().undo().run(),
    redo: () => editor?.chain().focus().redo().run(),
    image: () => void insertImage(),
    bold: () => executeMobileBlockAction(editor, "bold"),
    heading1: () => executeMobileBlockAction(editor, "heading1"),
    heading2: () => executeMobileBlockAction(editor, "heading2"),
    heading3: () => executeMobileBlockAction(editor, "heading3"),
    bulletList: () => executeMobileBlockAction(editor, "bulletList"),
    orderedList: () => executeMobileBlockAction(editor, "orderedList"),
    taskList: () => executeMobileBlockAction(editor, "taskList"),
    increaseListIndent: () => executeMobileBlockAction(editor, "increaseListIndent"),
    decreaseListIndent: () => executeMobileBlockAction(editor, "decreaseListIndent"),
    blockquote: () => executeMobileBlockAction(editor, "blockquote"),
    codeBlock: () => executeMobileBlockAction(editor, "codeBlock"),
    table: () => executeMobileBlockAction(editor, "table"),
    details: () => executeMobileBlockAction(editor, "details"),
    horizontalRule: () => executeMobileBlockAction(editor, "horizontalRule"),
  };

  return (
    <div ref={shellRef} data-grid-height={height} className={isViewer ? "edgeever-editor-shell edgeever-viewer-shell" : "edgeever-editor-shell"}>
      <style>{getEditorStyles(props.theme, { viewer: isViewer })}</style>
      {height && <label className="grid-height-picker">
        {heights[0]}
        <select value={height} onChange={(event) => setPreviewHeight(event.target.value as TableRowHeight)}>
          {TABLE_ROW_HEIGHTS.map((key, index) => <option key={key} value={key}>{heights[index + 1]}</option>)}
        </select>
      </label>}
      {!isViewer ? (
        <div aria-label={getMobileEditorToolbarLabel(props.locale)} className="edgeever-editor-toolbar" role="toolbar">
          {MOBILE_EDITOR_TOOLBAR_ACTIONS.map((action) => (
            <Fragment key={action.id}>
              <ToolbarButton
                active={action.activeFlag > 0 && Boolean(toolbarState & action.activeFlag)}
                disabled={(action.id === "undo" && ((historyState ?? 0) & 1) === 0)
                  || (action.id === "redo" && ((historyState ?? 0) & 2) === 0)
                  || (action.id === "increaseListIndent"
                    && !editor?.can().chain().focus().sinkListItem(activeListItemType).run())
                  || (action.id === "decreaseListIndent"
                    && !editor?.can().chain().focus().liftListItem(activeListItemType).run())}
                icon={MOBILE_TOOLBAR_ICONS[action.id]}
                label={getMobileEditorToolbarActionLabel(action.id, props.locale)}
                onRun={toolbarHandlers[action.id]}
              />
              {action.id === "image" && props.onRecordAudio ? (
                <ToolbarButton
                  icon={<MicIcon />}
                  label={getMobileAudioRecorderActionLabel(props.locale)}
                  onRun={() => void triggerRecordAudio()}
                />
              ) : null}
            </Fragment>
          ))}
          {onAiRequestRef.current ? (
            <button
              aria-label={getMobileEditorCopy(props.locale).ai.openForNote}
              className="edgeever-ai-toolbar-button"
              onClick={requestOpenAiForSelection}
              onMouseDown={(event) => event.preventDefault()}
              type="button"
            >
              <SparklesIcon />
              <span>AI</span>
            </button>
          ) : null}
        </div>
      ) : null}
      {isViewer && visualDiagram ? (
        <div className="edgeever-editor-scroll">
          <ReadOnlyX6Diagram
            diagram={visualDiagram}
            images={diagramImages}
            locale={props.locale}
            previewImageLabel={props.previewImageLabel}
            theme={props.theme}
          />
        </div>
      ) : (
        <EditorContent className="edgeever-editor-scroll" editor={editor} />
      )}
      {aiSelectionTrigger && !aiPanel ? (
        <button
          aria-label={getMobileEditorCopy(props.locale).ai.openForSelection}
          className="edgeever-ai-selection-trigger"
          onClick={requestOpenAiForSelection}
          onMouseDown={(event) => event.preventDefault()}
          onPointerDown={(event) => event.preventDefault()}
          style={{ left: aiSelectionTrigger.left, top: aiSelectionTrigger.top }}
          type="button"
        >
          <SparklesIcon />
          <span>AI</span>
        </button>
      ) : null}
      {aiSelectionHint ? (
        <div aria-live="polite" className="edgeever-ai-selection-hint" role="status">
          {getMobileEditorCopy(props.locale).ai.emptyNote}
        </div>
      ) : null}
      {aiUndoFingerprint && !aiPanel ? (
        <div aria-live="polite" className="edgeever-ai-undo" role="status">
          <span>{getMobileEditorCopy(props.locale).ai.selectionUpdated}</span>
          <button onClick={undoAiSelectionDraft} onMouseDown={(event) => event.preventDefault()} type="button">
            {getMobileEditorCopy(props.locale).actions.undo}
          </button>
        </div>
      ) : null}
      {!isViewer && slashMenu ? (
        <div
          aria-label={getMobileEditorCopy(props.locale).slash.title}
          className={slashMenu.placeAbove ? "edgeever-slash-menu is-above" : "edgeever-slash-menu"}
          role="listbox"
          style={{ top: slashMenu.top }}
        >
          {slashItems.length > 0 ? slashItems.map((item, index) => (
            <button
              key={item.id}
              aria-selected={index === slashSelectedIndex}
              className={index === slashSelectedIndex ? "edgeever-slash-item is-selected" : "edgeever-slash-item"}
              onClick={() => runSlashCommand(item.id)}
              onMouseDown={(event) => event.preventDefault()}
              role="option"
              type="button"
            >
              <span className="edgeever-slash-badge">{item.badge}</span>
              <span className="edgeever-slash-label">{item.label}</span>
            </button>
          )) : (
            <div className="edgeever-slash-empty">{getMobileEditorCopy(props.locale).slash.empty}</div>
          )}
        </div>
      ) : null}
      {aiPanel ? (
        <MobileSelectionAiPanel
          locale={props.locale}
          onApply={applyAiSelectionDraft}
          onChange={setAiPanel}
          onClose={closeAiPanel}
          onGenerate={() => runAiSelectionRequest()}
          onRefine={(instruction) => runAiSelectionRequest(instruction)}
          onStop={stopAiSelectionRequest}
          panel={aiPanel}
          prompts={aiPrompts}
        />
      ) : null}
    </div>
  );
}

const getEditorStyles = (theme: "light" | "dark", options?: { viewer?: boolean }) => {
  const bodyFontSize = MEMO_CONTENT_STYLE.body.fontSize;
  const bodyLineHeight = MEMO_CONTENT_STYLE.body.lineHeight / bodyFontSize;
  const paragraphSpacing = 6;
  return `
  :root {
    color-scheme: ${theme};
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    font-feature-settings: "chws" 1;
    /* Keep the shared body font size while using tighter spacing on mobile. */
    --editor-body-font-size: ${bodyFontSize}px;
    --editor-body-line-height: ${bodyLineHeight};
    --editor-paragraph-spacing: ${paragraphSpacing}px;
  }
  ${getEditorChromeStyles(theme, options)}
  .edgeever-editor-content h1,
  .edgeever-editor-content h2,
  .edgeever-editor-content h3,
  .edgeever-editor-content h4,
  .edgeever-editor-content h5,
  .edgeever-editor-content h6 {
    max-width: 100%;
    overflow-wrap: anywhere;
    line-height: 1.35;
    font-weight: 600;
    color: ${theme === "dark" ? "#f2f2f2" : "#2a3037"};
  }
  .edgeever-editor-content h1 { margin: 0.75em 0 0.5em; font-size: 1.875rem; font-weight: 650; line-height: 1.26; color: ${theme === "dark" ? "#f2f2f2" : "#2a3037"}; }
  .edgeever-editor-content h2 { margin: 1.15em 0 0.45em; font-size: 1.5rem; line-height: 1.3; }
  .edgeever-editor-content h3 { margin: 1em 0 0.4em; font-size: 1.25rem; line-height: 1.35; }
  .edgeever-editor-content h4 { margin: 0.9em 0 0.35em; font-size: 1.125rem; line-height: 1.38; }
  .edgeever-editor-content h5 { margin: 0.8em 0 0.3em; font-size: 1.0625rem; line-height: 1.4; }
  .edgeever-editor-content h6 { margin: 0.75em 0 0.28em; font-size: 1rem; line-height: 1.42; }
  .edgeever-editor-content ul[data-type="taskList"] { margin: 0 0 var(--editor-paragraph-spacing); padding-left: 0; list-style: none; }
  .edgeever-editor-content ul[data-type="taskList"] li[data-checked] { display: flex; align-items: flex-start; gap: 9px; margin: 4px 0; }
  .edgeever-editor-content ul[data-type="taskList"] li[data-checked] > label { display: inline-flex; flex: 0 0 auto; align-items: center; margin-top: 3px; user-select: none; }
  .edgeever-editor-content ul[data-type="taskList"] li[data-checked] > label input { width: 18px; height: 18px; margin: 0; border-radius: 3px; accent-color: ${theme === "dark" ? "#b6b6b8" : "#2a3037"}; }
  .edgeever-editor-content ul[data-type="taskList"] li[data-checked] > div { min-width: 0; flex: 1 1 auto; }
  .edgeever-editor-content ul[data-type="taskList"] li[data-checked] > div > p { margin-bottom: 0; }
  .edgeever-editor-content ul[data-type="taskList"] li[data-checked="true"] > div > p { color: #94a3b8; text-decoration: line-through; }
  .edgeever-editor-content ul[data-type="taskList"] ul[data-type="taskList"] { margin: 4px 0 0; padding-left: 24px; }
  .edgeever-editor-content blockquote { margin: 0 0 1rem; max-width: 100%; border: 0; border-radius: 8px; padding: 0.75rem 1rem; background: ${theme === "dark" ? "rgba(255, 255, 255, 0.05)" : "#f3f5f7"}; color: ${theme === "dark" ? "#dddddf" : "#363c44"}; }
  .edgeever-editor-content blockquote > :last-child { margin-bottom: 0; }
  .edgeever-editor-content [data-leeef-excerpt-timestamp] { font-size: 0.875em; opacity: 0.75; }
  .edgeever-editor-scroll:has(.edgeever-x6-document) { display: flex; flex-direction: column; overflow: hidden; }
  .edgeever-x6-document, .edgeever-diagram-reader-host { display: flex; flex-direction: column; height: 100%; min-height: 100%; padding: 8px 12px 12px; background: ${theme === "dark" ? "#121315" : "#fff"}; }
  .edgeever-diagram-reader-controls { flex: 0 0 auto; }
  .edgeever-x6-diagram { flex: 1 1 auto; width: 100%; height: auto; min-height: 240px; overflow: hidden; border: 1px solid ${theme === "dark" ? "#383a3d" : "#e2e8f0"}; border-radius: 14px; background: ${theme === "dark" ? DIAGRAM_CANVAS_DARK : DIAGRAM_CANVAS_LIGHT}; touch-action: none; }
  .edgeever-x6-diagram .x6-graph-svg { overflow: hidden; }
  .edgeever-x6-diagram .x6-node { cursor: pointer; }
  /* Shared by preview + edit (same LocalTiptapEditor styles).
     Let 1-3 columns size naturally by content with a readable floor; once a
     table reaches 4+ columns, expand to comfortable readable widths and
     scroll horizontally inside .tableWrapper — never crush cells into tall
     single-character columns. */
  .edgeever-editor-content .tableWrapper {
    display: block;
    width: 100%;
    max-width: 100%;
    min-width: 0;
    overflow-x: auto;
    overflow-y: hidden;
    -webkit-overflow-scrolling: touch;
    margin: 18px 0;
    border: 1px solid ${theme === "dark" ? "#383a3d" : "#e2e8f0"};
    border-radius: 8px;
    background: ${theme === "dark" ? "#121315" : "#fff"};
    box-shadow: 0 1px 3px ${theme === "dark" ? "rgba(0, 0, 0, 0.2)" : "rgba(42, 48, 55, 0.03)"};
    overscroll-behavior-inline: contain;
    scrollbar-width: none;
  }
  .edgeever-editor-content .tableWrapper::-webkit-scrollbar { display: none; }
  .edgeever-editor-content table { width: 100%; max-width: none; min-width: 100%; border-collapse: separate; border-spacing: 0; table-layout: auto; }
  .edgeever-editor-content table:has(> colgroup > col:first-child:nth-last-child(-n+3)) { --mobile-table-column-width: initial; table-layout: auto; width: 100%; min-width: 100%; }
  .edgeever-editor-content table:has(> colgroup > col:first-child:nth-last-child(2)) { --mobile-table-min-column-width: 5.5rem; }
  .edgeever-editor-content table:has(> colgroup > col:first-child:nth-last-child(3)) { --mobile-table-min-column-width: 6.5rem; }
  .edgeever-editor-content table:has(> colgroup > col:first-child:nth-last-child(-n+3)) col { width: auto !important; min-width: 0 !important; }
  .edgeever-editor-content table:has(> colgroup > col:first-child:nth-last-child(n+4)),
  .edgeever-editor-content table:has(tr > :nth-child(4)) {
    width: max-content;
    --mobile-table-column-width: clamp(7.5rem, 38vw, 12rem);
    --mobile-table-column-width: clamp(7.5rem, 38cqi, 12rem);
    --mobile-table-min-column-width: var(--mobile-table-column-width);
  }
  .edgeever-editor-content table:has(> colgroup > col:first-child:nth-last-child(n+4)) col { width: var(--mobile-table-column-width) !important; min-width: var(--mobile-table-column-width) !important; }
  .edgeever-editor-content table:not(:has(colgroup)) {
    --mobile-table-column-width: initial;
    --mobile-table-min-column-width: clamp(7rem, 34vw, 11rem);
    --mobile-table-min-column-width: clamp(7rem, 34cqi, 11rem);
    table-layout: auto;
    width: 100%;
    min-width: 100%;
  }
  .edgeever-editor-content th, .edgeever-editor-content td {
    position: relative;
    width: var(--mobile-table-column-width, auto);
    min-width: 6.5rem;
    min-width: var(--mobile-table-min-column-width, var(--mobile-table-column-width, 6.5rem));
    max-width: var(--mobile-table-column-width, none);
    border: 0;
    border-right: 1px solid ${theme === "dark" ? "#383a3d" : "#e2e8f0"};
    border-bottom: 1px solid ${theme === "dark" ? "#383a3d" : "#e2e8f0"};
    padding: 8px 10px;
    text-align: left;
    vertical-align: top;
    white-space: normal;
    overflow-wrap: break-word;
    word-break: normal;
    line-height: 1.45;
    transition: background-color 120ms ease;
  }
  .edgeever-editor-content th { background: ${theme === "dark" ? "#1d1e20" : "#f7f8fa"}; color: ${theme === "dark" ? "#f2f2f2" : "#2a3037"}; font-size: 1em; font-weight: 600; word-break: keep-all; }
  .edgeever-editor-content table:not(:has([rowspan])) th:last-child, .edgeever-editor-content table:not(:has([rowspan])) td:last-child { border-right: 0; }
  .edgeever-editor-content table:not(:has([rowspan])) tr:last-child th, .edgeever-editor-content table:not(:has([rowspan])) tr:last-child td { border-bottom: 0; }
  .edgeever-editor-content table:has([rowspan]) { margin-bottom: -1px; }
  .edgeever-editor-content tbody tr:nth-child(even) td { background: ${theme === "dark" ? "rgba(255, 255, 255, 0.025)" : "#fafafa"}; }
  .edgeever-editor-content tbody tr:hover td { background: ${theme === "dark" ? "#1d1e20" : "#f3f5f8"}; }
  .edgeever-editor-content th p, .edgeever-editor-content td p { margin: 0; }
  ${PHONE_IMAGE_FILL_CSS}
`;
};
