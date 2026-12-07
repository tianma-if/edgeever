import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ConnectorBrowseItem, ConnectorFieldSchema, ConnectorManifest } from "@edgeever/connectors";
import type { ConnectorBindingDirection, ConnectorBindingSummary, ConnectorRecordSummary } from "@edgeever/shared";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  FolderOpen,
  FolderSearch,
  History,
  Info,
  Loader2,
  Monitor,
  MoreHorizontal,
  Pencil,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { AppConfirmDialog } from "@/components/dialogs/ConfirmDialogs";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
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
import {
  classifySyncOutcome,
  getInitialSyncPolicy,
  getZeroResultTroubleshootingKeys,
  hasFeishuPullScope,
  type ConnectorSyncOutcome,
} from "@/lib/connector-setup";
import { ConnectorProviderIcon } from "./ConnectorProviderIcon";
import {
  SETTINGS_CARD_DESCRIPTION_CLASSNAME,
  SETTINGS_CARD_HEADER_CLASSNAME,
  SETTINGS_CARD_ICON_CLASSNAME,
  SETTINGS_CARD_TITLE_CLASSNAME,
} from "./settings-ui";

type ConnectorFeedbackState =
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
  defaultNotebookId,
  onImported,
  onOpenMemo,
  onOpenNotebook,
}: {
  demoMode: boolean;
  defaultNotebookId?: string | null;
  onImported?: () => Promise<void>;
  onOpenMemo?: (memoId: string, notebookId: string) => void;
  onOpenNotebook?: (notebookId: string) => void;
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
  const [connectorDialogFlow, setConnectorDialogFlow] = useState<"create" | "edit">("create");
  const [connectorSubmittingPhase, setConnectorSubmittingPhase] = useState<"saving" | "verifying" | null>(null);
  const [editingConnector, setEditingConnector] = useState<ConnectorRecordSummary | null>(null);
  const [selectedProviderId, setSelectedProviderId] = useState<string>("");
  const [connectorName, setConnectorName] = useState("");
  const [configValues, setConfigValues] = useState<Record<string, string | boolean>>({});
  const [secretValues, setSecretValues] = useState<Record<string, string>>({});
  const [connectorEnabled, setConnectorEnabled] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  // Binding create/edit dialog state
  const [bindingDialogConnector, setBindingDialogConnector] = useState<ConnectorRecordSummary | null>(null);
  const [bindingOnboardingMeta, setBindingOnboardingMeta] = useState<{
    verifiedAccount: string | null;
    desktopPending: boolean;
  } | null>(null);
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
  const [runInitialSync, setRunInitialSync] = useState(true);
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

  // Action feedback & delete confirmation
  const [testingConnectorId, setTestingConnectorId] = useState<string | null>(null);
  const [runningBindingId, setRunningBindingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<ConnectorFeedbackState | null>(null);
  const [showRuns, setShowRuns] = useState(false);
  const [connectorToDelete, setConnectorToDelete] = useState<ConnectorRecordSummary | null>(null);
  const [bindingToDelete, setBindingToDelete] = useState<{
    connector: ConnectorRecordSummary;
    binding: ConnectorBindingSummary;
  } | null>(null);

  const invalidateAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ["connectors"] });
  };

  const resolvePreferredNotebookId = () => {
    if (defaultNotebookId && notebooks.some((nb) => nb.id === defaultNotebookId)) {
      return defaultNotebookId;
    }
    return notebooks[0]?.id ?? "";
  };

  const openCreateConnector = (initialProviderId?: string) => {
    const providerId = initialProviderId || manifests[0]?.id || "notion";
    const manifest = manifestById.get(providerId);
    setConnectorDialogFlow("create");
    setConnectorSubmittingPhase(null);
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
    setConnectorDialogFlow("edit");
    setConnectorSubmittingPhase(null);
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

      setConnectorSubmittingPhase("saving");
      const savedResponse = editingConnector
        ? await api.updateConnector(editingConnector.id, {
          name: connectorName.trim(),
          config,
          secrets,
          isEnabled: connectorEnabled,
        })
        : await api.createConnector({
          providerId: selectedProviderId,
          name: connectorName.trim(),
          config,
          secrets,
          isEnabled: connectorEnabled,
        });
      const savedConnector = savedResponse.connector;

      // Remember created connector inside this dialog so retrying after failed verification updates instead of duplicating.
      if (!editingConnector) {
        setEditingConnector(savedConnector);
      }

      if (connectorDialogFlow !== "create") {
        return {
          connector: savedConnector,
          verifiedAccount: null as string | null,
          desktopPending: false,
          shouldOnboard: false,
        };
      }

      if (!canExecuteConnectorHere(manifest)) {
        return {
          connector: savedConnector,
          verifiedAccount: null as string | null,
          desktopPending: isDesktopOnlyConnector(manifest),
          shouldOnboard: true,
        };
      }

      setConnectorSubmittingPhase("verifying");
      const testResult = await testConnectorConnection(savedConnector, manifest);
      if (!testResult.ok) {
        throw new Error(testResult.detail || t("connectors.testFailed"));
      }

      return {
        connector: {
          ...savedConnector,
          status: "connected" as const,
          accountLabel: testResult.accountLabel ?? savedConnector.accountLabel,
          lastError: null,
        },
        verifiedAccount: testResult.accountLabel ?? savedConnector.name,
        desktopPending: false,
        shouldOnboard: true,
      };
    },
    onSuccess: async (data) => {
      setConnectorSubmittingPhase(null);
      setConnectorDialogOpen(false);
      await invalidateAll();

      if (data.shouldOnboard && (data.connector.bindings?.length ?? 0) === 0 && notebooks.length > 0) {
        setFeedback(null);
        openCreateBinding(data.connector, {
          onboarding: true,
          verifiedAccount: data.verifiedAccount,
          desktopPending: data.desktopPending,
        });
        return;
      }

      if (data.desktopPending) {
        setFeedback({ kind: "desktop-pending", connector: data.connector });
      } else if (data.verifiedAccount) {
        setFeedback({
          kind: "notice",
          tone: "success",
          text: t("connectors.testSuccess", { account: data.verifiedAccount }),
        });
      } else {
        setFeedback({ kind: "notice", tone: "success", text: t("connectors.saved") });
      }
    },
    onError: async (error) => {
      const wasVerifying = connectorSubmittingPhase === "verifying";
      setConnectorSubmittingPhase(null);
      const detail = error instanceof Error ? error.message : String(error);
      setFormError(
        wasVerifying
          ? t("connectors.onboarding.verifyFailedKeepOpen", { detail })
          : detail,
      );
      if (wasVerifying) {
        await invalidateAll();
      }
    },
  });

  const deleteConnectorMutation = useMutation({
    mutationFn: (connectorId: string) => api.deleteConnector(connectorId),
    onSuccess: async () => {
      setConnectorToDelete(null);
      setFeedback({ kind: "notice", tone: "success", text: t("connectors.deleted") });
      await invalidateAll();
    },
    onError: (error) => {
      setFeedback({
        kind: "notice",
        tone: "error",
        text: error instanceof Error ? error.message : String(error),
      });
    },
  });

  const openCreateBinding = (
    connector: ConnectorRecordSummary,
    options?: {
      onboarding?: boolean;
      verifiedAccount?: string | null;
      desktopPending?: boolean;
    },
  ) => {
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
    setBindingOnboardingMeta(
      options?.onboarding
        ? {
          verifiedAccount: options.verifiedAccount ?? connector.accountLabel ?? connector.name,
          desktopPending: Boolean(options.desktopPending),
        }
        : null,
    );
    setEditingBinding(null);
    setBindingName(`${connector.name} · ${t("connectors.bindings.defaultName")}`);
    setBindingDirection("pull");
    setBindingPushNewLocalMemos(false);
    setBindingNotebookId(resolvePreferredNotebookId());
    setBindingTagsInput(connector.providerId);
    setBindingFieldValues(buildDefaultFieldValues(allFields));
    setSchedulePreset("");
    setCustomCron("");
    setBindingEnabled(true);
    setRunInitialSync(true);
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
    setBindingOnboardingMeta(null);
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
    setRunInitialSync(false);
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

      const isNew = !editingBinding;
      const policy = getInitialSyncPolicy(manifest, bindingDirection, {
        bindingEnabled,
        executableHere: canExecuteConnectorHere(manifest),
      });
      const response = editingBinding
        ? await api.updateConnectorBinding(bindingDialogConnector.id, editingBinding.id, {
          name: bindingName.trim(),
          direction: bindingDirection,
          notebookId: bindingNotebookId,
          config,
          defaultTags: tags,
          scheduleCron,
          scheduleTimezone: defaultTimezone,
          executorDeviceId,
          isEnabled: bindingEnabled,
        })
        : await api.createConnectorBinding(bindingDialogConnector.id, {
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

      return {
        connector: bindingDialogConnector,
        binding: response.binding,
        isNew,
        policy,
        shouldAutoSync: isNew && runInitialSync && policy.canAutoSync,
      };
    },
    onSuccess: async (data) => {
      setBindingDialogConnector(null);
      setBindingOnboardingMeta(null);
      await invalidateAll();

      if (data.shouldAutoSync) {
        void handleRunBinding(data.connector, data.binding, {
          isInitialSync: true,
          pullOnly: data.policy.pullOnly,
        });
        return;
      }

      if (data.isNew && data.policy.reason === "desktop-required") {
        setFeedback({
          kind: "desktop-pending",
          connector: data.connector,
          binding: data.binding,
        });
        return;
      }

      if (data.isNew && data.policy.reason === "push-only") {
        setFeedback({
          kind: "push-skipped",
          connector: data.connector,
          binding: data.binding,
        });
        return;
      }

      setFeedback({ kind: "notice", tone: "success", text: t("connectors.bindings.saved") });
    },
    onError: (error) => {
      setBindingError(error instanceof Error ? error.message : String(error));
    },
  });

  const deleteBindingMutation = useMutation({
    mutationFn: ({ connectorId, bindingId }: { connectorId: string; bindingId: string }) =>
      api.deleteConnectorBinding(connectorId, bindingId),
    onSuccess: async () => {
      setBindingToDelete(null);
      setFeedback({ kind: "notice", tone: "success", text: t("connectors.bindings.deleted") });
      await invalidateAll();
    },
    onError: (error) => {
      setFeedback({
        kind: "notice",
        tone: "error",
        text: error instanceof Error ? error.message : String(error),
      });
    },
  });

  const handleTestConnector = async (connector: ConnectorRecordSummary) => {
    const manifest = manifestById.get(connector.providerId);
    if (!manifest) return;
    setTestingConnectorId(connector.id);
    setFeedback(null);
    try {
      const result = await testConnectorConnection(connector, manifest);
      await invalidateAll();
      if (result.ok && !demoMode && connector.bindings.length === 0 && notebooks.length > 0) {
        openCreateBinding(
          {
            ...connector,
            status: "connected",
            accountLabel: result.accountLabel ?? connector.accountLabel,
            lastError: null,
          },
          {
            onboarding: true,
            verifiedAccount: result.accountLabel ?? connector.name,
            desktopPending: false,
          },
        );
        return;
      }
      setFeedback({
        kind: "notice",
        tone: result.ok ? "success" : "error",
        text: result.ok
          ? t("connectors.testSuccess", { account: result.accountLabel || connector.name })
          : (result.detail || t("connectors.testFailed")),
      });
    } catch (error) {
      setFeedback({
        kind: "notice",
        tone: "error",
        text: error instanceof Error ? error.message : String(error),
      });
      await invalidateAll();
    } finally {
      setTestingConnectorId(null);
    }
  };

  const handleRunBinding = async (
    connector: ConnectorRecordSummary,
    binding: ConnectorBindingSummary,
    options: {
      isInitialSync?: boolean;
      pullOnly?: boolean;
      ignoreCursor?: boolean;
    } = {},
  ) => {
    const manifest = manifestById.get(connector.providerId);
    if (!manifest) return;
    if (!canExecuteConnectorHere(manifest)) {
      setFeedback({ kind: "desktop-pending", connector, binding });
      return;
    }
    const isInitialSync = Boolean(options.isInitialSync);
    const pullOnly = Boolean(options.pullOnly);
    const hadSyncedBefore = Boolean(binding.lastSyncedAt || binding.lastRun);

    setRunningBindingId(binding.id);
    setFeedback({
      kind: "running",
      connector,
      binding,
      isInitialSync,
      pullOnly,
    });
    try {
      const result = await runConnectorBindingNow(connector, binding, manifest, {
        deviceId: currentDeviceId,
        triggerType: "manual",
        pullOnly,
        ignoreCursor: options.ignoreCursor,
      });
      const outcome = classifySyncOutcome(result, {
        isInitialSync,
        hadSyncedBefore,
      });
      await invalidateAll();
      if (
        outcome.importedCount > 0
        || outcome.pushedCount > 0
        || outcome.conflictedCount > 0
      ) {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["memos"] }),
          queryClient.invalidateQueries({ queryKey: ["notebooks"] }),
          queryClient.invalidateQueries({ queryKey: ["memo-connector-links"] }),
          onImported?.(),
        ]);
      }
      setFeedback({
        kind: "sync-result",
        connector,
        binding,
        outcome,
        isInitialSync,
        pullOnly,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await invalidateAll();
      setFeedback({
        kind: "sync-error",
        connector,
        binding,
        message,
        isInitialSync,
        pullOnly,
      });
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
      const createdFreshBinding = !targetBinding;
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
        pullOnly: true,
      });
      const outcome = classifySyncOutcome(result, {
        isInitialSync: createdFreshBinding,
        hadSyncedBefore: !createdFreshBinding && Boolean(targetBinding.lastSyncedAt || targetBinding.lastRun),
      });
      const activeConnector = browseConnector;
      setBrowseConnector(null);
      await Promise.all([
        invalidateAll(),
        queryClient.invalidateQueries({ queryKey: ["memos"] }),
        queryClient.invalidateQueries({ queryKey: ["notebooks"] }),
        queryClient.invalidateQueries({ queryKey: ["memo-connector-links"] }),
        onImported?.(),
      ]);
      setFeedback({
        kind: "sync-result",
        connector: activeConnector,
        binding: targetBinding,
        outcome,
        isInitialSync: createdFreshBinding,
        pullOnly: true,
      });
    } catch (error) {
      setBrowseError(error instanceof Error ? error.message : String(error));
    } finally {
      setImportingSelected(false);
    }
  };

  const activeManifest = manifestById.get(selectedProviderId);
  const activeBindingManifest = bindingDialogConnector ? manifestById.get(bindingDialogConnector.providerId) : null;
  const activeBindingInitialSyncPolicy = useMemo(
    () =>
      getInitialSyncPolicy(activeBindingManifest, bindingDirection, {
        bindingEnabled,
        executableHere: activeBindingManifest ? canExecuteConnectorHere(activeBindingManifest) : false,
      }),
    [activeBindingManifest, bindingDirection, bindingEnabled],
  );
  const showFeishuMissingScopeHint = Boolean(
    activeBindingManifest?.id === "feishu-docs"
    && (bindingDirection === "pull" || bindingDirection === "bidirectional")
    && !hasFeishuPullScope(bindingFieldValues),
  );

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

  const getNotebookName = (notebookId: string) =>
    notebooks.find((item) => item.id === notebookId)?.name ?? t("connectors.bindings.notebook");

  const formatScheduleLabel = (scheduleCron: string) => {
    const matched = SCHEDULE_PRESETS.find((preset) => preset.value && preset.value !== "custom" && preset.value === scheduleCron);
    return matched ? t(matched.labelKey) : scheduleCron;
  };

  const renderFeedbackPanel = () => {
    if (!feedback) return null;

    const dismissButton = feedback.kind !== "running" ? (
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="h-6 w-6 shrink-0 text-current/70 hover:text-current"
        aria-label={t("common.close")}
        onClick={() => setFeedback(null)}
      >
        <X className="h-3.5 w-3.5" />
      </Button>
    ) : null;

    if (feedback.kind === "notice") {
      const toneClass = feedback.tone === "success"
        ? "border-emerald-200 bg-emerald-50 text-emerald-800"
        : feedback.tone === "info"
          ? "border-slate-200 bg-slate-50 text-slate-700"
          : "border-rose-200 bg-rose-50 text-rose-700";
      return (
        <div className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${toneClass}`}>
          <div className="flex items-center gap-2 min-w-0">
            {feedback.tone === "success" ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : feedback.tone === "info" ? (
              <Info className="h-4 w-4 shrink-0" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          {dismissButton}
        </div>
      );
    }

    const latestConnector = connectors.find((item) => item.id === feedback.connector.id) ?? feedback.connector;
    const latestBinding = "binding" in feedback && feedback.binding
      ? (latestConnector.bindings.find((item) => item.id === feedback.binding?.id) ?? feedback.binding)
      : undefined;
    const manifest = manifestById.get(latestConnector.providerId);
    const executableHere = manifest ? canExecuteConnectorHere(manifest) : false;
    const canBrowse = Boolean(manifest?.capabilities.includes("browse") && executableHere);
    const notebookName = latestBinding ? getNotebookName(latestBinding.notebookId) : "";

    if (feedback.kind === "running") {
      return (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-700 space-y-1">
          <div className="flex items-center gap-2 font-medium text-slate-900">
            <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
            <span>
              {feedback.isInitialSync
                ? t("connectors.feedback.initialSyncRunning", {
                  connector: latestConnector.name,
                  notebook: notebookName,
                })
                : t("connectors.feedback.syncRunning", {
                  connector: latestConnector.name,
                  notebook: notebookName,
                })}
            </span>
          </div>
          {feedback.pullOnly && latestBinding?.direction === "bidirectional" ? (
            <p className="pl-6 text-[11px] text-slate-500">
              {t("connectors.feedback.safePullOnlyNote")}
            </p>
          ) : null}
        </div>
      );
    }

    if (feedback.kind === "desktop-pending") {
      return (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <div className="space-y-1">
                <p className="font-medium">
                  {latestBinding
                    ? t("connectors.feedback.desktopPendingBindingTitle", { connector: latestConnector.name })
                    : t("connectors.feedback.desktopPendingConnectorTitle", { connector: latestConnector.name })}
                </p>
                <p className="text-[11px] leading-relaxed text-amber-800">
                  {t("connectors.feedback.desktopPendingDescription")}
                </p>
              </div>
            </div>
            {dismissButton}
          </div>
          {latestBinding && onOpenNotebook ? (
            <div className="flex flex-wrap items-center gap-2 pl-6">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 bg-background text-xs"
                onClick={() => onOpenNotebook(latestBinding.notebookId)}
              >
                <FolderOpen className="mr-1.5 h-3.5 w-3.5" />
                {t("connectors.feedback.openNotebook", { notebook: notebookName })}
              </Button>
            </div>
          ) : null}
        </div>
      );
    }

    if (feedback.kind === "push-skipped" && latestBinding) {
      return (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs text-slate-800 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" />
              <div className="space-y-1">
                <p className="font-medium">{t("connectors.feedback.pushSkippedTitle")}</p>
                <p className="text-[11px] leading-relaxed text-slate-600">
                  {t("connectors.feedback.pushSkippedDescription", { notebook: notebookName })}
                </p>
              </div>
            </div>
            {dismissButton}
          </div>
          <div className="flex flex-wrap items-center gap-2 pl-6">
            {executableHere && !demoMode ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 bg-background text-xs"
                disabled={runningBindingId === latestBinding.id}
                onClick={() => void handleRunBinding(latestConnector, latestBinding, { isInitialSync: false, pullOnly: false })}
              >
                <Play className="mr-1.5 h-3 w-3" />
                {t("connectors.bindings.runNow")}
              </Button>
            ) : null}
            {onOpenNotebook ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => onOpenNotebook(latestBinding.notebookId)}
              >
                <FolderOpen className="mr-1.5 h-3.5 w-3.5" />
                {t("connectors.feedback.openNotebook", { notebook: notebookName })}
              </Button>
            ) : null}
          </div>
        </div>
      );
    }

    if (feedback.kind === "sync-error" && latestBinding) {
      return (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-800 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <div className="space-y-1 min-w-0">
                <p className="font-medium">
                  {feedback.isInitialSync
                    ? t("connectors.feedback.initialSyncFailedTitle")
                    : t("connectors.feedback.syncFailedTitle")}
                </p>
                <p className="text-[11px] leading-relaxed text-rose-700 break-words">{feedback.message}</p>
              </div>
            </div>
            {dismissButton}
          </div>
          <div className="flex flex-wrap items-center gap-2 pl-6">
            {executableHere && !demoMode ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 bg-background text-xs"
                disabled={runningBindingId === latestBinding.id}
                onClick={() =>
                  void handleRunBinding(latestConnector, latestBinding, {
                    isInitialSync: feedback.isInitialSync,
                    pullOnly: feedback.pullOnly,
                    ignoreCursor: feedback.isInitialSync,
                  })
                }
              >
                <RefreshCw className="mr-1.5 h-3 w-3" />
                {t("connectors.feedback.retrySync")}
              </Button>
            ) : null}
            {!demoMode ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => openEditBinding(latestConnector, latestBinding)}
                >
                  {t("connectors.feedback.editBinding")}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => openEditConnector(latestConnector)}
                >
                  {t("connectors.feedback.editConnector")}
                </Button>
              </>
            ) : null}
          </div>
        </div>
      );
    }

    if (feedback.kind === "sync-result" && latestBinding) {
      const { outcome } = feedback;
      if (outcome.kind === "empty") {
        const tips = getZeroResultTroubleshootingKeys(latestConnector.providerId, latestBinding.config);
        return (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div className="space-y-1 min-w-0">
                  <p className="font-medium">
                    {outcome.emptyKind === "initial-empty"
                      ? t("connectors.feedback.emptyInitialTitle", { connector: latestConnector.name })
                      : t("connectors.feedback.emptySubsequentTitle", { connector: latestConnector.name })}
                  </p>
                  <p className="text-[11px] leading-relaxed text-amber-800">
                    {t("connectors.feedback.emptySubtitle", { notebook: notebookName })}
                  </p>
                </div>
              </div>
              {dismissButton}
            </div>
            <ul className="list-disc space-y-1 pl-10 text-[11px] leading-relaxed text-amber-800">
              {tips.map((tipKey) => (
                <li key={tipKey}>{t(tipKey)}</li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-2 pl-6">
              {executableHere && !demoMode ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 bg-background text-xs"
                  disabled={runningBindingId === latestBinding.id}
                  onClick={() =>
                    void handleRunBinding(latestConnector, latestBinding, {
                      isInitialSync: true,
                      pullOnly: feedback.pullOnly || latestBinding.direction !== "push",
                      ignoreCursor: true,
                    })
                  }
                >
                  <RefreshCw className="mr-1.5 h-3 w-3" />
                  {t("connectors.feedback.retrySync")}
                </Button>
              ) : null}
              {!demoMode ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => openEditBinding(latestConnector, latestBinding)}
                >
                  {t("connectors.feedback.editBinding")}
                </Button>
              ) : null}
              {canBrowse && !demoMode ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => openBrowseDialog(latestConnector)}
                >
                  <FolderSearch className="mr-1.5 h-3.5 w-3.5" />
                  {t("connectors.browse.action")}
                </Button>
              ) : null}
            </div>
          </div>
        );
      }

      if (outcome.kind === "conflict") {
        return (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-800 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2 min-w-0">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{t("connectors.syncCompletedWithConflicts", { conflicted: outcome.conflictedCount })}</span>
              </div>
              {dismissButton}
            </div>
            <div className="flex flex-wrap items-center gap-2 pl-6">
              {outcome.primaryMemoId && onOpenMemo ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 bg-background text-xs"
                  onClick={() => onOpenMemo(outcome.primaryMemoId!, latestBinding.notebookId)}
                >
                  <ArrowUpRight className="mr-1.5 h-3.5 w-3.5" />
                  {t("connectors.feedback.viewPulledNote")}
                </Button>
              ) : null}
              {onOpenNotebook ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => onOpenNotebook(latestBinding.notebookId)}
                >
                  <FolderOpen className="mr-1.5 h-3.5 w-3.5" />
                  {t("connectors.feedback.openNotebook", { notebook: notebookName })}
                </Button>
              ) : null}
            </div>
          </div>
        );
      }

      const isBidirectionalOrPush = latestBinding.direction === "bidirectional" || latestBinding.direction === "push" || outcome.pushedCount > 0;
      const summaryText = outcome.kind === "unchanged"
        ? t("connectors.feedback.unchangedSummary", { skipped: outcome.skippedCount, notebook: notebookName })
        : feedback.isInitialSync && outcome.kind === "imported"
          ? t("connectors.feedback.initialSyncSuccess", {
            created: outcome.createdCount,
            updated: outcome.updatedCount,
            notebook: notebookName,
          })
          : isBidirectionalOrPush && !feedback.pullOnly
            ? t("connectors.syncCompletedFull", {
              created: outcome.createdCount,
              updated: outcome.updatedCount,
              pushed: outcome.pushedCount,
              skipped: outcome.skippedCount,
              conflicted: outcome.conflictedCount,
            })
            : t("connectors.syncCompleted", {
              created: outcome.createdCount,
              updated: outcome.updatedCount,
              skipped: outcome.skippedCount,
            });

      return (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs text-emerald-900 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              <div className="space-y-1">
                <p className="font-medium">{summaryText}</p>
                {feedback.pullOnly && latestBinding.direction === "bidirectional" ? (
                  <p className="text-[11px] text-emerald-800">
                    {t("connectors.feedback.safePullOnlyCompletedNote")}
                  </p>
                ) : null}
              </div>
            </div>
            {dismissButton}
          </div>
          {(outcome.primaryMemoId && onOpenMemo) || onOpenNotebook ? (
            <div className="flex flex-wrap items-center gap-2 pl-6">
              {outcome.primaryMemoId && onOpenMemo ? (
                <Button
                  type="button"
                  size="sm"
                  variant="solid"
                  className="h-7 text-xs"
                  onClick={() => onOpenMemo(outcome.primaryMemoId!, latestBinding.notebookId)}
                >
                  <ArrowUpRight className="mr-1.5 h-3.5 w-3.5" />
                  {t("connectors.feedback.viewPulledNote")}
                </Button>
              ) : null}
              {onOpenNotebook ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 bg-background text-xs"
                  onClick={() => onOpenNotebook(latestBinding.notebookId)}
                >
                  <FolderOpen className="mr-1.5 h-3.5 w-3.5" />
                  {t("connectors.feedback.openNotebook", { notebook: notebookName })}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      );
    }

    return null;
  };

  return (
    <TooltipProvider>
      <Card className="w-full min-w-0 overflow-hidden shadow-none">
        <CardHeader className={SETTINGS_CARD_HEADER_CLASSNAME}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1">
              <CardTitle className={SETTINGS_CARD_TITLE_CLASSNAME}>
                <Plug className={SETTINGS_CARD_ICON_CLASSNAME} />
                {t("connectors.title")}
              </CardTitle>
              <CardDescription className={SETTINGS_CARD_DESCRIPTION_CLASSNAME}>
                {t("connectors.description")}
              </CardDescription>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant={showRuns ? "soft" : "outline"}
                className="h-8 gap-1.5 text-xs font-normal"
                onClick={() => setShowRuns((prev) => !prev)}
              >
                <History className="h-3.5 w-3.5" />
                <span>{t("connectors.recentRuns")}</span>
                {recentRuns.length > 0 ? (
                  <span className="rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[10px] leading-none text-slate-600">
                    {recentRuns.length}
                  </span>
                ) : null}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="solid"
                className="h-8 gap-1.5 text-xs font-normal"
                disabled={demoMode || manifests.length === 0}
                onClick={() => openCreateConnector()}
              >
                <Plus className="h-3.5 w-3.5" />
                {t("connectors.add")}
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="grid gap-4 p-4 pt-0 sm:px-5 sm:pb-5">
          {providersQuery.data && !providersQuery.data.encryptionConfigured ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {t("connectors.encryptionMissing")}
            </div>
          ) : null}

          {renderFeedbackPanel()}

          {connectorsQuery.isLoading || providersQuery.isLoading ? (
            <div className="flex items-center gap-2 py-6 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("connectors.loading")}
            </div>
          ) : connectors.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/40 p-5 space-y-4">
              <div className="space-y-1 text-center">
                <p className="text-xs font-medium text-slate-900">{t("connectors.emptyTitle")}</p>
                <p className="text-xs text-slate-500">{t("connectors.emptyDescription")}</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                {manifests.map((manifest) => (
                  <button
                    key={manifest.id}
                    type="button"
                    disabled={demoMode}
                    onClick={() => openCreateConnector(manifest.id)}
                    className="flex flex-col items-start gap-2 rounded-lg border border-slate-200 bg-card p-3.5 text-left transition hover:border-slate-400 disabled:opacity-50"
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200/80 bg-slate-50/60">
                        <ConnectorProviderIcon
                          providerId={manifest.id}
                          category={manifest.category}
                          className="size-5"
                        />
                      </span>
                      {isDesktopOnlyConnector(manifest) ? (
                        <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-normal text-slate-600">
                          {t("connectors.runtime.desktopOnly")}
                        </span>
                      ) : null}
                    </div>
                    <div className="space-y-1">
                      <span className="block text-xs font-medium text-slate-900">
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
            <div className="space-y-3">
              {connectors.map((connector) => {
                const manifest = manifestById.get(connector.providerId);
                const executableHere = manifest ? canExecuteConnectorHere(manifest) : false;
                const providerLabel = manifest ? pickBilingualText(useZhContent, manifest.name, manifest.nameZh) : connector.providerId;
                const showProviderBadge = connector.name.trim().toLowerCase() !== providerLabel.trim().toLowerCase();
                const canBrowse = Boolean(manifest?.capabilities.includes("browse") && executableHere);
                const isTesting = testingConnectorId === connector.id;
                const statusBadgeClass = connector.status === "connected"
                  ? "border-emerald-200/80 bg-emerald-50 text-emerald-700"
                  : connector.status === "error"
                    ? "border-rose-200/80 bg-rose-50 text-rose-700"
                    : "border-slate-200 bg-slate-50 text-slate-500";
                const statusDotClass = connector.status === "connected"
                  ? "bg-emerald-500"
                  : connector.status === "error"
                    ? "bg-rose-500"
                    : "bg-slate-400";

                return (
                  <section
                    key={connector.id}
                    className="overflow-hidden rounded-lg border border-slate-200 bg-card"
                  >
                    <div className="flex items-start justify-between gap-3 px-4 py-3.5">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200/80 bg-slate-50/60">
                          <ConnectorProviderIcon
                            providerId={connector.providerId}
                            category={manifest?.category}
                            className="size-5"
                          />
                        </span>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-medium text-slate-900">{connector.name}</span>
                            {showProviderBadge ? (
                              <span className="rounded-md border border-slate-200/80 bg-slate-50 px-1.5 py-0.5 text-[11px] font-normal leading-none text-slate-600">
                                {providerLabel}
                              </span>
                            ) : null}
                            <span
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-normal leading-none ${statusBadgeClass}`}
                            >
                              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${statusDotClass}`} />
                              {t(`connectors.status.${connector.status}`)}
                            </span>
                            {!connector.isEnabled ? (
                              <span className="rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-normal leading-none text-slate-500">
                                {t("connectors.disabledBadge")}
                              </span>
                            ) : null}
                            {manifest && isDesktopOnlyConnector(manifest) ? (
                              <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-normal leading-none text-slate-600">
                                {t("connectors.runtime.desktopOnly")}
                              </span>
                            ) : null}
                          </div>
                          <p className="truncate text-xs text-slate-500">
                            {connector.accountLabel
                              ? t("connectors.accountLabel", { label: connector.accountLabel })
                              : (manifest ? pickBilingualText(useZhContent, manifest.description, manifest.descriptionZh) : "")}
                          </p>
                          {connector.lastError ? (
                            <p className="break-words text-xs text-rose-600">{connector.lastError}</p>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {canBrowse ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 gap-1.5 px-2.5 text-xs font-normal"
                            disabled={demoMode}
                            onClick={() => openBrowseDialog(connector)}
                          >
                            <FolderSearch className="h-3.5 w-3.5" />
                            <span>{t("connectors.browse.action")}</span>
                          </Button>
                        ) : null}
                        <DropdownMenu>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="ghost"
                                  className="h-8 w-8 text-slate-500 hover:text-slate-900"
                                  disabled={isTesting}
                                  aria-label={t("connectors.moreActions")}
                                >
                                  {isTesting ? (
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                  ) : (
                                    <MoreHorizontal className="h-4 w-4" />
                                  )}
                                </Button>
                              </DropdownMenuTrigger>
                            </TooltipTrigger>
                            <TooltipContent side="bottom">{t("connectors.moreActions")}</TooltipContent>
                          </Tooltip>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              disabled={!executableHere || isTesting}
                              onSelect={() => void handleTestConnector(connector)}
                            >
                              <RefreshCw className="mr-2 h-3.5 w-3.5" />
                              {t("connectors.test")}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              disabled={demoMode}
                              onSelect={() => openEditConnector(connector)}
                            >
                              <Pencil className="mr-2 h-3.5 w-3.5" />
                              {t("common.edit")}
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              className="text-rose-600 focus:text-rose-700"
                              disabled={demoMode || deleteConnectorMutation.isPending}
                              onSelect={() => setConnectorToDelete(connector)}
                            >
                              <Trash2 className="mr-2 h-3.5 w-3.5" />
                              {t("common.delete")}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>

                    {/* Bindings sub-section */}
                    <div className="border-t border-slate-100 bg-slate-50/40">
                      <div className="flex items-center justify-between gap-2 px-4 py-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-normal text-slate-500">
                            {t("connectors.bindings.title")}
                          </span>
                          <span className="rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[11px] leading-none text-slate-600">
                            {connector.bindings.length}
                          </span>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 gap-1 px-2 text-xs font-normal text-slate-600 hover:text-slate-900"
                          disabled={demoMode || notebooks.length === 0}
                          onClick={() => openCreateBinding(connector)}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          {t("connectors.bindings.add")}
                        </Button>
                      </div>

                      {connector.bindings.length === 0 ? (
                        <div className="px-4 pb-3.5 pt-0.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-slate-200 bg-card px-3 py-2.5">
                            <p className="text-xs text-slate-500">{t("connectors.bindings.empty")}</p>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 bg-card text-xs font-normal"
                              disabled={demoMode || notebooks.length === 0}
                              onClick={() => openCreateBinding(connector, {
                                onboarding: connector.status === "connected",
                                verifiedAccount: connector.accountLabel ?? connector.name,
                                desktopPending: Boolean(manifest && isDesktopOnlyConnector(manifest) && !executableHere),
                              })}
                            >
                              <Plus className="mr-1 h-3.5 w-3.5" />
                              {t("connectors.onboarding.configureAndSync")}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="divide-y divide-slate-200/60 border-t border-slate-100 bg-card/70">
                          {connector.bindings.map((binding) => {
                            const nb = notebooks.find((item) => item.id === binding.notebookId);
                            const isRunningBinding = runningBindingId === binding.id;
                            const directionLabel = binding.direction === "bidirectional"
                              ? t("connectors.bindings.directionBadgeBidirectional")
                              : binding.direction === "push"
                                ? t("connectors.bindings.directionBadgePush")
                                : t("connectors.bindings.directionBadgePull");
                            const showZeroItemsBadge = Boolean(
                              binding.lastRun
                              && binding.lastRun.status === "succeeded"
                              && binding.lastRun.itemsFetched === 0
                              && binding.lastRun.itemsCreated === 0
                              && binding.lastRun.itemsUpdated === 0
                              && binding.lastRun.itemsPushed === 0
                              && binding.lastRun.itemsSkipped === 0,
                            );

                            return (
                              <div
                                key={binding.id}
                                className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:flex-nowrap"
                              >
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="truncate text-xs font-medium text-slate-900">
                                      {binding.name}
                                    </span>
                                    <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100/80 px-1.5 py-0.5 text-[11px] font-normal leading-none text-slate-700">
                                      {binding.direction === "bidirectional" ? (
                                        <ArrowLeftRight className="h-2.5 w-2.5 text-slate-500" />
                                      ) : null}
                                      {directionLabel}
                                    </span>
                                    {nb ? (
                                      <span className="inline-flex items-center gap-1 rounded-md border border-slate-200/80 bg-card px-1.5 py-0.5 text-[11px] font-normal leading-none text-slate-600">
                                        <FolderOpen className="h-2.5 w-2.5 text-slate-400" />
                                        {nb.name}
                                      </span>
                                    ) : null}
                                    {binding.scheduleCron ? (
                                      <span className="inline-flex items-center gap-1 rounded-md border border-slate-200/80 bg-card px-1.5 py-0.5 text-[11px] font-normal leading-none text-slate-600">
                                        <Clock className="h-2.5 w-2.5 text-slate-400" />
                                        {formatScheduleLabel(binding.scheduleCron)}
                                      </span>
                                    ) : null}
                                    {!binding.isEnabled ? (
                                      <span className="rounded-md border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-normal leading-none text-slate-500">
                                        {t("connectors.disabledBadge")}
                                      </span>
                                    ) : null}
                                    {binding.lastRun && binding.lastRun.itemsConflicted > 0 ? (
                                      <span className="rounded-md border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-normal leading-none text-rose-700">
                                        {binding.lastRun.itemsConflicted} {t("connectors.pushDialog.statusConflict")}
                                      </span>
                                    ) : null}
                                    {showZeroItemsBadge ? (
                                      <span className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-normal leading-none text-amber-800">
                                        {t("connectors.bindings.zeroItemsBadge")}
                                      </span>
                                    ) : null}
                                  </div>
                                  <p className="truncate text-[11px] text-slate-500">
                                    {binding.lastSyncedAt
                                      ? t("connectors.bindings.lastSynced", { time: new Date(binding.lastSyncedAt).toLocaleString() })
                                      : t("connectors.bindings.neverSynced")}
                                    {binding.lastRun?.status === "failed" && binding.lastRun.errorMessage ? (
                                      <span className="text-rose-600"> · {binding.lastRun.errorMessage}</span>
                                    ) : null}
                                  </p>
                                </div>

                                <div className="flex shrink-0 items-center gap-1">
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    className="h-7 gap-1 px-2.5 text-xs font-normal"
                                    disabled={demoMode || !executableHere || isRunningBinding}
                                    onClick={() => void handleRunBinding(connector, binding)}
                                  >
                                    {isRunningBinding ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Play className="h-3 w-3" />
                                    )}
                                    <span>{t("connectors.bindings.runNow")}</span>
                                  </Button>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        type="button"
                                        size="icon-sm"
                                        variant="ghost"
                                        className="text-slate-500 hover:text-slate-900"
                                        disabled={demoMode}
                                        aria-label={t("common.edit")}
                                        onClick={() => openEditBinding(connector, binding)}
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent side="bottom">{t("common.edit")}</TooltipContent>
                                  </Tooltip>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        type="button"
                                        size="icon-sm"
                                        variant="ghost"
                                        className="text-slate-400 hover:text-rose-600"
                                        disabled={demoMode || deleteBindingMutation.isPending}
                                        aria-label={t("common.delete")}
                                        onClick={() => setBindingToDelete({ connector, binding })}
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent side="bottom">{t("common.delete")}</TooltipContent>
                                  </Tooltip>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </section>
                );
              })}
            </div>
          )}

          {showRuns ? (
            <section className="overflow-hidden rounded-lg border border-slate-200 bg-card">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/40 px-4 py-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-normal text-slate-600">{t("connectors.recentRuns")}</span>
                  <span className="rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[11px] leading-none text-slate-600">
                    {recentRuns.length}
                  </span>
                </div>
              </div>
              {recentRuns.length === 0 ? (
                <p className="px-4 py-4 text-xs text-slate-400">{t("connectors.noRuns")}</p>
              ) : (
                <div className="max-h-60 divide-y divide-slate-100 overflow-y-auto">
                  {recentRuns.map((run) => {
                    const connector = connectors.find((item) => item.id === run.connectorId);
                    const runStatusClass = run.status === "succeeded"
                      ? "border-emerald-200/80 bg-emerald-50 text-emerald-700"
                      : run.status === "failed"
                        ? "border-rose-200/80 bg-rose-50 text-rose-700"
                        : "border-slate-200 bg-slate-50 text-slate-600";
                    return (
                      <div
                        key={run.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-normal leading-none ${runStatusClass}`}
                          >
                            {t(`connectors.runStatus.${run.status}`)}
                          </span>
                          <span className="truncate font-medium text-slate-800">
                            {connector?.name ?? run.connectorId}
                          </span>
                          <span className="shrink-0 text-[11px] text-slate-400">
                            {t(`connectors.runTrigger.${run.triggerType}`)}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {run.errorMessage ? (
                            <span className="text-rose-600">{run.errorMessage}</span>
                          ) : run.itemsConflicted > 0 ? (
                            t("connectors.runCountsWithConflicts", {
                              fetched: run.itemsFetched,
                              created: run.itemsCreated,
                              updated: run.itemsUpdated,
                              pushed: run.itemsPushed,
                              conflicted: run.itemsConflicted,
                            })
                          ) : (
                            t("connectors.runCounts", {
                              fetched: run.itemsFetched,
                              created: run.itemsCreated,
                              updated: run.itemsUpdated,
                              pushed: run.itemsPushed,
                              skipped: run.itemsSkipped,
                            })
                          )}
                          {" · "}
                          {new Date(run.startedAt).toLocaleString()}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          ) : null}
        </CardContent>
      </Card>

      {/* Add / Edit Connector Dialog */}
      <Dialog
        open={connectorDialogOpen}
        onOpenChange={(open) => {
          setConnectorDialogOpen(open);
          if (!open) setConnectorSubmittingPhase(null);
        }}
      >
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {connectorDialogFlow === "edit" ? t("connectors.editTitle") : t("connectors.addTitle")}
            </DialogTitle>
            <DialogDescription>{t("connectors.dialogDescription")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConnectorSubmit} className="space-y-4">
            {connectorDialogFlow === "create" && !editingConnector ? (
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

            {connectorDialogFlow === "create" && activeManifest && !canExecuteConnectorHere(activeManifest) && isDesktopOnlyConnector(activeManifest) ? (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>{t("connectors.onboarding.desktopOnlyCreateHint")}</span>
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
              <Button type="submit" variant="solid" disabled={saveConnectorMutation.isPending}>
                {saveConnectorMutation.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                {connectorSubmittingPhase === "verifying"
                  ? t("connectors.onboarding.verifyingButton")
                  : connectorDialogFlow === "create" && activeManifest
                    ? (canExecuteConnectorHere(activeManifest)
                      ? t("connectors.onboarding.saveAndVerifyButton")
                      : t("connectors.onboarding.saveAndConfigureButton"))
                    : t("common.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add / Edit Binding Dialog */}
      <Dialog
        open={Boolean(bindingDialogConnector)}
        onOpenChange={(open) => {
          if (!open) {
            setBindingDialogConnector(null);
            setBindingOnboardingMeta(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingBinding
                ? t("connectors.bindings.editTitle")
                : bindingOnboardingMeta
                  ? t("connectors.onboarding.bindingTitle")
                  : t("connectors.bindings.addTitle")}
            </DialogTitle>
            <DialogDescription>{t("connectors.bindings.dialogDescription")}</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleBindingSubmit} className="space-y-4">
            {bindingOnboardingMeta ? (
              bindingOnboardingMeta.desktopPending ? (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span>{t("connectors.onboarding.bindingDesktopPendingBanner")}</span>
                </div>
              ) : (
                <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                  <span>
                    {t("connectors.onboarding.bindingVerifiedBanner", {
                      account: bindingOnboardingMeta.verifiedAccount || bindingDialogConnector?.name || "",
                    })}
                  </span>
                </div>
              )
            ) : null}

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

            {showFeishuMissingScopeHint ? (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                <span>{t("connectors.onboarding.feishuScopeHint")}</span>
              </div>
            ) : null}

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

            {!editingBinding ? (
              <div className="flex items-start justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5">
                <div className="space-y-0.5">
                  <span className="text-xs font-medium text-slate-700 block">
                    {activeBindingInitialSyncPolicy.reason === "safe-pull-only"
                      ? t("connectors.bindings.runInitialSyncSafeLabel")
                      : t("connectors.bindings.runInitialSyncLabel")}
                  </span>
                  <span className="text-[11px] leading-relaxed text-slate-500 block">
                    {activeBindingInitialSyncPolicy.reason === "safe-pull-only"
                      ? t("connectors.bindings.runInitialSyncSafeHint")
                      : activeBindingInitialSyncPolicy.reason === "push-only"
                        ? t("connectors.bindings.runInitialSyncPushSkippedHint")
                        : activeBindingInitialSyncPolicy.reason === "desktop-required"
                          ? t("connectors.bindings.runInitialSyncDesktopOnlyHint")
                          : activeBindingInitialSyncPolicy.reason === "disabled"
                            ? t("connectors.bindings.runInitialSyncDisabledHint")
                            : t("connectors.bindings.runInitialSyncHint")}
                  </span>
                </div>
                <Switch
                  checked={activeBindingInitialSyncPolicy.canAutoSync && runInitialSync}
                  disabled={!activeBindingInitialSyncPolicy.canAutoSync}
                  onCheckedChange={setRunInitialSync}
                />
              </div>
            ) : null}

            {bindingError ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
                {bindingError}
              </div>
            ) : null}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setBindingDialogConnector(null);
                  setBindingOnboardingMeta(null);
                }}
              >
                {t("common.cancel")}
              </Button>
              <Button type="submit" variant="solid" disabled={saveBindingMutation.isPending || !bindingNotebookId}>
                {saveBindingMutation.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                {!editingBinding && activeBindingInitialSyncPolicy.canAutoSync && runInitialSync
                  ? t("connectors.bindings.saveAndSync")
                  : t("common.save")}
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
              <Button variant="solid" disabled={importingSelected || !browseNotebookId} onClick={() => void handleImportBrowseSelection()}>
                {importingSelected ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                {t("connectors.browse.importSelected", { count: selectedBrowseIds.size })}
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {connectorToDelete ? (
        <AppConfirmDialog
          title={t("connectors.deleteConfirmTitle", { name: connectorToDelete.name })}
          description={t("connectors.deleteConfirmDescription")}
          confirmLabel={t("common.delete")}
          isWorking={deleteConnectorMutation.isPending}
          tone="danger"
          onCancel={() => setConnectorToDelete(null)}
          onConfirm={() => deleteConnectorMutation.mutate(connectorToDelete.id)}
        />
      ) : null}

      {bindingToDelete ? (
        <AppConfirmDialog
          title={t("connectors.bindings.deleteConfirmTitle", { name: bindingToDelete.binding.name })}
          description={t("connectors.bindings.deleteConfirmDescription")}
          confirmLabel={t("common.delete")}
          isWorking={deleteBindingMutation.isPending}
          tone="danger"
          onCancel={() => setBindingToDelete(null)}
          onConfirm={() =>
            deleteBindingMutation.mutate({
              connectorId: bindingToDelete.connector.id,
              bindingId: bindingToDelete.binding.id,
            })
          }
        />
      ) : null}
    </TooltipProvider>
  );
};
