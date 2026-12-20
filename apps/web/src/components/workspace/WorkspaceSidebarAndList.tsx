import { getMemoDisplayTitle } from "@edgeever/shared";
import { getNotebookPath, type WebNoteViews } from "@/hooks/useWebWorkspaceLayout";
import { memoToSummary } from "@/lib/workspace-memo-cache";
import { NotebookTreeMemos } from "../NotebookTreeMemos";
import { WebWorkspaceToolbar } from "../WebWorkspaceToolbar";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog";
import {
  Suspense,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { useTranslation } from "react-i18next";
import type { AuthUser, Notebook } from "@edgeever/shared";
import { toggleMobileMemoSelection } from "@edgeever/shared/mobile-ui";
import { MemoListPane } from "@/components/MemoListPane";
import type { useWorkspaceMutations } from "@/hooks/useWorkspaceMutations";
import type { useWorkspaceNavigation } from "@/hooks/useWorkspaceNavigation";
import type { useWorkspaceNoteWindows } from "@/hooks/useWorkspaceNoteWindows";
import type { useWorkspacePaneResize } from "@/hooks/useWorkspacePaneResize";
import type { useWorkspacePluginHost } from "@/hooks/useWorkspacePluginHost";
import type { useWorkspacePreferences } from "@/hooks/useWorkspacePreferences";
import type { useWorkspacePullToRefresh } from "@/hooks/useWorkspacePullToRefresh";
import type { useWorkspaceQueries } from "@/hooks/useWorkspaceQueries";
import type { useWorkspaceQueuedSync } from "@/hooks/useWorkspaceQueuedSync";
import type { WorkspaceRightView } from "@/hooks/useWorkspaceRouteSync";
import type { useWorkspaceRuntimeEffects } from "@/hooks/useWorkspaceRuntimeEffects";
import type { useWorkspaceSelection } from "@/hooks/useWorkspaceSelection";
import type { useWorkspaceSelectionActions } from "@/hooks/useWorkspaceSelectionActions";
import {
  formatShortcutBinding, readMemoSortPreference,
  getEditorPaneWidths,
  MAX_NOTEBOOK_SIDEBAR_WIDTH_PX,
  MIN_NOTEBOOK_SIDEBAR_WIDTH_PX,
  type MemoDocumentAction,
  type MemoDocumentActionRequest,
  type MemoFilterMode,
  type MemoSortMode,
  type MemoView,
  type Pane,
} from "@/lib/app-helpers";
import type { EdgeEverRepository } from "@/lib/repository";
import { cn } from "@/lib/utils";
import { NotebookPane } from "@/lib/workspace-panes";
import { PaneLoadingFallback } from "./WorkspaceRightPane";

type WorkspaceSidebarAndListProps = {
  tree: WebNoteViews;
  scope: string;
  sessionSorts: Map<string | null, MemoSortMode>;
  runtime: ReturnType<typeof useWorkspaceRuntimeEffects>;
  prefs: ReturnType<typeof useWorkspacePreferences>;
  paneResize: ReturnType<typeof useWorkspacePaneResize>;
  queries: ReturnType<typeof useWorkspaceQueries>;
  mutations: ReturnType<typeof useWorkspaceMutations>;
  nav: ReturnType<typeof useWorkspaceNavigation>;
  selection: ReturnType<typeof useWorkspaceSelection>;
  selectionActions: ReturnType<typeof useWorkspaceSelectionActions>;
  queuedSync: ReturnType<typeof useWorkspaceQueuedSync>;
  noteWindows: ReturnType<typeof useWorkspaceNoteWindows>;
  plugin: ReturnType<typeof useWorkspacePluginHost>;
  pullToRefresh: ReturnType<typeof useWorkspacePullToRefresh>;
  authRequired: boolean;
  user: AuthUser | null;
  demoMode: boolean;
  isLoggingOut: boolean;
  onLogout: () => void;
  repository: EdgeEverRepository;
  visibleActivePane: Pane;
  rightView: WorkspaceRightView;
  memoView: MemoView;
  selectedTag: string | null;
  selectedSharedNotebookId: string | null;
  setSelectedSharedNotebookId: Dispatch<SetStateAction<string | null>>;
  search: string;
  memoFilterMode: MemoFilterMode;
  memoSortMode: MemoSortMode;
  hasStartupNotebookTarget: boolean;
  isOnline: boolean;
  desktopFocusModeActive: boolean;
  desktopNotebookSidebarCollapsed: boolean;
  memoSelectionModeActive: boolean;
  mobileSearchActive: boolean;
  mobileSearchFocusToken: number;
  multiSelectKeyDown: boolean;
  mobileListActionsOpen: boolean;
  setMobileListActionsOpen: Dispatch<SetStateAction<boolean>>;
  mobileMoveOpen: boolean;
  setMobileMoveOpen: Dispatch<SetStateAction<boolean>>;
  mobileMoreOpen: boolean;
  setMobileMoreOpen: Dispatch<SetStateAction<boolean>>;
  desktopFilterOpen: boolean;
  setDesktopFilterOpen: Dispatch<SetStateAction<boolean>>;
  desktopSortOpen: boolean;
  setDesktopSortOpen: Dispatch<SetStateAction<boolean>>;
  desktopActionsOpen: boolean;
  setDesktopActionsOpen: Dispatch<SetStateAction<boolean>>;
  memoDocumentActionIdRef: MutableRefObject<number>;
  setMemoDocumentActionRequest: Dispatch<SetStateAction<MemoDocumentActionRequest | null>>;
  setListShareMemoId: Dispatch<SetStateAction<string | null>>;
  setAppearanceNotebook: Dispatch<SetStateAction<Notebook | null>>;
  setMobileNotebookPickerOpen: Dispatch<SetStateAction<boolean>>;
  setCreatedMemoEditId: Dispatch<SetStateAction<string | null>>;
  setRightView: Dispatch<SetStateAction<WorkspaceRightView>>;
  setActivePane: Dispatch<SetStateAction<Pane>>;
  onOpenResetDemo: () => void;
  enterMemoSelectionMode: () => void;
  clearPendingCreatedMemo: () => void;
  markUserUrlNavigation: () => void;
  onImportMarkdownFiles: (files: File[]) => Promise<void>;
};

export const WorkspaceSidebarAndList = ({
  tree, scope, sessionSorts,
  runtime,
  prefs,
  paneResize,
  queries,
  mutations,
  nav,
  selection,
  selectionActions,
  queuedSync,
  noteWindows,
  plugin,
  pullToRefresh,
  authRequired,
  user,
  demoMode,
  isLoggingOut,
  onLogout,
  repository,
  visibleActivePane,
  rightView,
  memoView,
  selectedTag,
  selectedSharedNotebookId,
  setSelectedSharedNotebookId,
  search,
  memoFilterMode,
  memoSortMode,
  hasStartupNotebookTarget,
  isOnline,
  desktopFocusModeActive,
  desktopNotebookSidebarCollapsed,
  memoSelectionModeActive,
  mobileSearchActive,
  mobileSearchFocusToken,
  multiSelectKeyDown,
  mobileListActionsOpen,
  setMobileListActionsOpen,
  mobileMoveOpen,
  setMobileMoveOpen,
  mobileMoreOpen,
  setMobileMoreOpen,
  desktopFilterOpen,
  setDesktopFilterOpen,
  desktopSortOpen,
  setDesktopSortOpen,
  desktopActionsOpen,
  setDesktopActionsOpen,
  memoDocumentActionIdRef,
  setMemoDocumentActionRequest,
  setListShareMemoId,
  setAppearanceNotebook,
  setMobileNotebookPickerOpen,
  setCreatedMemoEditId,
  setRightView,
  setActivePane,
  onOpenResetDemo,
  enterMemoSelectionMode,
  clearPendingCreatedMemo,
  markUserUrlNavigation,
  onImportMarkdownFiles,
}: WorkspaceSidebarAndListProps) => {
  const { t } = useTranslation();

  const { treeLayout, treeListVisible, webNotes, home, category, categories, selectCategory,
    setDrawerOpen, drawerOpen, expandedNotebookIds, setNotebookOpen } = tree;
  const { selectedMemo, notebooks, selectedNotebook, defaultMemoNotebookId } = queries;
  const { selectedMemoId, selectedNotebookId, clearMemoSelection } = selection;
  const { moveMemosMutation, deleteMemoMutation, pinMemosMutation, handleCreateMemo } = mutations;
  const { isDesktop } = runtime;
  const { handleOpenQuickSwitcherMemo, handleGlobalSearch } = nav;
  const { setNotebookSidebarCollapsed, notebookSidebarCollapsed, shortcutSettings } = prefs;
  const treeMemo = treeLayout && selectedMemo && memoView === "notebook" ? memoToSummary(selectedMemo) : null;
  const renderTreeMemos = (notebookId: string, depth: number | "menu") => (
    <NotebookTreeMemos key={notebookId} notebookId={notebookId} depth={depth}
      repository={repository} notebooks={notebooks} scope={scope}
      sort={sessionSorts.get(notebookId) ?? readMemoSortPreference(notebookId, sessionSorts.get(null))}
      selectedMemo={treeMemo}
      selectedMemoId={!treeListVisible && memoView === "notebook" ? selectedMemoId : null}
      onOpenMemo={handleOpenQuickSwitcherMemo}
      onMoveMemo={(memoId, targetNotebookId) => moveMemosMutation.mutate({ memoIds: [memoId], notebookId: targetNotebookId })}
      onDeleteMemo={memoId => deleteMemoMutation.mutate({ memoId, permanent: false })}
      onTogglePin={memo => pinMemosMutation.mutate({ memoIds: [memo.id], isPinned: !memo.isPinned })} />
  );

  const layoutToolbar = treeLayout && <WebWorkspaceToolbar
    showNavigation={!isDesktop || desktopNotebookSidebarCollapsed || desktopFocusModeActive}
    onToggleNavigation={() => {
      if (isDesktop) {
        if (desktopFocusModeActive) prefs.setDesktopFocusMode(false);
        else setNotebookSidebarCollapsed(!notebookSidebarCollapsed);
      } else setDrawerOpen(true);
    }}
    path={rightView === "editor" && memoView === "notebook" ? getNotebookPath(notebooks,
      treeListVisible && webNotes ? selectedNotebook?.parentId ?? null : selectedMemo?.notebookId ?? selectedNotebookId) : []}
    memo={rightView === "editor" && !treeListVisible ? treeMemo : null}
    categoryNav={treeListVisible && home ? { category, categories, selectCategory: item => {
      clearMemoSelection();
      selectCategory(item);
    } } : undefined}
    title={rightView === "plugin-panel" ? plugin.activeWorkspacePluginPanel?.panel.title ?? t("plugins.panel")
      : treeListVisible && home ? t("webTree.allNotes")
      : rightView === "editor" && !treeListVisible && selectedMemo ? getMemoDisplayTitle(selectedMemo.title, t("common.untitledMemo")) : ""}
    notebooks={notebooks}
    renderMemos={rightView === "plugin-panel" || memoView === "notebook" ? renderTreeMemos : undefined}
    rootLabel={rightView !== "editor" || webNotes ? "" : memoView === "trash" ? t("notebookPane.trash") : memoView === "shared" ? t("notebookPane.sharedWithMe") : selectedTag ? `#${selectedTag}` : t("webTree.allNotes")}
  />;

  const notebookPane = (
    <Suspense fallback={<PaneLoadingFallback label={t("workspace.loading.notebooks")} />}>
      <NotebookPane
        notebooks={queries.notebooks}
        isLoading={queries.notebooksQuery.isLoading}
        authRequired={authRequired}
        user={user}
        selectedNotebookId={selection.selectedNotebookId}
        view={memoView}
        canCreateMemo={queries.canCreateMemo}
        isCreatingMemo={mutations.createMemoMutation.isPending}
        treeNavigation={treeLayout ? {
          inboxId: defaultMemoNotebookId,
          onCollapse: () => isDesktop ? setNotebookSidebarCollapsed(true) : setDrawerOpen(false),
          searchShortcut: formatShortcutBinding(shortcutSettings.openQuickSwitcher),
          onSearch: () => {
            setDrawerOpen(false);
            handleGlobalSearch();
          },
          expandedNotebookIds,
          onOpenChange: setNotebookOpen,
          onCreateMemo: notebookId => handleCreateMemo(undefined, notebookId),
          renderMemos: renderTreeMemos,
        } : undefined}
        onSelect={nav.handleSelectNotebook}
        onCreateMemo={mutations.handleCreateMemo}
        onCreateNotebook={mutations.handleCreateNotebook}
        onRenameNotebook={mutations.handleRenameNotebook}
        onImportMarkdown={(notebookId) => runtime.noteImport.open("markdown", notebookId)}
        onEditNotebookAppearance={setAppearanceNotebook}
        onToggleAllNotes={mutations.handleToggleAllNotes}
        onDeleteNotebook={mutations.handleDeleteNotebook}
        onMoveNotebook={mutations.handleMoveNotebook}
        onMoveMemos={selectionActions.handleMoveDraggedMemos}
        onBackToList={nav.handleSelectAllMemos}
        isPluginPanelActive={rightView === "plugin-panel"}
        showSharedWithMe={queries.showSharedWithMeEntry}
        onOpenSharedWithMe={nav.handleOpenSharedWithMe}
        onLogout={onLogout}
        isLoggingOut={isLoggingOut}
        imageCompressionEnabled={prefs.imageCompressionEnabled}
        onImageCompressionChange={prefs.setImageCompressionEnabled}
        syncSummary={queuedSync.syncSummary}
        isOnline={isOnline}
        isSyncingQueuedChanges={queuedSync.isSyncingQueuedChanges}
        onSyncQueuedChanges={() => void queuedSync.runQueuedSync()}
        onDiscardConflicts={() => {
          // Only a discard that ran changes what note windows show.
          if (!isOnline) return;
          void queuedSync.discardConflictsNow().then(
            () => noteWindows.forwardSyncToNoteWindows(null),
            (error) => console.error("Failed to discard sync conflicts", error),
          );
        }}
        onOpenAssets={nav.handleOpenAssets}
        onOpenTags={nav.handleOpenTags}
        onOpenTemplates={nav.handleOpenTemplates}
        onOpenImport={() => runtime.noteImport.open(undefined, queries.createMemoNotebookId ?? queries.defaultMemoNotebookId ?? "")}
        pluginHost={plugin.pluginHost}
        onOpenPluginManager={nav.handleOpenPluginManager}
        onOpenSettings={nav.handleOpenSettings}
        onOpenTrash={nav.handleOpenTrash}
        onEmptyTrash={mutations.handleEmptyTrash}
        demoMode={demoMode}
        onResetDemo={onOpenResetDemo}
        isResettingDemo={runtime.resetDemoMutation.isPending}
        collapsed={desktopNotebookSidebarCollapsed}
        onToggleCollapsed={() => prefs.setNotebookSidebarCollapsed(!prefs.notebookSidebarCollapsed)}
        collapseShortcutLabel={formatShortcutBinding(prefs.shortcutSettings.toggleSidebar)}
      />
    </Suspense>
  );
  return (
    <>
        {treeLayout && !isDesktop && <Dialog open={drawerOpen} onOpenChange={setDrawerOpen}>
          <DialogContent className="top-0 left-0 flex h-[100dvh] w-[min(85vw,22rem)] max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none p-0" showCloseButton={false}>
            <DialogTitle className="sr-only">{t("notebookPane.notebooks")}</DialogTitle>
            <DialogDescription className="sr-only">{t("webTree.twoColumns")}</DialogDescription>
            {notebookPane}
          </DialogContent>
        </Dialog>}

      <aside
        id="edgeever-notebook-sidebar"
        className={cn(
          "edgeever-workspace-sidebar relative min-h-0 overflow-hidden border-r",
          desktopFocusModeActive
            ? "hidden"
            : visibleActivePane === "notebooks"
              ? "block lg:block"
              : "hidden lg:block",
        )}
      >
        {(runtime.isDesktop || (!treeLayout && visibleActivePane === "notebooks")) && (
          notebookPane
        )}
        {!desktopNotebookSidebarCollapsed && (
          <div
            className="absolute inset-y-0 right-0 z-20 hidden w-1.5 touch-none cursor-col-resize transition hover:bg-slate-300/70 focus-visible:bg-slate-400/80 focus-visible:outline-none lg:block"
            role="separator"
            aria-orientation="vertical"
            aria-valuemin={MIN_NOTEBOOK_SIDEBAR_WIDTH_PX}
            aria-valuemax={rightView === "editor" && !treeLayout ? getEditorPaneWidths(runtime.viewportWidth, MAX_NOTEBOOK_SIDEBAR_WIDTH_PX, prefs.memoListWidth).sidebar : MAX_NOTEBOOK_SIDEBAR_WIDTH_PX}
            aria-valuenow={rightView === "editor" && !treeLayout ? paneResize.editorPaneWidths.sidebar : prefs.notebookSidebarWidth}
            aria-label={t("workspaceDialogs.resizeNotebookSidebar")}
            tabIndex={0}
            onDoubleClick={prefs.resetNotebookSidebarWidth}
            onKeyDown={paneResize.handleNotebookSidebarResizeKeyDown}
            onPointerDown={paneResize.handleNotebookSidebarResizePointerDown}
          />
        )}
      </aside>

      {layoutToolbar}
      <section
        className={cn(
          "edgeever-workspace-memo-list relative min-w-0 overflow-hidden border-r",
          desktopFocusModeActive
            ? "hidden"
            : rightView === "editor"
              ? (visibleActivePane === "memos" ? "block lg:block" : "hidden lg:block")
              : (visibleActivePane === "memos" ? "block lg:hidden" : "hidden lg:hidden"),
        )}
      >
        <MemoListPane
          webNotes={webNotes ? {
            visible: treeListVisible, scope, visits: tree.visits, sorts: queries.sorts,
            setSorts: sorts => tree.setCategories(categories.map(item => item === category ? { ...item, sorts } : item)),
            category, categories, setCategories: tree.updateCategories, selectCategory,
            visited: queries.categoryQuery?.visited, removeVisits: tree.removeVisits, clearVisits: () => tree.setVisits([]),
          } : undefined}
          notebook={selectedTag ? null : queries.selectedNotebook}
          selectedTag={selectedTag}
          notebooks={queries.notebooks}
          view={memoView}
          sharedNotebooks={queries.sharedNotebooks}
          selectedSharedNotebookId={selectedSharedNotebookId}
          onSelectSharedNotebook={(id) => {
            markUserUrlNavigation();
            setSelectedSharedNotebookId(id);
            selection.setSelectedMemoId(null);
          }}
          isOnline={isOnline}
          memos={queries.memos}
          totalMemoCount={queries.totalMemoCount}
          hasMoreMemos={Boolean(queries.memosQuery.hasNextPage)}
          isLoadingMoreMemos={queries.memosQuery.isFetchingNextPage}
          selectedMemoId={selection.selectedMemoId}
          selectedMemoIds={selection.selectedMemoIds}
          selectionMode={memoSelectionModeActive}
          search={search}
          filterMode={memoFilterMode}
          hideRowPages={queries.canHideRows ? queries.hideRowPages : undefined}
          onHideRowPagesChange={(hidden) => {
            try { localStorage.setItem(queries.rowPreferenceKey, hidden ? "1" : "0"); } catch {
              // Keep the session preference when storage is unavailable.
            }
            queries.setRowPreference({ key: queries.rowPreferenceKey, hidden });
            setCreatedMemoEditId(null);
            clearPendingCreatedMemo();
            selection.clearMemoSelection();
            queries.clearPendingMemoSelection();
          }}
          sortMode={memoSortMode}
          mobileSearchActive={mobileSearchActive}
          searchFocusToken={mobileSearchFocusToken}
          onFilterModeChange={nav.handleFilterModeChange}
          onSortModeChange={nav.handleSortModeChange}
          onLoadMoreMemos={queries.handleLoadMoreMemos}
          canCreateMemo={queries.canCreateMemo}
          isLoading={hasStartupNotebookTarget || queries.memosQuery.isLoading}
          isRefreshing={queries.memosQuery.isFetching}
          isError={queries.memosQuery.isError}
          isCreating={mutations.createMemoMutation.isPending}
          isMerging={mutations.mergeMutation.isPending}
          isExporting={selectionActions.isExportingSelectedMemos}
          isMoving={mutations.moveMemosMutation.isPending}
          isPinning={mutations.pinMemosMutation.isPending}
          isDeleting={mutations.deleteMemosMutation.isPending || mutations.deleteMemoMutation.isPending}
          multiSelectKeyDown={multiSelectKeyDown}
          onRetry={() => void queries.memosQuery.refetch()}
          onOpenNotebookPicker={() => treeLayout ? setDrawerOpen(true) : setMobileNotebookPickerOpen(true)}
          onSearch={nav.handleSearchChange}
          onCancelMobileSearch={nav.handleCancelMobileSearch}
          onCreateMemo={mutations.handleCreateMemo}
          onImportMarkdownFiles={(files) => void onImportMarkdownFiles(files)}
          onClearSelection={selection.clearMemoSelection}
          onEnterSelectionMode={enterMemoSelectionMode}
          onReplaceSelection={selection.replaceMemoSelection}
          onOpenAssets={nav.handleOpenAssets}
          onOpenTags={nav.handleOpenTags}
          onSyncMemos={() => void runtime.syncMemosManually()}
          isSyncingMemos={runtime.isManualMemoSyncing || queuedSync.isSyncingQueuedChanges || pullToRefresh.isPullRefreshing || queries.memosQuery.isRefetching}
          canSyncMemos={isOnline}
          onOpenTrash={nav.handleOpenTrash}
          onBackFromTrash={() => nav.handleSelectAllMemos(false)}
          onClearTag={() => nav.handleSelectAllMemos(false)}
          onOpenMemo={(memoId) => {
            if (webNotes) clearMemoSelection();
            noteWindows.focusDetachedMemo(memoId);
            queries.clearPendingMemoSelection();
            markUserUrlNavigation();
            setRightView("editor");
            clearPendingCreatedMemo();
            setCreatedMemoEditId(null);
            selection.setSelectedMemoId(memoId);
            setActivePane("editor");
          }}
          onPrefetchMemo={queries.prefetchMemoDetail}
          onToggleMemo={(memoId, rangeMemoIds) => {
            selection.setMemoSelectionMode(true);
            selection.setSelectedMemoIds((current) => {
              if (!rangeMemoIds?.length) {
                return toggleMobileMemoSelection(current, memoId);
              }
              const next = new Set(current);
              for (const rangeMemoId of rangeMemoIds) {
                next.add(rangeMemoId);
              }
              return next;
            });
          }}
          onMerge={selectionActions.handleMerge}
          onDuplicateMemo={selectionActions.handleDuplicateMemo}
          onDeleteMemo={mutations.handleDeleteMemoFromList}
          onEmptyTrash={mutations.handleEmptyTrash}
          onRestoreMemo={mutations.handleRestoreMemoFromList}
          onMoveMemo={selectionActions.handleMoveMemoFromList}
          onRequestDocumentAction={(memoId: string, action: MemoDocumentAction, printWindow?: Window | null) => {
            // Link sharing only needs the note ID, regardless of its editor type.
            if (action === "share") {
              setListShareMemoId(memoId);
              return;
            }
            queries.clearPendingMemoSelection();
            markUserUrlNavigation();
            setRightView("editor");
            clearPendingCreatedMemo();
            setCreatedMemoEditId(null);
            selection.setSelectedMemoId(memoId);
            setActivePane("editor");
            memoDocumentActionIdRef.current += 1;
            setMemoDocumentActionRequest({
              id: memoDocumentActionIdRef.current,
              memoId,
              action,
              printWindow,
            });
          }}
          onCopyMemoToWeChat={async (memoId) => {
            const openTextNote = queries.selectedMemo?.id === memoId
              && !queries.selectedDiagram
              && !queries.selectedTableNote
              && !queries.selectedInfographicNote && !queries.selectedPosterNote && !queries.selectedWhiteboardNote;
            if (openTextNote) {
              memoDocumentActionIdRef.current += 1;
              setMemoDocumentActionRequest({
                id: memoDocumentActionIdRef.current,
                memoId,
                action: "copy-wechat",
              });
              return "editor";
            }

            const { memo } = await repository.getMemo(memoId, memoView === "trash");
            const { copyMarkdownToWeChat } = await import("@/lib/wechat-copy");
            await copyMarkdownToWeChat(memo.contentMarkdown);
            return "copied";
          }}
          onTogglePinMemo={selectionActions.handleToggleMemoPinned}
          onPinSelectedMemos={selectionActions.handlePinSelectedMemos}
          onExportSelectedMemos={selectionActions.handleExportSelectedMemos}
          onDeleteSelectedMemos={selectionActions.handleDeleteSelectedMemos}
          onMoveSelectedMemos={selectionActions.handleMoveSelectedMemos}
          mobileListActionsOpen={mobileListActionsOpen}
          setMobileListActionsOpen={setMobileListActionsOpen}
          mobileMoveOpen={mobileMoveOpen}
          setMobileMoveOpen={setMobileMoveOpen}
          mobileMoreOpen={mobileMoreOpen}
          setMobileMoreOpen={setMobileMoreOpen}
          desktopFilterOpen={desktopFilterOpen}
          setDesktopFilterOpen={setDesktopFilterOpen}
          desktopSortOpen={desktopSortOpen}
          setDesktopSortOpen={setDesktopSortOpen}
          desktopActionsOpen={desktopActionsOpen}
          setDesktopActionsOpen={setDesktopActionsOpen}
        />
        <div
          className="absolute inset-y-0 right-[-3px] z-20 hidden w-1.5 cursor-col-resize transition hover:bg-slate-300/70 focus-visible:bg-slate-400/80 focus-visible:outline-none lg:block"
          role="separator"
          aria-orientation="vertical"
          aria-valuemin={paneResize.editorPaneWidths.minimum}
          aria-valuemax={paneResize.editorPaneWidths.maximum}
          aria-valuenow={paneResize.editorPaneWidths.list}
          aria-label={t("workspaceDialogs.resizeMemoList")}
          tabIndex={0}
          title={t("workspaceDialogs.resizeMemoListHint")}
          onDoubleClick={paneResize.handleResetMemoListWidth}
          onKeyDown={paneResize.handleMemoListResizeKeyDown}
          onPointerDown={paneResize.handleMemoListResizePointerDown}
        />
      </section>
    </>
  );
};
