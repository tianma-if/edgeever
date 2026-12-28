import type { Editor } from "@tiptap/react";
import { prepareNativeEditorContent } from "@edgeever/shared";
import {
  clearMobileEditorUndoHistory,
  getMobileEditorCopy,
  type MobileEditorLocale,
} from "@edgeever/shared/mobile-editor";
import { groupUploadedImages } from "@edgeever/shared/native-image-gallery";
import { useCallback, type MutableRefObject } from "react";
import {
  getMobileAttachmentLinkClass,
  resolveMobileAttachmentContent,
} from "../../lib/mobile-attachment-content";
import { createMobileImageUploadPlaceholderSource } from "../../lib/mobile-image-upload-placeholder";
import {
  MOBILE_NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY,
  getMobileNoteSearchMatches,
} from "../../lib/mobile-note-search";
import { runMobileNoteImageExport } from "./note-image-export";
import {
  findMobileAttachmentRange,
  findMobileImageRange,
  getPersistableEditorDoc,
  insertImageUploadPlaceholder,
  parseMobileResourceTarget,
  removeImageUploadPlaceholder,
  replaceImageUploadPlaceholder,
  resolveImageSources,
  resolveUrl,
} from "./resource-helpers";
import type { DOMValue, EditorDoc } from "./types";
import { scrollEditorPositionIntoView } from "./use-local-tiptap-interactions";

export function useLocalTiptapCommands({
  baseUrl,
  baselineSnapshotRef,
  changeTimerRef,
  editor,
  hasLocalMutationRef,
  initialNativeDocRef,
  isViewer,
  isViewerRef,
  locale,
  onChangeRef,
  onImageExportEventRef,
  onSearchResultRef,
  pendingImageSelectionRef,
  searchStateRef,
}: {
  baseUrl: string;
  baselineSnapshotRef: MutableRefObject<string | null>;
  changeTimerRef: MutableRefObject<number | null>;
  editor: Editor | null;
  hasLocalMutationRef: MutableRefObject<boolean>;
  initialNativeDocRef: MutableRefObject<EditorDoc>;
  isViewer: boolean;
  isViewerRef: MutableRefObject<boolean>;
  locale: MobileEditorLocale;
  onChangeRef: MutableRefObject<((content: EditorDoc) => Promise<void>) | undefined>;
  onImageExportEventRef: MutableRefObject<((payloadJson: string) => Promise<void>) | undefined>;
  onSearchResultRef: MutableRefObject<(count: number, index: number, query: string) => Promise<void>>;
  pendingImageSelectionRef: MutableRefObject<{ from: number; to: number } | null>;
  searchStateRef: MutableRefObject<{ activeIndex: number; query: string }>;
}) {
  const flush = useCallback(() => {
    if (isViewerRef.current || !editor || editor.isDestroyed || !onChangeRef.current) {
      return;
    }
    const hadPendingTimer = changeTimerRef.current !== null;
    if (changeTimerRef.current !== null) {
      window.clearTimeout(changeTimerRef.current);
      changeTimerRef.current = null;
    }
    const persistable = getPersistableEditorDoc(editor.getJSON() as EditorDoc, baseUrl);
    if (
      !hadPendingTimer
      && !hasLocalMutationRef.current
      && baselineSnapshotRef.current !== null
      && JSON.stringify(persistable) === baselineSnapshotRef.current
    ) {
      void onChangeRef.current(initialNativeDocRef.current);
      return;
    }
    void onChangeRef.current(persistable);
  }, [
    baseUrl,
    baselineSnapshotRef,
    changeTimerRef,
    editor,
    hasLocalMutationRef,
    initialNativeDocRef,
    isViewerRef,
    onChangeRef,
  ]);

  const setContent = useCallback((contentJsonSerialized: DOMValue) => {
    if (!editor || editor.isDestroyed || typeof contentJsonSerialized !== "string") {
      return;
    }
    try {
      const parsed = JSON.parse(contentJsonSerialized) as EditorDoc;
      initialNativeDocRef.current = parsed;
      const next = prepareNativeEditorContent(
        resolveImageSources(resolveMobileAttachmentContent(parsed), baseUrl),
        locale,
      );
      // Do not focus while replacing content. Callers decide when the editor should
      // take focus and place the caret via focusEnd().
      // This command synchronizes native-owned state (draft restore/template/new
      // composer reset). Callers already own persistence for that state, so an
      // emitted update would create a delayed stale write during screen teardown.
      editor.commands.setContent(next, { emitUpdate: false });
      clearMobileEditorUndoHistory(editor);
      baselineSnapshotRef.current = JSON.stringify(
        getPersistableEditorDoc(editor.getJSON() as EditorDoc, baseUrl),
      );
      hasLocalMutationRef.current = false;
    } catch {
      // Ignore malformed payloads from the native bridge.
    }
  }, [baseUrl, baselineSnapshotRef, editor, hasLocalMutationRef, initialNativeDocRef, locale]);

  const search = useCallback((query: DOMValue, requestedIndex: DOMValue) => {
    const normalizedQuery = typeof query === "string" ? query : "";
    const matches = editor && !editor.isDestroyed
      ? getMobileNoteSearchMatches(editor.state.doc, normalizedQuery)
      : [];
    const requestedMatchIndex = typeof requestedIndex === "number" ? requestedIndex : 0;
    const index = matches.length > 0
      ? requestedMatchIndex < 0
        ? -1
        : Math.min(Math.max(requestedMatchIndex, 0), matches.length - 1)
      : 0;
    searchStateRef.current = {
      activeIndex: matches.length > 0 ? index : -1,
      query: normalizedQuery,
    };
    const match = index >= 0 ? matches[index] : undefined;
    if (editor && !editor.isDestroyed) {
      if (match) {
        editor.chain().setTextSelection({ from: match.from, to: match.to }).scrollIntoView().run();
        window.requestAnimationFrame(() => {
          scrollEditorPositionIntoView(editor, match.from, { behavior: "smooth", center: true });
        });
      } else {
        editor.view.dispatch(editor.state.tr.setMeta(MOBILE_NOTE_SEARCH_HIGHLIGHT_PLUGIN_KEY, true));
      }
    }
    void onSearchResultRef.current(matches.length, index, normalizedQuery);
  }, [editor, onSearchResultRef, searchStateRef]);

  const replaceAll = useCallback((query: DOMValue, replacement: DOMValue) => {
    const normalizedQuery = typeof query === "string" ? query : "";
    const normalizedReplacement = typeof replacement === "string" ? replacement : "";
    const matches = editor && !editor.isDestroyed
      ? getMobileNoteSearchMatches(editor.state.doc, normalizedQuery)
      : [];
    if (!editor || editor.isDestroyed || matches.length === 0) {
      void onSearchResultRef.current(0, 0, normalizedQuery);
      return;
    }
    editor
      .chain()
      .focus()
      .command(({ tr, dispatch }) => {
        for (const match of [...matches].reverse()) {
          tr.insertText(normalizedReplacement, match.from, match.to);
        }
        dispatch?.(tr);
        return true;
      })
      .run();
    window.requestAnimationFrame(() => search(normalizedQuery, 0));
  }, [editor, onSearchResultRef, search]);

  const beginImageUpload = useCallback((uploadIdValue: DOMValue, previewDataUrlValue: DOMValue) => {
    if (isViewer || !editor || typeof uploadIdValue !== "string" || typeof previewDataUrlValue !== "string") {
      return;
    }
    insertImageUploadPlaceholder(
      editor,
      createMobileImageUploadPlaceholderSource(uploadIdValue),
      getMobileEditorCopy(locale).image.uploading,
      previewDataUrlValue,
      pendingImageSelectionRef.current,
    );
    // The initial selection is consumed once; subsequent batch images follow
    // the previous placeholder instead of replacing it.
    pendingImageSelectionRef.current = null;
  }, [editor, isViewer, locale, pendingImageSelectionRef]);

  const cancelImageUpload = useCallback((uploadIdValue: DOMValue) => {
    if (!editor || typeof uploadIdValue !== "string") {
      return;
    }
    removeImageUploadPlaceholder(editor, createMobileImageUploadPlaceholderSource(uploadIdValue));
  }, [editor]);

  const completeImageUpload = useCallback((uploadIdValue: DOMValue, imageUrlValue: DOMValue, altValue: DOMValue) => {
    if (!editor || typeof uploadIdValue !== "string" || typeof imageUrlValue !== "string") {
      return;
    }
    replaceImageUploadPlaceholder(
      editor,
      uploadIdValue ? createMobileImageUploadPlaceholderSource(uploadIdValue) : "",
      resolveUrl(imageUrlValue, baseUrl),
      typeof altValue === "string" ? altValue : "",
    );
  }, [baseUrl, editor]);

  const finishImageBatch = useCallback((sources: DOMValue) => {
    if (!editor || !Array.isArray(sources)) return;
    groupUploadedImages(
      editor,
      sources
        .filter((source): source is string => typeof source === "string")
        .map((source) => resolveUrl(source, baseUrl)),
    );
  }, [baseUrl, editor]);

  const appendAttachment = useCallback((
    attachmentUrlValue: DOMValue,
    filenameValue: DOMValue,
    mimeTypeValue: DOMValue,
    byteSizeValue: DOMValue,
  ) => {
    if (!editor || typeof attachmentUrlValue !== "string" || typeof filenameValue !== "string") {
      return;
    }
    const mimeType = typeof mimeTypeValue === "string" ? mimeTypeValue : "";
    const byteSize = typeof byteSizeValue === "number" || typeof byteSizeValue === "string" ? Number(byteSizeValue) : null;

    editor.chain().focus().insertContent({
      type: "paragraph",
      content: [{
        type: "text",
        text: `${getMobileEditorCopy(locale).attachmentPrefix}${filenameValue}`,
        marks: [{
          type: "link",
          attrs: {
            href: resolveUrl(attachmentUrlValue, baseUrl),
            target: "_blank",
            class: getMobileAttachmentLinkClass(filenameValue, mimeType),
            attachmentFilename: filenameValue,
            attachmentMimeType: mimeType,
            attachmentByteSize: byteSize !== null && Number.isFinite(byteSize) && byteSize > 0 ? byteSize : null,
          },
        }],
      }],
    }).run();
  }, [baseUrl, editor, locale]);

  const renameResource = useCallback((targetJsonValue: DOMValue, filenameValue: DOMValue) => {
    if (!editor || typeof targetJsonValue !== "string" || typeof filenameValue !== "string") return;
    const target = parseMobileResourceTarget(targetJsonValue);
    if (!target) return;
    if (target.kind === "image") {
      const match = findMobileImageRange(editor, target.resourceId);
      if (!match) return;
      const imageNode = editor.state.doc.nodeAt(match.pos);
      if (!imageNode) return;
      editor.view.dispatch(editor.state.tr.setNodeMarkup(match.pos, imageNode.type, {
        ...imageNode.attrs,
        alt: filenameValue,
        title: filenameValue,
      }));
      return;
    }
    const range = findMobileAttachmentRange(editor, target.resourceId);
    if (!range) return;
    const linkMark = editor.schema.marks.link?.create({
      ...range.linkAttrs,
      class: getMobileAttachmentLinkClass(filenameValue, null, range.linkAttrs.class),
    });
    if (!linkMark) return;
    editor.view.dispatch(editor.state.tr.replaceWith(
      range.from,
      range.to,
      editor.schema.text(`${getMobileEditorCopy(locale).attachmentPrefix}${filenameValue}`, [linkMark]),
    ));
  }, [editor, locale]);

  const removeResource = useCallback((targetJsonValue: DOMValue) => {
    if (!editor || typeof targetJsonValue !== "string") return;
    const target = parseMobileResourceTarget(targetJsonValue);
    if (!target) return;
    if (target.kind === "image") {
      const match = findMobileImageRange(editor, target.resourceId);
      if (match) editor.view.dispatch(editor.state.tr.delete(match.pos, match.pos + match.nodeSize));
      return;
    }
    const range = findMobileAttachmentRange(editor, target.resourceId);
    if (!range) return;
    const resolved = editor.state.doc.resolve(range.from);
    let from = range.from;
    let to = range.to;
    for (let depth = resolved.depth; depth > 0; depth -= 1) {
      const node = resolved.node(depth);
      if (node.type.name !== "paragraph") continue;
      const nodeFrom = resolved.before(depth);
      if (range.from === nodeFrom + 1 && range.to === nodeFrom + node.nodeSize - 1) {
        from = nodeFrom;
        to = nodeFrom + node.nodeSize;
      }
      break;
    }
    editor.view.dispatch(editor.state.tr.delete(from, to));
  }, [editor]);

  const exportImage = useCallback((requestJsonValue: DOMValue) => {
    if (typeof requestJsonValue !== "string" || !editor || editor.isDestroyed || !onImageExportEventRef.current) return;
    runMobileNoteImageExport(editor, requestJsonValue, onImageExportEventRef.current);
  }, [editor, onImageExportEventRef]);

  return {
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
  };
}
