import { useMemo, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ConnectorManifest } from "@edgeever/connectors";
import type {
  ConnectorBindingDirection,
  ConnectorBindingSummary,
  ConnectorRecordSummary,
} from "@edgeever/shared";
import { History, Loader2, Plug, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AppConfirmDialog } from "@/components/dialogs/ConfirmDialogs";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { TooltipProvider } from "@/components/ui/tooltip";
import { api, getOrCreateClientDeviceId } from "@/lib/api";
import { prefersChineseContent } from "@/lib/bilingual-content-locale";
import {
  canExecuteConnectorHere,
  isDesktopConnectorRuntimeAvailable,
  isDesktopOnlyConnector,
  runConnectorBindingNow,
  testConnectorConnection,
} from "@/lib/connector-runner";
import {
  classifySyncOutcome,
  getInitialSyncPolicy,
  hasFeishuPullScope,
} from "@/lib/connector-setup";
import {
  SETTINGS_CARD_DESCRIPTION_CLASSNAME,
  SETTINGS_CARD_HEADER_CLASSNAME,
  SETTINGS_CARD_ICON_CLASSNAME,
  SETTINGS_CARD_TITLE_CLASSNAME,
} from "./settings-ui";
import {
  buildDefaultFieldValues,
  getAllBindingFields,
  pickBilingualText,
  SCHEDULE_PRESETS,
  type ConnectorFeedbackState,
} from "./connectors/connector-form-helpers";
import { ConnectorFeedbackPanel } from "./connectors/ConnectorFeedbackPanel";
import {
  ConnectorEmptyState,
  ConnectorListItem,
  ConnectorRecentRunsPanel,
} from "./connectors/ConnectorListItem";
import {
  ConnectorBindingDialog,
  ConnectorBrowseDialog,
  ConnectorEditDialog,
} from "./connectors/ConnectorDialogs";
import { useConnectorBrowse } from "./connectors/useConnectorBrowse";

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
  const currentDeviceId = useMemo(
    () => (isDesktop ? getOrCreateClientDeviceId() : null),
    [isDesktop],
  );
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
  const [connectorSubmittingPhase, setConnectorSubmittingPhase] = useState<
    "saving" | "verifying" | null
  >(null);
  const [editingConnector, setEditingConnector] = useState<ConnectorRecordSummary | null>(null);
  const [selectedProviderId, setSelectedProviderId] = useState<string>("");
  const [connectorName, setConnectorName] = useState("");
  const [configValues, setConfigValues] = useState<Record<string, string | boolean>>({});
  const [secretValues, setSecretValues] = useState<Record<string, string>>({});
  const [connectorEnabled, setConnectorEnabled] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  // Binding create/edit dialog state
  const [bindingDialogConnector, setBindingDialogConnector] =
    useState<ConnectorRecordSummary | null>(null);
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
  const [bindingFieldValues, setBindingFieldValues] = useState<Record<string, string | boolean>>(
    {},
  );
  const [schedulePreset, setSchedulePreset] = useState<string>("");
  const [customCron, setCustomCron] = useState("");
  const [bindingEnabled, setBindingEnabled] = useState(true);
  const [runInitialSync, setRunInitialSync] = useState(true);
  const [bindingError, setBindingError] = useState<string | null>(null);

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
    setConnectorName(
      manifest ? pickBilingualText(useZhContent, manifest.name, manifest.nameZh) : "",
    );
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
    setConfigValues(
      manifest ? buildDefaultFieldValues(manifest.credentialFields, connector.config) : {},
    );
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

      if (
        data.shouldOnboard &&
        (data.connector.bindings?.length ?? 0) === 0 &&
        notebooks.length > 0
      ) {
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
    const allFields = getAllBindingFields(manifest);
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
    const allFields = getAllBindingFields(manifest);
    setBindingDialogConnector(connector);
    setBindingOnboardingMeta(null);
    setEditingBinding(binding);
    setBindingName(binding.name);
    setBindingDirection(binding.direction ?? "pull");
    setBindingPushNewLocalMemos(binding.config?.pushNewLocalMemos === true);
    setBindingNotebookId(binding.notebookId);
    setBindingTagsInput(binding.defaultTags.join(", "));
    setBindingFieldValues(buildDefaultFieldValues(allFields, binding.config));
    const presetMatch = SCHEDULE_PRESETS.find(
      (item) => item.value !== "custom" && item.value === (binding.scheduleCron ?? ""),
    );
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
      const allFields = getAllBindingFields(manifest);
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
        outcome.importedCount > 0 ||
        outcome.pushedCount > 0 ||
        outcome.conflictedCount > 0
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

  const browse = useConnectorBrowse({
    manifestById,
    notebooks,
    currentDeviceId,
    invalidateConnectors: invalidateAll,
    onImported,
    onFeedback: setFeedback,
    t,
  });

  const activeManifest = manifestById.get(selectedProviderId);
  const activeBindingManifest = bindingDialogConnector
    ? manifestById.get(bindingDialogConnector.providerId)
    : null;
  const activeBindingInitialSyncPolicy = useMemo(
    () =>
      getInitialSyncPolicy(activeBindingManifest, bindingDirection, {
        bindingEnabled,
        executableHere: activeBindingManifest
          ? canExecuteConnectorHere(activeBindingManifest)
          : false,
      }),
    [activeBindingManifest, bindingDirection, bindingEnabled],
  );
  const showFeishuMissingScopeHint = Boolean(
    activeBindingManifest?.id === "feishu-docs" &&
      (bindingDirection === "pull" || bindingDirection === "bidirectional") &&
      !hasFeishuPullScope(bindingFieldValues),
  );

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

          <ConnectorFeedbackPanel
            feedback={feedback}
            connectors={connectors}
            manifestById={manifestById}
            demoMode={demoMode}
            runningBindingId={runningBindingId}
            getNotebookName={getNotebookName}
            onDismiss={() => setFeedback(null)}
            onRunBinding={(connector, binding, options) =>
              void handleRunBinding(connector, binding, options)
            }
            onEditBinding={openEditBinding}
            onEditConnector={openEditConnector}
            onOpenBrowse={browse.openBrowseDialog}
            onOpenMemo={onOpenMemo}
            onOpenNotebook={onOpenNotebook}
          />

          {connectorsQuery.isLoading || providersQuery.isLoading ? (
            <div className="flex items-center gap-2 py-6 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("connectors.loading")}
            </div>
          ) : connectors.length === 0 ? (
            <ConnectorEmptyState
              manifests={manifests}
              demoMode={demoMode}
              useZhContent={useZhContent}
              onSelectProvider={(providerId) => openCreateConnector(providerId)}
            />
          ) : (
            <div className="space-y-3">
              {connectors.map((connector) => (
                <ConnectorListItem
                  key={connector.id}
                  connector={connector}
                  manifest={manifestById.get(connector.providerId)}
                  notebooks={notebooks}
                  demoMode={demoMode}
                  useZhContent={useZhContent}
                  isTesting={testingConnectorId === connector.id}
                  runningBindingId={runningBindingId}
                  deletingConnector={deleteConnectorMutation.isPending}
                  deletingBinding={deleteBindingMutation.isPending}
                  onBrowse={browse.openBrowseDialog}
                  onTest={(item) => void handleTestConnector(item)}
                  onEditConnector={openEditConnector}
                  onRequestDeleteConnector={setConnectorToDelete}
                  onCreateBinding={openCreateBinding}
                  onRunBinding={(item, binding) => void handleRunBinding(item, binding)}
                  onEditBinding={openEditBinding}
                  onRequestDeleteBinding={(item, binding) =>
                    setBindingToDelete({ connector: item, binding })
                  }
                />
              ))}
            </div>
          )}

          {showRuns ? (
            <ConnectorRecentRunsPanel recentRuns={recentRuns} connectors={connectors} />
          ) : null}
        </CardContent>
      </Card>

      <ConnectorEditDialog
        open={connectorDialogOpen}
        onOpenChange={(open) => {
          setConnectorDialogOpen(open);
          if (!open) setConnectorSubmittingPhase(null);
        }}
        flow={connectorDialogFlow}
        editingConnector={editingConnector}
        manifests={manifests}
        activeManifest={activeManifest}
        selectedProviderId={selectedProviderId}
        onSelectProvider={(value) => {
          const manifest = manifestById.get(value);
          setSelectedProviderId(value);
          setConnectorName(
            manifest ? pickBilingualText(useZhContent, manifest.name, manifest.nameZh) : value,
          );
          setConfigValues(manifest ? buildDefaultFieldValues(manifest.credentialFields) : {});
          setSecretValues({});
        }}
        connectorName={connectorName}
        onConnectorNameChange={setConnectorName}
        configValues={configValues}
        onConfigValueChange={(key, value) =>
          setConfigValues((prev) => ({ ...prev, [key]: value }))
        }
        secretValues={secretValues}
        onSecretValueChange={(key, value) =>
          setSecretValues((prev) => ({ ...prev, [key]: value }))
        }
        connectorEnabled={connectorEnabled}
        onConnectorEnabledChange={setConnectorEnabled}
        formError={formError}
        isSubmitting={saveConnectorMutation.isPending}
        submittingPhase={connectorSubmittingPhase}
        useZhContent={useZhContent}
        onSubmit={handleConnectorSubmit}
      />

      <ConnectorBindingDialog
        connector={bindingDialogConnector}
        manifest={activeBindingManifest}
        onboardingMeta={bindingOnboardingMeta}
        editingBinding={editingBinding}
        notebooks={notebooks}
        bindingName={bindingName}
        onBindingNameChange={setBindingName}
        bindingDirection={bindingDirection}
        onBindingDirectionChange={setBindingDirection}
        bindingPushNewLocalMemos={bindingPushNewLocalMemos}
        onBindingPushNewLocalMemosChange={setBindingPushNewLocalMemos}
        bindingNotebookId={bindingNotebookId}
        onBindingNotebookIdChange={setBindingNotebookId}
        bindingTagsInput={bindingTagsInput}
        onBindingTagsInputChange={setBindingTagsInput}
        bindingFieldValues={bindingFieldValues}
        onBindingFieldValueChange={(key, value) =>
          setBindingFieldValues((prev) => ({ ...prev, [key]: value }))
        }
        schedulePreset={schedulePreset}
        onSchedulePresetChange={setSchedulePreset}
        customCron={customCron}
        onCustomCronChange={setCustomCron}
        bindingEnabled={bindingEnabled}
        onBindingEnabledChange={setBindingEnabled}
        runInitialSync={runInitialSync}
        onRunInitialSyncChange={setRunInitialSync}
        initialSyncPolicy={activeBindingInitialSyncPolicy}
        showFeishuMissingScopeHint={showFeishuMissingScopeHint}
        bindingError={bindingError}
        isSubmitting={saveBindingMutation.isPending}
        isDesktop={isDesktop}
        useZhContent={useZhContent}
        onClose={() => {
          setBindingDialogConnector(null);
          setBindingOnboardingMeta(null);
        }}
        onSubmit={handleBindingSubmit}
      />

      <ConnectorBrowseDialog
        connector={browse.browseConnector}
        query={browse.browseQuery}
        onQueryChange={browse.setBrowseQuery}
        items={browse.browseItems}
        loading={browse.browseLoading}
        error={browse.browseError}
        selectedIds={browse.selectedBrowseIds}
        onToggleItem={browse.toggleBrowseItem}
        notebookId={browse.browseNotebookId}
        onNotebookIdChange={browse.setBrowseNotebookId}
        notebooks={notebooks}
        importing={browse.importingSelected}
        onRefresh={browse.refreshBrowseItems}
        onImport={() => void browse.handleImportBrowseSelection()}
        onClose={browse.closeBrowseDialog}
      />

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
          title={t("connectors.bindings.deleteConfirmTitle", {
            name: bindingToDelete.binding.name,
          })}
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
