import type { MemoFilterMode, MemoView, Pane } from "@/lib/app-helpers";
import type { useWorkspaceSelection } from "./useWorkspaceSelection";
import type { useWorkspaceQueries } from "./useWorkspaceQueries";
import { defaultCategories, type Category } from "@/lib/web-categories";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Notebook } from "@edgeever/shared";
import { MEMO_ID_REMAPPED_EVENT } from "@/lib/sync-events";
import { isNativeDesktopRuntime } from "@/lib/runtime";

export type WebWorkspaceLayout = "columns" | "tree";
export type WebVisit = { id: string; at: number };
type WebWorkspaceState = {
  visits: WebVisit[];
  categories: Category[];
  previousCategories?: unknown;
  layout: WebWorkspaceLayout;
  expandedNotebookIds: string[];
  selectedMemoId: string | null;
  selectedNotebookId: string | null;
};

export const webWorkspaceStorageKey = (scope: string) => `edgeever:web-workspace:${scope}`;

export const readWebWorkspaceState = (scope: string): WebWorkspaceState => {
  const initial: WebWorkspaceState = { layout: "columns", visits: [], categories: defaultCategories, expandedNotebookIds: [], selectedMemoId: null, selectedNotebookId: null };
  if (isNativeDesktopRuntime()) return initial;
  try {
    const value = JSON.parse(window.localStorage.getItem(webWorkspaceStorageKey(scope)) ?? "null");
    if (!value) return initial;
    // An incompatible stored value crashes startup at categories.find. Preserve
    // the original alongside the repaired list without resetting other preferences.
    const valid = Array.isArray(value.categories) && value.categories[0]?.id === "all"
      && value.categories.every((item: Category) => typeof item?.id === "string" && Array.isArray(item.rules));
    if (!valid && value.categories != null) console.warn("EdgeEver: incompatible workspace categories preserved in previousCategories");
    return {
      visits: Array.isArray(value.visits) ? value.visits.filter((item: WebVisit) => typeof item?.id === "string" && Number.isFinite(item.at)) : [],
      categories: valid ? value.categories : defaultCategories,
      previousCategories: valid ? value.previousCategories : value.categories,
      layout: value.layout === "tree" ? "tree" : "columns",
      expandedNotebookIds: Array.isArray(value.expandedNotebookIds) ? value.expandedNotebookIds.filter((id: unknown): id is string => typeof id === "string") : [],
      selectedMemoId: typeof value.selectedMemoId === "string" ? value.selectedMemoId : null,
      selectedNotebookId: typeof value.selectedNotebookId === "string" ? value.selectedNotebookId : null,
    };
  } catch {
    // Follow existing workspace preference handling for restricted storage or invalid persisted JSON.
    return initial;
  }
};

export const getNotebookPath = (notebooks: readonly Notebook[], notebookId: string | null) => {
  const path: Notebook[] = [];
  const seen = new Set<string>();
  let notebook = notebooks.find(item => item.id === notebookId);
  // Imported notebook hierarchies can contain cycles and must not hang navigation.
  while (notebook && !seen.has(notebook.id)) {
    seen.add(notebook.id);
    path.unshift(notebook);
    const parentId = notebook.parentId;
    notebook = notebooks.find(item => item.id === parentId);
  }
  return path;
};

export const recordWebVisit = (visits: WebVisit[], id: string, at: number) =>
  [{ id, at }, ...visits.filter(visit => visit.id !== id)];

export const useWebWorkspaceLayout = (scope: string) => {
  const [initial] = useState(() => readWebWorkspaceState(scope));
  const [layout, setLayout] = useState(initial.layout);
  const [expandedNotebookIds, setExpandedNotebookIds] = useState(() => new Set(initial.expandedNotebookIds));
  const treeLayout = !isNativeDesktopRuntime() && layout === "tree";
  const [visits, setVisits] = useState(initial.visits);
  const [categories, setCategories] = useState(initial.categories);
  const removeVisits = useCallback((ids: string[]) => {
    const removed = new Set(ids);
    setVisits(current => current.filter(visit => !removed.has(visit.id)));
  }, []);
  useEffect(() => {
    if (!treeLayout) return;
    const remap = (event: Event) => {
      const mappings = (event as CustomEvent<ReadonlyMap<string, string>>).detail;
      setVisits(current => current.map(visit => ({ ...visit, id: mappings.get(visit.id) ?? visit.id })));
    };
    window.addEventListener(MEMO_ID_REMAPPED_EVENT, remap);
    return () => window.removeEventListener(MEMO_ID_REMAPPED_EVENT, remap);
  }, [treeLayout]);

  const [drawerOpen, setDrawerOpen] = useState(false);

  const setNotebookOpen = useCallback((id: string, open: boolean) => {
    setExpandedNotebookIds(current => {
      const next = new Set(current);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  const revealNotebook = useCallback((notebooks: readonly Notebook[], id: string | null) => {
    setExpandedNotebookIds(current => {
      const path = getNotebookPath(notebooks, id);
      if (path.every(notebook => current.has(notebook.id))) return current;
      return new Set([...current, ...path.map(notebook => notebook.id)]);
    });
  }, []);

  const save = useCallback((selectedMemoId: string | null, selectedNotebookId: string | null) => {
    if (isNativeDesktopRuntime()) return;
    try {
      window.localStorage.setItem(webWorkspaceStorageKey(scope), JSON.stringify({
        layout, visits, categories, previousCategories: initial.previousCategories, expandedNotebookIds: [...expandedNotebookIds], selectedMemoId, selectedNotebookId,
      }));
    } catch {
      // Match existing preference behavior. Restricted storage keeps changes in this session only.
    }
  }, [scope, layout, expandedNotebookIds, visits, categories, initial.previousCategories]);

  return { initial, visits, setVisits, removeVisits, categories, setCategories, layout, setLayout, treeLayout, expandedNotebookIds, setNotebookOpen, revealNotebook, drawerOpen, setDrawerOpen, save };
};

export function useWebNoteViews(workspace: ReturnType<typeof useWebWorkspaceLayout>, selection: ReturnType<typeof useWorkspaceSelection>,
  activePane: Pane, editor: boolean, memoView: MemoView, selectedTag: string | null, search: string, setSearch: (text: string) => void,
  memoFilterMode: MemoFilterMode, setMemoFilterMode: (mode: MemoFilterMode) => void) {
  const { treeLayout, categories, setCategories } = workspace;
  const { selectedMemoId, selectedNotebookId } = selection;
  const treeListVisible = treeLayout && editor && (activePane !== "editor" || !selectedMemoId);
  const webNotes = treeLayout && memoView === "notebook" && !selectedTag;
  const [categoryId, setCategoryId] = useState("all");
  const home = webNotes && !selectedNotebookId;
  const category = categories.find(item => item.id === categoryId)!;
  const webLists = useRef(new Map<string, { search: string; filter: MemoFilterMode }>());
  useEffect(() => {
    if (webNotes && treeListVisible) {
      webLists.current.set(selectedNotebookId ?? `category:${categoryId}`, { search, filter: memoFilterMode });
    }
  }, [webNotes, treeListVisible, selectedNotebookId, categoryId, search, memoFilterMode]);
  const updateCategories = (items: Category[]) => {
    for (const item of categories) {
      const next = items.find(entry => entry.id === item.id);
      if (!next || next.filter !== item.filter) webLists.current.delete(`category:${item.id}`);
    }
    setCategories(items);
  };
  const selectCategory = (item: Category) => {
    const saved = webLists.current.get(`category:${item.id}`);
    setSearch(saved?.search ?? "");
    setMemoFilterMode(saved?.filter ?? item.filter ?? "all");
    setCategoryId(item.id);
  };

  const openList = (notebookId: string | null) => {
    if (!treeLayout) return;
    workspace.setDrawerOpen(false);
    selection.setSelectedMemoId(null);
    if (notebookId) {
      const saved = webLists.current.get(notebookId);
      setSearch(saved?.search ?? "");
      setMemoFilterMode(saved?.filter ?? "all");
    } else selectCategory(category);
  };
  return { ...workspace, treeListVisible, webNotes, home, category, selectCategory, updateCategories, openList };
}

export type WebNoteViews = ReturnType<typeof useWebNoteViews>;

export function useWebNoteHistory(tree: WebNoteViews, selection: ReturnType<typeof useWorkspaceSelection>,
  queries: ReturnType<typeof useWorkspaceQueries>, activePane: Pane, rightView: string, memoView: MemoView,
  prefs: ReturnType<typeof import("./useWorkspacePreferences").useWorkspacePreferences>) {
  const { treeLayout, treeListVisible, setVisits, revealNotebook, save: saveWebWorkspace, setDrawerOpen } = tree;
  const { selectedMemo, notebooks } = queries;
  const { selectedMemoId, selectedNotebookId } = selection;
  const layoutChanged = useRef(false);
  // Track the displayed note only. Cache refreshes and preview fetches do not count as visits.
  const visitedId = treeLayout && rightView === "editor" && !treeListVisible && memoView === "notebook"
    && selectedMemo?.id === selectedMemoId && !selectedMemo?.isDeleted ? selectedMemoId : null;
  useEffect(() => {
    if (!visitedId) return;
    const at = Date.now();
    setVisits(current => recordWebVisit(current, visitedId, at));
  }, [visitedId, setVisits]);

  const revealedMemo = useRef<{ id: string; notebookId: string } | null>(null);
  useEffect(() => {
    if (!treeLayout || memoView !== "notebook" || treeListVisible || !selectedMemo) {
      revealedMemo.current = null;
      return;
    }
    // Refreshing counts should not reopen a branch the user just collapsed.
    const { id, notebookId } = selectedMemo;
    if (revealedMemo.current?.id === id && revealedMemo.current.notebookId === notebookId) return;
    if (!notebooks.some(notebook => notebook.id === notebookId)) return;
    revealedMemo.current = { id, notebookId };
    revealNotebook(notebooks, notebookId);
  }, [treeLayout, treeListVisible, memoView, selectedMemo, notebooks, revealNotebook]);

  useEffect(() => {
    if (!treeLayout && !layoutChanged.current) return;
    saveWebWorkspace(treeLayout && !treeListVisible && memoView === "notebook" ? selectedMemoId : null, selectedNotebookId);
  }, [saveWebWorkspace, treeLayout, treeListVisible, memoView, selectedMemoId, selectedNotebookId]);

  useEffect(() => {
    if (treeLayout && activePane === "editor") setDrawerOpen(false);
  }, [treeLayout, activePane, rightView, selectedMemoId, setDrawerOpen]);

  return isNativeDesktopRuntime() ? undefined : {
    value: tree.layout,
    onChange: (layout: WebWorkspaceLayout) => {
      layoutChanged.current = true;
      tree.setLayout(layout);
      prefs.setNotebookSidebarCollapsed(false);
      prefs.setDesktopFocusMode(false);
    },
  };
}
