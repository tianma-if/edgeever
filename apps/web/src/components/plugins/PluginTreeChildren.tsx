import { createContext, useCallback, useRef, useContext, useEffect, useMemo, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { FileText, Image, Network, PenTool, PieChart, Star, Table2, Video, MoreHorizontal } from "lucide-react";
import type { PluginTreeOptions, PluginNotebookTree, PluginTreeNode } from "@edgeever/plugin-api";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { renderPluginSidebarIcon } from "@/components/notebook-pane/SidebarPrimitives";
import { focusNotebookTreeButton, getMemoDragIds, hasMemoDragData, MEMO_DRAG_MIME, setMemoDragPreview,
  type MemoFilterMode, type MemoSortMode, type NotebookNode } from "@/lib/app-helpers";
import { memoListQueryKey } from "@/lib/memo-list-cache";
import { toPluginNoteSummary } from "@/lib/plugins/plugin-host-helpers";
import type { EdgeEverRepository } from "@/lib/repository";
import { cn } from "@/lib/utils";

export function useTreeExpansion(key: string, options: PluginTreeOptions | undefined, notebook: string | null) {
  const remember = options?.initialExpansion === "remember";
  const multiple = options?.multiExpand !== false;
  const auto = options?.expandOnSelect !== false;
  const [state, setState] = useState<{ key: string; ids: string[] }>({ key: "", ids: [] });
  const scope = key + "." + (options?.initialExpansion ?? "selected");
  useEffect(() => {
    let ids: string[] = [];
    if (remember) {
      try {
        const stored = JSON.parse(localStorage.getItem(scope) ?? "[]");
        if (Array.isArray(stored)) ids = stored.filter(id => typeof id === "string").slice(0, 500);
      } catch { /* Use a fresh tree if storage is unavailable. */ }
    }
    setState({ key: scope, ids });
  }, [scope, remember]);
  const toggle = useCallback((id: string, open: boolean) => setState(previous => {
    const ids = previous.key === scope ? previous.ids : [];
    if (!open) return { key: scope, ids: ids.filter(item => item !== id) };
    if (multiple && ids.includes(id)) return previous;
    return { key: scope, ids: multiple ? [...ids, id] : [id] };
  }), [scope, multiple]);
  useEffect(() => {
    if (notebook && auto && options?.initialExpansion !== "collapsed") toggle(notebook, true);
  }, [notebook, auto, toggle, options?.initialExpansion]);
  useEffect(() => {
    if (!remember || state.key !== scope) return;
    try { localStorage.setItem(scope, JSON.stringify(state.ids.slice(-500))); } catch { /* Keep in memory. */ }
  }, [scope, remember, state]);
  return { expanded: new Set(state.key === scope ? (multiple ? state.ids : state.ids.slice(-1)) : []), toggle };
}

export interface TreeState {
  expansion: ReturnType<typeof useTreeExpansion>;
  options?: PluginTreeOptions;
  providers: { key: string; tree: PluginNotebookTree }[];
  repository: EdgeEverRepository;
  selectedNote: string | null;
  search: string;
  filter: MemoFilterMode;
  sort: MemoSortMode;
  hideRowPages: boolean;
}
export const PluginTreeContext = createContext<TreeState | null>(null);

function icon(name: PluginTreeNode["icon"]) {
  switch (name) {
    case "star": return <Star className="fill-amber-400 text-amber-500" />;
    case "table": return <Table2 />;
    case "mind-map": case "architecture": case "flowchart": return <Network />;
    case "poster": return <Image />;
    case "infographic": return <PieChart />;
    case "video": return <Video />;
    case "whiteboard": return <PenTool />;
    case "text": case undefined: return <FileText />;
    default: return renderPluginSidebarIcon(name);
  }
}

function TreeRow({ node, depth, selected }: { node: PluginTreeNode; depth: number; selected: boolean }) {
  const { t } = useTranslation();
  const options = useContext(PluginTreeContext)?.options;
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected && options?.autoReveal !== false) row.current?.scrollIntoView({ block: "nearest" });
  }, [selected, options?.autoReveal]);
  const [failed, setFailed] = useState(false);
  const run = async (action: () => void | Promise<void>) => {
    try { setFailed(false); await action(); }
    catch (error) { setFailed(true); console.error("Plugin tree action failed", error); }
  };
  const actions = node.actions ?? [];
  return (
    <div className={cn("group/tree flex h-8 items-center rounded-md text-xs hover:bg-workspace-hover",
      selected && "edgeever-workspace-selection font-medium")} ref={row} style={{
        paddingLeft: 32 + depth * Math.min(28, Math.max(8, options?.indent ?? 14)),
        height: Math.min(56, Math.max(24, options?.rowHeight ?? 32)),
        fontSize: Math.min(20, Math.max(10, options?.fontSize ?? 12)),
      }}
      data-plugin-tree-node={node.id} data-memo-id={node.noteId}
      draggable={Boolean(node.draggable && node.noteId)}
      onDragStart={event => {
        if (!node.noteId || !node.draggable) return;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData(MEMO_DRAG_MIME, JSON.stringify([node.noteId]));
        event.dataTransfer.setData("text/plain", node.label);
        setMemoDragPreview(event.dataTransfer, node.label);
      }}
      onDragOver={event => {
        if (node.onDropNotes && hasMemoDragData(event.dataTransfer)) event.preventDefault();
      }}
      onDrop={event => {
        const ids = getMemoDragIds(event.dataTransfer);
        if (!node.onDropNotes || !ids.length) return;
        event.preventDefault();
        event.stopPropagation();
        void run(() => node.onDropNotes?.(ids));
      }}>
      <ContextMenu>
        <ContextMenuTrigger asChild disabled={!actions.length}>
          <button type="button" data-notebook-tree-button aria-current={selected ? "page" : undefined}
            className="flex h-full min-w-0 flex-1 items-center gap-2 rounded text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400" title={node.label}
            onKeyDown={event => {
              const direction = event.key === "ArrowDown" ? "next" : event.key === "ArrowUp" ? "previous"
                : event.key === "Home" ? "first" : event.key === "End" ? "last" : null;
              if (!direction) return;
              event.preventDefault();
              event.stopPropagation();
              focusNotebookTreeButton(event.currentTarget, direction);
            }}
            onClick={() => void run(node.onClick)}>
            {options?.showIcons !== false && <span className="shrink-0 text-slate-500 [&>svg]:size-4">{icon(node.icon)}</span>}
            <span className="truncate">{node.label}</span>
            {node.detail && <span className="ml-auto shrink-0 pr-1 text-[10px] text-slate-500">{node.detail}</span>}
          </button>
        </ContextMenuTrigger>
        <ContextMenuContent>{actions.map((action, i) =>
          <ContextMenuItem key={i} onSelect={() => void run(action.run)}>{action.label}</ContextMenuItem>)}</ContextMenuContent>
      </ContextMenu>
      {failed && <span role="alert" className="text-red-600">{t("memoList.retry")}</span>}
      {actions.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger className="hidden rounded p-1 hover:bg-workspace-selection group-hover/tree:block group-focus-within/tree:block data-[state=open]:block"
            aria-label={t("memoList.moreActions")}><MoreHorizontal className="size-4" /></DropdownMenuTrigger>
          <DropdownMenuContent>{actions.map((action, i) =>
            <DropdownMenuItem key={i} onSelect={() => void run(action.run)}>{action.label}</DropdownMenuItem>)}</DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

function validate(nodes: PluginTreeNode[]) {
  if (!Array.isArray(nodes)) throw new Error("Expected an array of tree nodes");
  const ids = new Set<string>();
  for (const node of nodes) {
    if (!node || typeof node.id !== "string" || !node.id || ids.has(node.id)
      || typeof node.label !== "string" || !node.label.trim() || typeof node.onClick !== "function"
      || (node.detail !== undefined && typeof node.detail !== "string")
      || (node.noteId !== undefined && typeof node.noteId !== "string")
      || (node.onDropNotes !== undefined && typeof node.onDropNotes !== "function")
      || (node.actions !== undefined && (!Array.isArray(node.actions)
        || node.actions.some(action => typeof action?.label !== "string" || typeof action.run !== "function")))) {
      throw new Error("Invalid plugin tree node");
    }
    ids.add(node.id);
  }
  return nodes;
}

function ExtraChildren({ tree, notebook, depth }: { tree: PluginNotebookTree; notebook: NotebookNode; depth: number }) {
  const state = useContext(PluginTreeContext)!;
  const { t } = useTranslation();
  const [nodes, setNodes] = useState<PluginTreeNode[] | null>([]);
  const [attempt, retry] = useState(0);
  const { id, name, slug, directMemoCount, parentId } = notebook;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setNodes([]);
    void (async () => {
      try {
        const children = await tree.getChildren!({ id, name, slug, parentId, memoCount: directMemoCount }, signal);
        if (!signal.aborted) setNodes(validate(children));
      } catch (error) {
        if (signal.aborted) return;
        console.error("Plugin children failed", error);
        setNodes(null);
      }
    })();
    return () => controller.abort();
  }, [tree, id, name, slug, parentId, directMemoCount, attempt]);
  if (!nodes) return <button onClick={() => retry(attempt + 1)}>{t("memoList.retry")}</button>;
  return nodes.filter(n => n.label.toLocaleLowerCase().includes(state.search.trim().toLocaleLowerCase()))
    .map(n => <TreeRow key={n.id} node={n} depth={depth} selected={state.selectedNote === n.noteId} />);
}

function NoteChildren({ notebookId, depth }: { notebookId: string; depth: number }) {
  const { repository, providers, search, filter, sort, hideRowPages, selectedNote } = useContext(PluginTreeContext)!;
  const { t } = useTranslation();
  // Use the same cache and mutation updates as the native list for a direct notebook query.
  const query = useInfiniteQuery({
    queryKey: memoListQueryKey({
      view: "notebook", notebookId, search, filter, sort, notebookIds: [notebookId], tag: null, hideRowPages,
    }),
    networkMode: "offlineFirst",
    staleTime: 30_000,
    refetchOnMount: true,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => repository.listMemos({
      notebookId, notebookIds: [notebookId], q: search, filter, sort, hideRowPages,
      cursor: pageParam, offset: Number(pageParam) || 0, includeTotal: !pageParam,
    }),
    getNextPageParam: page => page.nextCursor ?? undefined,
  });
  const notes = useMemo(() => Array.from(new Map(query.data?.pages.flatMap(page =>
    page.memos.map(note => [note.id, note] as const))).values()), [query.data]);
  return (
    <>
      {providers.map(({ key, tree }) => {
        const map = tree.mapNote;
        if (!map) return null;
        try {
          return validate(notes.map(note => map(toPluginNoteSummary(note))))
            .map(node => <TreeRow key={JSON.stringify([key, node.id])} node={node} depth={depth} selected={selectedNote === node.noteId} />);
        } catch (error) {
          console.error("Plugin note mapping failed", error);
          return <div role="alert" key={key}>{tree.label} · {t("memoList.fetchEmptyTitle")}</div>;
        }
      })}
      {query.isSuccess && !notes.length && search.trim() && <div className="p-2 text-xs">{t("memoList.noFilteredTitle")}</div>}
      {query.isPending && <div className="p-2 text-xs">{t("memoList.fetchingLatest")}</div>}
      {query.isError || query.hasNextPage ? (
        <button type="button" className="w-full py-1 text-xs" disabled={query.isFetching}
          onClick={() => query.isError && !query.isFetchNextPageError ? void query.refetch() : void query.fetchNextPage()}>
          {t(query.isError ? "memoList.retry" : query.isFetching ? "memoList.loadingMore" : "memoList.more")}
        </button>
      ) : null}
    </>
  );
}

export function PluginTreeChildren({ notebook, depth }: { notebook: NotebookNode; depth: number }) {
  const state = useContext(PluginTreeContext);
  if (!state) return null;
  return (
    <div data-notebook-memos={notebook.id}>
      {state.providers.map(({ key, tree }) => tree.getChildren &&
        <ExtraChildren key={key} tree={tree} notebook={notebook} depth={depth} />)}
      {notebook.directMemoCount > 0 && state.providers.some(p => p.tree.mapNote) && <NoteChildren notebookId={notebook.id} depth={depth} />}
    </div>
  );
}
