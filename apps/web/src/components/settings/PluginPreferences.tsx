import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { PluginSettingsSection } from "@/components/plugins/PluginSettingsSection";
import { localizePluginSettingField } from "@/components/plugins/plugin-settings-localization";
import { getPluginCatalogName } from "@/lib/plugins/plugin-catalog";
import { getPluginDetailPath, hasPluginSettings } from "@/lib/plugins/plugin-navigation";
import type { EdgeEverPluginHost } from "@/lib/plugins/plugin-host";
import { pluginEntryId } from "@/lib/sidebar-preference";
import type { SidebarSettingsProps } from "./SidebarSettingsItem";

function Toggle({ label, checked, change }: { label: string; checked: boolean; change: (next: boolean) => void }) {
  return <label className="flex items-center justify-between gap-2 py-2 text-sm">
    {label}<Switch aria-label={label} checked={checked} onCheckedChange={change} />
  </label>;
}

export function PluginPreferences({ host, sidebar }: { host: EdgeEverPluginHost; sidebar: SidebarSettingsProps }) {
  const { t, i18n } = useTranslation();
  const snapshot = useSyncExternalStore(host.subscribe, host.getSnapshot);
  const [selected, select] = useState("");
  const [query, search] = useState("");
  const term = query.trim().toLocaleLowerCase();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const items = snapshot.extensions.flatMap(extension => {
    const manifest = extension.manifest;
    if (manifest.type !== "plugin") return [];
    const name = getPluginCatalogName({ id: manifest.id, extension }, locale);
    const match = [name, manifest.name, manifest.id].some(v => v.toLocaleLowerCase().includes(term));
    if (!match && !manifest.settings?.fields.some(field => {
      const f = localizePluginSettingField(field, locale);
      return [f.label, f.group, f.description, f.key].some(v => v?.toLocaleLowerCase().includes(term));
    })) return [];
    return [{ manifest, name, match }];
  });
  const current = items.find(item => item.manifest.id === selected) ?? items[0];
  const { value, onChange } = sidebar;
  const active = value.activeViews ?? [];
  return (
    <div className="min-w-0 space-y-4">
      <Input type="search" aria-label={t("pluginPreferences.search")} placeholder={t("pluginPreferences.search")}
        value={query} onChange={e => search(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        {items.map(({ manifest, name }) => <Button key={manifest.id} size="sm" variant={current?.manifest.id === manifest.id ? "solid" : "outline"}
          aria-pressed={current?.manifest.id === manifest.id} onClick={() => select(manifest.id)}>{name}</Button>)}
      </div>
      {current ? (
        <div className="space-y-4 rounded-xl border bg-card p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium">{current.name} <span className="text-xs text-slate-500">v{current.manifest.version}</span></h3>
            <Button size="sm" variant="ghost" asChild><Link to={getPluginDetailPath(current.manifest.id)}>{t("plugins.details.overview")}</Link></Button>
          </div>
          {current.match && sidebar.plugins.filter(item => item.pluginId === current.manifest.id).map(item => {
            const id = pluginEntryId(item);
            const visible = !value.hidden.includes(id);
            const dashboard = snapshot.panels.some(p => p.pluginId === item.pluginId && p.id === item.id
              && p.purpose === "dashboard" && p.presentation === "workspace");
            return (
              <div key={id} className="rounded-lg bg-slate-50/60 px-3">
                <Toggle label={(item.view ? t("workspaceLayout.enable") : t("pluginPreferences.entry")) + " " + item.label}
                  checked={visible && (!item.view || active.includes(id))}
                  change={enabled => onChange({
                    ...value,
                    hidden: enabled ? value.hidden.filter(key => key !== id) : item.view ? value.hidden : [...value.hidden, id],
                    activeViews: !item.view ? active : enabled ? [...new Set([...active, id])] : active.filter(key => key !== id),
                  })} />
                {dashboard && visible && <>
                  <Toggle label={t("pluginPreferences.replace")} checked={value.replaceAll === id}
                    change={enabled => onChange({ ...value, replaceAll: enabled ? id : undefined })} />
                  <Toggle label={t("pluginPreferences.startup")} checked={value.startupPanel === id}
                    change={enabled => onChange({ ...value, startupPanel: enabled ? id : undefined })} />
                </>}
              </div>
            );
          })}
          {hasPluginSettings(current.manifest) ?
            <PluginSettingsSection key={current.manifest.id + current.manifest.version} host={host} manifest={current.manifest} search={current.match ? "" : term} />
            : <p className="text-sm text-slate-500">{t("pluginPreferences.empty")}</p>}
        </div>
      ) : <p className="text-sm text-slate-500">{t(term ? "pluginPreferences.noMatches" : "plugins.empty")}</p>}
      <p className="text-xs text-slate-500">{t("plugins.syncDescription")}</p>
    </div>
  );
}
