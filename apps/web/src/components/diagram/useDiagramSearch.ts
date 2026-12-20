import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { Graph } from "@antv/x6";
import type { NodeData } from "./diagram-types";

type UseDiagramSearchOptions = {
  graphRef: MutableRefObject<Graph | null>;
  dirtyVersion: number;
  editorInstanceMemoKey: string | null;
  setSelectedNodeId: Dispatch<SetStateAction<string | null>>;
  setSelectedNodeLabel: Dispatch<SetStateAction<string>>;
};

export const useDiagramSearch = ({
  graphRef,
  dirtyVersion,
  editorInstanceMemoKey,
  setSelectedNodeId,
  setSelectedNodeLabel,
}: UseDiagramSearchOptions) => {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchIndex, setSearchIndex] = useState(0);
  const [searchFocusRequestToken, setSearchFocusRequestToken] = useState(0);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const searchMatches = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase();
    if (!searchOpen || !query) return [];
    return (graphRef.current?.getNodes() ?? []).filter((node) =>
      (node.getData<NodeData>()?.label ?? "").toLocaleLowerCase().includes(query),
    );
  }, [dirtyVersion, editorInstanceMemoKey, graphRef, searchOpen, searchQuery]);

  const selectSearchMatch = useCallback((index: number) => {
    const graph = graphRef.current;
    const node = searchMatches[index];
    if (!graph || !node) return;
    graph.cleanSelection();
    graph.select(node);
    graph.centerCell(node);
    setSelectedNodeId(node.id);
    setSelectedNodeLabel(node.getData<NodeData>()?.label ?? "");
  }, [graphRef, searchMatches, setSelectedNodeId, setSelectedNodeLabel]);

  const moveSearchMatch = useCallback((direction: -1 | 1) => {
    if (searchMatches.length === 0) return;
    setSearchIndex((current) => {
      const next = (current + direction + searchMatches.length) % searchMatches.length;
      selectSearchMatch(next);
      return next;
    });
  }, [searchMatches.length, selectSearchMatch]);

  const openSearch = useCallback(() => {
    setSearchOpen(true);
    setSearchFocusRequestToken((current) => current + 1);
    window.requestAnimationFrame(() => {
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    });
  }, []);

  useEffect(() => {
    setSearchIndex(0);
    if (searchMatches[0]) selectSearchMatch(0);
  }, [searchMatches, selectSearchMatch]);

  return {
    searchOpen,
    setSearchOpen,
    searchQuery,
    setSearchQuery,
    searchIndex,
    searchFocusRequestToken,
    searchInputRef,
    searchMatchesLength: searchMatches.length,
    moveSearchMatch,
    openSearch,
  };
};
