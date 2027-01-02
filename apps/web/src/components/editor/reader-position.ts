import { useLayoutEffect, useState } from "react";
import type { Editor } from "@tiptap/react";
import { writeReaderMemory, type ReaderKey, type ReaderPosition } from "@/lib/reader-memory";
import { getEditorScrollProgress, restoreEditorScrollProgress } from "./editor-mode-scroll";

export function captureReaderPosition(editor: Editor, container: HTMLElement): ReaderPosition {
  const progress = getEditorScrollProgress(container);
  const rect = container.getBoundingClientRect();
  if (!progress || !rect.height) return { progress, anchor: null };
  const point = editor.view.posAtCoords({ left: rect.left + rect.width / 2, top: rect.top + rect.height / 3 });
  const anchor = point && {
    pos: point.pos,
    offset: (editor.view.coordsAtPos(point.pos).top - rect.top) / rect.height,
  };
  return { anchor, progress };
}

export function restoreReaderPosition(editor: Editor, container: HTMLElement, { anchor, progress }: ReaderPosition) {
  if (anchor && anchor.pos <= editor.state.doc.content.size) {
    const rect = container.getBoundingClientRect();
    const top = editor.view.coordsAtPos(anchor.pos).top - rect.top;
    container.scrollTop += top - anchor.offset * rect.height;
  } else {
    restoreEditorScrollProgress(container, progress);
  }
}

// Re-entering a note is immediate. On a fresh visit, let the reader choose where to start.
let lastClosed: ReaderKey | null = null;

export function useReaderResume(
  editor: Editor | null,
  container: HTMLElement | null,
  key: ReaderKey | null,
  initial: ReaderPosition | null,
) {
  const [resume, setResume] = useState(() => {
    const recent = key && lastClosed?.scope === key.scope && lastClosed.memoId === key.memoId
      && lastClosed.contentHash === key.contentHash;
    return { offer: recent ? null : initial, auto: recent ? initial : null };
  });

  useLayoutEffect(() => {
    if (!key || !container || !editor || editor.isDestroyed) return;
    if (resume.auto) restoreReaderPosition(editor, container, resume.auto);
    let dirty = false;
    let timer: number | undefined;
    const save = () => {
      window.clearTimeout(timer);
      if (!dirty || editor.isDestroyed || !container.clientHeight || !editor.view.dom.isConnected) return;
      const remaining = container.scrollHeight - container.clientHeight - container.scrollTop;
      const position = container.scrollTop >= 100 && remaining > 1 ? captureReaderPosition(editor, container) : null;
      writeReaderMemory(key, { position });
      dirty = false;
    };
    const onScroll = () => {
      // Merely opening and dismissing the article must not discard the saved position.
      if (resume.offer && container.scrollTop < 100) return;
      if (resume.offer) setResume({ offer: null, auto: null });
      dirty = true;
      window.clearTimeout(timer);
      timer = window.setTimeout(save, 550);
    };
    const onHidden = () => { if (document.visibilityState === "hidden") save(); };
    container.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      save();
      if (!resume.offer) lastClosed = key;
      container.removeEventListener("scroll", onScroll);
      window.removeEventListener("pagehide", save);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, [container, editor, key, resume]);

  const continueReading = () => {
    if (!resume.offer || !editor || !container) return;
    container.focus({ preventScroll: true });
    setResume({ offer: null, auto: resume.offer });
  };
  return { offer: resume.offer, continueReading };
}
