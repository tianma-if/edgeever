import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { Editor } from "@tiptap/react";
import {
  getAiDocumentFingerprint,
  isAiSelectionSnapshotCurrent,
  markdownToDoc,
  type MemoDetail,
} from "@edgeever/shared";
import { hashAiDraftSource, type AiDraftEditorApi, type AiDraftSelectionSnapshot } from "@/lib/ai-body-draft-store";
import {
  AI_SELECTION_MENU_CHANGED_EVENT,
  readAiSelectionMenuPreference,
} from "@/lib/ai-selection-menu-preference";
import {
  getRichTextAiSelectionContext,
  getRichTextAiSelectionReplacement,
} from "@/lib/ai-selection-replacement";
import { createClientUuid } from "@/lib/client-id";
import {
  clipSelectionForSend,
  translationReplacement,
  type SelectionAiPin,
  type SelectionAiRequest,
} from "@/lib/selection-ai";
import { isEditorReady } from "./editor-pane-helpers";
import type { MarkdownSourceEditorRef } from "./MarkdownSourceEditor";

type UseEditorSelectionAiOptions = {
  memoId: string | undefined;
  editor: Editor | null;
  editorRef: MutableRefObject<Editor | null>;
  memoRef: MutableRefObject<MemoDetail | null>;
  markdownSourceEditorRef: MutableRefObject<MarkdownSourceEditorRef | null>;
  openAiAssistantRef: MutableRefObject<() => void>;
  effectiveReadOnly: boolean;
  useMarkdownSourceEditor: boolean;
  useMobilePlainTextEditor: boolean;
  getCurrentMarkdownForAi: () => string;
  setMarkdownSource: Dispatch<SetStateAction<string>>;
  setAiSidebarOpen: (open: boolean) => void;
  markDirty: () => void;
};

export const useEditorSelectionAi = ({
  memoId,
  editor,
  editorRef,
  memoRef,
  markdownSourceEditorRef,
  openAiAssistantRef,
  effectiveReadOnly,
  useMarkdownSourceEditor,
  useMobilePlainTextEditor,
  getCurrentMarkdownForAi,
  setMarkdownSource,
  setAiSidebarOpen,
  markDirty,
}: UseEditorSelectionAiOptions) => {
  const [selectionPin, setSelectionPin] = useState<SelectionAiPin | null>(null);
  const [selectionRequest, setSelectionRequest] = useState<SelectionAiRequest | null>(null);
  const selectionPinRef = useRef<SelectionAiPin | null>(null);
  selectionPinRef.current = selectionPin;
  const markdownMenuAnchorRef = useRef<HTMLDivElement | null>(null);
  const [markdownAiMenu, setMarkdownAiMenu] = useState<{ top: number; left: number; below: boolean } | null>(null);

  const openAiAssistant = useCallback(() => {
    if (effectiveReadOnly) return;
    setAiSidebarOpen(true);
  }, [effectiveReadOnly, setAiSidebarOpen]);

  useEffect(() => {
    openAiAssistantRef.current = openAiAssistant;
  }, [openAiAssistant, openAiAssistantRef]);

  const selectionMemoIdRef = useRef(memoId);
  useEffect(() => {
    if (selectionMemoIdRef.current === memoId) return;
    selectionMemoIdRef.current = memoId;
    setSelectionPin((current) => !current || current.memoId === memoId ? current : null);
    setSelectionRequest(null);
  }, [memoId]);

  const requestSelectionAi = useCallback((kind: SelectionAiRequest["kind"]) => {
    if (effectiveReadOnly || useMobilePlainTextEditor) return;
    const currentMemo = memoRef.current;
    if (!currentMemo) return;
    let pin: SelectionAiPin | null = null;
    if (useMarkdownSourceEditor) {
      const sourceEditor = markdownSourceEditorRef.current;
      if (!sourceEditor) return;
      const selection = sourceEditor.getSelection();
      const text = sourceEditor.sliceText(selection.from, selection.to);
      if (!text.trim() || selection.to <= selection.from) return;
      const clipped = clipSelectionForSend(text);
      pin = {
        memoId: currentMemo.id,
        text,
        sentText: clipped.sentText,
        displayText: clipped.sentText,
        truncated: clipped.truncated,
        from: selection.from,
        to: selection.to,
        isInline: true,
        // The whole source, so a later replace can tell that the document moved under the selection.
        documentFingerprint: sourceEditor.sliceText(0, sourceEditor.getDocumentLength()),
        mode: "markdown",
      };
    } else if (isEditorReady(editor)) {
      const context = getRichTextAiSelectionContext(editor.state.doc, editor.state.selection);
      if (!context?.contentMarkdown.trim()) return;
      const clipped = clipSelectionForSend(context.contentMarkdown);
      const plain = editor.state.doc.textBetween(context.from, context.to, "\n");
      const visible = clipSelectionForSend(plain.trim() ? plain : context.contentMarkdown);
      pin = {
        memoId: currentMemo.id,
        text: context.contentMarkdown,
        sentText: clipped.sentText,
        displayText: visible.sentText,
        truncated: visible.truncated,
        from: context.from,
        to: context.to,
        isInline: context.isInline,
        documentFingerprint: getAiDocumentFingerprint(editor.state.doc.toJSON()),
        mode: "rich",
      };
    }
    if (!pin) return;
    setSelectionPin(pin);
    setSelectionRequest({ id: createClientUuid(), kind });
    setAiSidebarOpen(true);
  }, [
    editor,
    effectiveReadOnly,
    markdownSourceEditorRef,
    memoRef,
    setAiSidebarOpen,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor,
  ]);

  const replacePinnedSelection = useCallback((replacement: string) => {
    const pin = selectionPinRef.current;
    const currentMemo = memoRef.current;
    if (!pin || !currentMemo || pin.memoId !== currentMemo.id) return false;
    const body = translationReplacement(replacement);
    if (!body) return false;
    if (pin.mode === "markdown") {
      const sourceEditor = markdownSourceEditorRef.current;
      if (!sourceEditor) return false;
      if (sourceEditor.sliceText(pin.from, pin.to) !== pin.text) return false;
      const next = `${sourceEditor.sliceText(0, pin.from)}${body}${sourceEditor.sliceText(pin.to, sourceEditor.getDocumentLength())}`;
      sourceEditor.insertText(body, pin.from, pin.to);
      setMarkdownSource(next);
      markDirty();
      setSelectionPin(null);
      return true;
    }
    const currentEditor = editorRef.current;
    if (!isEditorReady(currentEditor)) return false;
    const document = currentEditor.state.doc.toJSON();
    if (!isAiSelectionSnapshotCurrent(
      { from: pin.from, to: pin.to, documentFingerprint: pin.documentFingerprint },
      document,
      currentEditor.state.doc.content.size,
    )) return false;
    const content = getRichTextAiSelectionReplacement(body, pin.isInline);
    const inserted = currentEditor.chain().focus().insertContentAt({ from: pin.from, to: pin.to }, content).run();
    if (!inserted) return false;
    setSelectionPin(null);
    return true;
  }, [editorRef, markdownSourceEditorRef, markDirty, memoRef, setMarkdownSource]);

  /**
   * What the AI sidebar may do with a body draft (#652 PR B). A selection target applies only
   * while the text at it is unchanged; the sidebar asks the user before using a new target.
   */
  const aiDraftEditor = useMemo<AiDraftEditorApi | null>(() => {
    if (effectiveReadOnly || useMobilePlainTextEditor) return null;
    const richSnapshotIsCurrent = (snapshot: AiDraftSelectionSnapshot) => {
      const currentEditor = editorRef.current;
      if (!isEditorReady(currentEditor)) return false;
      const size = currentEditor.state.doc.content.size;
      return snapshot.from >= 0 && snapshot.to > snapshot.from && snapshot.to <= size
        && hashAiDraftSource(getAiDocumentFingerprint(currentEditor.state.doc.toJSON())) === snapshot.documentHash;
    };
    const applyAtSelection = (snapshot: AiDraftSelectionSnapshot, markdown: string, placement: "replace" | "after") => {
      const currentMemo = memoRef.current;
      const body = markdown.trim();
      if (!currentMemo || !body) return false;
      if (snapshot.mode === "markdown") {
        const sourceEditor = markdownSourceEditorRef.current;
        if (!useMarkdownSourceEditor || !sourceEditor) return false;
        if (sourceEditor.sliceText(snapshot.from, snapshot.to) !== snapshot.text) return false;
        // The same text can move to the old offsets after other edits; any change asks again.
        if (hashAiDraftSource(sourceEditor.sliceText(0, sourceEditor.getDocumentLength())) !== snapshot.documentHash) return false;
        const insertion = placement === "replace" ? body : `${snapshot.text.includes("\n") ? "\n\n" : " "}${body}`;
        const [from, to] = placement === "replace" ? [snapshot.from, snapshot.to] : [snapshot.to, snapshot.to];
        const next = `${sourceEditor.sliceText(0, from)}${insertion}${sourceEditor.sliceText(to, sourceEditor.getDocumentLength())}`;
        sourceEditor.insertText(insertion, from, to);
        setMarkdownSource(next);
        markDirty();
        return true;
      }
      const currentEditor = editorRef.current;
      if (useMarkdownSourceEditor || !isEditorReady(currentEditor) || !richSnapshotIsCurrent(snapshot)) return false;
      const content = getRichTextAiSelectionReplacement(placement === "after" && snapshot.isInline ? ` ${body}` : body, snapshot.isInline);
      const range = placement === "replace" ? { from: snapshot.from, to: snapshot.to } : snapshot.to;
      return currentEditor.chain().focus().insertContentAt(range, content).run();
    };
    return {
      noteMarkdown: () => getCurrentMarkdownForAi(),
      replaceNote: (markdown) => {
        const currentEditor = editorRef.current;
        if (useMarkdownSourceEditor) setMarkdownSource(markdown);
        else if (isEditorReady(currentEditor)) currentEditor.commands.setContent(markdownToDoc(markdown));
        else return false;
        markDirty();
        return true;
      },
      appendToNote: (markdown) => {
        const body = markdown.trim();
        if (!body) return false;
        const currentEditor = editorRef.current;
        if (useMarkdownSourceEditor) {
          setMarkdownSource((current) => `${current.trimEnd()}${current.trim() ? "\n\n" : ""}${body}\n`);
        } else if (isEditorReady(currentEditor)) {
          currentEditor.chain().focus().insertContentAt(currentEditor.state.doc.content.size, getRichTextAiSelectionReplacement(body, false)).run();
        } else {
          return false;
        }
        markDirty();
        return true;
      },
      replaceSelection: (snapshot, markdown) => applyAtSelection(snapshot, markdown, "replace"),
      insertAfterSelection: (snapshot, markdown) => applyAtSelection(snapshot, markdown, "after"),
      currentSelection: () => {
        if (useMarkdownSourceEditor) {
          const sourceEditor = markdownSourceEditorRef.current;
          if (!sourceEditor) return null;
          const selection = sourceEditor.getSelection();
          const text = sourceEditor.sliceText(selection.from, selection.to);
          if (!text.trim() || selection.to <= selection.from) return null;
          return {
            text, from: selection.from, to: selection.to, isInline: true, mode: "markdown",
            documentHash: hashAiDraftSource(sourceEditor.sliceText(0, sourceEditor.getDocumentLength())),
          };
        }
        const currentEditor = editorRef.current;
        if (!isEditorReady(currentEditor)) return null;
        const context = getRichTextAiSelectionContext(currentEditor.state.doc, currentEditor.state.selection);
        if (!context?.contentMarkdown.trim()) return null;
        return {
          text: context.contentMarkdown,
          from: context.from,
          to: context.to,
          isInline: context.isInline,
          mode: "rich",
          documentHash: hashAiDraftSource(getAiDocumentFingerprint(currentEditor.state.doc.toJSON())),
        };
      },
    };
  }, [
    editorRef,
    effectiveReadOnly,
    getCurrentMarkdownForAi,
    markdownSourceEditorRef,
    markDirty,
    memoRef,
    setMarkdownSource,
    useMarkdownSourceEditor,
    useMobilePlainTextEditor,
  ]);

  const syncMarkdownAiMenu = useCallback(() => {
    if (!useMarkdownSourceEditor || effectiveReadOnly || useMobilePlainTextEditor || !readAiSelectionMenuPreference()) {
      setMarkdownAiMenu((current) => current ? null : current);
      return;
    }
    const sourceEditor = markdownSourceEditorRef.current;
    const anchor = markdownMenuAnchorRef.current;
    if (!sourceEditor || !anchor) {
      setMarkdownAiMenu((current) => current ? null : current);
      return;
    }
    const selection = sourceEditor.getSelection();
    const text = sourceEditor.sliceText(selection.from, selection.to);
    const coords = text.trim() ? sourceEditor.getSelectionCoordinates() : null;
    if (!coords) {
      setMarkdownAiMenu((current) => current ? null : current);
      return;
    }
    const bounds = anchor.getBoundingClientRect();
    const above = coords.top - bounds.top;
    const left = Math.min(
      Math.max(0, coords.left - bounds.left),
      Math.max(0, bounds.width - 196),
    );
    const next = {
      top: above < 48 ? coords.bottom - bounds.top + 8 : above,
      left,
      below: above < 48,
    };
    setMarkdownAiMenu((current) => (
      current && current.top === next.top && current.left === next.left && current.below === next.below
        ? current
        : next
    ));
  }, [effectiveReadOnly, markdownSourceEditorRef, useMarkdownSourceEditor, useMobilePlainTextEditor]);

  useEffect(() => {
    if (!useMarkdownSourceEditor) {
      setMarkdownAiMenu(null);
      return;
    }
    let scroller: HTMLElement | null = null;
    const bind = () => {
      const next = markdownSourceEditorRef.current?.getScrollContainer() ?? null;
      if (next === scroller) return;
      scroller?.removeEventListener("scroll", syncMarkdownAiMenu);
      scroller = next;
      scroller?.addEventListener("scroll", syncMarkdownAiMenu, { passive: true });
    };
    bind();
    const timer = window.setInterval(() => {
      bind();
      if (scroller) window.clearInterval(timer);
    }, 200);
    window.addEventListener("resize", syncMarkdownAiMenu);
    window.addEventListener(AI_SELECTION_MENU_CHANGED_EVENT, syncMarkdownAiMenu);
    return () => {
      window.clearInterval(timer);
      scroller?.removeEventListener("scroll", syncMarkdownAiMenu);
      window.removeEventListener("resize", syncMarkdownAiMenu);
      window.removeEventListener(AI_SELECTION_MENU_CHANGED_EVENT, syncMarkdownAiMenu);
    };
  }, [markdownSourceEditorRef, memoId, syncMarkdownAiMenu, useMarkdownSourceEditor]);

  return {
    selectionPin,
    setSelectionPin,
    selectionRequest,
    markdownMenuAnchorRef,
    markdownAiMenu,
    openAiAssistant,
    requestSelectionAi,
    replacePinnedSelection,
    aiDraftEditor,
    syncMarkdownAiMenu,
  };
};
