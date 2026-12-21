import { useLayoutEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useInfiniteQuery } from "@tanstack/react-query";
import { getMemoDisplayTitle, type MemoSummary, type TableField } from "@edgeever/shared";
import type { useSmartNotes } from "@/hooks/useSmartNotes";
import type { useWorkspaceQueries } from "@/hooks/useWorkspaceQueries";
import { filterMemos, getNotebookMoveOptions } from "@/lib/app-helpers";
import { isLocalMirrorInitialized, listLocalMemos, type LocalMemoOrder } from "@/lib/local-mirror";
import { categorySorts, matchesCategory, noteKind, sortCategory, type CategoryQuery } from "@/lib/web-categories";
import { WebCategories } from "./WebCategories";
import { TableGrid, gridCell } from "./TableGrid";
import { Button } from "./ui/button";

type Props = {
  state: ReturnType<typeof useSmartNotes>;
  scope: string;
  queries: ReturnType<typeof useWorkspaceQueries>;
  onOpen: (memo: MemoSummary) => void;
};

export default function SmartNotesWorkspace({ state, scope, queries, onOpen }: Props) {
  const { t, i18n } = useTranslation();
  const { category, categories, setCategories, positions } = state;
  const { notebooks, defaultMemoNotebookId, hideRowPages } = queries;
  const viewport = useRef<HTMLDivElement>(null);
  const order = useRef<LocalMemoOrder>({ key: "", ids: [] });
  const fields: TableField[] = ["title", "notebook", "tags", "kind", "updated", "created", "visited", "pinned", "excerpt"]
    .map(id => ({ id, name: t(id === "tags" ? "memoList.tags" : "smartNotes." + id), type: "text" }));
  const options = useMemo(() => getNotebookMoveOptions(notebooks), [notebooks]);
  const paths = useMemo(() => Object.fromEntries(options.map(item => [item.id, item.selectLabel.trim()])), [options]);
  const visited = useMemo(() => Object.fromEntries(state.visits.map(item => [item.id, item.at])), [state.visits]);
  const sorts = categorySorts(category);
  const filter = category.filter ?? "all";
  const params: CategoryQuery = {
    rules: category.rules, any: category.any, inboxId: defaultMemoNotebookId, sorts,
    paths: sorts.some(sort => sort.fieldId === "notebook") ? paths : undefined,
    visited: category.id === "recent" ? visited : undefined,
    visitTimes: sorts.some(sort => sort.fieldId === "visited") ? visited : undefined,
  };
  const local = useInfiniteQuery({
    queryKey: ["smart-notes", scope, params, filter, hideRowPages, queries.memosQuery.dataUpdatedAt],
    initialPageParam: 0,
    networkMode: "always",
    queryFn: async ({ pageParam }) => {
      if (!await isLocalMirrorInitialized(scope)) return null;
      return listLocalMemos(scope, { scope: "all-notes", filter, hideRowPages, category: params, offset: pageParam, limit: 100 }, order.current);
    },
    getNextPageParam: page => page?.nextCursor ? Number(page.nextCursor) : undefined,
  });
  // During bootstrap, reuse the already loaded pages. Never walk remote cursors to fill a category.
  const fallback = local.data?.pages[0] === null;
  const rows = fallback
    ? sortCategory(filterMemos(queries.memos, filter).filter(memo => matchesCategory(memo, params)), params)
    : local.data?.pages.flatMap(page => page?.memos ?? []) ?? [];
  const source = fallback ? queries.memosQuery : local;
  const positionKey = JSON.stringify([category.id, category.rules, category.any, filter, sorts]);
  const waiting = source.isPending;
  useLayoutEffect(() => {
    if (waiting) return;
    const saved = positions.current.get(positionKey);
    viewport.current?.scrollTo(saved?.left ?? 0, saved?.top ?? 0);
  }, [positions, positionKey, waiting]);

  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" });
  const render = (memo: MemoSummary, id: string) => {
    switch (id) {
      case "title": return <button type="button" className="block w-full truncate text-left font-medium hover:underline"
        onClick={() => onOpen(memo)}>{getMemoDisplayTitle(memo.title, t("common.untitledMemo"))}</button>;
      case "notebook": return paths[memo.notebookId];
      case "tags": return memo.tags.join(", ");
      case "kind": return t("smartNotes." + noteKind(memo));
      case "updated": return date.format(new Date(memo.updatedAt));
      case "created": return date.format(new Date(memo.createdAt));
      case "visited": return visited[memo.id] ? date.format(visited[memo.id]) : "";
      case "pinned": return memo.isPinned ? t("smartNotes.pinned") : "";
      case "excerpt": return memo.excerpt;
    }
  };

  return (
    <section data-smart-notes="" className="flex min-h-0 min-w-0 flex-col gap-3 bg-card px-5 py-6 text-foreground xl:px-10">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">{t("notebookPane.allMemos")}</h1>
        <Button variant="outline" size="sm" onClick={state.close}>{t("memoList.compactList")}</Button>
      </header>
      <div className="flex items-center gap-2">
        <WebCategories fields={fields} options={state} notebooks={options} filter={filter}
          onFilter={next => setCategories(categories.map(item => item.id === category.id ? { ...item, filter: next } : item))} />
      </div>
      {fallback && source.hasNextPage && <p role="status" className="text-sm text-muted-foreground">{t("smartNotes.partial")}</p>}
      <div ref={viewport} className="min-h-0 flex-1 overflow-auto"
        onScroll={event => positions.current.set(positionKey, { top: event.currentTarget.scrollTop, left: event.currentTarget.scrollLeft })}>
        <TableGrid key={category.id} storageKey={state.key + ":columns:" + category.id} fields={fields}
          defaultHidden={["excerpt", "created", "visited", "pinned"]} sorts={sorts} rowCount={rows.length}
          onSort={next => setCategories(categories.map(item => item.id === category.id ? { ...item, sorts: next } : item))}>
          {columns => <tbody>{rows.map(memo => (
            <tr key={memo.id} data-smart-note-id={memo.id} className="hover:bg-muted/60">
              {columns.map(field => <td key={field.id} className={gridCell + " h-10 truncate"}>{render(memo, field.id)}</td>)}
              <td className={gridCell} />
            </tr>
          ))}</tbody>}
        </TableGrid>
        {source.isError ? <Button variant="ghost" onClick={() => void source.refetch()}>{t("smartNotes.retry")}</Button>
          : waiting || !rows.length ? <p role="status" className="p-4 text-sm text-muted-foreground">{t(waiting ? "smartNotes.loading" : "smartNotes.empty")}</p> : null}
        {source.hasNextPage && <Button className="mt-2" variant="ghost" disabled={source.isFetching}
          onClick={() => { if (fallback) queries.handleLoadMoreMemos(); else void local.fetchNextPage(); }}>{t("smartNotes.loadMore")}</Button>}
      </div>
    </section>
  );
}
