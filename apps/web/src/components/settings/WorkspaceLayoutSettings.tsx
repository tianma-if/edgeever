import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { docks, parseLayout, pluginEntryId, type Dock } from "@/lib/sidebar-preference";
import type { SidebarSettingsProps } from "./SidebarSettingsItem";

export function WorkspaceLayoutSettings({ value, plugins, onChange }: SidebarSettingsProps) {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  const [invalid, setInvalid] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const presets = value.presets ?? [];
  const active = value.activeViews ?? [];
  const save = () => {
    onChange({ ...value, presets: [...presets, { name: name.trim(), layout: parseLayout(value) }] });
    setName("");
  };
  const download = () => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(parseLayout(value), null, 2)], { type: "application/json" }));
    link.download = "edgeever-layout.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  const upload = async (input: File) => {
    try {
      if (input.size > 2_000_000) throw new Error("Layout too large");
      onChange({ ...parseLayout(JSON.parse(await input.text())), startupPanel: value.startupPanel, presets });
      setInvalid(false);
    } catch { setInvalid(true); }
  };
  return (
    <section className="space-y-2 text-sm">
      <h3 className="text-xs font-medium text-slate-500">{t("workspaceLayout.title")}</h3>
      {plugins.map(item => {
        if (!item.view) return null;
        const id = pluginEntryId(item);
        const hidden = !item.view.tree && value.hidden.includes(id);
        return (
          <div className="flex items-center gap-2" key={id}>
            <span className="flex-1 truncate">{item.label}</span>
            {item.view.mount && (
              <Select value={value.placements?.[id] ?? item.view.placement ?? "sidebar"}
                onValueChange={position => onChange({ ...value, placements: { ...value.placements, [id]: position as Dock } })}>
                <SelectTrigger aria-label={item.label} className="w-32"><SelectValue /></SelectTrigger>
                <SelectContent>{docks.map(dock => <SelectItem key={dock} value={dock}>{t(`workspaceLayout.${dock}`)}</SelectItem>)}</SelectContent>
              </Select>
            )}
            <Switch aria-label={t("workspaceLayout.enable") + " " + item.label} disabled={hidden}
              checked={!hidden && active.includes(id)} onCheckedChange={checked => onChange({
                ...value, hidden: checked ? value.hidden.filter(key => key !== id) : value.hidden, activeViews: checked ? [...active, id] : active.filter(key => key !== id),
              })} />
          </div>
        );
      })}
      {plugins.some(item => item.view?.mount) && (["rightWidth", "bottomHeight"] as const).map(key => {
        const size = value[key] ?? (key === "rightWidth" ? 300 : 220);
        return (
          <label className="flex items-center gap-2" key={key}>
            {t(`workspaceLayout.${key}`)}
            <input className="min-w-0 flex-1" type="range" min={120} max={600} value={size}
              onChange={event => onChange({ ...value, [key]: event.target.valueAsNumber })} />
            {size}px
          </label>
        );
      })}
      <div className="flex items-center gap-2">
        <Input value={name} maxLength={48} placeholder={t("workspaceLayout.name")} onChange={e => setName(e.target.value)} />
        <Button size="sm" disabled={!name.trim() || presets.length >= 24 || presets.some(p => p.name === name.trim())}
          onClick={save}>{t("workspaceLayout.save")}</Button>
      </div>
      {presets.map((preset, i) => (
        <div className="flex gap-1" key={preset.name}>
          <Button size="sm" variant="outline" className="min-w-0 flex-1" onClick={() => onChange({ ...preset.layout, startupPanel: value.startupPanel, presets })}>
            <span className="truncate">{preset.name}</span>
          </Button>
          <Button size="sm" variant="ghost" aria-label={t("workspaceLayout.delete") + " " + preset.name}
            onClick={() => onChange({ ...value, presets: presets.filter((_, index) => index !== i) })}><Trash2 className="size-4" /></Button>
        </div>
      ))}
      <input ref={file} type="file" accept=".json" hidden onChange={e => {
        const input = e.target.files?.[0];
        if (input) void upload(input);
        e.target.value = "";
      }} />
      <Button size="sm" variant="ghost" onClick={() => file.current?.click()}>{t("workspaceLayout.import")}</Button>
      <Button size="sm" variant="ghost" onClick={download}>{t("workspaceLayout.export")}</Button>
      {invalid && <p role="alert">{t("workspaceLayout.invalid")}</p>}
    </section>
  );
}
