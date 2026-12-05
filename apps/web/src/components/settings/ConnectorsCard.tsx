import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ConnectorBrowseItem, ConnectorFieldSchema, ConnectorManifest } from "@edgeever/connectors";
import type { ConnectorBindingDirection, ConnectorBindingSummary, ConnectorRecordSummary } from "@edgeever/shared";
import {
  ArrowLeftRight,
  CheckCircle2,
  Clock,
  FolderSearch,
  History,
  Loader2,
  Pencil,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Trash2,
  XCircle,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, getOrCreateClientDeviceId } from "@/lib/api";
import { prefersChineseContent } from "@/lib/bilingual-content-locale";
import {
  browseConnectorItems,
  canExecuteConnectorHere,
  isDesktopConnectorRuntimeAvailable,
  isDesktopOnlyConnector,
  runConnectorBindingNow,
  testConnectorConnection,
} from "@/lib/connector-runner";
import { ConnectorProviderIcon } from "./ConnectorProviderIcon";

const SCHEDULE_PRESETS = [
  { value: "", labelKey: "connectors.schedule.manual" },
  { value: "*/15 * * * *", labelKey: "connectors.schedule.every15m" },
  { value: "*/30 * * * *", labelKey: "connectors.schedule.every30m" },
  { value: "0 * * * *", labelKey: "connectors.schedule.hourly" },
  { value: "0 */6 * * *", labelKey: "connectors.schedule.every6h" },
  { value: "0 9 * * *", labelKey: "connectors.schedule.daily9" },
  { value: "custom", labelKey: "connectors.schedule.custom" },
] as const;

const pickBilingualText = (useZhContent: boolean, fallback: string, zhText?: string | null) =>
  useZhContent && zhText ? zhText : fallback;

const localizeFieldLabel = (field: ConnectorFieldSchema, useZhContent: boolean) =>
  pickBilingualText(useZhContent, field.label, field.labelZh);

const localizeFieldDescription = (field: ConnectorFieldSchema, useZhContent: boolean) =>
  useZhContent && field.descriptionZh ? field.descriptionZh : field.description;

const localizeFieldPlaceholder = (field: ConnectorFieldSchema, useZhContent: boolean) =>
  useZhContent && field.placeholderZh ? field.placeholderZh : field.placeholder;

const buildDefaultFieldValues = (fields: ConnectorFieldSchema[], existing?: Record<string, unknown>) => {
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

export const ConnectorsCard = ({
  demoMode,
  onImported,
}: {
  demoMode: boolean;
  onImported?: () => Promise<void>;
}) => {
  const { t, i18n } = useTranslation();
  const useZhContent = prefersChineseContent(i18n.resolvedLanguage ?? i18n.language);
  const queryClient = useQueryClient();
  const isDesktop = isDesktopConnectorRuntimeAvailable();
  const currentDeviceId = useMemo(() => (isDesktop ? getOrCreateClientDeviceId() : null), [isDesktop]);
  const defaultTimezone = useMemo(
    () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    [],
  );

  const providersQuery = useQuery({
    queryKey: ["connector-providers"],
    queryFn: () => api.listConnectorProviders(),
  });

  const connectorsQuery = useQuery({
    queryKey: ["connectors"],
    queryFn: () => api.listConnectors(),
  });

  const notebooksQuery = useQuery({
    queryKey: ["notebooks"],
    queryFn: () => api.listNotebooks(),
  });

  const manifests = providersQuery.data?.providers ?? [];
  const manifestById = useMemo(() => {
    const map = new Map<string, ConnectorManifest>();
    for (const item of manifests) map.set(item.id, item);
    return map;
  }, [manifests]);

  const notebooks = notebooksQuery.data?.notebooks ?? [];
  const connectors = connectorsQuery.data?.connectors ?? [];
  const recentRuns = connectorsQuery.data?.recentRuns ?? [];

  // Connector create/edit dialog state
  const [connectorDialogOpen, setConnectorDialogOpen] = useState(false);
  const [editingConnector, setEditingConnector] = useState<ConnectorRecordSummary | null>(null);
  const [selectedProviderId, setSelectedProviderId] = useState<string>("");
  const [connectorName, setConnectorName] = useState("");
  const [configValues, setConfigValues] = useState<Record<string, string | boolean>>({});
  const [secretValues, setSecretValues] = useState<Record<string, string>>({});
  const [connectorEnabled, setConnectorEnabled] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  // Binding create/edit dialog state
  const [bindingDialogConnector, setBindingDialogConnector] = useState<ConnectorRecordSummary | null>(null);
  const [editingBinding, setEditingBinding] = useState<ConnectorBindingSummary | null>(null);
  const [bindingName, setBindingName] = useState("");
  const [bindingDirection, setBindingDirection] = useState<ConnectorBindingDirection>("pull");
  const [bindingPushNewLocalMemos, setBindingPushNewLocalMemos] = useState(false);
  const [bindingNotebookId, setBindingNotebookId] = useState("");
  const [bindingTagsInput, setBindingTagsInput] = useState("");
  const [bindingFieldValues, setBindingFieldValues] = useState<Record<string, string | boolean>>({});
  const [schedulePreset, setSchedulePreset] = useState<string>("");
  const [customCron, setCustomCron] = useState("");
  const [bindingEnabled, setBindingEnabled] = useState(true);
  const [bindingError, setBindingError] = useState<string | null>(null);

  // Browse & manual import dialog state
  const [browseConnector, setBrowseConnector] = useState<ConnectorRecordSummary | null>(null);
  const [browseQuery, setBrowseQuery] = useState("");
  const [browseParentId, setBrowseParentId] = useState("");
  const [browseItems, setBrowseItems] = useState<ConnectorBrowseItem[]>([]);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [selectedBrowseIds, setSelectedBrowseIds] = useState<Set<string>>(new Set());
  const [browseNotebookId, setBrowseNotebookId] = useState("");
  const [importingSelected, setImportingSelected] = useState(false);

  // Action feedback
  const [testingConnectorId, setTestingConnectorId] = useState<string | null>(null);
  const [runningBindingId, setRunningBindingId] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [showRuns, setShowRuns] = useState(false);

  const invalidateAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ["connectors"] });
  };

  const openCreateConnector = (initialProviderId?: string) => {
    const providerId = initialProviderId || manifests[0]?.id || "notion";
    const manifest = manifestById.get(providerId);
    setEditingConnector(null);
    setSelectedProviderId(providerId);
    setConnectorName(manifest ? pickBilingualText(useZhContent, manifest.name, manifest.nameZh) : "");
    setConfigValues(manifest ? buildDefaultFieldValues(manifest.credentialFields) : {});
    setSecretValues({});
    setConnectorEnabled(true);
    setFormError(null);
    setConnectorDialogOpen(true);
  };

  const openEditConnector = (connector: ConnectorRecordSummary) => {
    const manifest = manifestById.get(connector.providerId);
    setEditingConnector(connector);
    setSelectedProviderId(connector.providerId);
    setConnectorName(connector.name);
    setConfigValues(manifest ? buildDefaultFieldValues(manifest.credentialFields, connector.config) : {});
    setSecretValues({});
    setConnectorEnabled(connector.isEnabled);
    setFormError(null);
    setConnectorDialogOpen(true);
  };

  const saveConnectorMutation = useMutation({
    mutationFn: async () => {
      const manifest = manifestById.get(selectedProviderId);
      if (!manifest) throw new Error("Provider not found.");
      const config: Record<string, unknown> = {};
      const secrets: Record<string, string> = {};
      for (const field of manifest.credentialFields) {
        if (field.type === "secret") {
          const val = (secretValues[field.key] ?? "").trim();
          if (val) secrets[field.key] = val;
        } else {
          const val = configValues[field.key];
          if (field.type === "boolean") {
            config[field.key] = Boolean(val);
          } else if (field.type === "number") {
            if (String(val ?? "").trim()) config[field.key] = Number(val);
          } else if (String(val ?? "").trim()) {
            config[field.key] = String(val).trim();
          }
        }
      }

      if (editingConnector) {
        return api.updateConnector(editingConnector.id, {
          name: connectorName.trim(),
          config,
          secrets,
          isEnabled: connectorEnabled,
        });
      }
      return api.createConnector({
        providerId: selectedProviderId,
        name: connectorName.trim(),
        config,
        secrets,
        isEnabled: connectorEnabled,
      });
    },
    onSuccess: async () => {
      setConnectorDialogOpen(false);
      setBannerMessage({ kind: "success", text: t("connectors.saved") });
      await invalidateAll();
    },
    onError: (error) => {
      setFormError(error instanceof Error ? error.message : String(error));
    },
  });

  const deleteConnectorMutation = useMutation({
    mutationFn: (connectorId: string) => api.deleteConnector(connectorId),
    onSuccess: async () => {
      setBannerMessage({ kind: "success", text: t("connectors.deleted") });
      await invalidateAll();
    },
    onError: (error) => {
      setBannerMessage({ kind: "error", text: error instanceof Error ? error.message : String(error) });
    },
  });

  const openCreateBinding = (connector: ConnectorRecordSummary) => {
    const manifest = manifestById.get(connector.providerId);
    const allFields = manifest
      ? [
        ...manifest.bindingFields,
        ...(manifest.pushTargetFields ?? []).filter(
          (field) => !manifest.bindingFields.some((existing) => existing.key === field.key),
        ),
      ]
      : [];
    setBindingDialogConnector(connector);
    setEditingBinding(null);
    setBindingName(`${connector.name} · ${t("connectors.bindings.defaultName")}`);
    setBindingDirection("pull");
    setBindingPushNewLocalMemos(false);
    setBindingNotebookId(notebooks[0]?.id ?? "");
    setBindingTagsInput(connector.providerId);
    setBindingFieldValues(buildDefaultFieldValues(allFields));
    setSchedulePreset("");
    setCustomCron("");
    setBindingEnabled(true);
    setBindingError(null);
  };

  const openEditBinding = (connector: ConnectorRecordSummary, binding: ConnectorBindingSummary) => {
    const manifest = manifestById.get(connector.providerId);
    const allFields = manifest
      ? [
        ...manifest.bindingFields,
        ...(manifest.pushTargetFields ?? []).filter(
          (field) => !manifest.bindingFields.some((existing) => existing.key === field.key),
        ),
      ]
      : [];
    setBindingDialogConnector(connector);
    setEditingBinding(binding);
    setBindingName(binding.name);
    setBindingDirection(binding.direction ?? "pull");
    setBindingPushNewLocalMemos(binding.config?.pushNewLocalMemos === true);
    setBindingNotebookId(binding.notebookId);
    setBindingTagsInput(binding.defaultTags.join(", "));
    setBindingFieldValues(buildDefaultFieldValues(allFields, binding.config));
    const presetMatch = SCHEDULE_PRESETS.find((item) => item.value !== "custom" && item.value === (binding.scheduleCron ?? ""));
    if (presetMatch) {
      setSchedulePreset(presetMatch.value);
      setCustomCron("");
    } else if (binding.scheduleCron) {
      setSchedulePreset("custom");
      setCustomCron(binding.scheduleCron);
    } else {
      setSchedulePreset("");
      setCustomCron("");
    }
    setBindingEnabled(binding.isEnabled);
    setBindingError(null);
  };

  const saveBindingMutation = useMutation({
    mutationFn: async () => {
      if (!bindingDialogConnector) throw new Error("No connector selected.");
      const manifest = manifestById.get(bindingDialogConnector.providerId);
      if (!manifest) throw new Error("Provider not found.");
      const allFields = [
        ...manifest.bindingFields,
        ...(manifest.pushTargetFields ?? []).filter(
          (field) => !manifest.bindingFields.some((existing) => existing.key === field.key),
        ),
      ];
      const config: Record<string, unknown> = {};
      for (const field of allFields) {
        const val = bindingFieldValues[field.key];
        if (field.type === "boolean") {
          config[field.key] = Boolean(val);
        } else if (field.type === "number") {
          if (String(val ?? "").trim()) config[field.key] = Number(val);
        } else if (String(val ?? "").trim()) {
          config[field.key] = String(val).trim();
        }
      }
      if (bindingDirection === "push" || bindingDirection === "bidirectional") {
        config.pushNewLocalMemos = bindingPushNewLocalMemos;
      }
      const tags = bindingTagsInput
        .split(/[,，]+/)
        .map((item) => item.trim())
        .filter(Boolean);
      const effectiveCron = schedulePreset === "custom" ? customCron.trim() : schedulePreset;
      const scheduleCron = effectiveCron || null;
      const executorDeviceId = scheduleCron
        ? (currentDeviceId ?? editingBinding?.executorDeviceId ?? null)
        : null;

      if (editingBinding) {
        return api.updateConnectorBinding(bindingDialogConnector.id, editingBinding.id, {
          name: bindingName.trim(),
          direction: bindingDirection,
          notebookId: bindingNotebookId,
          config,
          defaultTags: tags,
          scheduleCron,
          scheduleTimezone: defaultTimezone,
          executorDeviceId,
          isEnabled: bindingEnabled,
        });
      }
      return api.createConnectorBinding(bindingDialogConnector.id, {
        name: bindingName.trim(),
        direction: bindingDirection,
        notebookId: bindingNotebookId,
        config,
        defaultTags: tags,
        scheduleCron,
        scheduleTimezone: defaultTimezone,
        executorDeviceId,
        isEnabled: bindingEnabled,
      });
    },
    onSuccess: async () => {
      setBindingDialogConnector(null);
      setBannerMessage({ kind: "success", text: t("connectors.bindings.saved") });
      await invalidateAll();
    },
    onError: (error) => {
      setBindingError(error instanceof Error ? error.message : String(error));
    },
  });

  const deleteBindingMutation = useMutation({
    mutationFn: ({ connectorId, bindingId }: { connectorId: string; bindingId: string }) =>
      api.deleteConnectorBinding(connectorId, bindingId),
    onSuccess: async () => {
      await invalidateAll();
    },
  });

  const handleTestConnector = async (connector: ConnectorRecordSummary) => {
    const manifest = manifestById.get(connector.providerId);
    if (!manifest) return;
    setTestingConnectorId(connector.id);
    setBannerMessage(null);
    try {
      const result = await testConnectorConnection(connector, manifest);
      setBannerMessage({
        kind: result.ok ? "success" : "error",
        text: result.ok
          ? t("connectors.testSuccess", { account: result.accountLabel || connector.name })
          : (result.detail || t("connectors.testFailed")),
      });
      await invalidateAll();
    } catch (error) {
      setBannerMessage({ kind: "error", text: error instanceof Error ? error.message : String(error) });
      await invalidateAll();
    } finally {
      setTestingConnectorId(null);
    }
  };

  const handleRunBinding = async (connector: ConnectorRecordSummary, binding: ConnectorBindingSummary) => {
    const manifest = manifestById.get(connector.providerId);
    if (!manifest) return;
    setRunningBindingId(binding.id);
    setBannerMessage(null);
    try {
      const result = await runConnectorBindingNow(connector, binding, manifest, {
        deviceId: currentDeviceId,
        triggerType: "manual",
      });
      const hasConflicts = result.conflictedMemoIds.length > 0;
      const isBidirectionalOrPush = binding.direction === "bidirectional" || binding.direction === "push" || result.pushedMemoIds.length > 0 || hasConflicts;
      setBannerMessage({
        kind: hasConflicts ? "error" : "success",
        text: hasConflicts
          ? t("connectors.syncCompletedWithConflicts", { conflicted: result.conflictedMemoIds.length })
          : isBidirectionalOrPush
            ? t("connectors.syncCompletedFull", {
              created: result.createdMemoIds.length,
              updated: result.updatedMemoIds.length,
              pushed: result.pushedMemoIds.length,
              skipped: result.skippedCount,
              conflicted: result.conflictedMemoIds.length,
            })
            : t("connectors.syncCompleted", {
              created: result.createdMemoIds.length,
              updated: result.updatedMemoIds.length,
              skipped: result.skippedCount,
            }),
      });
      await invalidateAll();
      if (
        result.createdMemoIds.length > 0
        || result.updatedMemoIds.length > 0
        || result.pushedMemoIds.length > 0
        || hasConflicts
      ) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["memos"] }),
          queryClient.invalidateQueries({ queryKey: ["notebooks"] }),
          queryClient.invalidateQueries({ queryKey: ["memo-connector-links"] }),
          onImported?.(),
        ]);
      }
    } catch (error) {
      setBannerMessage({ kind: "error", text: error instanceof Error ? error.message : String(error) });
      await invalidateAll();
    } finally {
      setRunningBindingId(null);
    }
  };

  const loadBrowseItems = async (connector: ConnectorRecordSummary, query: string, parentId: string) => {
    const manifest = manifestById.get(connector.providerId);
    if (!manifest) return;
    setBrowseLoading(true);
    setBrowseError(null);
    try {
      const result = await browseConnectorItems(connector, manifest, {
        query: query.trim() || undefined,
        parentId: parentId.trim() || undefined,
        limit: 30,
      });
      setBrowseItems(result.items);
    } catch (error) {
      setBrowseError(error instanceof Error ? error.message : String(error));
    } finally {
      setBrowseLoading(false);
    }
  };

  const openBrowseDialog = (connector: ConnectorRecordSummary) => {
    setBrowseConnector(connector);
    setBrowseQuery("");
    setBrowseParentId("");
    setBrowseItems([]);
    setSelectedBrowseIds(new Set());
    setBrowseNotebookId(connector.bindings[0]?.notebookId ?? notebooks[0]?.id ?? "");
    void loadBrowseItems(connector, "", "");
  };

  const handleImportBrowseSelection = async () => {
    if (!browseConnector || selectedBrowseIds.size === 0 || !browseNotebookId) return;
    const manifest = manifestById.get(browseConnector.providerId);
    if (!manifest) return;
    setImportingSelected(true);
    setBrowseError(null);
    try {
      let targetBinding = browseConnector.bindings.find((item) => item.notebookId === browseNotebookId);
      if (!targetBinding) {
        const created = await api.createConnectorBinding(browseConnector.id, {
          name: `${browseConnector.name} · ${t("connectors.browse.quickImportBinding")}`,
          direction: "pull",
          notebookId: browseNotebookId,
          defaultTags: [browseConnector.providerId],
          isEnabled: true,
        });
        targetBinding = created.binding;
      }
      const result = await runConnectorBindingNow(browseConnector, targetBinding, manifest, {
        selectedExternalIds: Array.from(selectedBrowseIds),
        deviceId: currentDeviceId,
        triggerType: "manual",
      });
      setBrowseConnector(null);
      setBannerMessage({
        kind: "success",
        text: t("connectors.syncCompleted", {
          created: result.createdMemoIds.length,
          updated: result.updatedMemoIds.length,
          skipped: result.skippedCount,
        }),
      });
      await Promise.all([
        invalidateAll(),
        queryClient.invalidateQueries({ queryKey: ["memos"] }),
        queryClient.invalidateQueries({ queryKey: ["notebooks"] }),
        onImported?.(),
      ]);
    } catch (error) {
      setBrowseError(error instanceof Error ? error.message : String(error));
    } finally {
      setImportingSelected(false);
    }
  };

  const activeManifest = manifestById.get(selectedProviderId);
  const activeBindingManifest = bindingDialogConnector ? manifestById.get(bindingDialogConnector.providerId) : null;

  const renderSchemaField = (
    field: ConnectorFieldSchema,
    values: Record<string, string | boolean>,
    onChange: (key: string, value: string | boolean) => void,
    secretState?: {
      values: Record<string, string>;
      onChange: (key: string, value: string) => void;
      configuredKeys: string[];
    },
  ) => {
    const label = localizeFieldLabel(field, useZhContent);
    const description = localizeFieldDescription(field, useZhContent);
    const placeholder = localizeFieldPlaceholder(field, useZhContent);

    if (field.type === "secret" && secretState) {
      const alreadySaved = secretState.configuredKeys.includes(field.key);
      return (
        <div key={field.key} className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-medium text-slate-700">
              {label}{field.required ? " *" : ""}
            </label>
            {alreadySaved ? (
              <span className="text-[11px] text-emerald-700">{t("connectors.secretSavedHint")}</span>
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
        <div key={field.key} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2">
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
        <div key={field.key} className="space-y-1.5">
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
        <div key={field.key} className="space-y-1.5">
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
      <div key={field.key} className="space-y-1.5">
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
  };

  const handleConnectorSubmit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    saveConnectorMutation.mutate();
  };

  const handleBindingSubmit = (event: FormEvent) => {
    event.preventDefault();
    setBindingError(null);
    saveBindingMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-card p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Plug className="h-4 w-4 text-slate-700" />
              <h3 className="text-sm font-semibold text-slate-950">{t("connectors.title")}</h3>
            </div>
            <p className="text-xs text-slate-500">{t("connectors.description")}</p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowRuns((prev) => !prev)}
            >
              <History className="mr-1.5 h-3.5 w-3.5" />
              {t("connectors.recentRuns")} ({recentRuns.length})
            </Button>
            <Button
              size="sm"
              disabled={demoMode || manifests.length === 0}
              onClick={() => openCreateConnector()}
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              {t("connectors.add")}
            </Button>
          </div>
        </div>

        {providersQuery.data && !providersQuery.data.encryptionConfigured ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            {t("connectors.encryptionMissing")}
          </div>
        ) : null}

        {bannerMessage ? (
          <div
            className={
              bannerMessage.kind === "success"
                ? "flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
                : "flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
            }
          >
            {bannerMessage.kind === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{bannerMessage.text}</span>
          </div>
        ) : null}

        {connectorsQuery.isLoading || providersQuery.isLoading ? (
          <div className="flex items-center gap-2 py-6 text-xs text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("connectors.loading")}
          </div>
        ) : connectors.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 p-6 space-y-4">
            <div className="space-y-1 text-center">
              <p className="text-sm font-medium text-slate-900">{t("connectors.emptyTitle")}</p>
              <p className="text-xs text-slate-500">{t("connectors.emptyDescription")}</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {manifests.map((manifest) => (
                <button
                  key={manifest.id}
                  type="button"
                  disabled={demoMode}
                  onClick={() => openCreateConnector(manifest.id)}
                  className="flex flex-col items-start gap-2 rounded-lg border border-slate-200 bg-background p-3.5 text-left transition hover:border-slate-400 disabled:opacity-50"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/30">
                      <ConnectorProviderIcon
                        providerId={manifest.id}
                        category={manifest.category}
                        className="size-5"
                      />
                    </span>
                    {isDesktopOnlyConnector(manifest) ? (
                      <Badge variant="secondary" className="shrink-0 text-[10px]">
                        {t("connectors.runtime.desktopOnly")}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="space-y-1">
                    <span className="block text-xs font-semibold text-slate-900">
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
        ) : (
          <div className="space-y-4">
            {connectors.map((connector) => {
              const manifest = manifestById.get(connector.providerId);
              const executableHere = manifest ? canExecuteConnectorHere(manifest) : false;
              const providerLabel = manifest ? pickBilingualText(useZhContent, manifest.name, manifest.nameZh) : connector.providerId;
              const canBrowse = Boolean(manifest?.capabilities.includes("browse") && executableHere);

              return (
                <div key={connector.id} className="rounded-xl border border-slate-200 bg-background p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3">
                      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/30">
                        <ConnectorProviderIcon
                          providerId={connector.providerId}
                          category={manifest?.category}
                          className="size-5"
                        />
                      </span>
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-950">{connector.name}</span>
                          <Badge variant="outline" className="text-[10px]">{providerLabel}</Badge>
                          <Badge
                            variant={connector.status === "connected" ? "secondary" : connector.status === "error" ? "destructive" : "outline"}
                            className="text-[10px]"
                          >
                            {t(`connectors.status.${connector.status}`)}
                          </Badge>
                          {manifest && isDesktopOnlyConnector(manifest) ? (
                            <Badge variant="outline" className="text-[10px]">
                              {t("connectors.runtime.desktopOnly")}
                            </Badge>
                          ) : null}
                        </div>
                        <p className="text-xs text-slate-500">
                          {connector.accountLabel
                            ? t("connectors.accountLabel", { label: connector.accountLabel })
                            : (manifest ? pickBilingualText(useZhContent, manifest.description, manifest.descriptionZh) : "")}
                        </p>
                        {connector.lastError ? (
                          <p className="text-xs text-rose-600">{connector.lastError}</p>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!executableHere || testingConnectorId === connector.id}
                        onClick={() => void handleTestConnector(connector)}
                      >
                        {testingConnectorId === connector.id ? (
                          <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                        )}
                        {t("connectors.test")}
                      </Button>
                      {canBrowse ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={demoMode}
                          onClick={() => openBrowseDialog(connector)}
                        >
                          <FolderSearch className="mr-1.5 h-3.5 w-3.5" />
                          {t("connectors.browse.action")}
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={demoMode}
                        onClick={() => openEditConnector(connector)}
                      >
                        <Pencil className="mr-1.5 h-3.5 w-3.5" />
                        {t("common.edit")}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={demoMode || deleteConnectorMutation.isPending}
                        onClick={() => deleteConnectorMutation.mutate(connector.id)}
                        aria-label={t("common.delete")}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-slate-500" />
                      </Button>
                    </div>
                  </div>

                  {/* Bindings list */}
                  <div className="border-t border-slate-100 pt-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-700">
                        {t("connectors.bindings.title")} ({connector.bindings.length})
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        disabled={demoMode || notebooks.length === 0}
                        onClick={() => openCreateBinding(connector)}
                      >
                        <Plus className="mr-1 h-3.5 w-3.5" />
                        {t("connectors.bindings.add")}
                      </Button>
                    </div>

                    {connector.bindings.length === 0 ? (
                      <p className="text-xs text-slate-400">{t("connectors.bindings.empty")}</p>
                    ) : (
                      <div className="space-y-2">
                        {connector.bindings.map((binding) => {
                          const nb = notebooks.find((item) => item.id === binding.notebookId);
                          return (
                            <div
                              key={binding.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/60 px-3 py-2"
                            >
                              <div className="space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-xs font-medium text-slate-900">{binding.name}</span>
                                  <Badge
                                    variant={binding.direction === "bidirectional" ? "default" : "outline"}
                                    className="text-[10px] inline-flex items-center gap-1"
                                  >
                                    {binding.direction === "bidirectional" ? <ArrowLeftRight className="h-2.5 w-2.5" /> : null}
                                    {binding.direction === "bidirectional"
                                      ? t("connectors.bindings.directionBadgeBidirectional")
                                      : binding.direction === "push"
                                        ? t("connectors.bindings.directionBadgePush")
                                        : t("connectors.bindings.directionBadgePull")}
                                  </Badge>
                                  {nb ? (
                                    <Badge variant="secondary" className="text-[10px]">{nb.name}</Badge>
                                  ) : null}
                                  {binding.scheduleCron ? (
                                    <Badge variant="outline" className="text-[10px] inline-flex items-center gap-1">
                                      <Clock className="h-2.5 w-2.5" />
                                      {binding.scheduleCron}
                                    </Badge>
                                  ) : null}
                                  {binding.lastRun && binding.lastRun.itemsConflicted > 0 ? (
                                    <Badge variant="destructive" className="text-[10px]">
                                      {binding.lastRun.itemsConflicted} {t("connectors.pushDialog.statusConflict")}
                                    </Badge>
                                  ) : null}
                                </div>
                                <p className="text-[11px] text-slate-500">
                                  {binding.lastSyncedAt
                                    ? t("connectors.bindings.lastSynced", { time: new Date(binding.lastSyncedAt).toLocaleString() })
                                    : t("connectors.bindings.neverSynced")}
                                  {binding.lastRun?.status === "failed" && binding.lastRun.errorMessage
                                    ? ` · ${binding.lastRun.errorMessage}`
                                    : ""}
                                </p>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2 text-xs"
                                  disabled={demoMode || !executableHere || runningBindingId === binding.id}
                                  onClick={() => void handleRunBinding(connector, binding)}
                                >
                                  {runningBindingId === binding.id ? (
                                    <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                                  ) : (
                                    <Play className="mr-1 h-3 w-3" />
                                  )}
                                  {t("connectors.bindings.runNow")}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-xs"
                                  disabled={demoMode}
                                  onClick={() => openEditBinding(connector, binding)}
                                >
                                  {t("common.edit")}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 w-7 p-0"
                                  disabled={demoMode}
                                  aria-label={t("common.delete")}
                                  onClick={() => deleteBindingMutation.mutate({ connectorId: connector.id, bindingId: binding.id })}
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-slate-400" />
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {showRuns ? (
          <div className="border-t border-slate-200 pt-4 space-y-2">
            <h4 className="text-xs font-semibold text-slate-700">{t("connectors.recentRuns")}</h4>
            {recentRuns.length === 0 ? (
              <p className="text-xs text-slate-400">{t("connectors.noRuns")}</p>
            ) : (
              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {recentRuns.map((run) => {
                  const connector = connectors.find((item) => item.id === run.connectorId);
                  return (
                    <div key={run.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-1.5 text-xs">
                      <div className="flex items-center gap-2">
                        <Badge variant={run.status === "succeeded" ? "secondary" : run.status === "failed" ? "destructive" : "outline"} className="text-[10px]">
                          {run.status}
                        </Badge>
                        <span className="font-medium text-slate-800">{connector?.name ?? run.connectorId}</span>
                        <span className="text-slate-500">({run.triggerType})</span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {run.errorMessage
                          ? <span className="text-rose-600">{run.errorMessage}</span>
                          : run.itemsConflicted > 0
                            ? t("connectors.runCountsWithConflicts", {
                              fetched: run.itemsFetched,
                              created: run.itemsCreated,
                              updated: run.itemsUpdated,
                              pushed: run.itemsPushed,
                              conflicted: run.itemsConflicted,
                            })
                            : t("connectors.runCounts", {
                              fetched: run.itemsFetched,
                              created: run.itemsCreated,
                              updated: run.itemsUpdated,
                              pushed: run.itemsPushed,
                              skipped: run.itemsSkipped,
                            })}
                        {" · "}
                        {new Date(run.startedAt).toLocaleString()}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}
      </div>

      {/* Add / Edit Connector Dialog */}
      <Dialog open={connectorDialogOpen} onOpenChange={setConnectorDialogOpen}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingConnector ? t("connectors.editTitle") : t("connectors.addTitle")}
            </DialogTitle>
            <DialogDescription>{t("connectors.dialogDescription")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConnectorSubmit} className="space-y-4">
            {!editingConnector ? (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">{t("connectors.provider")}</label>
                <Select
                  value={selectedProviderId}
                  onValueChange={(value) => {
                    const manifest = manifestById.get(value);
                    setSelectedProviderId(value);
                    setConnectorName(manifest ? pickBilingualText(useZhContent, manifest.name, manifest.nameZh) : value);
                    setConfigValues(manifest ? buildDefaultFieldValues(manifest.credentialFields) : {});
                    setSecretValues({});
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {manifests.map((manifest) => (
                      <SelectItem key={manifest.id} value={manifest.id}>
                        <span className="inline-flex items-center gap-2">
                          <ConnectorProviderIcon
                            providerId={manifest.id}
                            category={manifest.category}
                            className="size-4"
                          />
                          <span>{pickBilingualText(useZhContent, manifest.name, manifest.nameZh)}</span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">{t("connectors.name")} *</label>
              <Input
                required
                value={connectorName}
                onChange={(event) => setConnectorName(event.target.value)}
              />
            </div>

            {activeManifest?.credentialFields.map((field) =>
              renderSchemaField(
                field,
                configValues,
                (key, value) => setConfigValues((prev) => ({ ...prev, [key]: value })),
                {
                  values: secretValues,
                  onChange: (key, value) => setSecretValues((prev) => ({ ...prev, [key]: value })),
                  configuredKeys: editingConnector?.configuredSecretKeys ?? [],
                },
              ),
            )}

            <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
              <span className="text-xs font-medium text-slate-700">{t("connectors.enabled")}</span>
              <Switch checked={connectorEnabled} onCheckedChange={setConnectorEnabled} />
            </div>

            {formError ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
                {formError}
              </div>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setConnectorDialogOpen(false)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={saveConnectorMutation.isPending}>
                {saveConnectorMutation.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                {t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add / Edit Binding Dialog */}
      <Dialog
        open={Boolean(bindingDialogConnector)}
        onOpenChange={(open) => {
          if (!open) setBindingDialogConnector(null);
        }}
      >
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingBinding ? t("connectors.bindings.editTitle") : t("connectors.bindings.addTitle")}
            </DialogTitle>
            <DialogDescription>{t("connectors.bindings.dialogDescription")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleBindingSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">{t("connectors.bindings.name")} *</label>
              <Input required value={bindingName} onChange={(event) => setBindingName(event.target.value)} />
            </div>

            {activeBindingManifest?.capabilities.includes("push") ? (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700">{t("connectors.bindings.direction")}</label>
                <Select
                  value={bindingDirection}
                  onValueChange={(value) => {
                    const next = value as ConnectorBindingDirection;
                    setBindingDirection(next);
                    if (!editingBinding && next === "bidirectional" && !schedulePreset) {
                      setSchedulePreset("*/30 * * * *");
                    }
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {activeBindingManifest.capabilities.includes("pull") ? (
                      <SelectItem value="pull">{t("connectors.bindings.directionPull")}</SelectItem>
                    ) : null}
                    {activeBindingManifest.capabilities.includes("pull") ? (
                      <SelectItem value="bidirectional">{t("connectors.bindings.directionBidirectional")}</SelectItem>
                    ) : null}
                    <SelectItem value="push">{t("connectors.bindings.directionPush")}</SelectItem>
                  </SelectContent>
                </Select>
                {bindingDirection === "bidirectional" || bindingDirection === "push" ? (
                  <p className="text-[11px] text-slate-500">
                    {t("connectors.bindings.bidirectionalHint")}
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">{t("connectors.bindings.notebook")} *</label>
              <Select value={bindingNotebookId} onValueChange={setBindingNotebookId}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {notebooks.map((nb) => (
                    <SelectItem key={nb.id} value={nb.id}>{nb.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">{t("connectors.bindings.defaultTags")}</label>
              <Input
                value={bindingTagsInput}
                placeholder="notion, inbox"
                onChange={(event) => setBindingTagsInput(event.target.value)}
              />
            </div>

            {activeBindingManifest?.bindingFields.map((field) =>
              renderSchemaField(
                field,
                bindingFieldValues,
                (key, value) => setBindingFieldValues((prev) => ({ ...prev, [key]: value })),
              ),
            )}

            {(bindingDirection === "push" || bindingDirection === "bidirectional") && activeBindingManifest?.capabilities.includes("push") ? (
              <>
                {(activeBindingManifest.pushTargetFields ?? [])
                  .filter((field) => !activeBindingManifest.bindingFields.some((existing) => existing.key === field.key))
                  .map((field) =>
                    renderSchemaField(
                      field,
                      bindingFieldValues,
                      (key, value) => setBindingFieldValues((prev) => ({ ...prev, [key]: value })),
                    ),
                  )}
                <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 px-3 py-2.5">
                  <div className="space-y-0.5">
                    <span className="text-xs font-medium text-slate-700 block">
                      {t("connectors.bindings.pushNewLocalMemos")}
                    </span>
                    <span className="text-[11px] text-slate-500 block">
                      {t("connectors.bindings.pushNewLocalMemosHint")}
                    </span>
                  </div>
                  <Switch checked={bindingPushNewLocalMemos} onCheckedChange={setBindingPushNewLocalMemos} />
                </div>
              </>
            ) : null}

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">{t("connectors.schedule.label")}</label>
              <Select value={schedulePreset} onValueChange={setSchedulePreset}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SCHEDULE_PRESETS.map((preset) => (
                    <SelectItem key={preset.value || "manual"} value={preset.value}>
                      {t(preset.labelKey)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {schedulePreset === "custom" ? (
                <Input
                  value={customCron}
                  placeholder="0 */2 * * *"
                  onChange={(event) => setCustomCron(event.target.value)}
                />
              ) : null}
              <p className="text-[11px] text-slate-500">
                {isDesktop
                  ? t("connectors.schedule.desktopBoundHint")
                  : t("connectors.schedule.requiresDesktopHint")}
              </p>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
              <span className="text-xs font-medium text-slate-700">{t("connectors.enabled")}</span>
              <Switch checked={bindingEnabled} onCheckedChange={setBindingEnabled} />
            </div>

            {bindingError ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
                {bindingError}
              </div>
            ) : null}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setBindingDialogConnector(null)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={saveBindingMutation.isPending}>
                {saveBindingMutation.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                {t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Browse & Manual Import Dialog */}
      <Dialog
        open={Boolean(browseConnector)}
        onOpenChange={(open) => {
          if (!open) setBrowseConnector(null);
        }}
      >
        <DialogContent className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {t("connectors.browse.title", { name: browseConnector?.name ?? "" })}
            </DialogTitle>
            <DialogDescription>{t("connectors.browse.description")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex gap-2">
              <Input
                value={browseQuery}
                placeholder={t("connectors.browse.searchPlaceholder")}
                onChange={(event) => setBrowseQuery(event.target.value)}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={browseLoading || !browseConnector}
                onClick={() => browseConnector && void loadBrowseItems(browseConnector, browseQuery, browseParentId)}
              >
                {browseLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              </Button>
            </div>

            {browseError ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
                {browseError}
              </div>
            ) : null}

            {browseLoading ? (
              <div className="flex items-center gap-2 py-8 justify-center text-xs text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("connectors.loading")}
              </div>
            ) : browseItems.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">{t("connectors.browse.empty")}</p>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200">
                {browseItems.map((item) => {
                  const checked = selectedBrowseIds.has(item.id);
                  return (
                    <div key={item.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        {item.selectable ? (
                          <Checkbox
                            checked={checked}
                            onCheckedChange={(value) => {
                              setSelectedBrowseIds((prev) => {
                                const next = new Set(prev);
                                if (value) next.add(item.id);
                                else next.delete(item.id);
                                return next;
                              });
                            }}
                          />
                        ) : null}
                        <div className="truncate">
                          <span className="font-medium text-slate-900">{item.title}</span>
                          {item.updatedAt ? (
                            <span className="ml-2 text-[11px] text-slate-400">
                              {new Date(item.updatedAt).toLocaleDateString()}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <Badge variant="outline" className="text-[10px] shrink-0">{item.kind}</Badge>
                    </div>
                  );
                })}
              </div>
            )}

            {selectedBrowseIds.size > 0 ? (
              <div className="flex items-center gap-2 pt-2">
                <span className="text-xs text-slate-600 shrink-0">{t("connectors.bindings.notebook")}:</span>
                <Select value={browseNotebookId} onValueChange={setBrowseNotebookId}>
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {notebooks.map((nb) => (
                      <SelectItem key={nb.id} value={nb.id}>{nb.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBrowseConnector(null)}>
              {t("common.close")}
            </Button>
            {selectedBrowseIds.size > 0 ? (
              <Button disabled={importingSelected || !browseNotebookId} onClick={() => void handleImportBrowseSelection()}>
                {importingSelected ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                {t("connectors.browse.importSelected", { count: selectedBrowseIds.size })}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
