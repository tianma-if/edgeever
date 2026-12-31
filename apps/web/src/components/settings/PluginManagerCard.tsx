import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowUpDown, BookOpen, CalendarClock, Download, ExternalLink, History, Link2, LoaderCircle, Play, Puzzle, RefreshCw, ScrollText, Search, Settings2, Trash2, Upload } from "lucide-react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { guardedPollInterval } from "@/lib/poll-guard";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { EdgeEverPluginHost, InstalledExtension, RegisteredPluginCommand } from "@/lib/plugins/plugin-host";
import {
  getUnsupportedExtensionPlatformNoticeKey,
  isPlatformMismatchErrorMessage,
} from "@/lib/plugins/plugin-host-helpers";
import { PluginCatalogCard } from "@/components/plugins/PluginCatalogCard";
import { PluginAiRuntimeNotice } from "@/components/plugins/PluginAiRuntimeNotice";
import { communityRegistryInstanceKey, loadDisplayPluginMarketplace } from "@/lib/plugins/community-registry";
import {
  PLUGIN_MARKETPLACE_REFRESH_INTERVAL_MS,
  pluginMarketplaceCacheController,
  pluginMarketplaceQueryKey,
  pluginMarketplaceStatsQueryKey,
} from "@/lib/plugins/plugin-marketplace-cache";
import {
  COMMUNITY_PLUGINS_REPOSITORY_URL,
  COMMUNITY_PLUGINS_README_URL,
  communityPluginSubmissionPrUrl,
  missingSubmissionDraftFields,
  precheckCommunityPluginSubmission,
  type CommunityPluginSubmissionPrecheckResult,
} from "@/lib/plugins/community-plugin-submission";
import { GitHubMark } from "@/components/GitHubRepositoryLink";
import { applyPluginUpdate, checkPluginUpdates, type PluginUpdateInfo } from "@/lib/plugins/plugin-updates";
import { PluginUpdateDialog } from "@/components/plugins/PluginUpdateDialog";
import { PluginSettingsSection } from "@/components/plugins/PluginSettingsSection";
import { PluginLogsSection } from "@/components/plugins/PluginLogsSection";
import {
  buildPluginCatalogItems,
  canReplaceWithVerifiedMarketplace,
  getPluginCatalogAuthor,
  getPluginCatalogDescription,
  getPluginCatalogName,
  getPluginCatalogRepositoryUrl,
  getPluginCatalogSourceKey,
  getPluginCatalogVersion,
  sortPluginCatalogItems,
  type PluginCatalogItem,
  type PluginCatalogSort,
} from "@/lib/plugins/plugin-catalog";
import {
  formatPluginDownloads,
  formatPluginUpdatedAt,
  loadPluginMarketplaceStats,
  readCachedPluginMarketplaceStats,
  type PluginStatsEntry,
} from "@/lib/plugins/plugin-stats";
import type { MarketplaceRevocation } from "@edgeever/plugin-api";
import { getPluginDetailPage, getPluginDetailPath, hasPluginLogs, hasPluginSettings, isPluginCardCommand, type PluginDetailPage } from "@/lib/plugins/plugin-navigation";
import type { ScheduledTask } from "@edgeever/shared";
import { api, getOrCreateClientDeviceId } from "@/lib/api";
import { BETA_BADGE_CLASSNAME } from "@/lib/workspace-ui";
import { ScheduledTaskRunHistoryDialog } from "@/components/execution/ScheduledTaskRunHistoryDialog";
import { AppConfirmDialog } from "@/components/dialogs/ConfirmDialogs";
import { prefersChineseContent } from "@/lib/bilingual-content-locale";
import {
  acknowledgePluginTrustWarning,
  hasAcknowledgedPluginTrustWarning,
  PLUGIN_TRUST_WARNING_COPY,
  shouldRequestPluginTrustAcknowledgement,
} from "@/lib/plugins/plugin-trust";

const PLUGIN_CARD_GRID_CLASS_NAME = "grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3";

const LegacyManualScheduledTasksSection = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const deviceId = window.edgeeverDesktop?.isAvailable ? getOrCreateClientDeviceId() : null;
  const [message, setMessage] = useState<string | null>(null);
  const [historyTask, setHistoryTask] = useState<ScheduledTask | null>(null);
  const tasksQuery = useQuery({
    queryKey: ["scheduled-tasks", deviceId],
    queryFn: () => api.listScheduledTasks(deviceId ?? undefined),
    enabled: Boolean(deviceId),
    refetchInterval: (query) => guardedPollInterval(60_000, query.state.error),
  });

  if (!deviceId) return null;

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["scheduled-tasks"] });
  };
  const updateTask = async (taskId: string, isEnabled: boolean) => {
    setMessage(null);
    try {
      await api.updateScheduledTask(taskId, { isEnabled });
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };
  const deleteTask = async (taskId: string) => {
    setMessage(null);
    try {
      await api.deleteScheduledTask(taskId);
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    }
  };

  const tasks = (tasksQuery.data?.tasks ?? []).filter((task) => !task.ownerPluginId);
  if (tasks.length === 0) return null;

  return (
    <section className="rounded-lg border border-amber-200 bg-amber-50/40 p-4">
      <div className="flex items-start gap-2">
        <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
        <div>
          <h3 className="text-xs font-semibold text-slate-800">{t("plugins.schedules.legacyTitle")}</h3>
          <p className="mt-1 text-xs leading-5 text-slate-500">{t("plugins.schedules.legacyDescription")}</p>
        </div>
      </div>

      {message ? <p className="mt-3 text-xs text-slate-600">{message}</p> : null}

      <div className="mt-4 grid gap-2">
        {tasks.map((task) => (
          <div key={task.id} className="flex flex-wrap items-center gap-3 rounded-md border border-slate-200 bg-card px-3 py-2">
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-semibold text-slate-800">{task.name}</div>
              <div className="mt-0.5 truncate font-mono text-xs text-slate-400">
                {task.cronExpression} · {task.timezone} · {task.taskPayload.pluginId}:{task.taskPayload.commandId}
              </div>
              {task.lastRun ? (
                <div className={`mt-1 text-xs ${task.lastRun.status === "failed" ? "text-rose-600" : "text-slate-400"}`}>
                  {t(`plugins.schedules.status.${task.lastRun.status}`)} · {new Date(task.lastRun.startedAt).toLocaleString()}
                </div>
              ) : null}
            </div>
            <Switch
              aria-label={t("plugins.schedules.toggle", { name: task.name })}
              checked={task.isEnabled}
              onCheckedChange={(isEnabled) => void updateTask(task.id, isEnabled)}
            />
            <Button
              size="sm"
              variant="ghost"
              className="h-8 gap-1.5 px-2 text-slate-600"
              aria-label={t("plugins.schedules.historyFor", { name: task.name })}
              onClick={() => setHistoryTask(task)}
            >
              <History className="h-3.5 w-3.5" />
              <span>{t("plugins.schedules.history")}</span>
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-8 px-2 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
              aria-label={t("plugins.schedules.delete", { name: task.name })}
              onClick={() => void deleteTask(task.id)}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        ))}
      </div>
      <ScheduledTaskRunHistoryDialog
        task={historyTask}
        currentDeviceId={deviceId}
        onOpenChange={(open) => {
          if (!open) setHistoryTask(null);
        }}
      />
    </section>
  );
};

const PluginDetailView = ({
  page,
  commands,
  runningCommandIds,
  item,
  stats,
  host,
  pendingId,
  update,
  onInstallMarketplace,
  onRunCommand,
  onToggle,
  onUninstall,
  onUpdate,
  revocation,
}: {
  page: PluginDetailPage;
  commands: RegisteredPluginCommand[];
  runningCommandIds: ReadonlySet<string>;
  item: PluginCatalogItem;
  stats?: PluginStatsEntry;
  host: EdgeEverPluginHost;
  pendingId: string | null;
  update?: PluginUpdateInfo;
  onInstallMarketplace: () => void;
  onRunCommand: (command: RegisteredPluginCommand) => void;
  onToggle: (enabled: boolean) => void;
  onUninstall: () => void;
  onUpdate: () => void;
  revocation?: MarketplaceRevocation;
}) => {
  const { t, i18n } = useTranslation();
  const { id, extension, marketplaceEntry } = item;
  const manifest = extension?.manifest;
  const logEntries = useSyncExternalStore(
    host.subscribeLogs,
    () => host.getPluginLogs(id),
    () => host.getPluginLogs(id),
  );
  const errorLogCount = logEntries.reduce((count, entry) => (entry.level === "error" ? count + 1 : count), 0);
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const name = getPluginCatalogName(item, locale);
  const description = getPluginCatalogDescription(item, locale);
  const author = getPluginCatalogAuthor(item);
  const version = getPluginCatalogVersion(item);
  const repositoryUrl = getPluginCatalogRepositoryUrl(item);
  const sourceKey = getPluginCatalogSourceKey(item);
  const downloads = formatPluginDownloads(stats?.downloads, locale);
  const updatedAt = formatPluginUpdatedAt(stats?.updatedAt, locale);
  const marketplaceActionId = `marketplace:${id}`;
  const replaceWithVerified = canReplaceWithVerifiedMarketplace(item);
  const platformNoticeKey = manifest ? getUnsupportedExtensionPlatformNoticeKey(manifest) : null;
  const platformNotice = platformNoticeKey ? t(platformNoticeKey) : null;
  const visibleError = extension?.error && !(platformNotice && isPlatformMismatchErrorMessage(extension.error))
    ? extension.error
    : null;

  const metadataRows = [
    author ? [t("plugins.details.author"), author] : null,
    version ? [t("plugins.details.version"), `v${version}`] : null,
    downloads ? [t("plugins.details.downloads"), downloads.exact] : null,
    updatedAt ? [t("plugins.details.updatedAt"), updatedAt.exact] : null,
    marketplaceEntry?.category ? [t("plugins.details.category"), marketplaceEntry.category] : null,
    manifest ? [t("plugins.details.type"), manifest.type] : null,
    sourceKey ? [t("plugins.details.source"), sourceKey === "official" ? t("plugins.marketplace.officialAutoUpdate") : t(`plugins.sources.${sourceKey}`)] : null,
    marketplaceEntry?.licenseSpdx ? [t("plugins.marketplace.license", { spdx: marketplaceEntry.licenseSpdx }), ""] : null,
    extension ? [t("plugins.details.installedAt"), new Date(extension.installedAt).toLocaleString(i18n.language)] : null,
  ].filter((entry): entry is [string, string] => Boolean(entry));

  return (
    <div className="grid gap-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-slate-950">{name}</h2>
            {sourceKey === "official" ? (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">
                {t("plugins.marketplace.official")}
              </span>
            ) : sourceKey === "community" ? (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-600">
                {t("plugins.sources.community")}
              </span>
            ) : null}
            {update && !revocation ? (
              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-medium text-slate-800">
                {t("plugins.updates.available", { version: update.latestVersion })}
              </span>
            ) : null}
          </div>
          {description ? <p className="mt-1.5 max-w-3xl text-xs leading-5 text-slate-500">{description}</p> : null}
        </div>
        {extension ? (
          <Switch
            aria-label={t("plugins.toggle", { name })}
            checked={extension.enabled}
            disabled={pendingId === id}
            onCheckedChange={onToggle}
          />
        ) : marketplaceEntry && !revocation ? (
          <Button
            size="sm"
            className="shrink-0 gap-1.5"
            disabled={pendingId === marketplaceActionId}
            onClick={onInstallMarketplace}
          >
            <Download className="h-3.5 w-3.5" />
            {pendingId === marketplaceActionId ? t("plugins.installing") : t("plugins.install")}
          </Button>
        ) : null}
      </div>

      {manifest && (hasPluginSettings(manifest) || hasPluginLogs(manifest)) ? (
        <nav className="flex flex-wrap gap-2 border-b border-slate-200 pb-3" aria-label={t("plugins.details.navigation")}>
          <Button asChild size="sm" variant={page === "overview" ? "soft" : "ghost"}>
            <Link to={getPluginDetailPath(id)} aria-current={page === "overview" ? "page" : undefined}>{t("plugins.details.overview")}</Link>
          </Button>
          {hasPluginSettings(manifest) ? (
            <Button asChild size="sm" variant={page === "settings" ? "soft" : "ghost"} className="gap-1.5">
              <Link to={getPluginDetailPath(id, "settings")} aria-current={page === "settings" ? "page" : undefined}>
                <Settings2 className="h-3.5 w-3.5" />
                {t("plugins.settings.title")}
              </Link>
            </Button>
          ) : null}
          {hasPluginLogs(manifest) ? (
            <Button asChild size="sm" variant={page === "logs" ? "soft" : "ghost"} className="gap-1.5">
              <Link to={getPluginDetailPath(id, "logs")} aria-current={page === "logs" ? "page" : undefined}>
                <ScrollText className="h-3.5 w-3.5" />
                <span>{t("plugins.logs.title")}</span>
                {errorLogCount > 0 ? (
                  <span className="rounded-full bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums leading-none text-rose-700">
                    {errorLogCount}
                  </span>
                ) : null}
              </Link>
            </Button>
          ) : null}
        </nav>
      ) : null}

      {page !== "logs" ? <PluginAiRuntimeNotice manifest={manifest} /> : null}

      {page === "settings" && manifest?.type === "plugin" ? (
        <PluginSettingsSection key={`${id}:${manifest.version}`} host={host} manifest={manifest} />
      ) : page === "logs" && manifest?.type === "plugin" ? (
        <PluginLogsSection key={`${id}:logs`} host={host} pluginId={id} pluginName={name} />
      ) : (
        <>
          <dl className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-slate-400">
            {metadataRows.map(([label, value]) => (
              <div key={label} className="flex min-w-0 items-center gap-1.5">
                <dt>{label}</dt>
                {value ? <dd className="truncate text-slate-600">{value}</dd> : null}
              </div>
            ))}
          </dl>

          {repositoryUrl ? (
            <a className="inline-flex w-fit max-w-full items-center gap-2 text-xs text-slate-500 hover:text-slate-950" href={repositoryUrl} target="_blank" rel="noreferrer">
              <GitHubMark className="h-4 w-4 shrink-0" />
              <span className="truncate">{repositoryUrl.replace("https://github.com/", "")}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            </a>
          ) : null}

          {manifest?.type === "plugin" && manifest.networkHosts?.length ? (
            <section>
              <h3 className="text-xs font-semibold text-slate-700">{t("plugins.details.networkHosts")}</h3>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {manifest.networkHosts.map((hostname) => (
                  <span key={hostname} className="rounded-full bg-slate-100 px-2 py-1 font-mono text-xs text-slate-600">{hostname}</span>
                ))}
              </div>
            </section>
          ) : null}

          {!revocation && platformNotice ? (
            <div role="status" className="rounded-lg bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">
              {platformNotice}
            </div>
          ) : null}
          {revocation ? (
            <div role="status" className="text-xs leading-5 text-rose-700">
              {t("plugins.marketplace.revoked", { reason: revocation.reason })}
            </div>
          ) : null}
          {visibleError ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-700">
              <span className="min-w-0 flex-1 break-words">{visibleError}</span>
              {manifest && hasPluginLogs(manifest) ? (
                <Button asChild size="sm" variant="outline" className="h-7 shrink-0 gap-1.5 bg-card px-2 text-xs text-slate-700">
                  <Link to={getPluginDetailPath(id, "logs")}>
                    <ScrollText className="h-3.5 w-3.5" />
                    {t("plugins.logs.viewLogs")}
                  </Link>
                </Button>
              ) : null}
            </div>
          ) : null}

          {extension ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
              {update && !revocation ? (
                <Button size="sm" className="gap-1.5" disabled={pendingId === `update:${id}`} onClick={onUpdate}>
                  <Download className="h-3.5 w-3.5" />
                  {t("plugins.updates.update")}
                </Button>
              ) : null}
              {replaceWithVerified && !update && !revocation ? (
                <Button size="sm" className="gap-1.5" disabled={pendingId === marketplaceActionId} onClick={onInstallMarketplace}>
                  <Download className="h-3.5 w-3.5" />
                  {pendingId === marketplaceActionId ? t("plugins.installing") : t("plugins.marketplace.installVerified")}
                </Button>
              ) : null}
              {commands.filter(isPluginCardCommand).map((command) => {
                const isRunning = pendingId === `${id}:${command.id}` || runningCommandIds.has(command.id);
                return (
                  <Button key={command.id} size="sm" variant="outline" className="gap-1.5" disabled={isRunning} onClick={() => onRunCommand(command)}>
                    {isRunning ? (
                      <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Play className="h-3.5 w-3.5" />
                    )}
                    {command.title}
                  </Button>
                );
              })}
              <Button size="sm" variant="ghost" className="ml-auto gap-1.5 text-rose-600 hover:bg-rose-50 hover:text-rose-700" disabled={pendingId === `remove:${id}`} onClick={onUninstall}>
                <Trash2 className="h-3.5 w-3.5" />
                {t("plugins.uninstall")}
              </Button>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
};

export const PluginManagerCard = ({
  host,
  onClosePlugin,
  onOpenPlugin,
  selectedPluginId,
  requestedPage = null,
}: {
  host: EdgeEverPluginHost;
  onClosePlugin?: () => void;
  onOpenPlugin?: (pluginId: string) => void;
  selectedPluginId?: string | null;
  requestedPage?: string | null;
}) => {
  const { t, i18n } = useTranslation();
  const queryClient = useQueryClient();
  const developerDocsUrl = prefersChineseContent(i18n.resolvedLanguage)
    ? "https://github.com/tianma-if/edgeever/blob/main/docs/plugin-development.zh-CN.md"
    : "https://github.com/tianma-if/edgeever/blob/main/docs/plugin-development.md";
  const communityReadmeUrl = prefersChineseContent(i18n.resolvedLanguage)
    ? `${COMMUNITY_PLUGINS_REPOSITORY_URL}/blob/main/README.zh-CN.md`
    : COMMUNITY_PLUGINS_README_URL;
  const snapshot = useSyncExternalStore(host.subscribe, host.getSnapshot, host.getSnapshot);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<PluginCatalogSort>("default");
  const [installedOnly, setInstalledOnly] = useState(false);
  const [installDialogOpen, setInstallDialogOpen] = useState(false);
  const [manifestUrl, setManifestUrl] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [manuallyChecking, setManuallyChecking] = useState(false);
  const [lastManualCheckCount, setLastManualCheckCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingUpdate, setPendingUpdate] = useState<PluginUpdateInfo | null>(null);
  const [pendingTrustPluginId, setPendingTrustPluginId] = useState<string | null>(null);
  const [submissionOpen, setSubmissionOpen] = useState(false);
  const [submissionRepository, setSubmissionRepository] = useState("");
  const [submissionResult, setSubmissionResult] = useState<CommunityPluginSubmissionPrecheckResult | null>(null);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const [checkingSubmission, setCheckingSubmission] = useState(false);
  const [refreshingMarketplace, setRefreshingMarketplace] = useState(false);
  const instanceKey = communityRegistryInstanceKey();
  const marketplaceQuery = useQuery({
    queryKey: pluginMarketplaceQueryKey(instanceKey),
    queryFn: () => loadDisplayPluginMarketplace({ refreshCommunity: false, instanceKey }),
    staleTime: PLUGIN_MARKETPLACE_REFRESH_INTERVAL_MS,
    gcTime: Number.POSITIVE_INFINITY,
  });
  const statsQuery = useQuery({
    queryKey: pluginMarketplaceStatsQueryKey(instanceKey),
    queryFn: async () => readCachedPluginMarketplaceStats(instanceKey) ?? await loadPluginMarketplaceStats(undefined, { instanceKey }),
    initialData: () => readCachedPluginMarketplaceStats(instanceKey),
    staleTime: PLUGIN_MARKETPLACE_REFRESH_INTERVAL_MS,
    gcTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
  const pluginStats = statsQuery.data ?? {};
  useEffect(() => {
    void pluginMarketplaceCacheController.refresh(queryClient, {
      force: false,
      host,
      instanceKey,
    }).catch(() => undefined);
  }, [host, instanceKey, queryClient]);
  const extensionVersionKey = snapshot.extensions
    .map((extension) => `${extension.manifest.id}:${extension.manifest.version}:${extension.source.kind}`)
    .join("|");
  const marketplaceVersionKey = marketplaceQuery.data?.updatedAt ?? "unavailable";
  const revocationKey = (marketplaceQuery.data?.revocations ?? []).map((item) => item.id).sort().join("|");
  const revokedIds = new Set((marketplaceQuery.data?.revocations ?? []).map((item) => item.id));
  const updateQueryKey = ["plugin-updates", extensionVersionKey, marketplaceVersionKey, revocationKey] as const;
  const updateQuery = useQuery({
    queryKey: updateQueryKey,
    queryFn: () => checkPluginUpdates(
      snapshot.extensions,
      marketplaceQuery.data?.entries ?? [],
      undefined,
      { revokedIds },
    ),
    enabled: snapshot.extensions.length > 0 && !marketplaceQuery.isLoading,
    staleTime: 5 * 60_000,
    refetchInterval: (query) => guardedPollInterval(30 * 60_000, query.state.error),
    refetchOnWindowFocus: true,
  });
  const catalogItems = buildPluginCatalogItems(marketplaceQuery.data?.entries ?? [], snapshot.extensions);
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const normalizedQuery = searchQuery.trim().toLocaleLowerCase();
  const filteredCatalogItems = catalogItems.filter((item) => {
    if (installedOnly && !item.extension) return false;
    if (!normalizedQuery) return true;
    const haystack = [
      item.id,
      getPluginCatalogName(item, locale),
      item.extension?.manifest.name ?? "",
      item.marketplaceEntry?.name ?? "",
      getPluginCatalogAuthor(item),
      item.marketplaceEntry?.category ?? "",
      getPluginCatalogDescription(item, locale),
      item.marketplaceEntry?.description ?? "",
    ].join(" ").toLocaleLowerCase();
    return haystack.includes(normalizedQuery);
  });
  const visibleCatalogItems = sortPluginCatalogItems(filteredCatalogItems, sortBy, pluginStats);
  const selectedItem = selectedPluginId
    ? catalogItems.find((item) => item.id === selectedPluginId)
    : undefined;

  const install = async () => {
    if (!manifestUrl.trim()) return;
    setInstalling(true);
    setError(null);
    try {
      await host.installFromSource(manifestUrl.trim());
      setManifestUrl("");
      setInstallDialogOpen(false);
      setLastManualCheckCount(null);
    } catch (installError) {
      setError(installError instanceof Error ? installError.message : String(installError));
    } finally {
      setInstalling(false);
    }
  };

  const run = async (actionId: string, action: () => Promise<void>) => {
    setPendingId(actionId);
    setError(null);
    try {
      await action();
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : String(actionError));
    } finally {
      setPendingId(null);
    }
  };

  const refreshMarketplace = async () => pluginMarketplaceCacheController.refresh(queryClient, {
    force: true,
    refreshOfficial: true,
    host,
    instanceKey,
  });

  const checkForUpdates = async () => {
    setManuallyChecking(true);
    setError(null);
    try {
      const refreshedMarketplace = await refreshMarketplace();
      const result = await checkPluginUpdates(
        snapshot.extensions,
        refreshedMarketplace.entries,
        undefined,
        { revokedIds: new Set(refreshedMarketplace.revocations.map((item) => item.id)) },
      );
      queryClient.setQueryData(
        [
          "plugin-updates",
          extensionVersionKey,
          refreshedMarketplace.updatedAt ?? "unavailable",
          refreshedMarketplace.revocations.map((item) => item.id).sort().join("|"),
        ],
        result,
      );
      setLastManualCheckCount(result.updates.length);
      const checkErrors = Object.values(result.errors);
      if (checkErrors.length > 0 && checkErrors.length === snapshot.extensions.length) {
        setError(t("plugins.updates.checkFailed", { message: checkErrors[0] }));
      }
    } catch (checkError) {
      setError(checkError instanceof Error ? checkError.message : String(checkError));
    } finally {
      setManuallyChecking(false);
    }
  };

  const toggleExtension = (extension: InstalledExtension, enabled: boolean) => {
    const catalogItem = catalogItems.find((item) => item.id === extension.manifest.id)
      ?? { id: extension.manifest.id, extension };
    if (shouldRequestPluginTrustAcknowledgement({
      acknowledged: hasAcknowledgedPluginTrustWarning(),
      enabled,
      extensionType: extension.manifest.type,
      isOfficial: getPluginCatalogSourceKey(catalogItem) === "official",
    })) {
      setPendingTrustPluginId(extension.manifest.id);
      return;
    }
    void run(extension.manifest.id, () => host.setEnabled(extension.manifest.id, enabled));
  };

  const confirmPluginTrust = () => {
    const pluginId = pendingTrustPluginId;
    if (!pluginId) return;
    acknowledgePluginTrustWarning();
    setPendingTrustPluginId(null);
    void run(pluginId, () => host.setEnabled(pluginId, true));
  };

  const applyUpdate = async (update: PluginUpdateInfo) => {
    await applyPluginUpdate(host, update);
    setPendingUpdate(null);
    setLastManualCheckCount(null);
    await updateQuery.refetch();
  };

  return (
    <Card className="w-full min-w-0 shadow-none">
      <CardHeader className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <CardTitle className="flex min-w-0 items-center gap-2 text-sm">
            <Puzzle className="h-4 w-4 shrink-0 text-slate-900" />
            {selectedPluginId ? t("plugins.details.title") : t("plugins.title")}
            <span className={BETA_BADGE_CLASSNAME}>Beta</span>
          </CardTitle>
          <div className="flex flex-wrap items-center justify-end gap-1">
            {snapshot.extensions.length > 0 || (marketplaceQuery.data?.entries.length ?? 0) > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 gap-1.5 px-2 text-slate-600"
                aria-label={t("plugins.updates.check")}
                disabled={manuallyChecking || updateQuery.isFetching}
                onClick={() => void checkForUpdates()}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${manuallyChecking || updateQuery.isFetching ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">
                  {lastManualCheckCount === null
                    ? t("plugins.updates.check")
                    : lastManualCheckCount === 0
                      ? t("plugins.updates.upToDate")
                      : t("plugins.updates.found", { count: lastManualCheckCount })}
                </span>
                {lastManualCheckCount === null && (updateQuery.data?.updates.length ?? 0) > 0 ? (
                  <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-xs font-semibold text-slate-800">
                    {updateQuery.data?.updates.length}
                  </span>
                ) : null}
              </Button>
            ) : null}
            {!selectedPluginId ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 gap-1.5 px-2 text-slate-600"
                aria-label={t("plugins.marketplace.refresh")}
                disabled={refreshingMarketplace}
                onClick={() => {
                  setRefreshingMarketplace(true);
                  setError(null);
                  void refreshMarketplace()
                    .catch((refreshError) => {
                      setError(refreshError instanceof Error ? refreshError.message : String(refreshError));
                    })
                    .finally(() => setRefreshingMarketplace(false));
                }}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${refreshingMarketplace ? "animate-spin" : ""}`} />
                <span className="hidden sm:inline">{t("plugins.marketplace.refresh")}</span>
              </Button>
            ) : null}
            {!selectedPluginId ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 gap-1.5 px-2 text-slate-600"
                aria-label={t("plugins.marketplace.installFromUrl")}
                onClick={() => setInstallDialogOpen(true)}
              >
                <Link2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t("plugins.marketplace.installFromUrl")}</span>
              </Button>
            ) : null}
            {!selectedPluginId ? (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 gap-1.5 px-2 text-slate-600"
                aria-label={t("plugins.marketplace.submissionTitle")}
                onClick={() => setSubmissionOpen(true)}
              >
                <Upload className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t("plugins.marketplace.submissionTitle")}</span>
              </Button>
            ) : null}
            <Button asChild variant="ghost" size="sm" className="h-8 shrink-0 gap-1.5 px-2 text-slate-600">
              <a href={developerDocsUrl} target="_blank" rel="noreferrer" aria-label={t("plugins.developerDocs")}>
                <BookOpen className="h-4 w-4" />
                <span className="hidden sm:inline">{t("plugins.developerDocs")}</span>
                <ExternalLink className="hidden h-3.5 w-3.5 sm:inline" />
              </a>
            </Button>
          </div>
        </div>
        {selectedPluginId ? null : (
          <p className="text-xs leading-5 text-slate-500">{t("plugins.syncDescription")}</p>
        )}
      </CardHeader>
      <CardContent className="grid gap-4 p-4 pt-0 sm:px-5 sm:pb-5">
        {error ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            <span className="min-w-0 flex-1 break-words">{error}</span>
            {selectedItem?.extension && hasPluginLogs(selectedItem.extension.manifest) && requestedPage !== "logs" ? (
              <Button asChild size="sm" variant="outline" className="h-7 shrink-0 gap-1.5 bg-card px-2 text-xs text-slate-700">
                <Link to={getPluginDetailPath(selectedItem.id, "logs")}>
                  <ScrollText className="h-3.5 w-3.5" />
                  {t("plugins.logs.viewLogs")}
                </Link>
              </Button>
            ) : null}
          </div>
        ) : null}

        {!globalThis.crypto?.subtle ? (
          <p role="status" className="text-xs leading-5 text-slate-500">{t("plugins.secureFeaturesUnavailable")}</p>
        ) : null}

        {snapshot.catalogErrors.length > 0 ? (
          <div role="alert" className="grid gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            <p>{t("plugins.restoreFailed")}</p>
            <ul className="list-inside list-disc break-words">
              {snapshot.catalogErrors.map((failure, index) => (
                <li key={failure.extensionId ?? index}>{failure.extensionId ? `${failure.extensionId}: ` : ""}{failure.message}</li>
              ))}
            </ul>
            <Button size="sm" variant="outline" className="h-7 justify-self-start bg-card px-2 text-xs"
              disabled={pendingId === "restore-catalog"}
              onClick={() => void run("restore-catalog", async () => {
                const pendingTrust = await host.syncFromCatalog();
                if (pendingTrust.length > 0) setPendingTrustPluginId(pendingTrust[0]);
              })}>
              {t("plugins.marketplace.retry")}
            </Button>
          </div>
        ) : null}

        {marketplaceQuery.isError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
            <span>{t("plugins.marketplace.loadFailed", {
              message: marketplaceQuery.error instanceof Error ? marketplaceQuery.error.message : String(marketplaceQuery.error),
            })}</span>
            <Button size="sm" variant="outline" className="h-7 bg-card px-2 text-xs" onClick={() => void marketplaceQuery.refetch()}>
              {t("plugins.marketplace.retry")}
            </Button>
          </div>
        ) : null}

        {!selectedPluginId ? <LegacyManualScheduledTasksSection /> : null}

        {selectedPluginId ? (
          selectedItem ? (
            <PluginDetailView
              page={selectedItem.extension ? getPluginDetailPage(selectedItem.extension.manifest, requestedPage) : "overview"}
              item={selectedItem}
              stats={pluginStats[selectedItem.id]}
              host={host}
              update={updateQuery.data?.updates.find((update) => update.pluginId === selectedItem.id)}
              revocation={(marketplaceQuery.data?.revocations ?? []).find((entry) => entry.id === selectedItem.id)}
              commands={snapshot.commands.filter((command) => command.pluginId === selectedItem.id)}
              runningCommandIds={new Set(
                snapshot.runningCommands
                  .filter((running) => running.pluginId === selectedItem.id)
                  .map((running) => running.commandId),
              )}
              pendingId={pendingId}
              onToggle={(enabled) => {
                if (selectedItem.extension) toggleExtension(selectedItem.extension, enabled);
              }}
              onInstallMarketplace={() => {
                const entry = selectedItem.marketplaceEntry;
                if (!entry) return;
                void run(`marketplace:${selectedItem.id}`, async () => {
                  await host.installMarketplaceEntry(entry);
                });
              }}
              onUpdate={() => {
                const update = updateQuery.data?.updates.find((candidate) => candidate.pluginId === selectedItem.id);
                if (update) setPendingUpdate(update);
              }}
              onRunCommand={(command) => void run(
                `${selectedItem.id}:${command.id}`,
                () => host.runCommand(selectedItem.id, command.id),
              )}
              onUninstall={() => void run(`remove:${selectedItem.id}`, async () => {
                await host.uninstall(selectedItem.id);
                if (!selectedItem.marketplaceEntry) onClosePlugin?.();
              })}
            />
          ) : (
            <div className="rounded-lg border border-dashed border-slate-200 p-8 text-center text-xs leading-5 text-slate-500">
              {t("plugins.details.notFound")}
            </div>
          )
        ) : (
          <>
        <div className="grid gap-2.5">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-1 items-center gap-2 sm:max-w-lg">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <Input
                  aria-label={t("plugins.marketplace.searchPlaceholder")}
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder={t("plugins.marketplace.searchPlaceholder")}
                  className="h-9 pl-8 text-xs focus-visible:border-slate-400 focus-visible:ring-slate-400/25"
                />
              </div>
              <Select value={sortBy} onValueChange={(value) => setSortBy(value as PluginCatalogSort)}>
                <SelectTrigger
                  aria-label={t("plugins.marketplace.sortLabel")}
                  className="h-9 w-auto min-w-[132px] shrink-0 gap-1.5 px-2.5 text-xs text-slate-600 focus:ring-slate-400/25"
                >
                  <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">{t("plugins.marketplace.sort.default")}</SelectItem>
                  <SelectItem value="downloads">{t("plugins.marketplace.sort.downloads")}</SelectItem>
                  <SelectItem value="updated">{t("plugins.marketplace.sort.updated")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600 select-none">
              <span>{t("plugins.marketplace.installedOnly")}</span>
              <Switch
                aria-label={t("plugins.marketplace.installedOnly")}
                checked={installedOnly}
                onCheckedChange={setInstalledOnly}
              />
            </label>
          </div>
          {!marketplaceQuery.isLoading && catalogItems.length > 0 ? (
            <p className="text-xs text-slate-400">
              {t("plugins.marketplace.count", { count: visibleCatalogItems.length })}
            </p>
          ) : null}
        </div>

        {marketplaceQuery.isLoading || (snapshot.catalogErrors.length > 0 && catalogItems.length === 0) ? null : catalogItems.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500">
            {t("plugins.empty")}
          </div>
        ) : visibleCatalogItems.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 p-5 text-center text-xs text-slate-500">
            {t("plugins.marketplace.noMatches")}
          </div>
        ) : (
          <div className={PLUGIN_CARD_GRID_CLASS_NAME}>
            {visibleCatalogItems.map((item) => (
              <PluginCatalogCard
                key={item.id}
                item={item}
                stats={pluginStats[item.id]}
                update={updateQuery.data?.updates.find((update) => update.pluginId === item.id)}
                pendingId={pendingId}
                onOpenPlugin={onOpenPlugin}
                onToggle={(enabled) => {
                  if (item.extension) toggleExtension(item.extension, enabled);
                }}
                revocation={(marketplaceQuery.data?.revocations ?? []).find((entry) => entry.id === item.id)}
              />
            ))}
          </div>
        )}
          </>
        )}

        <Dialog open={installDialogOpen} onOpenChange={setInstallDialogOpen}>
          <DialogContent className="max-w-lg" aria-describedby={undefined}>
            <DialogHeader>
              <DialogTitle>{t("plugins.marketplace.installFromUrl")}</DialogTitle>
            </DialogHeader>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                aria-label={t("plugins.installSource")}
                value={manifestUrl}
                onChange={(event) => setManifestUrl(event.target.value)}
                placeholder={t("plugins.sourcePlaceholder")}
                className="focus-visible:border-slate-400 focus-visible:ring-slate-400/25"
              />
              <Button className="gap-1.5 sm:shrink-0" disabled={installing || !manifestUrl.trim()} onClick={() => void install()}>
                <Download className="h-4 w-4" />
                {installing ? t("plugins.installing") : t("plugins.install")}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {pendingUpdate ? (
          <PluginUpdateDialog
            update={pendingUpdate}
            isUpdating={pendingId === `update:${pendingUpdate.pluginId}`}
            onCancel={() => setPendingUpdate(null)}
            onConfirm={() => void run(`update:${pendingUpdate.pluginId}`, () => applyUpdate(pendingUpdate))}
          />
        ) : null}
        <Dialog open={submissionOpen} onOpenChange={setSubmissionOpen}>
          <DialogContent className="max-w-lg" aria-describedby={undefined}>
            <DialogHeader>
              <DialogTitle>{t("plugins.marketplace.submissionTitle")}</DialogTitle>
            </DialogHeader>
            <a
              href={communityReadmeUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex w-fit items-center gap-1 text-xs text-slate-500 hover:text-slate-950"
            >
              {t("plugins.marketplace.submissionDocs")}
              <ExternalLink className="h-3 w-3" />
            </a>
            {submissionError ? (
              <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">{submissionError}</div>
            ) : null}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                aria-label={t("plugins.marketplace.submissionRepository")}
                value={submissionRepository}
                onChange={(event) => {
                  setSubmissionRepository(event.target.value);
                  setSubmissionResult(null);
                  setSubmissionError(null);
                }}
                placeholder={t("plugins.sourcePlaceholder")}
                className="focus-visible:border-slate-400 focus-visible:ring-slate-400/25"
              />
              <Button
                variant="outline"
                className="gap-1.5 sm:shrink-0"
                disabled={checkingSubmission || !submissionRepository.trim()}
                onClick={() => {
                  setCheckingSubmission(true);
                  setSubmissionError(null);
                  setSubmissionResult(null);
                  void precheckCommunityPluginSubmission(submissionRepository.trim())
                    .then((result) => setSubmissionResult(result))
                    .catch((precheckError) => {
                      setSubmissionError(precheckError instanceof Error ? precheckError.message : String(precheckError));
                    })
                    .finally(() => setCheckingSubmission(false));
                }}
              >
                {checkingSubmission ? t("plugins.marketplace.precheckRunning") : t("plugins.marketplace.precheck")}
              </Button>
            </div>
            {submissionResult ? (() => {
              const missingFields = missingSubmissionDraftFields(submissionResult);
              return (
                <p className="text-xs leading-5 text-slate-600">
                  {missingFields.length === 0
                    ? t("plugins.marketplace.precheckPassedReady", { id: submissionResult.id })
                    : t("plugins.marketplace.precheckPassed", {
                        id: submissionResult.id,
                        fields: missingFields.join(", "),
                      })}{" "}
                  <a
                    href={communityPluginSubmissionPrUrl(submissionResult)}
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-slate-900 underline decoration-slate-300 underline-offset-2 hover:decoration-slate-900"
                  >
                    {t("plugins.marketplace.openSubmission")}
                  </a>
                </p>
              );
            })() : null}
          </DialogContent>
        </Dialog>
        {pendingTrustPluginId ? (
          <AppConfirmDialog
            title={t(PLUGIN_TRUST_WARNING_COPY.titleKey)}
            description={t(PLUGIN_TRUST_WARNING_COPY.descriptionKey)}
            confirmLabel={t(PLUGIN_TRUST_WARNING_COPY.confirmLabelKey)}
            tone="neutral"
            onCancel={() => setPendingTrustPluginId(null)}
            onConfirm={confirmPluginTrust}
          />
        ) : null}
      </CardContent>
    </Card>
  );
};
