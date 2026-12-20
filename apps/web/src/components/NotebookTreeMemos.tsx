import { useEffect, useRef } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Check, Component, FileText, GitFork, Image, MoreHorizontal, PenTool, PieChart, Pin, Table2, Video, Workflow } from "lucide-react";
import { getMemoDisplayTitle, type MemoSummary, type Notebook } from "@edgeever/shared";
import type { EdgeEverRepository } from "@/lib/repository";
import { focusNotebookTreeButton, MEMO_DRAG_MIME, setMemoDragPreview, type MemoSortMode } from "@/lib/app-helpers";
import { cn } from "@/lib/utils";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from "./ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "./ui/tooltip";

export const TreeMemoIcon = ({ memo }: { memo: MemoSummary }) => {
  const Icon = memo.structuredTable ? Table2 : memo.whiteboard ? PenTool : memo.poster ? Image
    : memo.infographic ? PieChart : memo.videoNote ? Video : memo.diagramKind === "mind-map" ? GitFork
    : memo.diagramKind === "architecture" ? Component : memo.diagramKind ? Workflow : FileText;
  return <Icon className="h-4 w-4 shrink-0 text-slate-500" />;
};

export const NotebookTreeMemos = ({ notebookId, depth, repository, notebooks, scope, sort, selectedMemo, selectedMemoId, onOpenMemo, onMoveMemo, onDeleteMemo, onTogglePin }: {
  notebookId: string;
  depth: number | "menu";
  repository: EdgeEverRepository;
  notebooks: Notebook[];
  scope: string;
  sort: MemoSortMode;
  selectedMemo: MemoSummary | null;
  selectedMemoId: string | null;
  onOpenMemo: (memo: MemoSummary) => void;
  onMoveMemo: (memoId: string, notebookId: string) => void;
  onDeleteMemo: (memoId: string) => void;
  onTogglePin: (memo: MemoSummary) => void;
}) => {
  const { t } = useTranslation();
  const selectedRef = useRef<HTMLButtonElement>(null);
  const query = useInfiniteQuery({
    // Preserve standard list-key positions so existing mutation updates and invalidations apply.
    queryKey: ["memos", "notebook", notebookId, "", "all", sort, [notebookId], null, "tree", scope],
    networkMode: "offlineFirst",
    queryFn: async ({ pageParam }) => {
      const page = await repository.listMemos({ notebookId, notebookIds: [notebookId], trash: false, filter: "all", sort,
        includeTotal: false, cursor: pageParam.cursor, treeOrder: pageParam.order, offset: Number(pageParam.cursor) });
      return { ...page, totalCount: notebooks.find(notebook => notebook.id === notebookId)?.memoCount ?? page.memos.length };
    },
    initialPageParam: { cursor: null as string | null, order: null as string[] | null },
    getNextPageParam: (page, pages) => page.nextCursor ? { cursor: page.nextCursor, order: pages[0].treeOrder ?? null } : undefined,
  });
  // A move can refresh the editor and the two branches in different orders.
  const rows = query.data?.pages.flatMap(page => page.memos) ?? [];
  const memos = [...new Map(rows.filter(memo => memo.id !== selectedMemo?.id || selectedMemo.notebookId === notebookId)
    .map(memo => [memo.id, memo])).values()];
  // Links and creation can reveal a note beyond the first loaded page without loading preceding pages.
  if (selectedMemo && selectedMemo.notebookId === notebookId && !selectedMemo.isDeleted && !memos.some(memo => memo.id === selectedMemo.id)) memos.unshift(selectedMemo);

  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest" });
  }, [selectedMemoId, query.isPending, selectedMemo?.id]);

  if (depth === "menu") {
    return (
      <>
        {memos.map(memo => {
          const name = getMemoDisplayTitle(memo.title, t("common.untitledMemo"));
          const selected = selectedMemoId === memo.id;
          return (
            <DropdownMenuItem key={memo.id} textValue={name} aria-current={selected ? "page" : undefined}
              className={cn("gap-2 rounded-md", selected && "edgeever-workspace-selection")}
              onSelect={() => { if (!selected) onOpenMemo(memo); }}>
              <TreeMemoIcon memo={memo} />
              <span className="min-w-0 flex-1 truncate">{name}</span>
              {selected && <Check className="h-4 w-4 shrink-0" />}
            </DropdownMenuItem>
          );
        })}
        {query.isPending && <DropdownMenuItem disabled>{t("webTree.loading")}</DropdownMenuItem>}
        {query.isSuccess && !memos.length && !notebooks.some(item => item.parentId === notebookId) &&
          <DropdownMenuItem disabled>{t("webTree.empty")}</DropdownMenuItem>}
        {(query.isError || query.hasNextPage) && (
          <DropdownMenuItem disabled={query.isFetching} onSelect={event => {
            event.preventDefault();
            if (query.isError && !query.isFetchNextPageError) void query.refetch();
            else void query.fetchNextPage();
          }}>
            {t(query.isFetching ? "webTree.loading" : query.isError ? "webTree.retry" : "webTree.loadMore")}
          </DropdownMenuItem>
        )}
      </>
    );
  }

  return (
    <div data-notebook-memos={notebookId} className="space-y-0.5">
      {query.isPending && <div role="status" className="px-3 py-2 text-xs text-slate-500">{t("webTree.loading")}</div>}
      {memos.map(memo => {
        const name = getMemoDisplayTitle(memo.title, t("common.untitledMemo"));
        const selected = selectedMemoId === memo.id;
        return (
          <div key={memo.id} data-tree-memo-id={memo.id} className={cn("group flex min-w-0 items-center gap-1 rounded-md pr-1 text-slate-700 hover:bg-slate-50", selected && "edgeever-workspace-selection text-slate-950")}
            style={{ paddingLeft: `${8 + depth * 14}px` }} draggable
            onDragStart={event => {
              event.stopPropagation();
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData(MEMO_DRAG_MIME, JSON.stringify([memo.id]));
              setMemoDragPreview(event.dataTransfer, name);
            }}>
            <Tooltip><TooltipTrigger asChild>
              <button ref={selected ? selectedRef : undefined} type="button" data-notebook-tree-button
                className="flex min-w-0 flex-1 items-center gap-2 rounded py-1.5 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                onKeyDown={event => {
                  const direction = { ArrowDown: "next", ArrowUp: "previous", Home: "first", End: "last" } as const;
                  const key = event.key as keyof typeof direction;
                  if (direction[key]) {
                    event.preventDefault();
                    focusNotebookTreeButton(event.currentTarget, direction[key]);
                  }
                }}
                aria-current={selected ? "page" : undefined} onClick={() => onOpenMemo(memo)}>
                <TreeMemoIcon memo={memo} />
                <span className="truncate">{name}</span>
                {memo.isPinned && <Pin className="h-3 w-3 shrink-0 text-slate-400" />}
              </button>
            </TooltipTrigger><TooltipContent side="right">{name}</TooltipContent></Tooltip>
            <DropdownMenu><Tooltip><TooltipTrigger asChild><DropdownMenuTrigger asChild>
              <button type="button" aria-label={t("webTree.noteActions", { name })}
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded opacity-0 hover:bg-slate-100 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100">
                <MoreHorizontal className="h-3.5 w-3.5" />
              </button>
            </DropdownMenuTrigger></TooltipTrigger><TooltipContent>{t("webTree.noteActions", { name })}</TooltipContent></Tooltip>
              <DropdownMenuContent align="start">
                <DropdownMenuItem onSelect={() => onOpenMemo(memo)}>{t("memoList.openMemo")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onTogglePin(memo)}>{t(memo.isPinned ? "memoList.unpin" : "memoList.pinMemo")}</DropdownMenuItem>
                <DropdownMenuSub><DropdownMenuSubTrigger>{t("webTree.move")}</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="max-h-[60dvh] overflow-y-auto">
                    {notebooks.filter(notebook => notebook.id !== notebookId).map(notebook => (
                      <DropdownMenuItem key={notebook.id} onSelect={() => onMoveMemo(memo.id, notebook.id)}>{notebook.name}</DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-rose-700" onSelect={() => onDeleteMemo(memo.id)}>{t("memoList.deleteMemo")}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        );
      })}
      {query.isError && <div role="alert" className="px-3 py-2 text-xs text-rose-700">
        {t("webTree.loadFailed")} <button className="underline" type="button" onClick={() => query.isFetchNextPageError ? void query.fetchNextPage() : void query.refetch()}>{t("webTree.retry")}</button>
      </div>}
      {query.isSuccess && !memos.length && <div className="px-3 py-2 text-xs text-slate-400">{t("webTree.empty")}</div>}
      {query.hasNextPage && <button type="button" className="px-3 py-2 text-xs text-slate-500 hover:text-slate-950" disabled={query.isFetching}
        onClick={() => void query.fetchNextPage()}>{t(query.isFetchingNextPage ? "webTree.loading" : "webTree.loadMore")}</button>}
    </div>
  );
};
