import { useEffect, useRef, useState } from "react";

/**
 * Card layout starts below this block width. Kept in sync with
 * `@container esm-share-block (max-width: 980px)` in share-management.css.
 */
export const SHARE_BLOCK_CARD_MAX_WIDTH = 980;

/**
 * Tracks whether a share block currently renders as cards. The CSS container query owns the
 * layout, so the row-level expand affordances have to read the same width to stay in sync.
 */
export const useShareBlockCardMode = () => {
  const blockRef = useRef<HTMLElement | null>(null);
  const [cardMode, setCardMode] = useState(false);

  useEffect(() => {
    const node = blockRef.current;
    if (!node) return;
    if (typeof ResizeObserver === "undefined") {
      setCardMode(node.clientWidth <= SHARE_BLOCK_CARD_MAX_WIDTH);
      return;
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) setCardMode(entry.contentRect.width <= SHARE_BLOCK_CARD_MAX_WIDTH);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return { blockRef, cardMode };
};
