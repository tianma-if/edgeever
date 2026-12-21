import { useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import type { EdgeEverPluginHost } from "@/lib/plugins/plugin-host";
import { orderEntries, pluginEntryId, type Dock, type SidebarPreference } from "@/lib/sidebar-preference";
import { PluginSidebarView } from "./PluginSidebarView";

export function PluginDock({ position, host, layout, change }: {
  position: Dock;
  host: EdgeEverPluginHost;
  layout: SidebarPreference;
  change: (layout: SidebarPreference) => void;
}) {
  const { t } = useTranslation();
  const [selected, select] = useState("");
  const { sidebarItems } = useSyncExternalStore(host.subscribe, host.getSnapshot);
  const active = layout.activeViews ?? [];
  const tabs = orderEntries(sidebarItems.flatMap(item => {
    const id = pluginEntryId(item);
    if (!item.view?.mount || !active.includes(id) || layout.hidden.includes(id)
      || (layout.placements?.[id] ?? item.view.placement ?? "sidebar") !== position) return [];
    return [{ id, label: item.label, view: item.view }];
  }), layout.navigation);
  const current = tabs.find(tab => tab.id === selected) ?? tabs[0];
  if (!current) return null;
  const close = () => change({ ...layout, activeViews: active.filter(id => id !== current.id) });
  const style = position === "right" ? { width: layout.rightWidth ?? 300, maxWidth: "30vw" }
    : position === "activity" ? { width: "min(12rem, 15vw)" }
    : position === "bottom" ? { height: layout.bottomHeight ?? 220, maxHeight: "35vh" }
    : { maxHeight: position === "sidebar" ? "30vh" : "14vh" };
  return (
    <section data-plugin-dock={position} style={style} className="flex min-h-0 shrink-0 flex-col overflow-hidden border text-sm">
      <div className="flex items-center gap-1 px-1">
        <div className="flex flex-1 gap-1 overflow-x-auto">
          {tabs.map(tab => (
            <Button size="sm" key={tab.id} variant={tab === current ? "soft" : "ghost"}
              aria-pressed={tab === current} onClick={() => select(tab.id)}>{tab.label}</Button>
          ))}
        </div>
        <Button variant="ghost" size="sm" aria-label={t("workspaceLayout.close") + " " + current.label} onClick={close}>
          <X className="size-4" />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <PluginSidebarView key={current.id} view={current.view} onFailure={close} />
      </div>
    </section>
  );
}
