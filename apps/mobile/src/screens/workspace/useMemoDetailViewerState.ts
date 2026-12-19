import { useCallback, useEffect, useMemo, useState, type MutableRefObject } from "react";
import type { LocalTiptapEditorRef } from "../../components/local-tiptap/types";
import { getNextMobileNoteSearchIndex } from "../../lib/mobile-note-search";
import {
  buildMobileOutlineTree,
  collectOutlineParentPositions,
  flattenVisibleOutlineTree,
  parseMobileOutlinePayload,
  type MobileOutlineItem,
} from "../../lib/mobile-outline";
import { safeDomCall } from "../../lib/safe-dom-call";
import { getTextSearchMatches } from "../workspace-utils";

export function useMemoDetailOutlineAndSearch({
  initialSearchQuery,
  isEditing,
  memoId,
  memoTagsText,
  memoTitle,
  viewerReady,
  viewerRef,
  visible,
}: {
  initialSearchQuery: string;
  isEditing: boolean;
  memoId: string | undefined;
  memoTagsText: string;
  memoTitle: string;
  viewerReady: boolean;
  viewerRef: MutableRefObject<LocalTiptapEditorRef | null>;
  visible: boolean;
}) {
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [outlineItems, setOutlineItems] = useState<MobileOutlineItem[]>([]);
  const [activeOutlinePos, setActiveOutlinePos] = useState<number | null>(null);
  const [collapsedOutlinePositions, setCollapsedOutlinePositions] = useState<Set<number>>(() => new Set());
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [bodySearchMatchCount, setBodySearchMatchCount] = useState(0);
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);

  useEffect(() => {
    setOutlineOpen(false);
    setOutlineItems([]);
    setActiveOutlinePos(null);
    setCollapsedOutlinePositions(new Set());
  }, [memoId, visible]);

  const outlineTree = useMemo(() => buildMobileOutlineTree(outlineItems), [outlineItems]);
  const outlineParentPositions = useMemo(() => collectOutlineParentPositions(outlineTree), [outlineTree]);
  const visibleOutlineRows = useMemo(
    () => flattenVisibleOutlineTree(outlineTree, collapsedOutlinePositions),
    [outlineTree, collapsedOutlinePositions],
  );

  const handleOutlineChange = useCallback(async (payloadJson: string) => {
    const { items, activePos } = parseMobileOutlinePayload(payloadJson);
    setOutlineItems(items);
    setActiveOutlinePos(activePos);
    setCollapsedOutlinePositions((current) => {
      if (current.size === 0) return current;
      const valid = new Set(items.map((item) => item.pos));
      const next = new Set([...current].filter((pos) => valid.has(pos)));
      return next.size === current.size ? current : next;
    });
  }, []);

  const toggleOutlineItem = useCallback((pos: number) => {
    setCollapsedOutlinePositions((current) => {
      const next = new Set(current);
      if (next.has(pos)) next.delete(pos);
      else next.add(pos);
      return next;
    });
  }, []);

  const jumpToOutlineHeading = useCallback((pos: number) => {
    setOutlineOpen(false);
    setActiveOutlinePos(pos);
    requestAnimationFrame(() => {
      safeDomCall(() => viewerRef.current?.scrollToHeading(pos));
    });
  }, [viewerRef]);

  const metadataSearchMatches = useMemo(() => ({
    tags: getTextSearchMatches(memoTagsText, searchQuery),
    title: getTextSearchMatches(memoTitle, searchQuery),
  }), [memoTagsText, memoTitle, searchQuery]);
  const metadataSearchMatchCount = metadataSearchMatches.title.length + metadataSearchMatches.tags.length;
  const searchMatchCount = metadataSearchMatchCount + bodySearchMatchCount;
  const searchMatchLabel = searchQuery.trim()
    ? `${searchMatchCount > 0 ? activeMatchIndex + 1 : 0}/${searchMatchCount}`
    : "0/0";

  useEffect(() => {
    if (!isEditing) {
      return;
    }
    setSearchOpen(false);
    setSearchQuery("");
    setBodySearchMatchCount(0);
    setActiveMatchIndex(0);
    safeDomCall(() => viewerRef.current?.search("", -1));
  }, [isEditing, viewerRef]);

  useEffect(() => {
    const normalizedInitialSearchQuery = initialSearchQuery.trim();
    setSearchOpen(Boolean(normalizedInitialSearchQuery));
    setSearchQuery(normalizedInitialSearchQuery);
    setBodySearchMatchCount(0);
    setActiveMatchIndex(0);
  }, [initialSearchQuery, memoId]);

  useEffect(() => {
    if (!viewerReady || !searchOpen) {
      return;
    }
    const bodyMatchIndex = activeMatchIndex - metadataSearchMatchCount;
    const runSearch = () => {
      safeDomCall(() => viewerRef.current?.search(searchQuery, bodyMatchIndex >= 0 ? bodyMatchIndex : -1));
    };
    runSearch();
    // The first imperative call can land while Android is replacing the DOM
    // WebView after navigation. Short idempotent retries make that ready race
    // deterministic; stale callbacks are rejected by their query below.
    const retryTimers = [120, 360].map((delayMs) => setTimeout(runSearch, delayMs));
    return () => retryTimers.forEach(clearTimeout);
  }, [activeMatchIndex, metadataSearchMatchCount, searchOpen, searchQuery, viewerReady, viewerRef]);

  useEffect(() => {
    setActiveMatchIndex((current) => (searchMatchCount > 0 ? Math.min(current, searchMatchCount - 1) : 0));
  }, [searchMatchCount]);

  const moveSearchMatch = (direction: 1 | -1) => {
    if (searchMatchCount === 0) {
      return;
    }
    setActiveMatchIndex((current) => getNextMobileNoteSearchIndex(current, direction, searchMatchCount));
  };

  const closeNoteSearch = () => {
    setSearchOpen(false);
    setSearchQuery("");
    setBodySearchMatchCount(0);
    setActiveMatchIndex(0);
    safeDomCall(() => viewerRef.current?.search("", -1));
  };

  return {
    outlineOpen,
    setOutlineOpen,
    outlineItems,
    activeOutlinePos,
    collapsedOutlinePositions,
    setCollapsedOutlinePositions,
    outlineParentPositions,
    visibleOutlineRows,
    handleOutlineChange,
    toggleOutlineItem,
    jumpToOutlineHeading,
    searchOpen,
    setSearchOpen,
    searchQuery,
    setSearchQuery,
    setBodySearchMatchCount,
    activeMatchIndex,
    setActiveMatchIndex,
    metadataSearchMatches,
    searchMatchCount,
    searchMatchLabel,
    moveSearchMatch,
    closeNoteSearch,
  };
}
