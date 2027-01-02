import {
  Suspense,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { useTranslation } from "react-i18next";
import type { AuthUser, CloudInstanceInfo, Notebook } from "@edgeever/shared";
import { toggleMobileMemoSelection } from "@edgeever/shared/mobile-ui";
import { CreateMemoButton } from "@/components/CreateMemoButton";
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
  formatShortcutBinding,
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
import type { usePinnedTags } from "@/lib/pinned-tags";
import type { EdgeEverRepository } from "@/lib/repository";
import { cn } from "@/lib/utils";
import { NotebookPane } from "@/lib/workspace-panes";
import { PluginSidebarMobileSwitcher } from "@/components/plugins/PluginSidebarMobileSwitcher";
import { PluginSidebarViewPane } from "@/components/plugins/PluginSidebarViewPane";
import { PaneLoadingFallback } from "./WorkspaceRightPane";

type WorkspaceSidebarAndListProps = {
  runtime: ReturnType<typeof useWorkspaceRuntimeEffects>;
  prefs: ReturnType<typeof useWorkspacePreferences>;
  tagPins: ReturnType<typeof usePinnedTags>;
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
  cloud?: CloudInstanceInfo | null;
  cloudReadOnly?: boolean;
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
  hideSidebarPane: boolean;
  hideMemoListPane: boolean;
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
  runtime,
  prefs,
  tagPins,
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
  cloud = null,
  cloudReadOnly = false,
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
  hideSidebarPane,
  hideMemoListPane,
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
  // The collapsed rail already exposes both actions, unless a plugin replaces it.
  const railVisible = desktopNotebookSidebarCollapsed && !hideSidebarPane && !plugin.activeSidebarView;
  const openImport = () => runtime.noteImport.open(undefined, queries.createMemoNotebookId ?? queries.defaultMemoNotebookId ?? "");
  const createButton = (
    <CreateMemoButton
      canCreateMemo={queries.canCreateMemo}
      isCreatingMemo={mutations.createMemoMutation.isPending}
      onCreateMemo={mutations.handleCreateMemo}
      onOpenTemplates={nav.handleOpenTemplates}
      onOpenImport={openImport}
    />
  );

  return (
    <>
      <aside
        id="edgeever-notebook-sidebar"
        data-plugin-sidebar-view={plugin.activeSidebarViewKey ?? undefined}
        data-cloud-trial-handled={cloud?.isTrial && cloud?.billingUrl ? "true" : undefined}
        className={cn(
          "edgeever-workspace-sidebar relative min-h-0 overflow-hidden border-r",
          hideSidebarPane
            ? (desktopFocusModeActive ? "hidden" : visibleActivePane === "notebooks" ? "block lg:hidden" : "hidden lg:hidden")
            : visibleActivePane === "notebooks"
              ? "block lg:block"
              : "hidden lg:block",
        )}
      >
        {(runtime.isDesktop || visibleActivePane === "notebooks") && (
          <div className="flex h-full min-h-0 flex-col overflow-hidden">
            <div className="edgeever-mac-traffic-light-spacer" aria-hidden="true" />
            {plugin.sidebarViews.length > 0 ? (
              <PluginSidebarMobileSwitcher
                views={plugin.sidebarViews}
                activeViewKey={plugin.activeSidebarViewKey}
                onSelectNotes={plugin.closePluginSidebarView}
                onSelectView={plugin.selectPluginSidebarView}
              />
            ) : null}
            {plugin.activeSidebarView ? (
              <PluginSidebarViewPane
                key={plugin.activeSidebarViewKey ?? `${plugin.activeSidebarView.pluginId}:${plugin.activeSidebarView.id}`}
                host={plugin.pluginHost}
                view={plugin.activeSidebarView}
                onClose={plugin.closePluginSidebarView}
              />
            ) : (
              <div className="min-h-0 flex-1 overflow-hidden">
                <Suspense fallback={<PaneLoadingFallback label={t("workspace.loading.notebooks")} />}>
                  <NotebookPane
                    sidebar={prefs.sidebar}
                    notebooks={queries.notebooks}
                    isLoading={queries.notebooksQuery.isLoading}
                    authRequired={authRequired}
                    user={user}
                    cloud={cloud}
                    cloudReadOnly={cloudReadOnly}
                    selectedNotebookId={selection.selectedNotebookId}
                    view={memoView}
                    canCreateMemo={queries.canCreateMemo}
                    isCreatingMemo={mutations.createMemoMutation.isPending}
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
                    pinnedTags={tagPins.pinnedTags}
                    onLoadTags={() => repository.listTags()}
                    selectedTag={selectedTag}
                    onSelectTag={nav.handleSelectTag}
                    onTogglePinnedTag={tagPins.onTogglePinnedTag}
                    onMovePinnedTag={tagPins.onMovePinnedTag}
                    onOpenTemplates={nav.handleOpenTemplates}
                    onOpenImport={openImport}
                    desktopCreateButton={hideMemoListPane && !railVisible ? createButton : null}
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
              </div>
            )}
          </div>
        )}
        {!hideSidebarPane && !desktopNotebookSidebarCollapsed && (
          <div
            className="absolute inset-y-0 right-0 z-20 hidden w-1.5 touch-none cursor-col-resize transition hover:bg-slate-300/70 focus-visible:bg-slate-400/80 focus-visible:outline-none lg:block"
            role="separator"
            aria-orientation="vertical"
            aria-valuemin={MIN_NOTEBOOK_SIDEBAR_WIDTH_PX}
            aria-valuemax={!hideMemoListPane ? getEditorPaneWidths(runtime.viewportWidth, MAX_NOTEBOOK_SIDEBAR_WIDTH_PX, prefs.memoListWidth).sidebar : MAX_NOTEBOOK_SIDEBAR_WIDTH_PX}
            aria-valuenow={!hideMemoListPane ? paneResize.editorPaneWidths.sidebar : prefs.notebookSidebarWidth}
            aria-label={t("workspaceDialogs.resizeNotebookSidebar")}
            tabIndex={0}
            onDoubleClick={prefs.resetNotebookSidebarWidth}
            onKeyDown={paneResize.handleNotebookSidebarResizeKeyDown}
            onPointerDown={paneResize.handleNotebookSidebarResizePointerDown}
          />
        )}
      </aside>

      <section
        className={cn(
          "edgeever-workspace-memo-list relative min-w-0 overflow-hidden border-r",
          desktopFocusModeActive
            ? "hidden"
            : !hideMemoListPane
              ? (visibleActivePane === "memos" ? "block lg:block" : "hidden lg:block")
              : (visibleActivePane === "memos" ? "block lg:hidden" : "hidden lg:hidden"),
        )}
      >
        <MemoListPane
          desktopCreateButton={!hideMemoListPane && !railVisible ? createButton : null}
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
          onOpenNotebookPicker={() => setMobileNotebookPickerOpen(true)}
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
