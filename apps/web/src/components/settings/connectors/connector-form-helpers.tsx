import type { ConnectorFieldSchema, ConnectorManifest } from "@edgeever/connectors";
import type { ConnectorBindingSummary, ConnectorRecordSummary } from "@edgeever/shared";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { ConnectorSyncOutcome } from "@/lib/connector-setup";

export type ConnectorFeedbackState =
  | { kind: "notice"; tone: "success" | "error" | "info"; text: string }
  | {
    kind: "running";
    connector: ConnectorRecordSummary;
    binding: ConnectorBindingSummary;
    isInitialSync: boolean;
    pullOnly: boolean;
  }
  | {
    kind: "sync-result";
    connector: ConnectorRecordSummary;
    binding: ConnectorBindingSummary;
    outcome: ConnectorSyncOutcome;
    isInitialSync: boolean;
    pullOnly: boolean;
  }
  | {
    kind: "sync-error";
    connector: ConnectorRecordSummary;
    binding: ConnectorBindingSummary;
    message: string;
    isInitialSync: boolean;
    pullOnly: boolean;
  }
  | {
    kind: "desktop-pending";
    connector: ConnectorRecordSummary;
    binding?: ConnectorBindingSummary;
  }
  | {
    kind: "push-skipped";
    connector: ConnectorRecordSummary;
    binding: ConnectorBindingSummary;
  };

export const SCHEDULE_PRESETS = [
  { value: "", labelKey: "connectors.schedule.manual" },
  { value: "*/15 * * * *", labelKey: "connectors.schedule.every15m" },
  { value: "*/30 * * * *", labelKey: "connectors.schedule.every30m" },
  { value: "0 * * * *", labelKey: "connectors.schedule.hourly" },
  { value: "0 */6 * * *", labelKey: "connectors.schedule.every6h" },
  { value: "0 9 * * *", labelKey: "connectors.schedule.daily9" },
  { value: "custom", labelKey: "connectors.schedule.custom" },
] as const;

export const pickBilingualText = (useZhContent: boolean, fallback: string, zhText?: string | null) =>
  useZhContent && zhText ? zhText : fallback;

export const localizeFieldLabel = (field: ConnectorFieldSchema, useZhContent: boolean) =>
  pickBilingualText(useZhContent, field.label, field.labelZh);

export const localizeFieldDescription = (field: ConnectorFieldSchema, useZhContent: boolean) =>
  useZhContent && field.descriptionZh ? field.descriptionZh : field.description;

export const localizeFieldPlaceholder = (field: ConnectorFieldSchema, useZhContent: boolean) =>
  useZhContent && field.placeholderZh ? field.placeholderZh : field.placeholder;

export const getAllBindingFields = (manifest?: ConnectorManifest | null): ConnectorFieldSchema[] =>
  manifest
    ? [
      ...manifest.bindingFields,
      ...(manifest.pushTargetFields ?? []).filter(
        (field) => !manifest.bindingFields.some((existing) => existing.key === field.key),
      ),
    ]
    : [];

export const buildDefaultFieldValues = (fields: ConnectorFieldSchema[], existing?: Record<string, unknown>) => {
  const values: Record<string, string | boolean> = {};
  for (const field of fields) {
    if (field.type === "secret") continue;
    const raw = existing && Object.prototype.hasOwnProperty.call(existing, field.key)
      ? existing[field.key]
      : field.defaultValue;
    if (field.type === "boolean") {
      values[field.key] = raw === true || raw === "true";
    } else if (raw !== undefined && raw !== null) {
      values[field.key] = String(raw);
    } else {
      values[field.key] = "";
    }
  }
  return values;
};

export const formatConnectorScheduleLabel = (
  scheduleCron: string,
  t: (key: string) => string,
) => {
  const matched = SCHEDULE_PRESETS.find(
    (preset) => preset.value && preset.value !== "custom" && preset.value === scheduleCron,
  );
  return matched ? t(matched.labelKey) : scheduleCron;
};

export type ConnectorSchemaFieldProps = {
  field: ConnectorFieldSchema;
  useZhContent: boolean;
  values: Record<string, string | boolean>;
  onChange: (key: string, value: string | boolean) => void;
  secretState?: {
    values: Record<string, string>;
    onChange: (key: string, value: string) => void;
    configuredKeys: string[];
  };
};

export function ConnectorSchemaField({
  field,
  useZhContent,
  values,
  onChange,
  secretState,
}: ConnectorSchemaFieldProps) {
  const { t } = useTranslation();
  const label = localizeFieldLabel(field, useZhContent);
  const description = localizeFieldDescription(field, useZhContent);
  const placeholder = localizeFieldPlaceholder(field, useZhContent);

  if (field.type === "secret" && secretState) {
    const alreadySaved = secretState.configuredKeys.includes(field.key);
    return (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <label className="text-xs font-medium text-slate-700">
            {label}{field.required ? " *" : ""}
          </label>
          {alreadySaved ? (
            <span className="text-[11px] text-slate-600">{t("connectors.secretSavedHint")}</span>
          ) : null}
        </div>
        <Input
          type="password"
          autoComplete="off"
          value={secretState.values[field.key] ?? ""}
          placeholder={alreadySaved ? t("connectors.secretKeepPlaceholder") : placeholder}
          onChange={(event) => secretState.onChange(field.key, event.target.value)}
        />
        {description ? <p className="text-[11px] text-slate-500">{description}</p> : null}
      </div>
    );
  }

  if (field.type === "boolean") {
    return (
      <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2">
        <div>
          <p className="text-xs font-medium text-slate-700">{label}</p>
          {description ? <p className="text-[11px] text-slate-500">{description}</p> : null}
        </div>
        <Switch
          checked={Boolean(values[field.key])}
          onCheckedChange={(checked) => onChange(field.key, checked)}
        />
      </div>
    );
  }

  if (field.type === "select" && field.options?.length) {
    return (
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-slate-700">
          {label}{field.required ? " *" : ""}
        </label>
        <Select
          value={String(values[field.key] ?? field.defaultValue ?? "")}
          onValueChange={(value) => onChange(field.key, value)}
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {field.options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {pickBilingualText(useZhContent, option.label, option.labelZh)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {description ? <p className="text-[11px] text-slate-500">{description}</p> : null}
      </div>
    );
  }

  if (field.type === "textarea") {
    return (
      <div className="space-y-1.5">
        <label className="text-xs font-medium text-slate-700">
          {label}{field.required ? " *" : ""}
        </label>
        <Textarea
          rows={3}
          value={String(values[field.key] ?? "")}
          placeholder={placeholder}
          onChange={(event) => onChange(field.key, event.target.value)}
        />
        {description ? <p className="text-[11px] text-slate-500">{description}</p> : null}
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <label className="text-xs font-medium text-slate-700">
        {label}{field.required ? " *" : ""}
      </label>
      <Input
        type={field.type === "number" ? "number" : "text"}
        value={String(values[field.key] ?? "")}
        placeholder={placeholder}
        onChange={(event) => onChange(field.key, event.target.value)}
      />
      {description ? <p className="text-[11px] text-slate-500">{description}</p> : null}
    </div>
  );
}
