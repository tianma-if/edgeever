import { WorkspaceLayoutSettings } from "./WorkspaceLayoutSettings";
import { useState } from "react";
import { GripVertical, PanelLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import type { RegisteredPluginSidebarItem } from "@/lib/plugins/plugin-host-types";
import { defaultSidebar, moveEntry, orderEntries, pluginEntryId, type SidebarGroup, type SidebarPreference } from "@/lib/sidebar-preference";
import { SETTINGS_ITEM_ICON_CLASSNAME, SETTINGS_ITEM_TITLE_CLASSNAME } from "./settings-ui";

export type SidebarSettingsProps = {
  value: SidebarPreference;
  onChange: (value: SidebarPreference) => void;
  plugins: RegisteredPluginSidebarItem[];
  showShared: boolean;
};

export const SidebarSettingsItem = ({ value, onChange, plugins, showShared }: SidebarSettingsProps) => {
  const { t } = useTranslation();
  const [drag, setDrag] = useState<{ group: SidebarGroup; id: string } | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const entries = {
    navigation: [
      { id: "all", label: t("notebookPane.allMemos") },
      ...plugins.filter(item => !item.view?.tree).map(item => ({ id: pluginEntryId(item), label: item.label })),
      ...(showShared ? [{ id: "shared", label: t("notebookPane.sharedWithMe") }] : []),
    ],
    shortcuts: [
      { id: "tags", label: t("mobileSheets.tags") },
      { id: "assets", label: t("mobileSheets.assets") },
      { id: "templates", label: t("nav.templates") },
      { id: "plugins", label: t("plugins.toolbar.open") },
      { id: "trash", label: t("notebookPane.trash") },
    ],
  };

  return (
    <Dialog>
      <div className="flex min-h-16 items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <PanelLeft className={SETTINGS_ITEM_ICON_CLASSNAME} />
          <span className={SETTINGS_ITEM_TITLE_CLASSNAME}>{t("sidebarSettings.label")}</span>
        </div>
        <DialogTrigger asChild>
          <Button variant="outline" size="sm">{t("sidebarSettings.customize")}</Button>
        </DialogTrigger>
      </div>
      <DialogContent className="flex max-h-[90dvh] max-w-md flex-col">
        <DialogHeader>
          <DialogTitle>{t("sidebarSettings.title")}</DialogTitle>
          <DialogDescription>{t("sidebarSettings.hint")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 overflow-y-auto">
          {(["navigation", "shortcuts"] as const).map(group => {
            const ordered = orderEntries(entries[group], value[group]);
            const ids = ordered.map(entry => entry.id);
            const move = (from: number, to: number) => {
              if (from === to || from < 0 || to < 0 || to >= ids.length) return;
              onChange({ ...value, [group]: moveEntry(value[group], ids, from, to) });
            };
            return (
              <section key={group}>
                <h3 className="mb-1.5 text-xs font-medium text-slate-500">{t(`sidebarSettings.${group}`)}</h3>
                <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {ordered.map(({ id, label }, index) => (
                    <div
                      key={id}
                      className="flex items-center gap-2 px-3 py-1 text-sm data-[target=true]:bg-workspace-selection"
                      data-target={target === id}
                      onDragOver={event => {
                        if (drag?.group !== group) return;
                        event.preventDefault();
                        setTarget(id);
                      }}
                      onDrop={event => {
                        if (drag?.group !== group) return;
                        event.preventDefault();
                        move(ids.indexOf(drag.id), index);
                      }}
                    >
                      <button
                        type="button"
                        draggable
                        className="-ml-2 flex h-8 w-8 shrink-0 cursor-grab items-center justify-center rounded text-slate-400 hover:text-slate-900 active:cursor-grabbing"
                        aria-label={t("sidebarSettings.move", { name: label })}
                        onDragStart={event => {
                          event.dataTransfer.setData("text/plain", id);
                          event.dataTransfer.effectAllowed = "move";
                          setDrag({ group, id });
                        }}
                        onDragEnd={() => {
                          setDrag(null);
                          setTarget(null);
                        }}
                        onKeyDown={event => {
                          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                          event.preventDefault();
                          move(index, index + (event.key === "ArrowUp" ? -1 : 1));
                        }}
                      >
                        <GripVertical className="h-4 w-4" />
                      </button>
                      <span className="min-w-0 flex-1 break-words">{label}</span>
                      <Switch
                        aria-label={label}
                        checked={!value.hidden.includes(id)}
                        onCheckedChange={checked => onChange({
                          ...value,
                          hidden: checked ? value.hidden.filter(key => key !== id) : [...value.hidden, id],
                        })}
                      />
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
          <WorkspaceLayoutSettings value={value} plugins={plugins} onChange={onChange} showShared={showShared} />
        </div>
        <div className="flex items-center justify-between">
          <Button variant="ghost" size="sm" onClick={() => onChange(value.presets?.length ? { ...defaultSidebar, presets: value.presets } : defaultSidebar)}>{t("sidebarSettings.reset")}</Button>
          <DialogClose asChild>
            <Button size="sm">{t("sidebarSettings.done")}</Button>
          </DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
};
