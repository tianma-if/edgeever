import { lazy, Suspense } from "react";
import { useTranslation } from "react-i18next";
import type { PluginPanelOpenOptions } from "@edgeever/plugin-api";
import type { MemoSummary, Notebook, NotebookUpdateInput } from "@edgeever/shared";
import type {
  AppNoticeDialogState,
  MemoDeleteConfirmation,
  NotebookNameDialogState,
} from "@/lib/app-helpers";
import type { NoteImportController } from "@/lib/note-import/controller";
import type { EdgeEverPluginHost, RegisteredPluginPanel } from "@/lib/plugins/plugin-host";
import {
  acknowledgePluginTrustWarning,
  PLUGIN_TRUST_WARNING_COPY,
} from "@/lib/plugins/plugin-trust";
import type { EdgeEverRepository } from "@/lib/repository";
import type { DesktopMarkdownConflictAction, DesktopMarkdownOpenConflict } from "@/lib/desktop-markdown-open";
import { DeferredToolLoading } from "./DeferredToolLoading";
import { AppConfirmDialog, DesktopMarkdownConflictDialog, MemoDeleteConfirmDialog, NotebookNameDialog } from "./dialogs/ConfirmDialogs";

const NotebookAppearanceDialog = lazy(() =>
  import("./dialogs/NotebookAppearanceDialog").then((module) => ({ default: module.NotebookAppearanceDialog })),
);
const ShareMemoDialog = lazy(() =>
  import("./dialogs/ShareMemoDialog").then((module) => ({ default: module.ShareMemoDialog })),
);
const QuickMemoSwitcher = lazy(() =>
  import("./QuickMemoSwitcher").then((module) => ({ default: module.QuickMemoSwitcher })),
);
const PluginPanelDialog = lazy(() =>
  import("./plugins/PluginPanelDialog").then((module) => ({ default: module.PluginPanelDialog })),
);
const ThirdPartyImportDialog = lazy(() =>
  import("./settings/ThirdPartyImportDialog").then((module) => ({ default: module.ThirdPartyImportDialog })),
);

export type WorkspaceDialogsProps = {
  repository: EdgeEverRepository;
  pluginHost: EdgeEverPluginHost;
  notebooks: Notebook[];
  onOpenQuickSwitcherNotebook: (id: string) => void;
  quickSwitcherOpen: boolean;
  quickSwitcherQuery: string;
  onQuickSwitcherOpenChange: (open: boolean) => void;
  onQuickSwitcherQueryChange: (query: string) => void;
  onOpenQuickSwitcherMemo: (memo: MemoSummary) => void;
  memoDeleteConfirmation: MemoDeleteConfirmation | null;
  isDeletingMemo: boolean;
  onCancelMemoDelete: () => void;
  onConfirmMemoDelete: () => void;
  emptyTrashConfirmationOpen: boolean;
  isEmptyingTrash: boolean;
  onCancelEmptyTrash: () => void;
  onConfirmEmptyTrash: () => void;
  appearanceNotebook: Notebook | null;
  onCancelAppearanceNotebook: () => void;
  onSubmitAppearanceNotebook: (notebookId: string, appearance: NotebookUpdateInput) => Promise<void>;
  notebookNameDialog: NotebookNameDialogState | null;
  isSavingNotebookName: boolean;
  onCancelNotebookName: () => void;
  onSubmitNotebookName: (name: string) => void;
  notebookDeleteConfirmation: Notebook | null;
  isDeletingNotebook: boolean;
  onCancelDeleteNotebook: () => void;
  onConfirmDeleteNotebook: (notebookId: string) => void;
  appNoticeDialog: AppNoticeDialogState | null;
  onCloseAppNotice: () => void;
  onShowAppNotice: (dialog: AppNoticeDialogState) => void;
  desktopMarkdownConflict: DesktopMarkdownOpenConflict | null;
  isResolvingDesktopMarkdownConflict: boolean;
  onResolveDesktopMarkdownConflict: (action: DesktopMarkdownConflictAction) => void;
  onCancelDesktopMarkdownConflict: () => void;
  wechatImportFailureId: string | null;
  onClearWeChatImportFailure: () => void;
  pendingCatalogTrustPluginIds: string[];
  onClearPendingCatalogTrustPlugins: () => void;
  demoResetConfirmationOpen: boolean;
  isResettingDemo: boolean;
  onCancelDemoReset: () => void;
  onConfirmDemoReset: () => void;
  noteImportOpen: boolean;
  noteImport: NoteImportController;
  onOpenPluginNote: (memoId: string, notebookId: string) => void;
  listShareMemoId: string | null;
  onCloseListShareMemo: () => void;
  requestedPluginPanel: { panel: RegisteredPluginPanel; options?: PluginPanelOpenOptions } | null;
  onClosePluginPanel: () => void;
};

export const WorkspaceDialogs = ({
  repository,
  pluginHost,
  notebooks,
  onOpenQuickSwitcherNotebook,
  quickSwitcherOpen,
  quickSwitcherQuery,
  onQuickSwitcherOpenChange,
  onQuickSwitcherQueryChange,
  onOpenQuickSwitcherMemo,
  memoDeleteConfirmation,
  isDeletingMemo,
  onCancelMemoDelete,
  onConfirmMemoDelete,
  emptyTrashConfirmationOpen,
  isEmptyingTrash,
  onCancelEmptyTrash,
  onConfirmEmptyTrash,
  appearanceNotebook,
  onCancelAppearanceNotebook,
  onSubmitAppearanceNotebook,
  notebookNameDialog,
  isSavingNotebookName,
  onCancelNotebookName,
  onSubmitNotebookName,
  notebookDeleteConfirmation,
  isDeletingNotebook,
  onCancelDeleteNotebook,
  onConfirmDeleteNotebook,
  appNoticeDialog,
  onCloseAppNotice,
  onShowAppNotice,
  desktopMarkdownConflict,
  isResolvingDesktopMarkdownConflict,
  onResolveDesktopMarkdownConflict,
  onCancelDesktopMarkdownConflict,
  wechatImportFailureId,
  onClearWeChatImportFailure,
  pendingCatalogTrustPluginIds,
  onClearPendingCatalogTrustPlugins,
  demoResetConfirmationOpen,
  isResettingDemo,
  onCancelDemoReset,
  onConfirmDemoReset,
  noteImportOpen,
  noteImport,
  onOpenPluginNote,
  listShareMemoId,
  onCloseListShareMemo,
  requestedPluginPanel,
  onClosePluginPanel,
}: WorkspaceDialogsProps) => {
  const { t } = useTranslation();

  return (
    <>
      {quickSwitcherOpen && (
        <Suspense fallback={<DeferredToolLoading />}>
          <QuickMemoSwitcher
            notebooks={notebooks}
            onOpenNotebook={onOpenQuickSwitcherNotebook}
            open={quickSwitcherOpen}
            query={quickSwitcherQuery}
            repository={repository}
            onOpenChange={onQuickSwitcherOpenChange}
            onQueryChange={onQuickSwitcherQueryChange}
            onOpenMemo={onOpenQuickSwitcherMemo}
          />
        </Suspense>
      )}

      {memoDeleteConfirmation && (
        <MemoDeleteConfirmDialog
          confirmation={memoDeleteConfirmation}
          isDeleting={isDeletingMemo}
          onCancel={onCancelMemoDelete}
          onConfirm={onConfirmMemoDelete}
        />
      )}
      {emptyTrashConfirmationOpen && (
        <AppConfirmDialog
          title={t("workspaceDialogs.emptyTrashTitle")}
          description={t("workspaceDialogs.emptyTrashDescription")}
          confirmLabel={t("workspaceDialogs.emptyTrashConfirm")}
          closeOnBrowserBack={false}
          isWorking={isEmptyingTrash}
          tone="danger"
          onCancel={onCancelEmptyTrash}
          onConfirm={onConfirmEmptyTrash}
        />
      )}
      {appearanceNotebook && (
        <Suspense fallback={<DeferredToolLoading />}>
          <NotebookAppearanceDialog
            key={appearanceNotebook.id}
            notebook={appearanceNotebook}
            onCancel={onCancelAppearanceNotebook}
            onSubmit={async (appearance) => {
              await onSubmitAppearanceNotebook(appearanceNotebook.id, appearance);
              onCancelAppearanceNotebook();
            }}
          />
        </Suspense>
      )}
      {notebookNameDialog && (
        <NotebookNameDialog
          dialog={notebookNameDialog}
          isSaving={isSavingNotebookName}
          onCancel={onCancelNotebookName}
          onSubmit={onSubmitNotebookName}
        />
      )}
      {notebookDeleteConfirmation && (
        <AppConfirmDialog
          title={t("workspaceDialogs.deleteNotebookTitle", { name: notebookDeleteConfirmation.name })}
          description={t("workspaceDialogs.deleteNotebookDescription")}
          confirmLabel={t("common.delete")}
          closeOnBrowserBack={false}
          isWorking={isDeletingNotebook}
          tone="danger"
          onCancel={onCancelDeleteNotebook}
          onConfirm={() => onConfirmDeleteNotebook(notebookDeleteConfirmation.id)}
        />
      )}
      {appNoticeDialog && (
        <AppConfirmDialog
          title={appNoticeDialog.title}
          description={appNoticeDialog.description}
          confirmLabel={t("workspaceDialogs.ok")}
          closeOnBrowserBack={false}
          hideCancel
          tone="neutral"
          onCancel={onCloseAppNotice}
          onConfirm={onCloseAppNotice}
        />
      )}
      {desktopMarkdownConflict && (
        <DesktopMarkdownConflictDialog
          conflict={desktopMarkdownConflict}
          isWorking={isResolvingDesktopMarkdownConflict}
          onResolve={onResolveDesktopMarkdownConflict}
          onCancel={onCancelDesktopMarkdownConflict}
        />
      )}
      {wechatImportFailureId && (
        <AppConfirmDialog
          title={t("memoList.importWeChatFailedTitle")}
          description={t("memoList.importWeChatRetryHint")}
          confirmLabel={t("memoList.importWeChatRetry")}
          closeOnBrowserBack={false}
          tone="neutral"
          onCancel={onClearWeChatImportFailure}
          onConfirm={() => {
            const importId = wechatImportFailureId;
            onClearWeChatImportFailure();
            void Promise.resolve(window.edgeeverDesktop?.retryWeChatImport?.(importId) ?? false).then((retried) => {
              if (!retried) {
                onShowAppNotice({
                  title: t("memoList.importWeChatFailedTitle"),
                  description: t("memoList.importWeChatFailed"),
                });
              }
            }).catch(() => onShowAppNotice({
              title: t("memoList.importWeChatFailedTitle"),
              description: t("memoList.importWeChatFailed"),
            }));
          }}
        />
      )}
      {pendingCatalogTrustPluginIds.length > 0 ? (
        <AppConfirmDialog
          title={t(PLUGIN_TRUST_WARNING_COPY.titleKey)}
          description={t(PLUGIN_TRUST_WARNING_COPY.descriptionKey)}
          confirmLabel={t(PLUGIN_TRUST_WARNING_COPY.confirmLabelKey)}
          closeOnBrowserBack={false}
          tone="neutral"
          onCancel={onClearPendingCatalogTrustPlugins}
          onConfirm={() => {
            const pluginIds = pendingCatalogTrustPluginIds;
            acknowledgePluginTrustWarning();
            onClearPendingCatalogTrustPlugins();
            void Promise.all(pluginIds.map((pluginId) => pluginHost.setEnabled(pluginId, true).catch(() => undefined)));
          }}
        />
      ) : null}
      {demoResetConfirmationOpen && (
        <AppConfirmDialog
          title={t("demo.resetTitle")}
          description={t("demo.resetDescription")}
          confirmLabel={t("demo.resetConfirm")}
          cancelLabel={t("common.cancel")}
          isWorking={isResettingDemo}
          tone="primary"
          onCancel={onCancelDemoReset}
          onConfirm={onConfirmDemoReset}
        />
      )}
      {noteImportOpen && (
        <Suspense fallback={null}>
          <ThirdPartyImportDialog controller={noteImport} onOpenMemo={onOpenPluginNote} />
        </Suspense>
      )}
      {listShareMemoId && (
        <Suspense fallback={<DeferredToolLoading />}>
          <ShareMemoDialog
            memoId={listShareMemoId}
            open
            onOpenChange={(open) => { if (!open) onCloseListShareMemo(); }}
          />
        </Suspense>
      )}
      {requestedPluginPanel && (
        <Suspense fallback={<DeferredToolLoading />}>
          <PluginPanelDialog
            host={pluginHost}
            panel={requestedPluginPanel.panel}
            options={requestedPluginPanel.options}
            onClose={onClosePluginPanel}
          />
        </Suspense>
      )}
    </>
  );
};
