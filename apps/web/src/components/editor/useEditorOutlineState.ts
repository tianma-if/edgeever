import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { Transaction } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/react";
import { buildOutlineTree, findActiveOutlineItem, type OutlineItem, type OutlineTreeItem } from "@/lib/editor-outline";
import { mapCollapsedOutlinePositions, readOutlineSnapshot, restoreOutlinePositions, writeOutlineSnapshot, type OutlineSnapshot } from "@/lib/editor-outline-state";

export const OUTLINE_INDENT = 12;

export const stripLeadingEmoji = (str: string): string => {
  const leadingEmojiRegex = /^(?:(?:[\u0030-\u0039#*]\uFE0F?\u20E3|\p{Extended_Pictographic}|[\u2460-\u24FF\u2600-\u27BF\u2B00-\u2BFF])[\uFE00-\uFE0F\u200D]*\s*)+/u;
  return str.replace(leadingEmojiRegex, "").trim() || str;
};

export const getOutlineItems = (editor: Editor): OutlineItem[] => {
  const items: OutlineItem[] = [];

  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== "heading") {
      return;
    }

    const text = node.textContent.trim();
    // Keep empty headings in the identity snapshot: clearing a title before
    // retyping it must not discard its folding choice.
    items.push({ level: Number(node.attrs.level) || 1, pos, text });
  });

  return items;
};

export const sameOutlineItems = (left: OutlineItem[], right: OutlineItem[]) =>
  left.length === right.length && left.every((item, index) => {
    const other = right[index];
    return other?.level === item.level && other.pos === item.pos && other.text === item.text;
  });

export const resolveHeadingDomElement = (editor: Editor, pos: number): HTMLElement | null => {
  const domNode = editor.view.nodeDOM(pos);
  if (domNode instanceof HTMLElement) {
    return domNode;
  }
  try {
    const domAtPos = editor.view.domAtPos(pos);
    if (domAtPos.node instanceof HTMLElement) {
      return domAtPos.node;
    }
    if (domAtPos.node.parentElement instanceof HTMLElement) {
      return domAtPos.node.parentElement;
    }
  } catch {
    // ignore DOM resolution error
  }
  return null;
};

export const expandClosedDetailsAncestors = (element: HTMLElement) => {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (parent.matches('[data-type="details"]:not(.is-open)')) {
      parent.querySelector<HTMLButtonElement>(":scope > button")?.click();
    }
  }
};

export const scrollToOutlineHeading = (
  editor: Editor,
  item: OutlineItem,
  options: { focus?: boolean } = {},
) => {
  const domElement = resolveHeadingDomElement(editor, item.pos);
  if (domElement) {
    expandClosedDetailsAncestors(domElement);
  }

  if (options.focus !== false) {
    try {
      const maxPos = editor.state.doc.content.size;
      const targetPos = Math.min(item.pos + 1, maxPos);
      editor.commands.setTextSelection(targetPos);
      if (editor.view.dom instanceof HTMLElement) {
        editor.view.dom.focus({ preventScroll: true });
      }
    } catch {
      // ignore selection positioning error
    }
  }

  const targetElement = domElement?.isConnected ? domElement : resolveHeadingDomElement(editor, item.pos);
  if (targetElement) {
    const prefersReducedMotion = typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    targetElement.scrollIntoView({ behavior: prefersReducedMotion ? "instant" : "smooth", block: "start" });
  }
};

export function useOutlineDocumentState({
  editor,
  memoId,
  editingMemoIdRef,
}: {
  editor: Editor | null;
  memoId: string;
  editingMemoIdRef: RefObject<string | null>;
}) {
  const [items, setItems] = useState<OutlineItem[]>([]);
  const [collapsedPositions, setCollapsedPositions] = useState<Set<number>>(() => new Set());
  const snapshotRef = useRef<OutlineSnapshot>({ items: [], collapsed: [] });
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tree = useMemo(() => buildOutlineTree(items), [items]);

  const save = useCallback(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      writeOutlineSnapshot(memoId, snapshotRef.current);
      saveTimerRef.current = null;
    }, 250);
  }, [memoId]);

  useEffect(() => {
    if (!editor || editor.isDestroyed || editingMemoIdRef.current !== memoId) return;
    const initialItems = getOutlineItems(editor);
    const initialCollapsed = restoreOutlinePositions(readOutlineSnapshot(memoId), initialItems);
    snapshotRef.current = { items: initialItems, collapsed: [...initialCollapsed] };
    setItems(initialItems.filter((item) => item.text));
    setCollapsedPositions(initialCollapsed);

    const refresh = ({ transaction }: { transaction: Transaction }) => {
      if (!transaction.docChanged || editingMemoIdRef.current !== memoId || editor.isDestroyed) return;
      const nextItems = getOutlineItems(editor);
      const previous = snapshotRef.current;
      // Draft hydration, source-mode edits and remote refreshes may replace the
      // entire document. Transaction positions cannot identify headings then.
      const replacesDocument = transaction.mapping.maps.some((map) => {
        let replaces = false;
        map.forEach((from, to) => { if (from === 0 && to >= transaction.before.content.size) replaces = true; });
        return replaces;
      });
      const nextCollapsed = replacesDocument
        ? restoreOutlinePositions(previous, nextItems)
        : mapCollapsedOutlinePositions(new Set(previous.collapsed), transaction.mapping, nextItems);
      snapshotRef.current = { items: nextItems, collapsed: [...nextCollapsed] };
      const visibleItems = nextItems.filter((item) => item.text);
      setItems((current) => sameOutlineItems(current, visibleItems) ? current : visibleItems);
      setCollapsedPositions(nextCollapsed);
      save();
    };
    const flush = () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      writeOutlineSnapshot(memoId, snapshotRef.current);
    };
    editor.on("transaction", refresh);
    window.addEventListener("pagehide", flush);
    return () => {
      editor.off("transaction", refresh);
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [editor, memoId, editingMemoIdRef, save]);

  const changeCollapsedPositions = useCallback((next: Set<number>) => {
    snapshotRef.current = { ...snapshotRef.current, collapsed: [...next] };
    setCollapsedPositions(next);
    writeOutlineSnapshot(memoId, snapshotRef.current);
  }, [memoId]);

  const toggleItem = useCallback((pos: number) => {
    const next = new Set(snapshotRef.current.collapsed);
    if (next.has(pos)) next.delete(pos);
    else next.add(pos);
    changeCollapsedPositions(next);
  }, [changeCollapsedPositions]);

  const parentPositions = useMemo(() => {
    const positions: number[] = [];
    const visit = (nodes: OutlineTreeItem[]) => nodes.forEach((node) => {
      if (node.children.length) positions.push(node.pos);
      visit(node.children);
    });
    visit(tree);
    return positions;
  }, [tree]);

  return {
    items,
    tree,
    collapsedPositions,
    parentPositions,
    changeCollapsedPositions,
    toggleItem,
  };
}

export function useOutlineScrollTracking({
  editor,
  items,
  scrollContainer,
  trackSelection = false,
  fallbackToFirstOnScroll = false,
  endTarget,
}: {
  editor: Editor | null;
  items: OutlineItem[];
  scrollContainer: HTMLDivElement | null;
  trackSelection?: boolean;
  fallbackToFirstOnScroll?: boolean;
  /** Opt in to tracking short final sections and preserving an explicit jump on the last screen. */
  endTarget?: RefObject<OutlineItem | null>;
}) {
  const [activePos, setActivePos] = useState<number | null>(null);
  const scrollTrackingPausedUntilRef = useRef(0);

  const updateActiveItem = useCallback(() => {
    if (!editor || editor.isDestroyed || items.length === 0) {
      setActivePos(null);
      return;
    }

    const selectionPos = editor.state.selection.from;
    const activeItem = items.reduce<OutlineItem | null>((current, item) => (
      item.pos <= selectionPos ? item : current
    ), null);

    const nextActivePos = activeItem?.pos ?? items[0]?.pos ?? null;
    setActivePos((currentActivePos) => (currentActivePos === nextActivePos ? currentActivePos : nextActivePos));
  }, [editor, items]);

  useEffect(() => {
    if (!trackSelection || !editor) {
      return;
    }

    editor.on("selectionUpdate", updateActiveItem);
    return () => {
      editor.off("selectionUpdate", updateActiveItem);
    };
  }, [editor, trackSelection, updateActiveItem]);

  useEffect(() => {
    if (!trackSelection) {
      return;
    }
    updateActiveItem();
  }, [trackSelection, updateActiveItem]);

  useEffect(() => {
    if (!scrollContainer || items.length === 0) {
      if (fallbackToFirstOnScroll) {
        setActivePos(null);
      }
      return;
    }

    const headingElements: Array<HTMLElement | null> = Array.from({ length: items.length }, () => null);
    const getHeadingTop = (item: OutlineItem, index: number): number | null => {
      let element = headingElements[index];
      if (!element || !element.isConnected) {
        const domNode = editor && !editor.isDestroyed ? editor.view.nodeDOM(item.pos) : null;
        element = domNode instanceof HTMLElement ? domNode : null;
        headingElements[index] = element;
      }
      if (!element || element.getClientRects().length === 0) {
        return null;
      }
      return element.getBoundingClientRect().top;
    };

    let previousTop = scrollContainer.scrollTop;
    let frameId: number | null = null;
    const updateFromScroll = () => {
      frameId = null;
      if (Date.now() < scrollTrackingPausedUntilRef.current) {
        return;
      }

      // A short final section cannot reach the normal heading threshold.
      if (endTarget && scrollContainer.scrollTop < previousTop) endTarget.current = null;
      previousTop = scrollContainer.scrollTop;
      const atEnd = endTarget && scrollContainer.scrollTop > 0
        && scrollContainer.scrollTop + scrollContainer.clientHeight >= scrollContainer.scrollHeight - 2;
      const top = scrollContainer.getBoundingClientRect().top;
      const threshold = top + (atEnd ? scrollContainer.clientHeight : 96);
      if (atEnd && endTarget.current && editor && !editor.isDestroyed) {
        const node = editor.view.nodeDOM(endTarget.current.pos);
        if (node instanceof HTMLElement && node.getClientRects().length) {
          const heading = node.getBoundingClientRect().top;
          if (heading >= top && heading < threshold) {
            setActivePos(endTarget.current.pos);
            return;
          }
        }
      }
      const activeItem = findActiveOutlineItem(items, getHeadingTop, threshold)
        ?? (fallbackToFirstOnScroll ? items[0] ?? null : null);

      if (activeItem || fallbackToFirstOnScroll) {
        const nextActivePos = activeItem?.pos ?? null;
        setActivePos((currentActivePos) => (currentActivePos === nextActivePos ? currentActivePos : nextActivePos));
      }
    };

    const scheduleUpdateFromScroll = () => {
      if (frameId !== null) return;
      frameId = requestAnimationFrame(updateFromScroll);
    };

    const resize = endTarget ? new ResizeObserver(scheduleUpdateFromScroll) : null;
    if (scrollContainer.firstElementChild) resize?.observe(scrollContainer.firstElementChild);
    scrollContainer.addEventListener("scroll", scheduleUpdateFromScroll, { passive: true });
    updateFromScroll();
    return () => {
      resize?.disconnect();
      scrollContainer.removeEventListener("scroll", scheduleUpdateFromScroll);
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
      }
    };
  }, [editor, items, scrollContainer, fallbackToFirstOnScroll, endTarget]);

  const pauseScrollTracking = useCallback((durationMs = 800) => {
    scrollTrackingPausedUntilRef.current = Date.now() + durationMs;
  }, []);

  return {
    activePos,
    setActivePos,
    pauseScrollTracking,
  };
}
