import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import * as m from "motion/react-m";
import {
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  LayoutList,
  List,
  MoreHorizontal,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type { SharedWithMeNotebook } from "@edgeever/shared";
import { toggleMobileMemoFilterMode } from "@edgeever/shared/mobile-ui";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { MemoFilterMode, MemoListDensity, MemoSortMode } from "@/lib/app-helpers";
import { contentEnterMotion } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { WORKSPACE_PAGE_TITLE_CLASSNAME } from "@/lib/workspace-ui";
import { getMobileFilterIcon } from "./MemoSelectionActionBar";

type OptionItem<T extends string> = { value: T; label: string };

export type MemoListHeaderProps = {
  view: string;
  selectedTag: string | null;
  listTitle: string;
  listContextLabel: string;
  listCountLabel: string;
  totalMemoCount: number;
  selectionMode: boolean;
  selectionCountLabel: string;
  canEnterSelectionMode: boolean;
  canToggleVisibleMemoSelection: boolean;
  allVisibleMemosSelected: boolean;
  visibleSelectionToggleLabel: string;
  search: string;
  searchActive: boolean;
  searchFocused: boolean;
  mobileSearchActive: boolean;
  searchInputRef: RefObject<HTMLInputElement | null>;
  mobileSearchInputRef: RefObject<HTMLInputElement | null>;
  filterMode: MemoFilterMode;
  sortMode: MemoSortMode;
  listDensity: MemoListDensity;
  showCompactDescription: boolean;
  hideRowPages?: boolean;
  filterOptions: OptionItem<MemoFilterMode>[];
  mobileFilterOptions: OptionItem<Exclude<MemoFilterMode, "all">>[];
  memoSortOptions: OptionItem<MemoSortMode>[];
  activeFilterLabel: string;
  activeSortLabel: string;
  activeListDensityLabel: string;
  hasListConstraint: boolean;
  canSyncMemos: boolean;
  isSyncingMemos: boolean;
  syncMemosTitle: string;
  mobileListActionsOpen: boolean;
  mobileMoreOpen: boolean;
  sharedNotebooks: SharedWithMeNotebook[];
  selectedSharedNotebookId: string | null;
  onSelectSharedNotebook?: (notebookId: string | null) => void;
  onSetSearchFocused: (focused: boolean) => void;
  onSearchChange: (value: string) => void;
  onSearchCompositionStart?: () => void;
  onSearchCompositionEnd?: (value: string) => void;
  onClearSearch: () => void;
  onCancelMobileSearch: () => void;
  onResetListConstraints: () => void;
  onOpenNotebookPicker: () => void;
  onBackFromTrash: () => void;
  onClearTag: () => void;
  onEnterSelectionMode: () => void;
  onClearSelection: () => void;
  onSelectAllVisibleMemos: () => void;
  onClearVisibleMemos: () => void;
  onFilterModeChange: (value: MemoFilterMode) => void;
  pinnedFirst?: boolean;
  onPinnedFirstChange?: (enabled: boolean) => void;
  onSortModeChange: (value: MemoSortMode) => void;
  onListDensityChange: (value: MemoListDensity) => void;
  onCompactDescriptionChange: (show: boolean) => void;
  onHideRowPagesChange?: (hidden: boolean) => void;
  onSyncMemos: () => void;
  onEmptyTrash: () => void;
  onOpenMobileMore: () => void;
  onOpenMobileListActions: () => void;
};

export function MemoListHeader({
  view,
  selectedTag,
  listTitle,
  listContextLabel,
  listCountLabel,
  totalMemoCount,
  selectionMode,
  selectionCountLabel,
  canEnterSelectionMode,
  canToggleVisibleMemoSelection,
  allVisibleMemosSelected,
  visibleSelectionToggleLabel,
  search,
  searchActive,
  searchFocused,
  mobileSearchActive,
  searchInputRef,
  mobileSearchInputRef,
  filterMode,
  sortMode,
  listDensity,
  showCompactDescription,
  hideRowPages,
  filterOptions,
  mobileFilterOptions,
  memoSortOptions,
  activeFilterLabel,
  activeSortLabel,
  activeListDensityLabel,
  hasListConstraint,
  canSyncMemos,
  isSyncingMemos,
  syncMemosTitle,
  mobileListActionsOpen,
  mobileMoreOpen,
  sharedNotebooks,
  selectedSharedNotebookId,
  onSelectSharedNotebook,
  onSetSearchFocused,
  onSearchChange,
  onSearchCompositionStart,
  onSearchCompositionEnd,
  onClearSearch,
  onCancelMobileSearch,
  onResetListConstraints,
  onOpenNotebookPicker,
  onBackFromTrash,
  onClearTag,
  onEnterSelectionMode,
  onClearSelection,
  onSelectAllVisibleMemos,
  onClearVisibleMemos,
  onFilterModeChange,
  pinnedFirst,
  onPinnedFirstChange,
  onSortModeChange,
  onListDensityChange,
  onCompactDescriptionChange,
  onHideRowPagesChange,
  onSyncMemos,
  onEmptyTrash,
  onOpenMobileMore,
  onOpenMobileListActions,
}: MemoListHeaderProps) {
  const { t } = useTranslation();

  return (
    <header data-mac-window-header="memo-list" className="border-b border-slate-200 bg-slate-50 px-4 pb-2 pt-[max(0.375rem,env(safe-area-inset-bottom))] lg:bg-transparent lg:py-3 lg:pt-3">
      {selectionMode ? (
        <div className="mb-3 flex h-10 min-w-0 items-center gap-3 lg:hidden">
          <button
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
            type="button"
            title={t("memoList.clearSelection")}
            aria-label={t("memoList.clearSelection")}
            onClick={onClearSelection}
          >
            <X className="h-5 w-5" />
          </button>
          <div className="min-w-0 truncate text-lg font-semibold text-slate-900">
            {selectionCountLabel}
          </div>
        </div>
      ) : mobileSearchActive ? (
        <div className="mb-3 flex h-10 min-w-0 items-center gap-2 lg:hidden">
          <button
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
            type="button"
            title={t("memoList.cancelSearch")}
            aria-label={t("memoList.cancelSearch")}
            onClick={onCancelMobileSearch}
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <div
            className={cn(
              "flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full border px-3 text-sm text-slate-500 transition-colors",
              searchActive
                ? "bg-[color-mix(in_srgb,var(--workspace-sidebar)_78%,var(--workspace-memo-list))] text-slate-700"
                : "bg-[color-mix(in_srgb,var(--workspace-sidebar)_62%,var(--workspace-memo-list))]",
              searchFocused || searchActive
                ? "border-[var(--workspace-divider)]"
                : "border-transparent",
            )}
          >
            <Search className="h-4 w-4 shrink-0" />
            <input
              ref={mobileSearchInputRef}
              type="text"
              role="searchbox"
              value={search}
              autoCapitalize="none"
              autoComplete="off"
              autoCorrect="off"
              enterKeyHint="search"
              spellCheck={false}
              onChange={(event) => onSearchChange(event.target.value)}
              onCompositionStart={onSearchCompositionStart}
              onCompositionEnd={(event) => onSearchCompositionEnd?.(event.currentTarget.value)}
              onFocus={() => onSetSearchFocused(true)}
              onBlur={() => onSetSearchFocused(false)}
              onKeyDown={(event) => {
                if (event.key !== "Escape") {
                  return;
                }

                event.preventDefault();
                if (search) {
                  onClearSearch();
                  return;
                }
                onCancelMobileSearch();
              }}
              className="min-w-0 flex-1 bg-transparent text-slate-900 outline-none placeholder:text-slate-400"
              placeholder={t("memoList.searchPlaceholder")}
            />
            {search && (
              <button
                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                type="button"
                title={t("memoList.clearSearch")}
                aria-label={t("memoList.clearSearch")}
                onMouseDown={(event) => event.preventDefault()}
                onClick={onClearSearch}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <button
            className="h-9 shrink-0 rounded-md px-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
            type="button"
            onClick={onCancelMobileSearch}
          >
            {t("memoList.cancel")}
          </button>
        </div>
      ) : null}

      {!mobileSearchActive && (
        <div className="mb-3 flex items-center justify-between gap-3 lg:hidden">
          <div className="flex min-w-0 items-center gap-2">
            {(view === "trash" || view === "shared" || selectedTag) && (
              <button
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
                type="button"
                title={t("notebookPane.backToList")}
                aria-label={t("notebookPane.backToList")}
                onClick={
                  view === "trash" || view === "shared"
                    ? onBackFromTrash
                    : onClearTag
                }
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
            )}
            <button
              className="flex min-w-0 items-center gap-1 rounded-md px-1 py-1 text-left transition hover:bg-slate-100 lg:hidden"
              type="button"
              title={t("memoList.switchNotebook")}
              aria-label={t("memoList.switchNotebook")}
              onClick={onOpenNotebookPicker}
            >
              <span
                className={`max-w-[190px] truncate ${WORKSPACE_PAGE_TITLE_CLASSNAME}`}
              >
                {listTitle}
              </span>
              <ChevronDown className="h-4 w-4 shrink-0 text-slate-500" />
            </button>
          </div>
          <button
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-600 transition hover:bg-slate-100 hover:text-slate-900"
            type="button"
            title={
              selectionMode
                ? t("memoList.bulkActions")
                : t("memoList.listOptions")
            }
            aria-label={
              selectionMode
                ? t("memoList.bulkActions")
                : t("memoList.listOptions")
            }
            aria-expanded={
              selectionMode ? mobileMoreOpen : mobileListActionsOpen
            }
            onClick={() => {
              if (selectionMode) {
                onOpenMobileMore();
                return;
              }
              onOpenMobileListActions();
            }}
          >
            <MoreHorizontal className="h-5 w-5" />
          </button>
        </div>
      )}

      <div className="mb-3 hidden min-w-0 items-start gap-1 lg:flex">
        {(view === "trash" || view === "shared" || selectedTag) && (
          <Button
            className="-ml-2 mt-0.5 shrink-0"
            size="icon"
            variant="ghost"
            title={t("notebookPane.backToList")}
            aria-label={t("notebookPane.backToList")}
            onClick={
              view === "trash" || view === "shared"
                ? onBackFromTrash
                : onClearTag
            }
          >
            <ChevronLeft className="h-4 w-4" />
          </Button>
        )}
        <div className="min-w-0">
          <div className={`truncate ${WORKSPACE_PAGE_TITLE_CLASSNAME}`}>
            {listTitle}
          </div>
          <div className="mt-0.5 truncate text-xs text-slate-500">
            {listContextLabel} · {listCountLabel}
          </div>
        </div>
      </div>

      <div
        className={cn(
          "items-center gap-2",
          mobileSearchActive ? "hidden lg:flex" : "flex",
        )}
      >
        <div
          className={cn(
            "flex h-mobile-control min-w-0 flex-1 items-center gap-2 rounded-full border px-3 text-sm text-slate-500 transition-colors lg:rounded-md",
            searchActive
              ? "bg-[color-mix(in_srgb,var(--workspace-sidebar)_78%,var(--workspace-memo-list))] text-slate-700"
              : "bg-[color-mix(in_srgb,var(--workspace-sidebar)_62%,var(--workspace-memo-list))] hover:bg-[color-mix(in_srgb,var(--workspace-sidebar)_72%,var(--workspace-memo-list))]",
            searchFocused || searchActive
              ? "border-[var(--workspace-divider)]"
              : "border-transparent",
          )}
        >
          <Search className="h-4 w-4 shrink-0" />
          <input
            ref={searchInputRef}
            type="text"
            role="searchbox"
            value={search}
            autoCapitalize="none"
            autoComplete="off"
            autoCorrect="off"
            enterKeyHint="search"
            spellCheck={false}
            onChange={(event) => onSearchChange(event.target.value)}
            onCompositionStart={onSearchCompositionStart}
            onCompositionEnd={(event) => onSearchCompositionEnd?.(event.currentTarget.value)}
            onFocus={() => onSetSearchFocused(true)}
            onBlur={() => onSetSearchFocused(false)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && search) {
                event.preventDefault();
                onClearSearch();
              }
            }}
            className="min-w-0 flex-1 bg-transparent text-slate-900 outline-none placeholder:text-slate-400"
            placeholder={t("memoList.searchPlaceholder")}
          />
          {search && (
            <button
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-card hover:text-slate-700"
              type="button"
              title={t("memoList.clearSearch")}
              aria-label={t("memoList.clearSearch")}
              onMouseDown={(event) => event.preventDefault()}
              onClick={onClearSearch}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              className="hidden lg:inline-flex"
              size="icon"
              variant="ghost"
              title={t("memoList.more")}
              aria-label={t("memoList.moreActions")}
            >
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="w-52 border border-slate-200 bg-card py-1 shadow-md"
          >
            <DropdownMenuItem
              className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
              disabled={!selectionMode && !canEnterSelectionMode}
              onClick={selectionMode ? onClearSelection : onEnterSelectionMode}
            >
              {selectionMode ? (
                <X className="h-4 w-4 text-slate-500" />
              ) : (
                <CheckSquare className="h-4 w-4 text-slate-500" />
              )}
              {selectionMode ? t("memoList.clearSelection") : t("memoList.selectMemo")}
            </DropdownMenuItem>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="text-xs">
                {t("memoList.filterTitle", { label: activeFilterLabel })}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-44 border border-slate-200 bg-card py-1 shadow-md">
                {filterOptions.map((option) => (
                  <DropdownMenuItem
                    key={option.value}
                    className={cn(
                      "flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs outline-none",
                      filterMode === option.value
                        ? "bg-slate-100 text-slate-900"
                        : "text-slate-700 hover:bg-slate-50",
                    )}
                    onClick={() => onFilterModeChange(option.value)}
                  >
                    {getMobileFilterIcon(option.value)}
                    <span className="min-w-0 flex-1 truncate">{option.label}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="text-xs">
                {t("memoList.sortTitle", { label: activeSortLabel })}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="w-44 border border-slate-200 bg-card py-1 shadow-md">
                {pinnedFirst !== undefined && (
                  <DropdownMenuCheckboxItem className="text-xs" checked={pinnedFirst} onCheckedChange={onPinnedFirstChange}>
                    {t("memoList.pinnedFirst")}
                  </DropdownMenuCheckboxItem>
                )}
                {memoSortOptions.map((option) => (
                  <DropdownMenuItem
                    key={option.value}
                    className={cn(
                      "flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs outline-none",
                      sortMode === option.value
                        ? "bg-slate-100 text-slate-900"
                        : "text-slate-700 hover:bg-slate-50",
                    )}
                    onClick={() => onSortModeChange(option.value)}
                  >
                    <span className="min-w-0 flex-1 truncate">{option.label}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="text-xs">
                {t("memoList.viewTitle", { label: activeListDensityLabel })}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="min-w-44 border border-slate-200 bg-card py-1 shadow-md">
                <DropdownMenuItem
                  className={cn(
                    "text-xs",
                    listDensity === "preview" && "bg-slate-100 text-slate-900",
                  )}
                  onClick={() => onListDensityChange("preview")}
                >
                  <LayoutList className="h-4 w-4 text-slate-500" />
                  {t("memoList.previewList")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  className={cn(
                    "text-xs",
                    listDensity === "compact" && "bg-slate-100 text-slate-900",
                  )}
                  onClick={() => onListDensityChange("compact")}
                >
                  <List className="h-4 w-4 text-slate-500" />
                  {t("memoList.compactList")}
                </DropdownMenuItem>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
            {hideRowPages !== undefined && (
              <DropdownMenuCheckboxItem
                className="text-xs"
                checked={hideRowPages}
                onCheckedChange={(checked) =>
                  onHideRowPagesChange?.(checked === true)
                }
              >
                {t("structuredTable.hideRowPages")}
              </DropdownMenuCheckboxItem>
            )}
            {listDensity === "compact" && (
              <DropdownMenuCheckboxItem
                className="text-xs"
                checked={showCompactDescription}
                onCheckedChange={onCompactDescriptionChange}
              >
                {t("memoList.showDescription")}
              </DropdownMenuCheckboxItem>
            )}
            <DropdownMenuItem
              className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
              disabled={!canSyncMemos || isSyncingMemos}
              onClick={onSyncMemos}
            >
              <RefreshCw
                className={cn(
                  "h-4 w-4 text-slate-500",
                  isSyncingMemos && "animate-spin",
                )}
              />
              {syncMemosTitle}
            </DropdownMenuItem>
            {view === "trash" && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="flex h-9 w-full cursor-pointer items-center gap-2 px-3 text-left text-xs text-slate-700 outline-none hover:bg-slate-50"
                  onClick={onEmptyTrash}
                >
                  <Trash2 className="h-4 w-4 text-rose-700" />
                  {t("memoList.emptyTrash")}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="flex shrink-0 items-center gap-2 lg:hidden">
          {mobileFilterOptions.map((option) => (
            <button
              key={option.value}
              className={cn(
                "flex h-mobile-control w-mobile-control items-center justify-center rounded-full border transition",
                filterMode === option.value
                  ? "border-slate-700 bg-slate-700 text-white shadow-[0_8px_18px_rgba(15,23,42,0.16)]"
                  : "border-slate-200 bg-card text-slate-500 hover:bg-slate-50 hover:text-slate-800",
              )}
              type="button"
              title={
                filterMode === option.value
                  ? t("memoList.toggleOffFilter", { label: option.label })
                  : option.label
              }
              aria-label={
                filterMode === option.value
                  ? t("memoList.toggleOffFilter", { label: option.label })
                  : option.label
              }
              aria-pressed={filterMode === option.value}
              onClick={() =>
                onFilterModeChange(
                  toggleMobileMemoFilterMode(filterMode, option.value),
                )
              }
            >
              {getMobileFilterIcon(option.value)}
            </button>
          ))}
        </div>
      </div>

      {selectionMode && (
        <m.div
          className="mt-3 hidden min-h-8 items-center gap-2 rounded-md bg-slate-100 px-3 py-1.5 text-xs text-slate-600 lg:flex"
          role="status"
          data-memo-selection-banner
          {...contentEnterMotion}
        >
          <CheckSquare
            className="h-3.5 w-3.5 shrink-0 text-slate-700"
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1 truncate font-medium text-slate-700">
            {selectionCountLabel}
          </span>
          {canToggleVisibleMemoSelection && (
            <button
              className="shrink-0 rounded font-semibold text-slate-600 transition hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70"
              type="button"
              onClick={
                allVisibleMemosSelected
                  ? onClearVisibleMemos
                  : onSelectAllVisibleMemos
              }
            >
              {visibleSelectionToggleLabel}
            </button>
          )}
          <button
            className="shrink-0 rounded font-semibold text-slate-600 transition hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70"
            type="button"
            onClick={onClearSelection}
          >
            {t("memoList.clearSelection")}
          </button>
        </m.div>
      )}

      {hasListConstraint && (
        <m.div
          className={cn(
            "mt-3 flex min-h-8 items-center gap-2 rounded-md bg-slate-100 px-3 py-1.5 text-xs text-slate-600",
          )}
          role="status"
          {...contentEnterMotion}
        >
          {searchActive && (
            <span className="flex shrink-0 items-center gap-1 font-medium text-slate-700">
              <Search className="h-3 w-3" />
              {t("memoList.searchActive")}
            </span>
          )}
          <span className="min-w-0 flex-1 truncate font-medium">
            {searchActive
              ? t("memoList.searchResults", { count: totalMemoCount })
              : t("memoList.constrainedCount", {
                  label: selectedTag
                    ? `#${selectedTag}`
                    : t("memoList.filterConstraint", {
                        label: activeFilterLabel,
                      }),
                  count: totalMemoCount,
                })}
          </span>
          <button
            className={cn(
              "shrink-0 font-semibold transition",
              "text-slate-600 hover:text-slate-950",
            )}
            type="button"
            onClick={searchActive ? onClearSearch : onResetListConstraints}
          >
            {searchActive ? t("memoList.cancelSearch") : t("memoList.reset")}
          </button>
        </m.div>
      )}
      {view === "shared" &&
      sharedNotebooks.length > 0 &&
      onSelectSharedNotebook ? (
        <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => onSelectSharedNotebook(null)}
            className={cn(
              "shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
              selectedSharedNotebookId === null
                ? "border-slate-800 bg-slate-800 text-white"
                : "border-slate-200 bg-card text-slate-600 hover:bg-slate-50 hover:text-slate-900",
            )}
          >
            {t("sharing.sharedWithMeNotebooksAll")}
          </button>
          {sharedNotebooks.map((nb) => (
            <button
              key={nb.id}
              type="button"
              onClick={() => onSelectSharedNotebook(nb.id)}
              className={cn(
                "shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                selectedSharedNotebookId === nb.id
                  ? "border-slate-800 bg-slate-800 text-white"
                  : "border-slate-200 bg-card text-slate-600 hover:bg-slate-50 hover:text-slate-900",
              )}
            >
              {nb.name} · {nb.owner.displayName || nb.owner.username}
            </button>
          ))}
        </div>
      ) : null}
    </header>
  );
}
