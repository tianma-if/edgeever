import { useTranslation } from "react-i18next";
import { Switch } from "@/components/ui/switch";
import {
  getPluginCatalogAuthor,
  getPluginCatalogDescription,
  getPluginCatalogName,
  getPluginCatalogSourceKey,
  getPluginCatalogVersion,
  type PluginCatalogItem,
} from "@/lib/plugins/plugin-catalog";
import type { PluginUpdateInfo } from "@/lib/plugins/plugin-updates";
import type { MarketplaceRevocation } from "@edgeever/plugin-api";

export const PluginCatalogCard = ({
  item,
  update,
  pendingId,
  onOpenPlugin,
  onToggle,
  revocation,
}: {
  item: PluginCatalogItem;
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

  const metaParts = [
    author ? `${t("plugins.details.author")}: ${author}` : null,
    version ? `v${version}` : null,
  ].filter(Boolean);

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

      {revocation ? (
        <div role="status" className="mt-2 line-clamp-2 text-xs leading-5 text-rose-700">
          {t("plugins.marketplace.revoked", { reason: revocation.reason })}
        </div>
      ) : extension?.error ? (
        <div className="mt-2 line-clamp-2 text-xs leading-5 text-rose-600">{extension.error}</div>
      ) : null}
    </article>
  );
};
