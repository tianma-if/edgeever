import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppConfirmDialog } from "@/components/dialogs/ConfirmDialogs";
import { PluginMultiSetting } from "./PluginMultiSetting";
import { applySettings, exportSettings } from "./plugin-settings-transfer";
import { ChevronRight } from "lucide-react";
import type { PluginManifest, PluginSettingField, PluginSettingValue } from "@edgeever/plugin-api";
import type { EdgeEverPluginHost } from "@/lib/plugins/plugin-host";
import {
  createPluginSettingWriteQueue,
  planPluginSettingWrite,
  pluginSettingLoadSignature,
} from "./plugin-settings-commit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { SETTINGS_ITEM_TITLE_CLASSNAME } from "@/components/settings/settings-ui";
import { groupPluginSettingFields } from "./plugin-settings-layout";
import { localizePluginSettingField } from "./plugin-settings-localization";

const PluginSettingListDialog = ({ field }: { field: PluginSettingField }) => {
  const { t } = useTranslation();
  const list = field.list;
  if (!list) return null;

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-2 mt-0.5 h-7 gap-0.5 px-2 text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-950"
          aria-haspopup="dialog"
        >
          {list.actionLabel ?? t("plugins.settings.viewList")}
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </DialogTrigger>
      <DialogContent className="grid max-h-[min(720px,calc(100dvh-2rem))] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-md">
        <DialogHeader className="space-y-1.5 border-b border-slate-200 p-6 pb-4 pr-12 text-left">
          <DialogTitle>{list.title ?? field.label}</DialogTitle>
          <DialogDescription>{t("plugins.settings.listCount", { count: list.items.length })}</DialogDescription>
        </DialogHeader>
        <ul className="min-h-0 divide-y divide-slate-100 overflow-y-auto pb-1">
          {list.items.map((item, index) => (
            <li key={`${item.title}:${item.description ?? ""}:${index}`} className="px-6 py-3">
              <div className="text-xs font-normal leading-5 text-slate-800">{item.title}</div>
              {item.description ? <div className="mt-0.5 text-xs leading-5 text-slate-500">{item.description}</div> : null}
            </li>
          ))}
        </ul>
        <DialogFooter className="border-t border-slate-200 p-4 sm:justify-end">
          <DialogClose asChild>
            <Button type="button" variant="outline" size="sm">{t("common.close")}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const PluginSettingFieldRow = ({
  configuredSecret,
  compact = false,
  disabled,
  field,
  inputId,
  onBlur,
  onChange,
  value,
}: {
  configuredSecret: boolean;
  compact?: boolean;
  disabled: boolean;
  field: PluginSettingField;
  inputId: string;
  onBlur?: () => void;
  onChange: (value: PluginSettingValue | "") => void;
  value: PluginSettingValue | "";
}) => {
  const { t } = useTranslation();
  const descriptionId = field.description ? `${inputId}-description` : undefined;
  const label = (
    <label htmlFor={inputId} className={`block ${SETTINGS_ITEM_TITLE_CLASSNAME}`}>
      {field.label}
      {field.required ? <span className="ml-1 text-rose-600" aria-hidden="true">*</span> : null}
    </label>
  );

  const content = (
    <>
      <div className="min-w-0">
        {label}
        {field.description ? <p id={descriptionId} className="mt-1 text-xs leading-5 text-slate-500">{field.description}</p> : null}
        <PluginSettingListDialog field={field} />
      </div>
      <div className={field.type === "boolean" ? "shrink-0 pt-0.5" : "min-w-0 md:max-w-xl"}>
        {field.type === "boolean" ? (
          <Switch
            id={inputId}
            aria-describedby={descriptionId}
            aria-label={field.label}
            checked={value === true}
            disabled={disabled}
            onCheckedChange={onChange}
          />
        ) : field.type === "multi" ? (
          <PluginMultiSetting field={field} disabled={disabled} value={Array.isArray(value) ? value : []} onChange={onChange} />
        ) : field.type === "number" && field.control === "slider" ? (
          <div className="flex items-center gap-3">
            <input type="range" className="min-w-0 flex-1 accent-slate-700 dark:accent-slate-300" id={inputId} disabled={disabled} aria-describedby={descriptionId}
              min={field.min} max={field.max} step={field.step} value={Number(value)} onChange={e => onChange(e.target.valueAsNumber)} />
            <output htmlFor={inputId} className="text-xs tabular-nums">{value}</output>
          </div>
        ) : field.type === "select" ? (
          <Select
            disabled={disabled}
            value={value === "" ? (field.required ? "" : "none") : `option:${value}`}
            onValueChange={(next) => onChange(next === "none" ? "" : next.slice(7))}
          >
            <SelectTrigger id={inputId} aria-describedby={descriptionId} aria-required={field.required}>
              <SelectValue placeholder={t("plugins.settings.none")} />
            </SelectTrigger>
            <SelectContent>
              {!field.required ? <SelectItem value="none">{t("plugins.settings.none")}</SelectItem> : null}
              {field.options.map((option) => <SelectItem key={option.value} value={`option:${option.value}`}>{option.label}</SelectItem>)}
            </SelectContent>
          </Select>
        ) : (
          <Input
            id={inputId}
            aria-describedby={descriptionId}
            required={field.required && !(field.type === "secret" && configuredSecret)}
            autoComplete={field.type === "secret" ? "new-password" : "off"}
            disabled={disabled}
            type={field.type === "secret" ? "password" : field.type === "number" ? "number" : field.control === "color" ? "color" : "text"}
            readOnly={field.type === "text" && field.control === "hotkey"}
            onKeyDown={event => {
              if (field.type !== "text" || field.control !== "hotkey" || ["Tab", "Escape"].includes(event.key)) return;
              event.preventDefault();
              event.stopPropagation();
              if (["Shift", "Control", "Alt", "Meta"].includes(event.key)) return;
              onChange(["Backspace", "Delete"].includes(event.key) ? "" : [
                event.ctrlKey && "Ctrl", event.altKey && "Alt", event.shiftKey && "Shift", event.metaKey && "Meta",
                event.key === " " ? "Space" : event.key.toUpperCase(),
              ].filter(Boolean).join("+"));
            }}
            value={String(value)}
            placeholder={field.type === "secret" && configuredSecret
              ? t("plugins.settings.secretConfigured")
              : field.type === "text" || field.type === "secret"
                ? field.placeholder
                : undefined}
            min={field.type === "number" ? field.min : undefined}
            max={field.type === "number" ? field.max : undefined}
            step={field.type === "number" ? field.step ?? "any" : undefined}
            onBlur={onBlur}
            onChange={(event) => onChange(
              field.type === "number" && event.target.value !== "" ? Number(event.target.value) : event.target.value,
            )}
          />
        )}
      </div>
    </>
  );

  if (compact) {
    return (
      <div className="flex min-w-0 items-start justify-between gap-3 rounded-lg bg-slate-50/60 p-3">
        {content}
      </div>
    );
  }

  return (
    <div className={field.type === "boolean"
      ? "flex min-w-0 items-start justify-between gap-4 py-3.5"
      : "grid min-w-0 gap-3 py-3.5 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] md:gap-8"}>
      {content}
    </div>
  );
};

export const PluginSettingsSection = ({ host, manifest, search = "" }: { host: EdgeEverPluginHost; manifest: PluginManifest; search?: string }) => {
  const { t, i18n } = useTranslation();
  const formId = useId();
  const fields = manifest.settings?.fields ?? [];
  const localizedFields = fields.map((field) => localizePluginSettingField(field, i18n.resolvedLanguage ?? i18n.language));
  const file = useRef<HTMLInputElement>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const fieldLoadSignature = pluginSettingLoadSignature(fields);
  const fieldsRef = useRef(fields);
  fieldsRef.current = fields;
  const settingWrites = useRef(createPluginSettingWriteQueue()).current;
  const valuesRef = useRef<Record<string, PluginSettingValue | "">>({});
  const committedRef = useRef<Record<string, PluginSettingValue | "">>({});
  const revisionRef = useRef<Record<string, number>>({});
  const loadedRef = useRef(false);
  const [values, setValues] = useState<Record<string, PluginSettingValue | "">>({});
  const [configuredSecrets, setConfiguredSecrets] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(fields.length > 0);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  valuesRef.current = values;

  useEffect(() => {
    let active = true;
    const currentFields = fieldsRef.current;
    const started = { ...revisionRef.current };
    loadedRef.current = false;
    setLoading(currentFields.length > 0);
    setError(null);
    setLoadError(null);
    void Promise.all(currentFields.map(async (field) => {
      if (field.type === "secret") return { key: field.key, value: "" as const, configured: await host.hasSettingValue(manifest.id, field.key) };
      return { key: field.key, value: await host.getSettingValue(manifest.id, field.key) ?? "", configured: false };
    })).then((loaded) => {
      if (!active) return;
      setValues((current) => {
        const next = { ...current };
        for (const item of loaded) {
          if ((revisionRef.current[item.key] ?? 0) !== (started[item.key] ?? 0)) continue;
          next[item.key] = item.value;
          committedRef.current[item.key] = item.value;
        }
        return next;
      });
      setConfiguredSecrets(Object.fromEntries(loaded.map((item) => [item.key, item.configured])));
      loadedRef.current = true;
      setLoading(false);
    }).catch((error) => {
      if (!active) return;
      setLoadError(error instanceof Error ? error.message : String(error));
      setLoading(false);
    });
    return () => { active = false; };
  }, [host, manifest.id, manifest.version, fieldLoadSignature, loadAttempt]);

  const flushSettings = () => {
    if (!loadedRef.current) return;
    for (const field of fieldsRef.current) {
      if ((revisionRef.current[field.key] ?? 0) === 0) continue;
      const plan = planPluginSettingWrite(field, valuesRef.current[field.key] ?? "");
      if (plan.action === "set") void host.setSettingValue(manifest.id, field.key, plan.value);
      else if (plan.action === "remove") void host.removeSettingValue(manifest.id, field.key);
    }
  };
  const flushRef = useRef(flushSettings);
  flushRef.current = flushSettings;

  useEffect(() => {
    const flush = () => flushRef.current();
    window.addEventListener("pagehide", flush);
    const stopHibernatePrepare = window.edgeeverDesktop?.onHibernatePrepare?.(flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      stopHibernatePrepare?.();
      flush();
    };
  }, [host, manifest.id]);

  const commands = host.getSnapshot().commands.filter(c => c.pluginId === manifest.id && manifest.settings?.commands?.includes(c.id));
  const fieldGroups = groupPluginSettingFields(localizedFields.filter(field =>
    (!field.visibleWhen || values[field.visibleWhen.key] === field.visibleWhen.equals)
    && [field.group, field.label, field.description, field.key].some(text => text?.toLocaleLowerCase().includes(search.toLocaleLowerCase()))));
  const transfer = async (mode: "reset" | "import" | "export", input?: File) => {
    setBusy(true);
    setError(null);
    try {
      await settingWrites.drain();
      if (mode === "export") {
        const data = await exportSettings(host, manifest);
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
        a.download = manifest.id + ".json";
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      } else {
        if (mode === "import" && (!input || input.size > 1_000_000)) throw new Error("Invalid file");
        revisionRef.current = {};
        await applySettings(host, manifest, await input?.text());
        setLoadAttempt(n => n + 1);
      }
    } catch {
      setError(t("pluginPreferences.invalid"));
    } finally { setBusy(false); }
  };
  if (!fields.length && !commands.length) return null;

  const settingError = (field: PluginSettingField, reason: "required" | "invalid") =>
    reason === "required"
      ? t("plugins.settings.required", { name: field.label })
      : t("plugins.settings.invalid", { name: field.label });

  const persistSetting = (field: PluginSettingField, value: PluginSettingValue | "") => {
    const plan = planPluginSettingWrite(field, value);
    if (plan.action === "keep") {
      if (plan.error) setError(settingError(field, plan.error));
      return;
    }
    const seen = revisionRef.current[field.key] ?? 0;
    void settingWrites.enqueue(field.key, async () => {
      try {
        if (plan.action === "set") await host.setSettingValue(manifest.id, field.key, plan.value);
        else await host.removeSettingValue(manifest.id, field.key);
        if ((revisionRef.current[field.key] ?? 0) !== seen) return;
        committedRef.current[field.key] = plan.action === "set" ? plan.value : "";
        delete revisionRef.current[field.key];
        if (field.type === "secret") setConfiguredSecrets((current) => ({ ...current, [field.key]: true }));
      } catch (writeError) {
        if ((revisionRef.current[field.key] ?? 0) !== seen) return;
        if (field.type !== "secret") {
          setValues((current) => current[field.key] === value
            ? { ...current, [field.key]: committedRef.current[field.key] ?? "" }
            : current);
        }
        setError(writeError instanceof Error ? writeError.message : String(writeError));
      }
    });
  };

  const changeSetting = (field: PluginSettingField, value: PluginSettingValue | "") => {
    revisionRef.current[field.key] = (revisionRef.current[field.key] ?? 0) + 1;
    valuesRef.current = { ...valuesRef.current, [field.key]: value };
    setError(null);
    setValues((current) => ({ ...current, [field.key]: value }));
    persistSetting(field, value);
  };

  const settleSetting = (field: PluginSettingField) => {
    const value = valuesRef.current[field.key] ?? "";
    const plan = planPluginSettingWrite(field, value);
    if (field.type === "secret") {
      if (plan.action !== "set") return;
      valuesRef.current = { ...valuesRef.current, [field.key]: "" };
      setValues((current) => current[field.key] === value ? { ...current, [field.key]: "" } : current);
      return;
    }
    if (plan.action === "keep") {
      const restored = committedRef.current[field.key] ?? "";
      valuesRef.current = { ...valuesRef.current, [field.key]: restored };
      setValues((current) => ({ ...current, [field.key]: restored }));
      setError(null);
    }
  };

  return (
    <section className="min-w-0" aria-labelledby={`${formId}-title`}>
      {resetOpen && <AppConfirmDialog title={t("sidebarSettings.reset")} description={t("pluginPreferences.confirm")}
        confirmLabel={t("sidebarSettings.reset")} tone="neutral" onCancel={() => setResetOpen(false)}
        onConfirm={() => { setResetOpen(false); void transfer("reset"); }} />}
      <header className="border-b border-slate-200 pb-3">
        <h3 id={`${formId}-title`} className="sr-only">{t("plugins.settings.title")}</h3>
        {fields.some(f => f.type !== "secret") && <div className="mt-2 flex flex-wrap gap-1">
          <input ref={file} type="file" hidden accept=".json" onChange={e => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void transfer("import", f);
          }} />
          <Button type="button" size="sm" variant="outline" disabled={busy || loading} onClick={() => file.current?.click()}>{t("pluginPreferences.import")}</Button>
          <Button type="button" size="sm" variant="outline" disabled={busy || loading || Boolean(loadError)} onClick={() => void transfer("export")}>{t("pluginPreferences.export")}</Button>
          <Button type="button" size="sm" variant="ghost" disabled={busy || loading} onClick={() => setResetOpen(true)}>{t("sidebarSettings.reset")}</Button>
        </div>}
        {!search && commands.map(command => <Button type="button" key={command.id} variant="soft" className="mr-2 mt-2" size="sm"
          onClick={() => void host.runCommand(manifest.id, command.id).catch(e => setError(String(e)))}>{command.title}</Button>)}
      </header>
      {loading ? <p className="py-8 text-xs leading-5 text-slate-500" role="status">{t("common.loading")}</p> : loadError ? (
        <div className="mt-4 grid justify-items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4">
          <p className="text-xs leading-6 text-rose-700" role="alert">{t("plugins.settings.loadFailed", { message: loadError })}</p>
          <Button size="sm" variant="outline" onClick={() => setLoadAttempt((attempt) => attempt + 1)}>{t("plugins.settings.retry")}</Button>
        </div>
      ) : (
        <form onSubmit={(event) => event.preventDefault()}>
          {search && !fieldGroups.length && <p className="py-4 text-sm text-slate-500">{t("pluginPreferences.noMatches")}</p>}
          <div className="divide-y divide-slate-100">
            {fieldGroups.map((group) => {
              const rows = group.fields.map((field) => {
                const value = values[field.key] ?? "";
                const inputId = `${formId}-${field.key}`;
                return (
                  <PluginSettingFieldRow
                    key={field.key}
                    compact={group.compact}
                    configuredSecret={Boolean(configuredSecrets[field.key])}
                    disabled={busy || Boolean(field.disabledWhen && values[field.disabledWhen.key] === field.disabledWhen.equals)}
                    field={field}
                    inputId={inputId}
                    value={value}
                    onBlur={field.type === "boolean" || field.type === "select" ? undefined : () => settleSetting(field)}
                    onChange={(nextValue) => changeSetting(field, nextValue)}
                  />
                );
              });
              const heading = group.fields[0]?.group;
              return (
                <div key={group.id} className="pt-3">
                  {heading && <h4 className="text-sm font-semibold">{heading}</h4>}
                  <div className={group.compact ? "grid gap-2 py-3 sm:grid-cols-2" : "divide-y divide-slate-100"}>
                    {rows}
                  </div>
                </div>
              );
            })}
          </div>
          {error ? <p className="border-t border-slate-200 pt-3 text-xs leading-5 text-rose-700" role="alert">{t("plugins.settings.saveFailed", { message: error })}</p> : null}
        </form>
      )}
    </section>
  );
};
