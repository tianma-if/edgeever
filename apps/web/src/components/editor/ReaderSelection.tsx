import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { autoUpdate, flip, offset, shift, useFloating } from "@floating-ui/react-dom";
import type { Editor } from "@tiptap/react";
import { Highlighter, Eraser } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { readAiSelectionMenuPreference } from "@/lib/ai-selection-menu-preference";
import { useBrowserBackLayer } from "@/lib/app-hooks";
import { writeReaderMemory, type ReaderHighlight, type ReaderKey } from "@/lib/reader-memory";
import type { SelectionAiKind } from "@/lib/selection-ai";
import { IconTooltip } from "./EditorPaneChrome";
import { ReaderAssistant } from "./ReaderAssistant";
import { SelectionAiActions } from "./SelectionAiActions";
import { displayHighlights } from "./reader-marks";

type Excerpt = ReaderHighlight & { text: string; reference: Range | Element };
type Props = {
  editor: Editor;
  container: HTMLElement;
  memoryKey: ReaderKey | null;
  initialHighlights: ReaderHighlight[];
  companionAvailable: boolean;
  dismissRef: RefObject<(() => void) | null>;
};

function selectedText(editor: Editor): Excerpt | null {
  const selection = window.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed || editor.isDestroyed) return null;
  const range = selection.getRangeAt(0);
  const view = editor.view;
  if (!view.dom.contains(range.commonAncestorContainer)) return null;
  const text = range.toString().trim();
  if (!text) return null;
  const from = view.posAtDOM(range.startContainer, range.startOffset);
  const to = view.posAtDOM(range.endContainer, range.endOffset);
  return from >= 0 && from < to ? { from, to, text, reference: range.cloneRange() } : null;
}

export function ReaderSelection({ editor, container, memoryKey, initialHighlights, companionAvailable, dismissRef }: Props) {
  const { t } = useTranslation();
  const [aiEnabled] = useState(readAiSelectionMenuPreference);
  const [excerpt, setExcerpt] = useState<Excerpt | null>(null);
  const [kind, setKind] = useState<SelectionAiKind | null>(null);
  const highlights = useRef(initialHighlights);
  const { refs, floatingStyles, isPositioned } = useFloating({
    strategy: "fixed",
    placement: "top",
    elements: { reference: excerpt?.reference ?? null },
    middleware: [
      offset(10), flip({ padding: 12 }), shift({ padding: 12, crossAxis: true }),
      kind && {
        name: "readerMargin",
        fn: ({ rects }) => {
          // When a page has room for a margin note, keep the entire text visible.
          const article = container.firstElementChild?.getBoundingClientRect();
          if (!article || article.right + rects.floating.width + 36 > window.innerWidth) return {};
          const bottom = window.innerHeight - rects.floating.height - 16;
          return { x: article.right + 20, y: Math.max(64, Math.min(rects.reference.y - 8, bottom)) };
        },
      },
    ],
    whileElementsMounted: autoUpdate,
  });
  const dismiss = () => {
    setKind(null);
    setExcerpt(null);
    window.getSelection()?.removeAllRanges();
    container.focus({ preventScroll: true });
  };
  useBrowserBackLayer(!!kind, dismiss);
  useLayoutEffect(() => {
    dismissRef.current = excerpt ? dismiss : null;
    return () => { dismissRef.current = null; };
  });

  useEffect(() => {
    if (!memoryKey && !aiEnabled) return;
    let dragging = false;
    let frame = 0;
    const collect = () => {
      if (dragging || kind || refs.floating.current?.contains(document.activeElement)) return;
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const selected = selectedText(editor);
        // A click on a saved mark can queue a collapsed selectionchange after
        // the click. Only an outside pointerdown should close that menu.
        setExcerpt((current) => !selected && current?.reference instanceof Element ? current : selected);
      });
    };
    const down = (event: PointerEvent) => {
      if (refs.floating.current?.contains(event.target as Node)) return;
      dragging = true;
      window.cancelAnimationFrame(frame);
      setKind(null);
      setExcerpt(null);
    };
    const up = () => {
      if (!dragging) return;
      dragging = false;
      collect();
    };
    const openMark = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || event.target.closest("a, button") || !window.getSelection()?.isCollapsed) return;
      const span = event.target.closest<HTMLElement>("[data-reader-highlight]");
      if (!span) return;
      const mark = highlights.current.find(({ from }) => from === Number(span.dataset.readerHighlight));
      if (!mark) return;
      window.cancelAnimationFrame(frame);
      const text = editor.state.doc.textBetween(mark.from, mark.to, "\n");
      setExcerpt({ ...mark, text, reference: span });
    };
    const scroll = () => {
      window.cancelAnimationFrame(frame);
      if (!kind) setExcerpt(null);
    };
    document.addEventListener("selectionchange", collect);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
    container.addEventListener("click", openMark);
    container.addEventListener("scroll", scroll);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("selectionchange", collect);
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      container.removeEventListener("click", openMark);
      container.removeEventListener("scroll", scroll);
    };
  }, [aiEnabled, container, editor, kind, memoryKey, refs.floating]);

  if (!excerpt) return null;
  const { from, to, text } = excerpt;
  const overlaps = (mark: ReaderHighlight) => mark.from < to && mark.to > from;
  const marked = highlights.current.some(overlaps);
  const toggle = () => {
    const next = marked ? highlights.current.flatMap((mark) => {
      if (!overlaps(mark)) return [mark];
      // Erase only the selected portion. An adjacent annotation must survive.
      const remaining: ReaderHighlight[] = [];
      if (mark.from < from) remaining.push({ from: mark.from, to: from });
      if (mark.to > to) remaining.push({ from: to, to: mark.to });
      return remaining;
    }) : [...highlights.current, { from, to }];
    highlights.current = next;
    writeReaderMemory(memoryKey, { highlights: next });
    dismiss();
    displayHighlights(editor, next);
  };
  const MarkIcon = marked ? Eraser : Highlighter;
  return (
    <div ref={refs.setFloating} data-reader-selection="" style={{ ...floatingStyles, visibility: isPositioned ? "visible" : "hidden" }}
      className={kind ? "reader-assistant" : "reader-selection"}
      role={kind ? "dialog" : "group"}
      aria-label={kind ? t(`aiAssistant.sidebar.selection.${kind}`) : t("aiAssistant.sidebar.selection.actions")}>
      {kind ? (
        <ReaderAssistant kind={kind} text={text} companionAvailable={companionAvailable} onClose={dismiss} />
      ) : (
        <>
          {memoryKey && (
            <IconTooltip side="top" label={t("editor.readerLocalHighlight")}>
              <Button type="button" size="sm" variant="ghost" onMouseDown={(event) => event.preventDefault()} onClick={toggle}>
                <MarkIcon className="size-3.5" />
                {marked ? t("editor.readerRemoveHighlight") : t("editor.readerHighlight")}
              </Button>
            </IconTooltip>
          )}
          {aiEnabled && <SelectionAiActions onExplain={() => setKind("explain")} onTranslate={() => setKind("translate")} onAsk={() => setKind("ask")} />}
        </>
      )}
    </div>
  );
}
