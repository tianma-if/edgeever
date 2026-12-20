import { Fragment, useLayoutEffect, useRef, type ComponentProps, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import type { MemoSummary, TableField } from "@edgeever/shared";
import type { Virtualizer } from "@tanstack/react-virtual";
import type { NotebookMoveOption } from "@/lib/app-helpers";
import type { MemoListPane } from "../MemoListPane";
import type { MemoListHeaderProps } from "./MemoListHeader";
import { Button } from "@/components/ui/button";
import { TableGrid, VirtualRowGap } from "../TableGrid";
import { CreateMemoTypeItems } from "../CreateMemoTypeItems";
import { IconTooltip } from "../editor/EditorPaneChrome";
import { WebCategories, type WebNotesOptions } from "../WebCategories";
import { cn } from "@/lib/utils";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu";
import { ArrowUpDown, ListFilter, CalendarDays, History, Type, FileType, AlignLeft, Plus, Folder, Tag, Star, ChevronDown, X, Search, MoreHorizontal } from "lucide-react";

export function useWebGridFields() {
  const { t } = useTranslation();
  const homeIcons = { title: Type, notebook: Folder, tags: Tag, updated: CalendarDays, created: CalendarDays,
    visited: History, kind: FileType, pinned: Star, excerpt: AlignLeft };
  const homeFields: (TableField & { id: keyof typeof homeIcons })[] = [
    { id: "title", type: "text", name: t("webTree.title") },
    { id: "notebook", type: "text", name: t("webTree.notebook") },
    { id: "tags", type: "text", name: t("memoList.tags") },
    { id: "updated", type: "datetime", name: t("webTree.updated") },
    { id: "created", type: "datetime", name: t("webTree.created") },
    { id: "visited", type: "datetime", name: t("webTree.visited") },
    { id: "kind", type: "text", name: t("webTree.kind") },
    { id: "pinned", type: "checkbox", name: t("webTree.pinned") },
    { id: "excerpt", type: "text", name: t("webTree.excerpt") },
  ];
  return { homeIcons, homeFields };
}

type ListProps = ComponentProps<typeof MemoListPane>;

export function useWebListScroll({ notebook, webNotes, search, filterMode, sortMode, isLoading }: ListProps,
  listScrollRef: RefObject<HTMLDivElement | null>) {
  const positions = useRef(new Map<string | null, { query: string; offset: number; left: number }>());
  const listKey = notebook?.id ?? (webNotes ? `category:${webNotes.category.id}` : null);
  const listQuery = JSON.stringify([search, filterMode, sortMode, notebook ? null : webNotes?.category.rules, !notebook && webNotes?.category.any, !notebook && webNotes?.sorts]);
  useLayoutEffect(() => {
    if (!webNotes?.visible || isLoading) return;
    const saved = positions.current.get(listKey);
    listScrollRef.current!.scrollTop = saved?.query === listQuery ? saved.offset : 0;
    listScrollRef.current!.scrollLeft = saved?.left ?? 0;
  }, [webNotes?.visible, isLoading, listKey, listQuery]);
  return webNotes?.visible ? (event: React.UIEvent<HTMLDivElement>) => {
    positions.current.set(listKey, { query: listQuery, offset: event.currentTarget.scrollTop, left: event.currentTarget.scrollLeft });
  } : undefined;
}

export function WebNotesHeader({ list, homeFields, moveNotebookOptions, selectionPinLabel, selectedPinTarget,
  listTitle, selectionCountLabel, searchInputRef, filterOptions, memoSortOptions, activeFilterLabel, activeSortLabel,
  visibleSelectionToggleLabel, canToggleVisibleMemoSelection, allVisibleMemosSelected,
  handleSearchChange, handleFilterModeChange, handleSelectAllVisibleMemos }: {
  list: ListProps;
  homeFields: TableField[];
  moveNotebookOptions: NotebookMoveOption[];
  selectionPinLabel: string;
  selectedPinTarget: boolean;
  handleSearchChange: (value: string) => void;
  handleFilterModeChange: MemoListHeaderProps["onFilterModeChange"];
  handleSelectAllVisibleMemos: () => void;
} & Pick<MemoListHeaderProps, "listTitle" | "selectionCountLabel" | "searchInputRef" | "filterOptions" | "memoSortOptions" |
  "activeFilterLabel" | "activeSortLabel" | "visibleSelectionToggleLabel" | "canToggleVisibleMemoSelection" | "allVisibleMemosSelected">) {
  const { t } = useTranslation();
  const { notebook, webNotes, isLoading, isError, totalMemoCount, canCreateMemo, isCreating, onCreateMemo,
    selectionMode, selectedMemoIds, isMoving, onMoveSelectedMemos, isPinning, onPinSelectedMemos, isMerging,
    onMerge, isExporting, onExportSelectedMemos, isDeleting, onDeleteSelectedMemos, onClearSelection,
    filterMode, search, onSortModeChange, sortMode } = list;
  if (!webNotes) return null;
  const homeGrid = !notebook;
  return (
    <header className="min-h-0 overflow-y-auto text-slate-600">
      {homeGrid && <h1 className="mb-2 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">{t("webTree.allNotes")}</h1>}
      {notebook && (
        <div className="mb-5 flex items-center gap-3 pt-2">
          <h1 className="flex min-w-0 flex-1 items-center gap-3 text-2xl font-semibold tracking-tight text-slate-950">
            <Folder className="h-6 w-6 shrink-0" />
            <span className="truncate">{listTitle}</span>
            {!isLoading && !isError && <span className="text-sm font-normal tabular-nums text-slate-500">{totalMemoCount}</span>}
          </h1>
          <div className="flex overflow-hidden rounded-lg border border-[var(--workspace-divider)] bg-card">
            <Button size="sm" variant="ghost" disabled={!canCreateMemo || isCreating} onClick={() => onCreateMemo()}>
              <Plus className="h-4 w-4" />{t("memoList.newMemo")}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon" variant="ghost" disabled={!canCreateMemo || isCreating} aria-label={t("diagram.createType")}>
                  <ChevronDown className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <CreateMemoTypeItems onCreateMemo={onCreateMemo} />
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      )}
      {selectionMode ? (
        <div data-memo-selection-action-bar="inline" className="flex h-20 flex-wrap items-center gap-1 border-b border-[var(--workspace-divider)] text-xs sm:h-10">
          <span className="w-full font-medium sm:mr-2 sm:w-auto">{selectionCountLabel}</span>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="ghost" disabled={!selectedMemoIds.size || isMoving || !moveNotebookOptions.length}>
                {t("memoList.move")}<ChevronDown className="h-3 w-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-auto">
              {moveNotebookOptions.map(book => <DropdownMenuItem key={book.id} onSelect={() => onMoveSelectedMemos(book.id)}>{book.selectLabel}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button size="sm" variant="ghost" disabled={!selectedMemoIds.size || isPinning} onClick={() => onPinSelectedMemos(selectedPinTarget)}>{selectionPinLabel}</Button>
          <Button size="sm" variant="ghost" className="hidden lg:inline-flex" disabled={selectedMemoIds.size < 2 || isMerging} onClick={onMerge}>{t("memoList.mergeMemos")}</Button>
          <Button size="sm" variant="ghost" className="hidden lg:inline-flex" disabled={!selectedMemoIds.size || isExporting} onClick={onExportSelectedMemos}>{t("workspace.selection.export")}</Button>
          <Button size="sm" variant="ghost" className="hidden text-rose-600 lg:inline-flex" disabled={!selectedMemoIds.size || isDeleting} onClick={onDeleteSelectedMemos}>{t("common.delete")}</Button>
          <DropdownMenu>
            <IconTooltip label={t("memoList.bulkActions")}><DropdownMenuTrigger className="p-1 lg:hidden" aria-label={t("memoList.bulkActions")}><MoreHorizontal className="h-4 w-4" /></DropdownMenuTrigger></IconTooltip>
            <DropdownMenuContent>
              <DropdownMenuItem disabled={selectedMemoIds.size < 2 || isMerging} onSelect={onMerge}>{t("memoList.mergeMemos")}</DropdownMenuItem>
              <DropdownMenuItem disabled={!selectedMemoIds.size || isExporting} onSelect={onExportSelectedMemos}>{t("workspace.selection.export")}</DropdownMenuItem>
              <DropdownMenuItem className="text-rose-600" disabled={!selectedMemoIds.size || isDeleting} onSelect={onDeleteSelectedMemos}>{t("common.delete")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <IconTooltip label={t("memoList.clearSelection")}><Button size="icon" variant="ghost" className="ml-auto" aria-label={t("memoList.clearSelection")} onClick={onClearSelection}><X className="h-4 w-4" /></Button></IconTooltip>
        </div>
      ) : (
      <div className={cn("flex h-20 flex-col justify-between gap-x-3 border-b border-border text-xs sm:h-10 sm:flex-row sm:items-center", homeGrid && "bg-card")}>
        <div className={cn("flex min-w-0 items-center gap-2", homeGrid && "flex-1")}>
          {notebook ? (["all", "pinned"] as const).map(tab => (
            <button key={tab} type="button" aria-pressed={filterMode === tab} className={cn("h-10 shrink-0 border-b-2", filterMode === tab ? "border-slate-900 font-medium text-slate-950" : "border-transparent")}
              onClick={() => handleFilterModeChange(tab)}>{t(tab === "all" ? "options.memoFilter.all" : "webTree.pinned")}</button>
          )) : <WebCategories fields={homeFields} options={webNotes} notebooks={moveNotebookOptions} filter={filterMode} onFilter={handleFilterModeChange} />}
        </div>
        <div className="flex min-w-0 items-center gap-1 py-1 sm:shrink-0">
          {homeGrid && !isLoading && !isError && (
            <span className="mr-2 shrink-0 tabular-nums text-slate-500">{t("webTree.noteCount", { count: totalMemoCount })}</span>
          )}
          <label className="flex min-w-0 items-center gap-2 rounded-md bg-workspace-hover px-2">
            <Search className="h-3.5 w-3.5 shrink-0" />
            <input type="search" ref={searchInputRef} className="h-8 w-40 min-w-0 bg-transparent sm:w-20 xl:w-40 outline-none" aria-label={t("memoList.searchPlaceholder")}
              placeholder={t("memoList.searchPlaceholder")} value={search} onChange={event => handleSearchChange(event.target.value)} />
          </label>
          {!homeGrid && <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost" aria-label={t("webTree.filter")}>
                  <ListFilter className="h-4 w-4" />{filterMode === "all" ? t("webTree.filter") : activeFilterLabel}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {filterOptions.map(option => (
                  <DropdownMenuCheckboxItem key={option.value} checked={filterMode === option.value} onSelect={() => handleFilterModeChange(option.value)}>
                    {option.label}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="ghost" aria-label={t("webTree.sort")}>
                  <ArrowUpDown className="h-4 w-4" /><span className="hidden sm:inline">{activeSortLabel}</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {memoSortOptions.map(option => (
                  <DropdownMenuCheckboxItem key={option.value} checked={sortMode === option.value} onSelect={() => onSortModeChange(option.value)}>
                    {option.label}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </>}
        </div>
      </div>
      )}
      {!homeGrid && <div className="flex items-center gap-2 border-b border-[var(--workspace-divider)] text-xs text-slate-500">
        <input type="checkbox" className="ml-1 h-4 w-4" aria-label={visibleSelectionToggleLabel} disabled={!canToggleVisibleMemoSelection}
          checked={allVisibleMemosSelected} onChange={allVisibleMemosSelected ? onClearSelection : handleSelectAllVisibleMemos} />
        <div className="web-notes-columns mr-9 min-h-9 flex-1">
          <span>{t("webTree.name")}</span><span className="hidden sm:block">{t("webTree.notebook")}</span>
          <span className="hidden lg:block">{t("memoList.tags")}</span>
          <span>{t(webNotes.visited ? "webTree.visited" : sortMode.startsWith("created") ? "webTree.created" : "webTree.updated")}</span>
        </div>
      </div>}
    </header>
  );
}

export function WebNotesTable({ homeGrid, homeIcons, homeFields, totalMemoCount, selection, memos, hasListConstraint, memoListVirtualizer, renderMemo }:
  ReturnType<typeof useWebGridFields> & {
    homeGrid: WebNotesOptions;
    totalMemoCount: number;
    selection: ReactNode;
    memos: MemoSummary[];
    hasListConstraint: boolean;
    memoListVirtualizer: Virtualizer<HTMLDivElement, Element>;
    renderMemo: (memo: MemoSummary, index: number, fields: TableField[]) => ReactNode;
  }) {
  const { t } = useTranslation();
  const virtualItems = memoListVirtualizer.getVirtualItems();
  return (
    <TableGrid key={homeGrid.category.id} storageKey={`edgeever.table-columns:${homeGrid.scope}:home:${homeGrid.category.id}`}
      renderField={field => {
        const Icon = homeIcons[field.id];
        return <span className="flex size-7 shrink-0 items-center justify-center">
          <Icon aria-hidden="true" className="size-3.5 text-muted-foreground" />
        </span>;
      }}
      fields={homeFields} rowCount={totalMemoCount} sorts={homeGrid.sorts} onSort={homeGrid.setSorts}
      defaultHidden={["created", "kind", "pinned", "excerpt", homeGrid.visited ? "updated" : "visited"]}
      selection={selection}>
      {fields => <tbody>
        {!memos.length && <tr><td colSpan={fields.length + 2} className="px-4 py-8 text-sm text-slate-500">
          {t(hasListConstraint || homeGrid.category.id !== "all" ? "structuredTable.noMatches" : "structuredTable.empty")}
        </td></tr>}
        {virtualItems.map((item, i) => (
          <Fragment key={item.key}>
            <VirtualRowGap height={item.start - (virtualItems[i - 1]?.end ?? 0)} columns={fields.length + 2} />
            {renderMemo(memos[item.index], item.index, fields)}
          </Fragment>
        ))}
        <VirtualRowGap height={memoListVirtualizer.getTotalSize() - (virtualItems.at(-1)?.end ?? 0)} columns={fields.length + 2} />
      </tbody>}
    </TableGrid>
  );
}
