import { Download } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Switch } from "@/components/ui/switch";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  getPluginCatalogAuthor,
  getPluginCatalogDescription,
  getPluginCatalogName,
  getPluginCatalogSourceKey,
  getPluginCatalogVersion,
  type PluginCatalogItem,
} from "@/lib/plugins/plugin-catalog";
import {
  formatPluginDownloads,
  formatPluginUpdatedAt,
  type PluginStatsEntry,
} from "@/lib/plugins/plugin-stats";
import type { PluginUpdateInfo } from "@/lib/plugins/plugin-updates";
import {
  getUnsupportedExtensionPlatformNoticeKey,
  isPlatformMismatchErrorMessage,
} from "@/lib/plugins/plugin-host-helpers";
import {
  resolveThemeTokens,
  type MarketplaceRevocation,
  type ThemeManifest,
} from "@edgeever/plugin-api";

export const PluginCatalogCard = ({
  item,
  stats,
  update,
  pendingId,
  onOpenPlugin,
  onToggle,
  revocation,
}: {
  item: PluginCatalogItem;
  stats?: PluginStatsEntry;
  update?: PluginUpdateInfo;
  pendingId: string | null;
  revocation?: MarketplaceRevocation;
  onOpenPlugin?: (pluginId: string) => void;
  onToggle: (enabled: boolean) => void;
}) => {
  const { t, i18n } = useTranslation();
  const extension = item.extension;
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const name = getPluginCatalogName(item, locale);
  const description = getPluginCatalogDescription(item, locale);
  const author = getPluginCatalogAuthor(item);
  const version = getPluginCatalogVersion(item);
  const sourceKey = getPluginCatalogSourceKey(item);
  const downloads = formatPluginDownloads(stats?.downloads, locale);
  const updatedAt = formatPluginUpdatedAt(stats?.updatedAt, locale);
  const updatedLabel = updatedAt
    ? updatedAt.kind === "justNow"
      ? t("plugins.marketplace.updatedJustNow")
      : t("plugins.marketplace.updatedRelative", { time: updatedAt.text })
    : null;

  const metaParts = [
    author ? `${t("plugins.details.author")}: ${author}` : null,
    version ? `v${version}` : null,
  ].filter(Boolean);
  const themeManifest: ThemeManifest | null = extension?.manifest.type === "theme" ? extension.manifest : null;
  const platformNoticeKey = extension ? getUnsupportedExtensionPlatformNoticeKey(extension.manifest) : null;
  const platformNotice = platformNoticeKey ? t(platformNoticeKey) : null;
  const visibleError = extension?.error && !(platformNotice && isPlatformMismatchErrorMessage(extension.error))
    ? extension.error
    : null;
  const themeSwatches = themeManifest
    ? (() => {
      const previewMode = themeManifest.modes.includes("light") ? "light" : "dark";
      const tokens = resolveThemeTokens(themeManifest, previewMode);
      if (!tokens) return [];
      const keys = [
        "color.background",
        "color.surface",
        "color.accent",
        "color.text",
        "color.codeBlockBackground",
      ] as const;
      return keys
        .map((key) => tokens[key])
        .filter((value): value is string => Boolean(value));
    })()
    : [];

  return (
    <article
      role="link"
      tabIndex={0}
      aria-label={t("plugins.details.open", { name })}
      className="flex min-h-[124px] min-w-0 cursor-pointer flex-col rounded-lg border border-slate-200 bg-card p-3.5 transition-colors hover:border-slate-300 hover:bg-slate-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/40"
      onClick={(event) => {
        if ((event.target as HTMLElement).closest("button, a")) return;
        onOpenPlugin?.(item.id);
      }}
      onKeyDown={(event) => {
        if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          onOpenPlugin?.(item.id);
        }
      }}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-[13px] font-semibold leading-5 text-slate-900">{name}</span>
            {sourceKey === "official" ? (
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium leading-none text-slate-600">
                {t("plugins.marketplace.official")}
              </span>
            ) : null}
            {update && !revocation ? (
              <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium leading-none text-slate-800">
                {t("plugins.updates.update")}
              </span>
            ) : null}
          </div>
          {metaParts.length > 0 ? (
            <div className="mt-0.5 truncate text-xs text-slate-400">
              {metaParts.join(" · ")}
            </div>
          ) : null}
          {downloads || (updatedAt && updatedLabel) ? (
            <TooltipProvider delayDuration={0} skipDelayDuration={0}>
              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-400">
                {downloads ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span
                        tabIndex={0}
                        className="inline-flex items-center gap-1 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/40"
                      >
                        <Download className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>{downloads.compact}</span>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>
                      {t("plugins.marketplace.downloadsCount", { count: downloads.exact })}
                    </TooltipContent>
                  </Tooltip>
                ) : null}
                {updatedAt && updatedLabel ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span
                        tabIndex={0}
                        className="truncate rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/40"
                      >
                        {updatedLabel}
                      </span>
                    </TooltipTrigger>
                    <TooltipContent>{updatedAt.exact}</TooltipContent>
                  </Tooltip>
                ) : null}
              </div>
            </TooltipProvider>
          ) : null}
        </div>
        {extension ? (
          <div className="shrink-0 pt-0.5">
            <Switch
              aria-label={t("plugins.toggle", { name })}
              checked={extension.enabled}
              disabled={pendingId === item.id}
              onCheckedChange={onToggle}
            />
          </div>
        ) : null}
      </div>

      {description ? (
        <p className="mt-2.5 line-clamp-3 text-xs leading-5 text-slate-500">{description}</p>
      ) : null}

      {themeManifest ? (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          {themeSwatches.length > 0 ? (
            <div className="flex items-center gap-1" aria-hidden="true">
              {themeSwatches.map((color, index) => (
                <span
                  key={`${color}-${index}`}
                  className="edgeever-theme-swatch h-3.5 w-3.5 rounded-full border border-slate-300/80 shadow-xs"
                  style={{ backgroundColor: color }}
                />
              ))}
            </div>
          ) : null}
          <div className="flex items-center gap-1">
            {themeManifest.modes.map((mode) => (
              <span
                key={mode}
                className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium leading-none text-slate-600"
              >
                {mode === "light" ? t("settings.themeToggleToLight") : t("settings.themeToggleToDark")}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {revocation ? (
        <div role="status" className="mt-2 line-clamp-2 text-xs leading-5 text-rose-700">
          {t("plugins.marketplace.revoked", { reason: revocation.reason })}
        </div>
      ) : (
        <>
          {platformNotice ? (
            <div role="status" className="mt-2 line-clamp-2 text-xs leading-5 text-slate-500">
              {platformNotice}
            </div>
          ) : null}
          {visibleError ? (
            <div className="mt-2 line-clamp-2 text-xs leading-5 text-rose-600">{visibleError}</div>
          ) : null}
        </>
      )}
    </article>
  );
};
