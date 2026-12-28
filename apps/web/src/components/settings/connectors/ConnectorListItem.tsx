import type { ConnectorManifest } from "@edgeever/connectors";
import type {
  ConnectorBindingSummary,
  ConnectorRecordSummary,
  ConnectorRunSummary,
  Notebook,
} from "@edgeever/shared";
import {
  ArrowLeftRight,
  Clock,
  FolderOpen,
  FolderSearch,
  Loader2,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { canExecuteConnectorHere, isDesktopOnlyConnector } from "@/lib/connector-runner";
import { ConnectorProviderIcon } from "../ConnectorProviderIcon";
import {
  formatConnectorScheduleLabel,
  pickBilingualText,
} from "./connector-form-helpers";

export function ConnectorEmptyState({
  manifests,
  demoMode,
  useZhContent,
  onSelectProvider,
}: {
  manifests: ConnectorManifest[];
  demoMode: boolean;
  useZhContent: boolean;
  onSelectProvider: (providerId: string) => void;
}) {
  const { t } = useTranslation();
  if (manifests.length === 0) {
    return (
      <div className="space-y-1.5 rounded-lg border border-dashed border-slate-200 bg-slate-50/40 p-6 text-center">
        <p className="text-xs font-medium text-slate-900">{t("connectors.noProvidersTitle")}</p>
        <p className="mx-auto max-w-md text-xs leading-relaxed text-slate-500">
          {t("connectors.noProvidersDescription")}
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-4 rounded-lg border border-dashed border-slate-200 bg-slate-50/40 p-5">
      <div className="space-y-1 text-center">
        <p className="text-xs font-medium text-slate-900">{t("connectors.emptyTitle")}</p>
        <p className="text-xs text-slate-500">{t("connectors.emptyDescription")}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {manifests.map((manifest) => (
          <button
            key={manifest.id}
            type="button"
            disabled={demoMode}
            onClick={() => onSelectProvider(manifest.id)}
            className="flex flex-col items-start gap-2 rounded-lg border border-slate-200 bg-card p-3.5 text-left transition hover:border-slate-400 disabled:opacity-50"
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200/80 bg-slate-50/60">
                <ConnectorProviderIcon
                  providerId={manifest.id}
                  category={manifest.category}
                  className="size-5"
                />
              </span>
              {isDesktopOnlyConnector(manifest) ? (
                <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-normal text-slate-600">
                  {t("connectors.runtime.desktopOnly")}
                </span>
              ) : null}
            </div>
            <div className="space-y-1">
              <span className="block text-xs font-medium text-slate-900">
                {pickBilingualText(useZhContent, manifest.name, manifest.nameZh)}
              </span>
              <span className="block text-[11px] leading-relaxed text-slate-500">
                {pickBilingualText(useZhContent, manifest.description, manifest.descriptionZh)}
              </span>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

export type ConnectorListItemProps = {
  connector: ConnectorRecordSummary;
  manifest?: ConnectorManifest;
  notebooks: Notebook[];
  demoMode: boolean;
  useZhContent: boolean;
  isTesting: boolean;
  runningBindingId: string | null;
  deletingConnector: boolean;
  deletingBinding: boolean;
  onBrowse: (connector: ConnectorRecordSummary) => void;
  onTest: (connector: ConnectorRecordSummary) => void;
  onEditConnector: (connector: ConnectorRecordSummary) => void;
  onRequestDeleteConnector: (connector: ConnectorRecordSummary) => void;
  onCreateBinding: (
    connector: ConnectorRecordSummary,
    options?: {
      onboarding?: boolean;
      verifiedAccount?: string | null;
      desktopPending?: boolean;
    },
  ) => void;
  onRunBinding: (connector: ConnectorRecordSummary, binding: ConnectorBindingSummary) => void;
  onEditBinding: (connector: ConnectorRecordSummary, binding: ConnectorBindingSummary) => void;
  onRequestDeleteBinding: (connector: ConnectorRecordSummary, binding: ConnectorBindingSummary) => void;
};

export function ConnectorListItem({
  connector,
  manifest,
  notebooks,
  demoMode,
  useZhContent,
  isTesting,
  runningBindingId,
  deletingConnector,
  deletingBinding,
  onBrowse,
  onTest,
  onEditConnector,
  onRequestDeleteConnector,
  onCreateBinding,
  onRunBinding,
  onEditBinding,
  onRequestDeleteBinding,
}: ConnectorListItemProps) {
  const { t } = useTranslation();
  const executableHere = manifest ? canExecuteConnectorHere(manifest) : false;
  const providerLabel = manifest
    ? pickBilingualText(useZhContent, manifest.name, manifest.nameZh)
    : connector.providerId;
  const showProviderBadge =
    connector.name.trim().toLowerCase() !== providerLabel.trim().toLowerCase();
  const canBrowse = Boolean(manifest?.capabilities.includes("browse") && executableHere);
  const statusBadgeClass = connector.status === "connected"
    ? "border-slate-300 bg-slate-100 text-slate-800"
    : connector.status === "error"
      ? "border-rose-200/80 bg-rose-50 text-rose-700"
      : "border-slate-200 bg-slate-50 text-slate-500";
  const statusDotClass = connector.status === "connected"
    ? "bg-slate-700"
    : connector.status === "error"
      ? "bg-rose-500"
      : "bg-slate-400";

  return (
    <section className="overflow-hidden rounded-lg border border-slate-200 bg-card">
      <div className="flex items-start justify-between gap-3 px-4 py-3.5">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200/80 bg-slate-50/60">
            <ConnectorProviderIcon
              providerId={connector.providerId}
              category={manifest?.category}
              className="size-5"
            />
          </span>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="truncate text-sm font-medium text-slate-900">{connector.name}</span>
              {showProviderBadge ? (
                <span className="rounded-md border border-slate-200/80 bg-slate-50 px-1.5 py-0.5 text-[11px] font-normal leading-none text-slate-600">
                  {providerLabel}
                </span>
              ) : null}
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-normal leading-none ${statusBadgeClass}`}
              >
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass}`} />
                {t(`connectors.status.${connector.status}`)}
              </span>
              {!connector.isEnabled ? (
                <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-normal leading-none text-slate-500">
                  {t("connectors.disabledBadge")}
                </span>
              ) : null}
              {!manifest ? (
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-normal leading-none text-amber-800">
                  {t("connectors.providerUnavailableBadge")}
                </span>
              ) : null}
              {manifest && isDesktopOnlyConnector(manifest) ? (
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-normal leading-none text-slate-600">
                  {t("connectors.runtime.desktopOnly")}
                </span>
              ) : null}
            </div>
            <p className="truncate text-xs text-slate-500">
              {connector.accountLabel
                ? t("connectors.accountLabel", { label: connector.accountLabel })
                : (manifest ? pickBilingualText(useZhContent, manifest.description, manifest.descriptionZh) : "")}
            </p>
            {connector.lastError ? (
              <p className="break-words text-xs text-rose-600">{connector.lastError}</p>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {canBrowse ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-1.5 px-2.5 text-xs font-normal"
              disabled={demoMode}
              onClick={() => onBrowse(connector)}
            >
              <FolderSearch className="h-3.5 w-3.5" />
              <span>{t("connectors.browse.action")}</span>
            </Button>
          ) : null}
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8 text-slate-500 hover:text-slate-900"
                    disabled={isTesting}
                    aria-label={t("connectors.moreActions")}
                  >
                    {isTesting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <MoreHorizontal className="h-4 w-4" />
                    )}
                  </Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="bottom">{t("connectors.moreActions")}</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                disabled={!executableHere || isTesting}
                onSelect={() => onTest(connector)}
              >
                <RefreshCw className="mr-2 h-3.5 w-3.5" />
                {t("connectors.test")}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={demoMode}
                onSelect={() => onEditConnector(connector)}
              >
                <Pencil className="mr-2 h-3.5 w-3.5" />
                {t("common.edit")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                className="text-rose-600 focus:text-rose-700"
                disabled={demoMode || deletingConnector}
                onSelect={() => onRequestDeleteConnector(connector)}
              >
                <Trash2 className="mr-2 h-3.5 w-3.5" />
                {t("common.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Bindings sub-section */}
      <div className="border-t border-slate-100 bg-slate-50/40">
        <div className="flex items-center justify-between gap-2 px-4 py-2">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-normal text-slate-500">
              {t("connectors.bindings.title")}
            </span>
            <span className="rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[11px] leading-none text-slate-600">
              {connector.bindings.length}
            </span>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 gap-1 px-2 text-xs font-normal text-slate-600 hover:text-slate-900"
            disabled={demoMode || notebooks.length === 0}
            onClick={() => onCreateBinding(connector)}
          >
            <Plus className="h-3.5 w-3.5" />
            {t("connectors.bindings.add")}
          </Button>
        </div>

        {connector.bindings.length === 0 ? (
          <div className="px-4 pb-3.5 pt-0.5">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-slate-200 bg-card px-3 py-2.5">
              <p className="text-xs text-slate-500">{t("connectors.bindings.empty")}</p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 bg-card text-xs font-normal"
                disabled={demoMode || notebooks.length === 0}
                onClick={() => onCreateBinding(connector, {
                  onboarding: connector.status === "connected",
                  verifiedAccount: connector.accountLabel ?? connector.name,
                  desktopPending: Boolean(manifest && isDesktopOnlyConnector(manifest) && !executableHere),
                })}
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                {t("connectors.onboarding.configureAndSync")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-slate-200/60 border-t border-slate-100 bg-card/70">
            {connector.bindings.map((binding) => {
              const nb = notebooks.find((item) => item.id === binding.notebookId);
              const isRunningBinding = runningBindingId === binding.id;
              const directionLabel = binding.direction === "bidirectional"
                ? t("connectors.bindings.directionBadgeBidirectional")
                : binding.direction === "push"
                  ? t("connectors.bindings.directionBadgePush")
                  : t("connectors.bindings.directionBadgePull");
              const showZeroItemsBadge = Boolean(
                binding.lastRun
                && binding.lastRun.status === "succeeded"
                && binding.lastRun.itemsFetched === 0
                && binding.lastRun.itemsCreated === 0
                && binding.lastRun.itemsUpdated === 0
                && binding.lastRun.itemsPushed === 0
                && binding.lastRun.itemsSkipped === 0,
              );

              return (
                <div
                  key={binding.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:flex-nowrap"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-medium text-slate-900">
                        {binding.name}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100/80 px-1.5 py-0.5 text-[11px] font-normal leading-none text-slate-700">
                        {binding.direction === "bidirectional" ? (
                          <ArrowLeftRight className="h-2.5 w-2.5 text-slate-500" />
                        ) : null}
                        {directionLabel}
                      </span>
                      {nb ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-slate-200/80 bg-card px-1.5 py-0.5 text-[11px] font-normal leading-none text-slate-600">
                          <FolderOpen className="h-2.5 w-2.5 text-slate-400" />
                          {nb.name}
                        </span>
                      ) : null}
                      {binding.scheduleCron ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-slate-200/80 bg-card px-1.5 py-0.5 text-[11px] font-normal leading-none text-slate-600">
                          <Clock className="h-2.5 w-2.5 text-slate-400" />
                          {formatConnectorScheduleLabel(binding.scheduleCron, t)}
                        </span>
                      ) : null}
                      {!binding.isEnabled ? (
                        <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-normal leading-none text-slate-500">
                          {t("connectors.disabledBadge")}
                        </span>
                      ) : null}
                      {binding.lastRun && binding.lastRun.itemsConflicted > 0 ? (
                        <span className="rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-normal leading-none text-rose-700">
                          {binding.lastRun.itemsConflicted} {t("connectors.pushDialog.statusConflict")}
                        </span>
                      ) : null}
                      {showZeroItemsBadge ? (
                        <span className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-normal leading-none text-amber-800">
                          {t("connectors.bindings.zeroItemsBadge")}
                        </span>
                      ) : null}
                    </div>
                    <p className="truncate text-[11px] text-slate-500">
                      {binding.lastSyncedAt
                        ? t("connectors.bindings.lastSynced", { time: new Date(binding.lastSyncedAt).toLocaleString() })
                        : t("connectors.bindings.neverSynced")}
                      {binding.lastRun?.status === "failed" && binding.lastRun.errorMessage ? (
                        <span className="text-rose-600"> · {binding.lastRun.errorMessage}</span>
                      ) : null}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 gap-1 px-2.5 text-xs font-normal"
                      disabled={demoMode || !executableHere || isRunningBinding}
                      onClick={() => onRunBinding(connector, binding)}
                    >
                      {isRunningBinding ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Play className="h-3 w-3" />
                      )}
                      <span>{t("connectors.bindings.runNow")}</span>
                    </Button>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          className="text-slate-500 hover:text-slate-900"
                          disabled={demoMode}
                          aria-label={t("common.edit")}
                          onClick={() => onEditBinding(connector, binding)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom">{t("common.edit")}</TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          size="icon-sm"
                          variant="ghost"
                          className="text-slate-400 hover:text-rose-600"
                          disabled={demoMode || deletingBinding}
                          aria-label={t("common.delete")}
                          onClick={() => onRequestDeleteBinding(connector, binding)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom">{t("common.delete")}</TooltipContent>
                    </Tooltip>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

export function ConnectorRecentRunsPanel({
  recentRuns,
  connectors,
}: {
  recentRuns: ConnectorRunSummary[];
  connectors: ConnectorRecordSummary[];
}) {
  const { t } = useTranslation();
  return (
    <section className="overflow-hidden rounded-lg border border-slate-200 bg-card">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/40 px-4 py-2">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-normal text-slate-600">{t("connectors.recentRuns")}</span>
          <span className="rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[11px] leading-none text-slate-600">
            {recentRuns.length}
          </span>
        </div>
      </div>
      {recentRuns.length === 0 ? (
        <p className="px-4 py-4 text-xs text-slate-400">{t("connectors.noRuns")}</p>
      ) : (
        <div className="max-h-60 divide-y divide-slate-100 overflow-y-auto">
          {recentRuns.map((run) => {
            const connector = connectors.find((item) => item.id === run.connectorId);
            const runStatusClass = run.status === "succeeded"
              ? "border-slate-300 bg-slate-100 text-slate-800"
              : run.status === "failed"
                ? "border-rose-200/80 bg-rose-50 text-rose-700"
                : "border-slate-200 bg-slate-50 text-slate-600";
            return (
              <div
                key={run.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-normal leading-none ${runStatusClass}`}
                  >
                    {t(`connectors.runStatus.${run.status}`)}
                  </span>
                  <span className="truncate font-medium text-slate-800">
                    {connector?.name ?? run.connectorId}
                  </span>
                  <span className="shrink-0 text-[11px] text-slate-400">
                    {t(`connectors.runTrigger.${run.triggerType}`)}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500">
                  {run.errorMessage ? (
                    <span className="text-rose-600">{run.errorMessage}</span>
                  ) : run.itemsConflicted > 0 ? (
                    t("connectors.runCountsWithConflicts", {
                      fetched: run.itemsFetched,
                      created: run.itemsCreated,
                      updated: run.itemsUpdated,
                      pushed: run.itemsPushed,
                      conflicted: run.itemsConflicted,
                    })
                  ) : (
                    t("connectors.runCounts", {
                      fetched: run.itemsFetched,
                      created: run.itemsCreated,
                      updated: run.itemsUpdated,
                      pushed: run.itemsPushed,
                      skipped: run.itemsSkipped,
                    })
                  )}
                  {" · "}
                  {new Date(run.startedAt).toLocaleString()}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
