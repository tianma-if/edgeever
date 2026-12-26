import type { Dispatch, ReactNode, SetStateAction } from "react";
import type { QueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import {
  markdownToDoc,
  posterFallbackMarkdown,
  serializePosterDocument,
  type MemoDetail,
  type Notebook,
  type ResolvedNoteProse,
} from "@edgeever/shared";
import { EditorPaneErrorBoundary } from "@/components/EditorPaneErrorBoundary";
import type { PluginNavigationRequest } from "@/hooks/useWorkspacePluginHost";
import type {
  DesktopFocusWidth,
  MemoDeleteConfirmation,
  MemoDocumentActionRequest,
  MemoFilterMode,
  MemoSortMode,
  MemoView,
  ShortcutSettings,
} from "@/lib/app-helpers";
import { prefersChineseContent } from "@/lib/bilingual-content-locale";
import { lazyWithRetry } from "@/lib/lazy-with-retry";
import { putLocalMemo } from "@/lib/local-mirror";
import { updateMemoSummaryInLists } from "@/lib/memo-list-cache";
import type { EdgeEverPluginHost } from "@/lib/plugins/plugin-host";
import type { EdgeEverRepository } from "@/lib/repository";
import { cacheMemoDetail, memoToSummary } from "@/lib/workspace-memo-cache";
import { EditorPane } from "@/lib/workspace-panes";
import type { WorkspaceRefreshMode } from "@/lib/workspace-refresh";

const DiagramEditorPane = lazyWithRetry(() => import("@/components/DiagramEditorPane"));
const TableEditorPane = lazyWithRetry(() => import("@/components/TableEditorPane"));
const PosterEditorPane = lazyWithRetry(() => import("@/components/PosterEditorPane"));
const WhiteboardEditorPane = lazyWithRetry(() => import("@/components/WhiteboardEditorPane"));
const InfographicEditorPane = lazyWithRetry(() => import("@/components/InfographicEditorPane"));

export type WorkspaceEditorSurfaceProps = {
  selectedMemo: MemoDetail | null;
  selectedMemoId: string | null;
  selectedDiagram: boolean;
  selectedPosterNote: boolean;
  selectedWhiteboardNote: boolean;
  selectedInfographicNote: boolean;
  selectedTableNote: boolean;
  selectedTableView: { memoId: string; viewId: string } | null;
  setSelectedTableView: Dispatch<SetStateAction<{ memoId: string; viewId: string } | null>>;
  notebooks: Notebook[];
  repository: EdgeEverRepository;
  queryClient: QueryClient;
  localDataScope: string;
  pluginHost: EdgeEverPluginHost;
  pluginNavigationRequest: PluginNavigationRequest | null;
  memoView: MemoView;
  demoMode: boolean;
  companionAvailable: boolean;
  desktopFocusModeActive: boolean;
  desktopFocusWidth: DesktopFocusWidth;
  setDesktopFocusWidth: (width: DesktopFocusWidth) => void;
  toggleDesktopFocusMode: () => void;
  noteProse: ResolvedNoteProse;
  createdMemoEditId: string | null;
  isMemoLoading: boolean;
  search: string;
  selectedNotebookId: string | null;
  memoFilterMode: MemoFilterMode;
  memoSortMode: MemoSortMode;
  selectedNotebookScopeIds: string[] | null;
  selectedTag: string | null;
  noteSearchFocusToken: number;
  noteReplaceFocusToken: number;
  noteAiAssistantOpenToken: number;
  noteSaveAndSyncToken: number;
  noteReadingProtectionToggleToken: number;
  noteEditorModeToggleToken: number;
  noteOutlineToggleToken: number;
  noteTitleFocusToken: number;
  noteBodyFocusToken: number;
  shortcutSettings: ShortcutSettings;
  memoDocumentActionRequest: MemoDocumentActionRequest | null;
  setMemoDocumentActionRequest: Dispatch<SetStateAction<MemoDocumentActionRequest | null>>;
  imageCompressionEnabled: boolean;
  memoSelectionActionBar: ReactNode;
  linkedRowTable: { title: string; onOpen: () => void } | null;
  noteWindowsAvailable: boolean;
  onErrorBoundaryBackToList: () => void;
  onBackToListSimple: () => void;
  onBackToListClearingSelection: () => void;
  onBackToListFromRichEditor: () => void;
  onDeleteMemo: (memoId: string) => void;
  setMemoDeleteConfirmation: Dispatch<SetStateAction<MemoDeleteConfirmation | null>>;
  onRestoreMemo: (memoId: string) => Promise<void>;
  onSaveAsTemplate: (memo: MemoDetail, name: string) => Promise<void>;
  onOpenExecutionCenter: () => void;
  onOpenAiPrompts: () => void;
  onOpenPluginNote: (memoId: string, notebookId: string, options?: { search?: string; heading?: string | null }) => void;
  onOpenLinkedMemo: (memoId: string, options?: { heading?: string | null }) => void | Promise<void>;
  onMarkUserUrlNavigation: () => void;
  onSaveTableSnapshot: (memo: MemoDetail, syncPages?: boolean) => Promise<void>;
  onOpenRowPage: (tableId: string, recordId: string) => Promise<void>;
  onCreatePosterMemo: (payload: {
    notebookId: string;
    title: string;
    contentJson: ReturnType<typeof markdownToDoc>;
    contentMarkdown: string;
    tags: string[];
  }) => Promise<unknown>;
  onSyncMemosManually: () => Promise<void>;
  onRunQueuedSync: () => Promise<void>;
  onRefreshWorkspaceFromServer: (mode: WorkspaceRefreshMode) => Promise<{ skipped?: boolean } | unknown>;
  onMobileDefaultEditConsumed: () => void;
  onDuplicateMemo: (memo: { id: string; title: string | null }) => void;
  onOpenMemoInNewWindow: (memoId: string) => void;
  onRegisterPendingEditorSave: (save: (() => Promise<boolean>) | null) => void;
  onEditorMemoNotebookChanged: (memo: { id: string; notebookId: string }) => void;
};

export const WorkspaceEditorSurface = ({
  selectedMemo,
  selectedMemoId,
  selectedDiagram,
  selectedPosterNote,
  selectedWhiteboardNote,
  selectedInfographicNote,
  selectedTableNote,
  selectedTableView,
  setSelectedTableView,
  notebooks,
  repository,
  queryClient,
  localDataScope,
  pluginHost,
  pluginNavigationRequest,
  memoView,
  demoMode,
  companionAvailable,
  desktopFocusModeActive,
  desktopFocusWidth,
  setDesktopFocusWidth,
  toggleDesktopFocusMode,
  noteProse,
  createdMemoEditId,
  isMemoLoading,
  search,
  selectedNotebookId,
  memoFilterMode,
  memoSortMode,
  selectedNotebookScopeIds,
  selectedTag,
  noteSearchFocusToken,
  noteReplaceFocusToken,
  noteAiAssistantOpenToken,
  noteSaveAndSyncToken,
  noteReadingProtectionToggleToken,
  noteEditorModeToggleToken,
  noteOutlineToggleToken,
  noteTitleFocusToken,
  noteBodyFocusToken,
  shortcutSettings,
  memoDocumentActionRequest,
  setMemoDocumentActionRequest,
  imageCompressionEnabled,
  memoSelectionActionBar,
  linkedRowTable,
  noteWindowsAvailable,
  onErrorBoundaryBackToList,
  onBackToListSimple,
  onBackToListClearingSelection,
  onBackToListFromRichEditor,
  onDeleteMemo,
  setMemoDeleteConfirmation,
  onRestoreMemo,
  onSaveAsTemplate,
  onOpenExecutionCenter,
  onOpenAiPrompts,
  onOpenPluginNote,
  onOpenLinkedMemo,
  onMarkUserUrlNavigation,
  onSaveTableSnapshot,
  onOpenRowPage,
  onCreatePosterMemo,
  onSyncMemosManually,
  onRunQueuedSync,
  onRefreshWorkspaceFromServer,
  onMobileDefaultEditConsumed,
  onDuplicateMemo,
  onOpenMemoInNewWindow,
  onRegisterPendingEditorSave,
  onEditorMemoNotebookChanged,
}: WorkspaceEditorSurfaceProps) => {
  const { t, i18n } = useTranslation();
  const isReadOnlyStructuredNote = Boolean(selectedMemo && (memoView === "trash" || memoView === "shared" || selectedMemo.isDeleted));

  const beforeCompanionApply = async () => {
    const { assertCompanionChangesSynced } = await import("@/lib/companion-actions");
    await assertCompanionChangesSynced(localDataScope);
  };

  const onCompanionNotesChanged = async () => {
    const result = await onRefreshWorkspaceFromServer("manual");
    if (result && typeof result === "object" && "skipped" in result && result.skipped) {
      throw new Error("Workspace refresh was skipped.");
    }
  };

  const handleStructuredMemoSaved = async (memo: MemoDetail) => {
    const movedNotebook = Boolean(selectedMemo && memo.id === selectedMemo.id && memo.notebookId !== selectedMemo.notebookId);
    await putLocalMemo(localDataScope, memo);
    cacheMemoDetail(queryClient, memo, memoView);
    updateMemoSummaryInLists(queryClient, memoToSummary(memo));
    if (movedNotebook) onEditorMemoNotebookChanged({ id: memo.id, notebookId: memo.notebookId });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["memos"], refetchType: "inactive" }),
      queryClient.invalidateQueries({ queryKey: ["notebooks"], refetchType: "inactive" }),
    ]);
  };

  return (
    <EditorPaneErrorBoundary
      resetKey={selectedMemo?.id ?? selectedMemoId}
      onBackToList={onErrorBoundaryBackToList}
    >
      {selectedMemo && selectedDiagram ? (
        <DiagramEditorPane
          memo={selectedMemo}
          notebooks={notebooks}
          repository={repository}
          readOnly={isReadOnlyStructuredNote}
          desktopFocusMode={desktopFocusModeActive}
          onBackToList={onBackToListSimple}
          onDeleted={async (memoId) => {
            onDeleteMemo(memoId);
          }}
          onPermanentDeleted={async (memoId) => {
            setMemoDeleteConfirmation({ kind: "single", memoIds: [memoId], permanent: true });
          }}
          onRestored={onRestoreMemo}
          onSaved={handleStructuredMemoSaved}
          onSaveAsTemplate={onSaveAsTemplate}
          onToggleDesktopFocusMode={toggleDesktopFocusMode}
          onOpenExecutionCenter={onOpenExecutionCenter}
          aiAssistantOpenToken={noteAiAssistantOpenToken}
          shortcutSettings={shortcutSettings}
          companionAvailable={companionAvailable}
          beforeCompanionApply={beforeCompanionApply}
          onCompanionNotesChanged={onCompanionNotesChanged}
          onOpenCompanionNote={onOpenPluginNote}
        />
      ) : selectedMemo && selectedPosterNote ? (
        <PosterEditorPane
          memo={selectedMemo}
          notebooks={notebooks}
          repository={repository}
          readOnly={isReadOnlyStructuredNote}
          desktopFocusMode={desktopFocusModeActive}
          onRegisterPendingSave={onRegisterPendingEditorSave}
          onBackToList={onBackToListClearingSelection}
          onOpenExecutionCenter={onOpenExecutionCenter}
          onToggleDesktopFocusMode={toggleDesktopFocusMode}
          aiAssistantOpenToken={noteAiAssistantOpenToken}
          shortcutSettings={shortcutSettings}
          companionAvailable={companionAvailable}
          beforeCompanionApply={beforeCompanionApply}
          onCompanionNotesChanged={onCompanionNotesChanged}
          onOpenCompanionNote={onOpenPluginNote}
          onSaved={handleStructuredMemoSaved}
        />
      ) : selectedMemo && selectedWhiteboardNote ? (
        <WhiteboardEditorPane
          key={selectedMemo.id}
          memo={selectedMemo}
          notebooks={notebooks}
          repository={repository}
          readOnly={isReadOnlyStructuredNote}
          desktopFocusMode={desktopFocusModeActive}
          onRegisterPendingSave={onRegisterPendingEditorSave}
          onBackToList={onBackToListClearingSelection}
          onOpenExecutionCenter={onOpenExecutionCenter}
          onToggleDesktopFocusMode={toggleDesktopFocusMode}
          onSaved={handleStructuredMemoSaved}
        />
      ) : selectedMemo && selectedInfographicNote ? (
        <InfographicEditorPane
          memo={selectedMemo}
          notebooks={notebooks}
          repository={repository}
          readOnly={isReadOnlyStructuredNote}
          desktopFocusMode={desktopFocusModeActive}
          onBackToList={onBackToListSimple}
          onOpenExecutionCenter={onOpenExecutionCenter}
          onToggleDesktopFocusMode={toggleDesktopFocusMode}
          aiAssistantOpenToken={noteAiAssistantOpenToken}
          shortcutSettings={shortcutSettings}
          companionAvailable={companionAvailable}
          beforeCompanionApply={beforeCompanionApply}
          onCompanionNotesChanged={onCompanionNotesChanged}
          onOpenCompanionNote={onOpenPluginNote}
          onSaved={handleStructuredMemoSaved}
        />
      ) : selectedMemo && selectedTableNote ? (
        <TableEditorPane
          searchFocusToken={noteSearchFocusToken}
          key={selectedMemo.id}
          memo={selectedMemo}
          notebooks={notebooks}
          repository={repository}
          readOnly={isReadOnlyStructuredNote}
          requestedViewId={selectedTableView?.memoId === selectedMemo.id ? selectedTableView.viewId : null}
          onSelectViewId={(viewId, options) => {
            if (options?.userInitiated) {
              onMarkUserUrlNavigation();
            }
            setSelectedTableView(viewId ? { memoId: selectedMemo.id, viewId } : null);
          }}
          aiAssistantOpenToken={noteAiAssistantOpenToken}
          shortcutSettings={shortcutSettings}
          companionAvailable={companionAvailable}
          beforeCompanionApply={beforeCompanionApply}
          onCompanionNotesChanged={onCompanionNotesChanged}
          onOpenCompanionNote={onOpenPluginNote}
          onBackToList={onBackToListSimple}
          onSaved={onSaveTableSnapshot}
          onOpenPage={onOpenRowPage}
        />
      ) : (
        <EditorPane
          rowTableLink={linkedRowTable}
          onCreatePoster={async (source, text) => {
            const { buildPosterDesign } = await import("@/lib/poster-design/templates");
            const poster = {
              ...await buildPosterDesign({
                id: "folio",
                title: (source.title ?? t("poster.defaultHeading")).slice(0, 160),
                subtitle: text.slice(0, 240),
                width: 1080,
                height: 1440,
                zh: prefersChineseContent(i18n.language),
              }),
              sourceMemoId: source.id,
            };
            await onCreatePosterMemo({
              notebookId: source.notebookId,
              title: `${source.title || t("poster.name")} · ${t("poster.name")}`,
              contentJson: markdownToDoc(posterFallbackMarkdown(poster)),
              contentMarkdown: serializePosterDocument(poster),
              tags: source.tags,
            });
          }}
          demoMode={demoMode}
          onOpenExecutionCenter={onOpenExecutionCenter}
          memo={selectedMemo}
          repository={repository}
          localDataScope={localDataScope}
          pluginHost={pluginHost}
          pluginNavigationRequest={pluginNavigationRequest}
          onOpenAiPrompts={onOpenAiPrompts}
          companionAvailable={companionAvailable}
          beforeCompanionApply={beforeCompanionApply}
          onCompanionNotesChanged={onCompanionNotesChanged}
          onOpenCompanionNote={onOpenPluginNote}
          desktopFocusMode={desktopFocusModeActive}
          onToggleDesktopFocusMode={toggleDesktopFocusMode}
          desktopFocusWidth={desktopFocusWidth}
          onChangeDesktopFocusWidth={setDesktopFocusWidth}
          noteProse={noteProse}
          mobileDefaultEditMemoId={createdMemoEditId}
          isTrashView={memoView === "trash"}
          readOnly={memoView === "shared"}
          sharedOwnerLabel={
            memoView === "shared" && selectedMemo && "owner" in selectedMemo
              ? ((selectedMemo as { owner: { username: string; displayName: string | null } }).owner.displayName ||
                (selectedMemo as { owner: { username: string; displayName: string | null } }).owner.username)
              : null
          }
          sharedNotebookName={
            memoView === "shared" && selectedMemo && "notebookName" in selectedMemo
              ? (selectedMemo as { notebookName?: string | null }).notebookName ?? null
              : null
          }
          notebooks={notebooks}
          isLoading={isMemoLoading}
          contentSearchQuery={search}
          searchFocusToken={noteSearchFocusToken}
          replaceFocusToken={noteReplaceFocusToken}
          aiAssistantOpenToken={noteAiAssistantOpenToken}
          saveAndSyncToken={noteSaveAndSyncToken}
          readingProtectionToggleToken={noteReadingProtectionToggleToken}
          editorModeToggleToken={noteEditorModeToggleToken}
          outlineToggleToken={noteOutlineToggleToken}
          titleFocusToken={noteTitleFocusToken}
          bodyFocusToken={noteBodyFocusToken}
          shortcutSettings={shortcutSettings}
          onSyncRequested={onSyncMemosManually}
          documentActionRequest={memoDocumentActionRequest}
          onDocumentActionConsumed={(requestId) => {
            setMemoDocumentActionRequest((current) => current?.id === requestId ? null : current);
          }}
          onOpenMemo={onOpenLinkedMemo}
          imageCompressionEnabled={imageCompressionEnabled}
          selectionActionBar={memoSelectionActionBar}
          onBackToList={onBackToListFromRichEditor}
          onSaved={async (memo) => {
            const movedNotebook = Boolean(selectedMemo && memo.id === selectedMemo.id && memo.notebookId !== selectedMemo.notebookId);
            await putLocalMemo(localDataScope, memo);
            cacheMemoDetail(queryClient, memo, memoView);
            updateMemoSummaryInLists(queryClient, memoToSummary(memo));
            if (movedNotebook) onEditorMemoNotebookChanged({ id: memo.id, notebookId: memo.notebookId });
            if (memo.rowPage && memo.title !== selectedMemo?.title) await onRunQueuedSync();
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: ["memos"], refetchType: "inactive" }),
              ...(search.trim()
                ? [
                    queryClient.invalidateQueries({
                      queryKey: [
                        "memos",
                        memoView,
                        selectedNotebookId,
                        search,
                        memoFilterMode,
                        memoSortMode,
                        selectedNotebookScopeIds,
                        selectedTag,
                      ],
                      exact: true,
                      refetchType: "active",
                    }),
                  ]
                : []),
              queryClient.invalidateQueries({ queryKey: ["notebooks"], refetchType: "inactive" }),
            ]);
          }}
          onDeleted={async (memoId) => {
            onDeleteMemo(memoId);
          }}
          onPermanentDeleted={async (memoId) => {
            setMemoDeleteConfirmation({ kind: "single", memoIds: [memoId], permanent: true });
          }}
          onRestored={onRestoreMemo}
          onMobileDefaultEditConsumed={onMobileDefaultEditConsumed}
          onSaveAsTemplate={onSaveAsTemplate}
          onDuplicateMemo={onDuplicateMemo}
          onOpenInNewWindow={noteWindowsAvailable && memoView === "notebook" ? onOpenMemoInNewWindow : undefined}
          onRegisterPendingSave={onRegisterPendingEditorSave}
        />
      )}
    </EditorPaneErrorBoundary>
  );
};
