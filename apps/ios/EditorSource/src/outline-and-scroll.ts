import type { Editor } from "@tiptap/core";
import type { OutlineItem, PostBridgeMessage } from "./bridge-types";

function sameOutlineItems(left: OutlineItem[], right: OutlineItem[]): boolean {
  return left.length === right.length && left.every((item, index) => {
    const other = right[index];
    return other?.level === item.level && other.pos === item.pos && other.text === item.text;
  });
}

export function createOutlineAndScrollController(options: {
  getEditor: () => Editor;
  editorEl: HTMLElement;
  getMode: () => "viewer" | "editor";
  hasViewerDiagram: () => boolean;
  post: PostBridgeMessage;
}) {
  const { getEditor, editorEl, getMode, hasViewerDiagram, post } = options;

  let readerCollapsed = false;
  let outlineItems: OutlineItem[] = [];
  let outlineActivePos: number | null = null;
  let outlineScrollPausedUntil = 0;
  let outlineScrollFrame: number | null = null;

  const collectOutlineItems = (): OutlineItem[] => {
    if (getMode() !== "viewer" || hasViewerDiagram()) return [];
    const next: OutlineItem[] = [];
    getEditor().state.doc.descendants((node, pos) => {
      if (node.type.name !== "heading") return;
      const text = node.textContent.trim();
      if (!text) return;
      next.push({ level: Number(node.attrs.level) || 1, pos, text });
    });
    return next;
  };

  const resolveHeadingDomElement = (pos: number): HTMLElement | null => {
    const editor = getEditor();
    const domNode = editor.view.nodeDOM(pos);
    if (domNode instanceof HTMLElement) return domNode;
    try {
      const domAtPos = editor.view.domAtPos(pos);
      if (domAtPos.node instanceof HTMLElement) return domAtPos.node;
      if (domAtPos.node.parentElement instanceof HTMLElement) return domAtPos.node.parentElement;
    } catch {
      /* ignore */
    }
    return null;
  };

  const computeActiveOutlinePos = (items: OutlineItem[]): number | null => {
    if (items.length === 0) return null;
    const threshold = editorEl.getBoundingClientRect().top + 96;
    let low = 0;
    let high = items.length - 1;
    let active: OutlineItem | null = null;

    const getTop = (item: OutlineItem): number | null => {
      const element = resolveHeadingDomElement(item.pos);
      if (!element || element.getClientRects().length === 0) return null;
      return element.getBoundingClientRect().top;
    };

    while (low <= high) {
      const mid = (low + high) >> 1;
      let probe = mid;
      let top = getTop(items[probe]!);
      if (top === null) {
        let left = mid - 1;
        let right = mid + 1;
        while (left >= low || right <= high) {
          if (right <= high) {
            const rightTop = getTop(items[right]!);
            if (rightTop !== null) {
              probe = right;
              top = rightTop;
              break;
            }
            right += 1;
          }
          if (left >= low) {
            const leftTop = getTop(items[left]!);
            if (leftTop !== null) {
              probe = left;
              top = leftTop;
              break;
            }
            left -= 1;
          }
        }
        if (top === null) break;
      }

      if (top <= threshold) {
        active = items[probe]!;
        low = probe + 1;
      } else {
        high = probe - 1;
      }
    }

    return active?.pos ?? items[0]?.pos ?? null;
  };

  const syncOutline = (forceEmit = false) => {
    const nextItems = collectOutlineItems();
    const itemsChanged = !sameOutlineItems(outlineItems, nextItems);
    if (itemsChanged) {
      outlineItems = nextItems;
    }
    const nextActivePos = Date.now() < outlineScrollPausedUntil && !itemsChanged
      ? outlineActivePos
      : computeActiveOutlinePos(nextItems);
    const activeChanged = outlineActivePos !== nextActivePos;
    if (itemsChanged || activeChanged || forceEmit) {
      outlineActivePos = nextActivePos;
      post({ type: "outline", items: nextItems, activePos: nextActivePos });
    }
  };

  editorEl.addEventListener("scroll", () => {
    if (getMode() !== "viewer") return;
    const collapsed = editorEl.scrollTop > (readerCollapsed ? 4 : 24);
    if (collapsed !== readerCollapsed) {
      readerCollapsed = collapsed;
      post({ type: "readerScroll", collapsed });
    }
    if (outlineItems.length === 0 || outlineScrollFrame !== null) return;
    outlineScrollFrame = requestAnimationFrame(() => {
      outlineScrollFrame = null;
      if (getMode() !== "viewer" || Date.now() < outlineScrollPausedUntil) return;
      const nextActivePos = computeActiveOutlinePos(outlineItems);
      if (nextActivePos !== outlineActivePos) {
        outlineActivePos = nextActivePos;
        post({ type: "outline", items: outlineItems, activePos: nextActivePos });
      }
    });
  }, { passive: true });

  const resetReaderScroll = () => {
    if (getMode() !== "viewer") return;
    editorEl.scrollTop = 0;
    readerCollapsed = false;
    post({ type: "readerScroll", collapsed: false });
    syncOutline(true);
  };

  const scrollPositionIntoView = (position: number, preferredViewportOffsetY?: number) => {
    try {
      const containerRect = editorEl.getBoundingClientRect();
      const positionRect = getEditor().view.coordsAtPos(position);
      const visualViewport = window.visualViewport;
      const visibleTop = Math.max(containerRect.top, visualViewport?.offsetTop ?? containerRect.top);
      const visibleBottom = Math.min(
        containerRect.bottom,
        visualViewport ? visualViewport.offsetTop + visualViewport.height : containerRect.bottom,
      );
      const padding = 24;
      if (typeof preferredViewportOffsetY === "number" && Number.isFinite(preferredViewportOffsetY)) {
        const visibleHeight = Math.max(1, visibleBottom - visibleTop);
        const desiredOffset = Math.min(
          Math.max(preferredViewportOffsetY, padding),
          Math.max(padding, visibleHeight - 40),
        );
        const targetTop = editorEl.scrollTop + (positionRect.top - visibleTop) - desiredOffset;
        editorEl.scrollTo({ behavior: "auto", top: Math.max(0, targetTop) });
        return;
      }
      const isAbove = positionRect.top < visibleTop + padding;
      const isBelow = positionRect.bottom > visibleBottom - padding;
      if (!isAbove && !isBelow) return;
      const targetTop = editorEl.scrollTop + (isAbove
        ? positionRect.top - visibleTop - padding
        : positionRect.bottom - visibleBottom + padding);
      editorEl.scrollTo({ behavior: "auto", top: Math.max(0, targetTop) });
    } catch {
      /* ignore transient DOM layout gaps */
    }
  };

  const scrollToHeading = (pos: number) => {
    if (!Number.isFinite(pos) || pos < 0) return;
    const headingEl = resolveHeadingDomElement(pos);
    if (!headingEl) return;
    for (let parent = headingEl.parentElement; parent; parent = parent.parentElement) {
      if (parent.matches('[data-type="details"]:not(.is-open)')) {
        parent.querySelector<HTMLButtonElement>(":scope > button")?.click();
      }
    }
    outlineScrollPausedUntil = Date.now() + 800;
    outlineActivePos = pos;
    post({ type: "outline", items: outlineItems, activePos: pos });
    requestAnimationFrame(() => {
      const targetEl = headingEl.isConnected ? headingEl : resolveHeadingDomElement(pos);
      if (!targetEl) return;
      const containerRect = editorEl.getBoundingClientRect();
      const headingRect = targetEl.getBoundingClientRect();
      const targetTop = Math.max(0, editorEl.scrollTop + headingRect.top - containerRect.top - 16);
      editorEl.scrollTo({ top: targetTop, behavior: "smooth" });
    });
  };

  return {
    syncOutline,
    resetReaderScroll,
    scrollPositionIntoView,
    scrollToHeading,
  };
}
