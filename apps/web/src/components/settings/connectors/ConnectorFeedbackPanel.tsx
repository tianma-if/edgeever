import type { ConnectorManifest } from "@edgeever/connectors";
import type { ConnectorBindingSummary, ConnectorRecordSummary } from "@edgeever/shared";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  FolderOpen,
  FolderSearch,
  Info,
  Loader2,
  Monitor,
  Play,
  RefreshCw,
  X,
  XCircle,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { canExecuteConnectorHere } from "@/lib/connector-runner";
import { getZeroResultTroubleshootingKeys } from "@/lib/connector-setup";
import type { ConnectorFeedbackState } from "./connector-form-helpers";

export type ConnectorFeedbackPanelProps = {
  feedback: ConnectorFeedbackState | null;
  connectors: ConnectorRecordSummary[];
  manifestById: Map<string, ConnectorManifest>;
  demoMode: boolean;
  runningBindingId: string | null;
  getNotebookName: (notebookId: string) => string;
  onDismiss: () => void;
  onRunBinding: (
    connector: ConnectorRecordSummary,
    binding: ConnectorBindingSummary,
    options?: {
      isInitialSync?: boolean;
      pullOnly?: boolean;
      ignoreCursor?: boolean;
    },
  ) => void;
  onEditBinding: (connector: ConnectorRecordSummary, binding: ConnectorBindingSummary) => void;
  onEditConnector: (connector: ConnectorRecordSummary) => void;
  onOpenBrowse: (connector: ConnectorRecordSummary) => void;
  onOpenMemo?: (memoId: string, notebookId: string) => void;
  onOpenNotebook?: (notebookId: string) => void;
};

export function ConnectorFeedbackPanel({
  feedback,
  connectors,
  manifestById,
  demoMode,
  runningBindingId,
  getNotebookName,
  onDismiss,
  onRunBinding,
  onEditBinding,
  onEditConnector,
  onOpenBrowse,
  onOpenMemo,
  onOpenNotebook,
}: ConnectorFeedbackPanelProps) {
  const { t } = useTranslation();
  if (!feedback) return null;

  const dismissButton = feedback.kind !== "running" ? (
    <Button
      type="button"
      size="icon"
      variant="ghost"
      className="h-6 w-6 shrink-0 text-current/70 hover:text-current"
      aria-label={t("common.close")}
      onClick={onDismiss}
    >
      <X className="h-3.5 w-3.5" />
    </Button>
  ) : null;

  if (feedback.kind === "notice") {
    const toneClass = feedback.tone === "error"
      ? "border-rose-200 bg-rose-50 text-rose-700"
      : "border-slate-200 bg-slate-50 text-slate-800";
    return (
      <div className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${toneClass}`}>
        <div className="flex min-w-0 items-center gap-2">
          {feedback.tone === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : feedback.tone === "info" ? (
            <Info className="h-4 w-4 shrink-0" />
          ) : (
            <XCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
        {dismissButton}
      </div>
    );
  }

  const latestConnector = connectors.find((item) => item.id === feedback.connector.id) ?? feedback.connector;
  const latestBinding = "binding" in feedback && feedback.binding
    ? (latestConnector.bindings.find((item) => item.id === feedback.binding?.id) ?? feedback.binding)
    : undefined;
  const manifest = manifestById.get(latestConnector.providerId);
  const executableHere = manifest ? canExecuteConnectorHere(manifest) : false;
  const canBrowse = Boolean(manifest?.capabilities.includes("browse") && executableHere);
  const notebookName = latestBinding ? getNotebookName(latestBinding.notebookId) : "";

  if (feedback.kind === "running") {
    return (
      <div className="space-y-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-700">
        <div className="flex items-center gap-2 font-medium text-slate-900">
          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
          <span>
            {feedback.isInitialSync
              ? t("connectors.feedback.initialSyncRunning", {
                connector: latestConnector.name,
                notebook: notebookName,
              })
              : t("connectors.feedback.syncRunning", {
                connector: latestConnector.name,
                notebook: notebookName,
              })}
          </span>
        </div>
        {feedback.pullOnly && latestBinding?.direction === "bidirectional" ? (
          <p className="pl-6 text-[11px] text-slate-500">
            {t("connectors.feedback.safePullOnlyNote")}
          </p>
        ) : null}
      </div>
    );
  }

  if (feedback.kind === "desktop-pending") {
    return (
      <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2">
            <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div className="space-y-1">
              <p className="font-medium">
                {latestBinding
                  ? t("connectors.feedback.desktopPendingBindingTitle", { connector: latestConnector.name })
                  : t("connectors.feedback.desktopPendingConnectorTitle", { connector: latestConnector.name })}
              </p>
              <p className="text-[11px] leading-relaxed text-amber-800">
                {t("connectors.feedback.desktopPendingDescription")}
              </p>
            </div>
          </div>
          {dismissButton}
        </div>
        {latestBinding && onOpenNotebook ? (
          <div className="flex flex-wrap items-center gap-2 pl-6">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 bg-background text-xs"
              onClick={() => onOpenNotebook(latestBinding.notebookId)}
            >
              <FolderOpen className="mr-1.5 h-3.5 w-3.5" />
              {t("connectors.feedback.openNotebook", { notebook: notebookName })}
            </Button>
          </div>
        ) : null}
      </div>
    );
  }

  if (feedback.kind === "push-skipped" && latestBinding) {
    return (
      <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-800">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" />
            <div className="space-y-1">
              <p className="font-medium">{t("connectors.feedback.pushSkippedTitle")}</p>
              <p className="text-[11px] leading-relaxed text-slate-600">
                {t("connectors.feedback.pushSkippedDescription", { notebook: notebookName })}
              </p>
            </div>
          </div>
          {dismissButton}
        </div>
        <div className="flex flex-wrap items-center gap-2 pl-6">
          {executableHere && !demoMode ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 bg-background text-xs"
              disabled={runningBindingId === latestBinding.id}
              onClick={() => onRunBinding(latestConnector, latestBinding, { isInitialSync: false, pullOnly: false })}
            >
              <Play className="mr-1.5 h-3 w-3" />
              {t("connectors.bindings.runNow")}
            </Button>
          ) : null}
          {onOpenNotebook ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="h-7 text-xs"
              onClick={() => onOpenNotebook(latestBinding.notebookId)}
            >
              <FolderOpen className="mr-1.5 h-3.5 w-3.5" />
              {t("connectors.feedback.openNotebook", { notebook: notebookName })}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  if (feedback.kind === "sync-error" && latestBinding) {
    return (
      <div className="space-y-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-800">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <div className="min-w-0 space-y-1">
              <p className="font-medium">
                {feedback.isInitialSync
                  ? t("connectors.feedback.initialSyncFailedTitle")
                  : t("connectors.feedback.syncFailedTitle")}
              </p>
              <p className="break-words text-[11px] leading-relaxed text-rose-700">{feedback.message}</p>
            </div>
          </div>
          {dismissButton}
        </div>
        <div className="flex flex-wrap items-center gap-2 pl-6">
          {executableHere && !demoMode ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 bg-background text-xs"
              disabled={runningBindingId === latestBinding.id}
              onClick={() =>
                onRunBinding(latestConnector, latestBinding, {
                  isInitialSync: feedback.isInitialSync,
                  pullOnly: feedback.pullOnly,
                  ignoreCursor: feedback.isInitialSync,
                })
              }
            >
              <RefreshCw className="mr-1.5 h-3 w-3" />
              {t("connectors.feedback.retrySync")}
            </Button>
          ) : null}
          {!demoMode ? (
            <>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => onEditBinding(latestConnector, latestBinding)}
              >
                {t("connectors.feedback.editBinding")}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => onEditConnector(latestConnector)}
              >
                {t("connectors.feedback.editConnector")}
              </Button>
            </>
          ) : null}
        </div>
      </div>
    );
  }

  if (feedback.kind === "sync-result" && latestBinding) {
    const { outcome } = feedback;
    if (outcome.kind === "empty") {
      const tips = getZeroResultTroubleshootingKeys(latestConnector.providerId, latestBinding.config);
      return (
        <div className="space-y-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div className="min-w-0 space-y-1">
                <p className="font-medium">
                  {outcome.emptyKind === "initial-empty"
                    ? t("connectors.feedback.emptyInitialTitle", { connector: latestConnector.name })
                    : t("connectors.feedback.emptySubsequentTitle", { connector: latestConnector.name })}
                </p>
                <p className="text-[11px] leading-relaxed text-amber-800">
                  {t("connectors.feedback.emptySubtitle", { notebook: notebookName })}
                </p>
              </div>
            </div>
            {dismissButton}
          </div>
          <ul className="list-disc space-y-1 pl-10 text-[11px] leading-relaxed text-amber-800">
            {tips.map((tipKey) => (
              <li key={tipKey}>{t(tipKey)}</li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-2 pl-6">
            {executableHere && !demoMode ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 bg-background text-xs"
                disabled={runningBindingId === latestBinding.id}
                onClick={() =>
                  onRunBinding(latestConnector, latestBinding, {
                    isInitialSync: true,
                    pullOnly: feedback.pullOnly || latestBinding.direction !== "push",
                    ignoreCursor: true,
                  })
                }
              >
                <RefreshCw className="mr-1.5 h-3 w-3" />
                {t("connectors.feedback.retrySync")}
              </Button>
            ) : null}
            {!demoMode ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => onEditBinding(latestConnector, latestBinding)}
              >
                {t("connectors.feedback.editBinding")}
              </Button>
            ) : null}
            {canBrowse && !demoMode ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => onOpenBrowse(latestConnector)}
              >
                <FolderSearch className="mr-1.5 h-3.5 w-3.5" />
                {t("connectors.browse.action")}
              </Button>
            ) : null}
          </div>
        </div>
      );
    }

    if (outcome.kind === "conflict") {
      return (
        <div className="space-y-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-800">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 items-start gap-2">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{t("connectors.syncCompletedWithConflicts", { conflicted: outcome.conflictedCount })}</span>
            </div>
            {dismissButton}
          </div>
          <div className="flex flex-wrap items-center gap-2 pl-6">
            {outcome.primaryMemoId && onOpenMemo ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 bg-background text-xs"
                onClick={() => onOpenMemo(outcome.primaryMemoId!, latestBinding.notebookId)}
              >
                <ArrowUpRight className="mr-1.5 h-3.5 w-3.5" />
                {t("connectors.feedback.viewPulledNote")}
              </Button>
            ) : null}
            {onOpenNotebook ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => onOpenNotebook(latestBinding.notebookId)}
              >
                <FolderOpen className="mr-1.5 h-3.5 w-3.5" />
                {t("connectors.feedback.openNotebook", { notebook: notebookName })}
              </Button>
            ) : null}
          </div>
        </div>
      );
    }

    const isBidirectionalOrPush =
      latestBinding.direction === "bidirectional" ||
      latestBinding.direction === "push" ||
      outcome.pushedCount > 0;
    const summaryText = outcome.kind === "unchanged"
      ? t("connectors.feedback.unchangedSummary", { skipped: outcome.skippedCount, notebook: notebookName })
      : feedback.isInitialSync && outcome.kind === "imported"
        ? t("connectors.feedback.initialSyncSuccess", {
          created: outcome.createdCount,
          updated: outcome.updatedCount,
          notebook: notebookName,
        })
        : isBidirectionalOrPush && !feedback.pullOnly
          ? t("connectors.syncCompletedFull", {
            created: outcome.createdCount,
            updated: outcome.updatedCount,
            pushed: outcome.pushedCount,
            skipped: outcome.skippedCount,
            conflicted: outcome.conflictedCount,
          })
          : t("connectors.syncCompleted", {
            created: outcome.createdCount,
            updated: outcome.updatedCount,
            skipped: outcome.skippedCount,
          });

    return (
      <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-900">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-start gap-2">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-slate-700" />
            <div className="space-y-1">
              <p className="font-medium">{summaryText}</p>
              {feedback.pullOnly && latestBinding.direction === "bidirectional" ? (
                <p className="text-[11px] text-slate-600">
                  {t("connectors.feedback.safePullOnlyCompletedNote")}
                </p>
              ) : null}
            </div>
          </div>
          {dismissButton}
        </div>
        {(outcome.primaryMemoId && onOpenMemo) || onOpenNotebook ? (
          <div className="flex flex-wrap items-center gap-2 pl-6">
            {outcome.primaryMemoId && onOpenMemo ? (
              <Button
                type="button"
                size="sm"
                variant="solid"
                className="h-7 text-xs"
                onClick={() => onOpenMemo(outcome.primaryMemoId!, latestBinding.notebookId)}
              >
                <ArrowUpRight className="mr-1.5 h-3.5 w-3.5" />
                {t("connectors.feedback.viewPulledNote")}
              </Button>
            ) : null}
            {onOpenNotebook ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 bg-background text-xs"
                onClick={() => onOpenNotebook(latestBinding.notebookId)}
              >
                <FolderOpen className="mr-1.5 h-3.5 w-3.5" />
                {t("connectors.feedback.openNotebook", { notebook: notebookName })}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  }

  return null;
}
