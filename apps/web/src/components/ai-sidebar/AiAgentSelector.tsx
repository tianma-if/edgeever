import { useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronDown, Loader2 } from "lucide-react";
import { Link } from "react-router";
import { WORKSPACE_SETTINGS_PATH } from "@/hooks/useWorkspaceRoute";
import { useTranslation } from "react-i18next";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  AI_SIDEBAR_ACP_CONFIG_EVENT, AI_SIDEBAR_ADAPTER_PATH_KEY, applyDesktopAcpConfigValuesPreview,
  desktopAcpAutomaticProbeInput, desktopAcpSelectorVisible, desktopAcpAvailable,
  formatDesktopAcpSelectorLabels, getDesktopAcpConfigOptions, listDesktopAcpAdapters,
  probeDesktopAcpAdapter, readDesktopAcpConfigPrefs, selectAiSidebarAgent,
  selectDesktopAcpModelAndThought, setDesktopAcpConfigOption,
  type AiSidebarSource, type DesktopAcpAdapterId, type DesktopAcpConfigOption,
} from "@/lib/desktop-acp";
import { aiErrorMessage, formatProviderOrdinal, isLegacyProviderDisplayName } from "../settings/ai-provider-options";
import { resolveBuiltinAgentModel } from "./builtin-agent-model";
import { AgentLogo } from "./AgentLogo";

export function AiAgentSelector({ source, adapterId, sessionKey, disabled, onPendingChange }: {
  source: AiSidebarSource;
  adapterId: DesktopAcpAdapterId | null;
  sessionKey?: string;
  disabled: boolean;
  noteContext?: boolean;
  onPendingChange: (pending: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [acpConfigOptions, setAcpConfigOptions] = useState<DesktopAcpConfigOption[]>([]);
  const [acpConfigLoading, setAcpConfigLoading] = useState(false);
  const [acpConfigBusy, setAcpConfigBusy] = useState(false);
  const [acpConfigError, setAcpConfigError] = useState<string | null>(null);
  const acpConfigRequestSeq = useRef(0);
  const settings = useQuery({ queryKey: ["ai-settings", locale], queryFn: () => api.getAiSettings(locale), staleTime: 30_000 });
  const desktop = desktopAcpAvailable();
  const agents = useQuery({
    queryKey: ["ai-sidebar-adapters"],
    queryFn: listDesktopAcpAdapters,
    enabled: desktop,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
  });
  const customPath = desktop ? (() => {
    try {
      return window.localStorage?.getItem?.(AI_SIDEBAR_ADAPTER_PATH_KEY) ?? "";
    } catch {
      return "";
    }
  })() : "";
  const listedAgents = (agents.data ?? []).filter((agent) => desktopAcpSelectorVisible(agent, customPath));
  const probeInputs = listedAgents.map((agent) => desktopAcpAutomaticProbeInput(agent, customPath));
  const probes = useQueries({
    queries: listedAgents.map((agent, index) => ({
      queryKey: ["ai-sidebar-adapter-probe", agent.id, agent.antigravityMode ?? "", agent.version ?? "", probeInputs[index]?.path ?? ""],
      queryFn: () => probeDesktopAcpAdapter(probeInputs[index]!),
      // Listing connectors must not launch third-party processes at startup.
      // Their handshake (and any subprocesses they create) belongs to opening
      // the selector; sending a prompt also establishes its own connection.
      enabled: desktop && open && probeInputs[index] !== null,
      staleTime: 30_000,
      retry: false,
      refetchOnWindowFocus: false,
    })),
  });
  // Each connector finishes independently, so a slow agent cannot block another.
  const localAgents = listedAgents.map((agent, index) => probeInputs[index]
    ? probes[index].isError ? { ...agent, state: "failed" as const, detail: "connection_failed" } : probes[index].data ?? agent
    : agent);
  const loadAcpConfig = useCallback(async (prepareIfMissing: boolean) => {
    if (!desktop || source !== "local" || !adapterId) {
      setAcpConfigOptions([]);
      setAcpConfigError(null);
      return;
    }
    const seq = ++acpConfigRequestSeq.current;
    if (prepareIfMissing) setAcpConfigLoading(true);
    setAcpConfigError(null);
    try {
      const result = await getDesktopAcpConfigOptions({
        adapterId,
        ...(adapterId === "antigravity" && customPath ? { path: customPath } : {}),
        ...(sessionKey ? { sessionKey } : {}),
        prepareIfMissing,
      });
      if (acpConfigRequestSeq.current === seq && result?.ok && Array.isArray(result.configOptions)) {
        setAcpConfigOptions(result.configOptions);
      }
    } catch {
      /* Ignore passive config read failures; explicit actions surface errors. */
    } finally {
      if (acpConfigRequestSeq.current === seq) setAcpConfigLoading(false);
    }
  }, [desktop, source, adapterId, customPath, sessionKey]);
  useEffect(() => {
    setAcpConfigOptions([]);
    setAcpConfigError(null);
    if (!desktop || source !== "local" || !adapterId) return;
    // Read cached or already-warm session options without spawning new processes.
    void loadAcpConfig(false);
  }, [desktop, source, adapterId, sessionKey, loadAcpConfig]);
  useEffect(() => {
    if (!desktop || source !== "local" || !adapterId) return;
    const onConfigChanged = (event: Event) => {
      const detail = (event as CustomEvent<{
        adapterId?: DesktopAcpAdapterId;
        sessionKey?: string;
        configOptions?: DesktopAcpConfigOption[];
        live?: boolean;
      }>).detail;
      if (detail?.adapterId !== adapterId) return;
      if (detail?.sessionKey && sessionKey && detail.sessionKey !== sessionKey) {
        void loadAcpConfig(false);
        return;
      }
      if (Array.isArray(detail.configOptions) && detail.configOptions.length) {
        setAcpConfigOptions(detail.configOptions);
        setAcpConfigLoading(false);
        setAcpConfigError(null);
      } else {
        void loadAcpConfig(false);
      }
    };
    window.addEventListener(AI_SIDEBAR_ACP_CONFIG_EVENT, onConfigChanged);
    return () => window.removeEventListener(AI_SIDEBAR_ACP_CONFIG_EVENT, onConfigChanged);
  }, [desktop, source, adapterId, sessionKey, loadAcpConfig]);
  const activeLocalAgent = source === "local" && adapterId
    ? localAgents.find((agent) => agent.id === adapterId)
    : undefined;
  const effectiveAcpConfig = acpConfigOptions.length
    ? acpConfigOptions
    : applyDesktopAcpConfigValuesPreview(activeLocalAgent?.configOptions, readDesktopAcpConfigPrefs(adapterId));
  const { modelOption: acpModelOption, thoughtOption: acpThoughtOption } = selectDesktopAcpModelAndThought(effectiveAcpConfig);
  const updateAcpConfig = async (configId: string, value: string | boolean) => {
    if (!adapterId || acpConfigBusy || disabled) return;
    setAcpConfigBusy(true);
    setAcpConfigError(null);
    try {
      const result = await setDesktopAcpConfigOption({
        adapterId,
        ...(adapterId === "antigravity" && customPath ? { path: customPath } : {}),
        ...(sessionKey ? { sessionKey } : {}),
        configId,
        value,
      });
      if (result?.ok && Array.isArray(result.configOptions)) {
        setAcpConfigOptions(result.configOptions);
      } else if (result?.error) {
        setAcpConfigError(result.error === "session_busy"
          ? t("aiAssistant.agentSource.sessionConfigBusy")
          : t("aiAssistant.agentSource.sessionConfigFailed"));
      }
    } catch {
      setAcpConfigError(t("aiAssistant.agentSource.sessionConfigFailed"));
    } finally {
      setAcpConfigBusy(false);
    }
  };
  const mutation = useMutation({
    mutationFn: async (value: string) => {
      if (value.startsWith("agent:")) {
        const id = value.slice(6) as DesktopAcpAdapterId;
        if (!localAgents.some((agent) => agent.id === id && agent.state === "available")) throw new Error(t("aiAssistant.agentSource.switchUnavailable"));
        selectAiSidebarAgent("local", id);
      } else {
        if (value !== "builtin" && value.slice(6) !== settings.data?.defaultModelId) {
          const updated = await api.updateDefaultAiModel(value.slice(6));
          queryClient.setQueryData(["ai-settings", locale], updated);
          await queryClient.invalidateQueries({ queryKey: ["ai-settings"] });
        }
        selectAiSidebarAgent("builtin");
      }
    },
    onSuccess: () => setOpen(false),
  });
  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);
  const builtin = resolveBuiltinAgentModel(settings.data);
  const provider = settings.data?.providers.find((item) => item.models.some((model) => model.id === settings.data?.defaultModelId));
  const modelLabel = [provider?.displayName, builtin?.label].filter(Boolean).join(" · ") || t("aiModel.noDefaultModel");
  const localAgentName = adapterId ? t(`aiAssistant.agentSource.${adapterId}`) : t("aiAssistant.agentSource.local");
  const localLabels = formatDesktopAcpSelectorLabels({
    agentLabel: localAgentName,
    configOptions: effectiveAcpConfig,
    onLabel: t("aiAssistant.agentSource.sessionThinkingOn"),
    offLabel: t("aiAssistant.agentSource.sessionThinkingOff"),
  });
  const label = source === "local"
    ? localLabels.fullLabel
    : `${t("aiAssistant.agentSource.builtin")} · ${modelLabel}`;
  const buttonLabel = source === "local" ? localLabels.buttonLabel : builtin?.label ?? t("aiModel.noDefaultModel");
  const selected = source === "local" ? `agent:${adapterId}` : settings.data?.defaultModelId ? `model:${settings.data.defaultModelId}` : "builtin";
  const providers = (settings.data?.providers ?? []).map((provider, index) => {
    const name = !provider.displayName || isLegacyProviderDisplayName(provider.displayName, provider.provider)
      ? t("aiModel.defaultProviderName", { ordinal: formatProviderOrdinal(index + 1, locale) }) : provider.displayName;
    return { ...provider, name };
  }).filter((provider) => provider.models.length);
  const choose = (value: string) => {
    if (disabled || mutation.isPending) return;
    if (value.startsWith("agent:")) {
      const index = localAgents.findIndex((agent) => agent.id === value.slice(6));
      if (index < 0 || localAgents[index].state !== "available" || (probeInputs[index] !== null && probes[index].isPending)) return;
    }
    if (value === selected) { setOpen(false); return; }
    onPendingChange(true);
    void mutation.mutateAsync(value).catch(() => undefined).finally(() => onPendingChange(false));
  };

  const showAcpConfigSection = desktop && source === "local" && Boolean(adapterId) && Boolean(acpModelOption || acpThoughtOption || acpConfigLoading || acpConfigError);

  return (
    <div className="min-w-0 max-w-56 flex-1">
      <DropdownMenu open={open} onOpenChange={(next) => {
        if (mutation.isPending) return;
        setOpen(next);
        if (next) {
          mutation.reset();
          void settings.refetch();
          if (desktop && agents.isStale) void agents.refetch();
          probes.forEach((probe, index) => {
            if (probeInputs[index] !== null && probe.isStale) void probe.refetch();
          });
          if (desktop && source === "local" && adapterId && !acpConfigLoading) {
            void loadAcpConfig(true);
          }
        }
      }}>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <button type="button" disabled={disabled || mutation.isPending}
                  aria-label={`${t("aiAssistant.agentSource.switch")} · ${label}`}
                  className="flex w-full min-w-0 items-center gap-1 rounded-full px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:opacity-50">
                  {source === "local" && adapterId ? <AgentLogo id={adapterId} /> : null}
                  <span className="truncate">{buttonLabel}</span>
                  {mutation.isPending || acpConfigBusy ? <Loader2 className="size-3 shrink-0 animate-spin" /> : <ChevronDown className="size-3 shrink-0" />}
                </button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="top">{label}</TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <DropdownMenuContent side="top" align="end" className="w-80 max-w-[calc(100vw-24px)]">
          {settings.isError || mutation.isError ? <p role="alert" className="px-2 py-1 text-xs text-rose-600">{aiErrorMessage(mutation.error ?? settings.error, t("aiAssistant.agentSource.switchUnavailable"), t("aiModel.encryptionKeyMissing"), t("aiModel.savedCredentialsUnavailable"))}</p> : null}
          <div className="max-h-96 overflow-y-auto">
            {showAcpConfigSection && adapterId ? (
              <>
                <div className="space-y-2 px-2 py-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-slate-500">
                      <AgentLogo id={adapterId} className="size-3.5" />
                      <span className="truncate">{t("aiAssistant.agentSource.sessionConfigHeading", { agent: localAgentName })}</span>
                    </span>
                    {acpConfigLoading || acpConfigBusy ? <Loader2 className="size-3 shrink-0 animate-spin text-slate-400" /> : null}
                  </div>
                  {acpConfigError ? <p role="alert" className="text-[11px] text-rose-600">{acpConfigError}</p> : null}
                  {acpModelOption ? (
                    <div className="space-y-0.5" role="group" aria-label={t("aiAssistant.agentSource.sessionModel")}>
                      {acpModelOption.options.map((option, index) => {
                        const previousGroup = index > 0 ? acpModelOption.options[index - 1]?.group : undefined;
                        const showGroupHeader = Boolean(option.group && option.group !== previousGroup);
                        const active = acpModelOption.currentValue === option.value;
                        return (
                          <div key={option.value}>
                            {showGroupHeader ? (
                              <div className="px-2 pb-0.5 pt-1.5 text-[10px] font-medium text-slate-400">{option.group}</div>
                            ) : null}
                            <button
                              type="button"
                              aria-pressed={active}
                              disabled={acpConfigBusy || disabled}
                              onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                if (!active) void updateAcpConfig(acpModelOption.id, option.value);
                              }}
                              className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                                active
                                  ? "bg-slate-800/5 font-medium text-slate-800 dark:bg-white/10 dark:text-slate-100"
                                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5"
                              }`}
                            >
                              <span className="truncate">{option.name}</span>
                              {active ? <Check aria-hidden="true" className="size-3.5 shrink-0 text-emerald-600" /> : null}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ) : acpConfigLoading ? (
                    <p className="px-1 py-1 text-[11px] text-slate-400">{t("aiAssistant.agentSource.sessionConfigLoading")}</p>
                  ) : null}
                  {acpThoughtOption ? (
                    <div className="space-y-1 pt-1" role="group" aria-label={t("aiAssistant.agentSource.sessionThinking")}>
                      <div className="text-[11px] text-slate-500">{t("aiAssistant.agentSource.sessionThinking")}</div>
                      <div className="flex flex-wrap gap-1">
                        {acpThoughtOption.type === "boolean" ? (
                          ([
                            { value: true, label: t("aiAssistant.agentSource.sessionThinkingOn") },
                            { value: false, label: t("aiAssistant.agentSource.sessionThinkingOff") },
                          ] as const).map((entry) => {
                            const active = acpThoughtOption.currentValue === entry.value;
                            return (
                              <button
                                key={String(entry.value)}
                                type="button"
                                aria-pressed={active}
                                disabled={acpConfigBusy || disabled}
                                onClick={(event) => {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  if (!active) void updateAcpConfig(acpThoughtOption.id, entry.value);
                                }}
                                className={`cursor-pointer rounded-md border px-2 py-1 text-[11px] leading-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                                  active
                                    ? "border-slate-800 bg-slate-800 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
                                    : "border-slate-200 bg-transparent text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/5"
                                }`}
                              >
                                {entry.label}
                              </button>
                            );
                          })
                        ) : (
                          acpThoughtOption.options.map((option) => {
                            const active = acpThoughtOption.currentValue === option.value;
                            return (
                              <button
                                key={option.value}
                                type="button"
                                aria-pressed={active}
                                disabled={acpConfigBusy || disabled}
                                onClick={(event) => {
                                  event.preventDefault();
                                  event.stopPropagation();
                                  if (!active) void updateAcpConfig(acpThoughtOption.id, option.value);
                                }}
                                className={`cursor-pointer rounded-md border px-2 py-1 text-[11px] leading-none transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                                  active
                                    ? "border-slate-800 bg-slate-800 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
                                    : "border-slate-200 bg-transparent text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/5"
                                }`}
                              >
                                {option.name}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  ) : null}
                </div>
                <DropdownMenuSeparator />
              </>
            ) : null}
            <DropdownMenuRadioGroup value={selected} onValueChange={choose}>
              <DropdownMenuLabel>{t("aiAssistant.agentSource.builtin")}</DropdownMenuLabel>
              {source === "local" && !providers.length ? <DropdownMenuRadioItem value="builtin" disabled={mutation.isPending} onSelect={(event) => event.preventDefault()}>{t("aiAssistant.agentSource.builtin")}</DropdownMenuRadioItem> : null}
              {settings.isPending ? <p className="px-2 py-2 text-xs">{t("common.loading")}</p> : null}
              {providers.flatMap((provider) => provider.models.map((model) => <DropdownMenuRadioItem key={model.id} value={`model:${model.id}`}
                disabled={mutation.isPending || settings.data?.readOnly || !settings.data?.encryptionConfigured || !provider.isEnabled || provider.credentialsUnavailable}
                onSelect={(event) => event.preventDefault()}>
                <span className="min-w-0 break-words">{provider.name} · {model.displayName || model.modelId}{!provider.isEnabled || provider.credentialsUnavailable ? <span className="ml-2 text-[10px] text-slate-500">{t("aiAssistant.agentSource.optionUnavailable")}</span> : null}</span>
              </DropdownMenuRadioItem>))}
              {!settings.isPending && !providers.length ? <p className="px-2 py-2 text-xs text-slate-500">{t("aiAssistant.agentSource.noModels")}</p> : null}
              {desktop ? <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>{t("aiAssistant.agentSource.local")}</DropdownMenuLabel>
                {agents.isPending ? <p className="px-2 py-2 text-xs">{t("common.loading")}</p> : null}
                {agents.isError ? <p role="alert" className="px-2 py-2 text-xs text-rose-600">{t("aiAssistant.agentSource.switchUnavailable")}</p> : null}
                <TooltipProvider>
                  {localAgents.map((agent, index) => {
                    if (!desktopAcpSelectorVisible(agent, customPath)) return null;
                    const checking = probeInputs[index] !== null && probes[index].isPending;
                    const available = !checking && agent.state === "available";
                    const status = checking ? t("aiAssistant.agentSource.probing") : t(`aiAssistant.agentSource.states.${agent.state}`);
                    const name = t(`aiAssistant.agentSource.${agent.id}`);
                    return <Tooltip key={agent.id}>
                      <TooltipTrigger asChild>
                        <DropdownMenuRadioItem value={`agent:${agent.id}`} disabled={mutation.isPending}
                          aria-disabled={!available || mutation.isPending} aria-label={`${name} · ${status}`}
                          className="aria-disabled:text-slate-400" onSelect={(event) => event.preventDefault()}>
                          <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-2"><AgentLogo id={agent.id} /><span className="min-w-0 break-words">{name}</span></span>
                            <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${available ? "bg-[#16A06E]" : "bg-amber-500"} ${checking ? "motion-safe:animate-pulse" : ""}`} />
                          </span>
                        </DropdownMenuRadioItem>
                      </TooltipTrigger>
                      <TooltipContent side="left">{status}</TooltipContent>
                    </Tooltip>;
                  })}
                </TooltipProvider>
                {!agents.isPending && !agents.isError && !localAgents.length ? <p className="px-2 py-2 text-xs text-slate-500">{t("aiAssistant.agentSource.switchUnavailable")}</p> : null}
              </> : null}
            </DropdownMenuRadioGroup>
          </div>
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild disabled={mutation.isPending}>
            <Link to={`${WORKSPACE_SETTINGS_PATH}?tab=ai`}>{t("aiAssistant.agentSource.configure")}</Link>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
