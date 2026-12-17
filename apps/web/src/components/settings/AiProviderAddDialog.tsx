import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AI_REQUEST_HEADER_LIMITS, type AiProvider } from "@edgeever/shared";
import { Check, Loader2, RefreshCw, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { aiErrorMessage, providerDefaults, trimAiText } from "./ai-provider-options";
import {
  customHeadersErrorMessageKey,
  resolveCustomHeadersDraft,
} from "./ai-provider-headers";
import {
  nextMainModelId,
  pickCreatedProviderId,
  planModelAdds,
  runSequentialModelTests,
  type AiWizardTestState,
} from "./ai-provider-wizard";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

type CreatedProvider = { id: string; name: string };

export type AiProviderAddConnectionStepProps = {
  provider: AiProvider;
  displayName: string;
  baseUrl: string;
  apiKey: string;
  encryptionConfigured: boolean;
  canAddProvider: boolean;
  pending: boolean;
  submitDisabled: boolean;
  createError: unknown;
  customHeadersSupported?: boolean;
  customHeadersText?: string;
  onCustomHeadersTextChange?: (value: string) => void;
  onProviderChange: (next: AiProvider) => void;
  onDisplayNameChange: (value: string) => void;
  onBaseUrlChange: (value: string) => void;
  onApiKeyChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
};

export const AiProviderAddConnectionStep = ({
  provider,
  displayName,
  baseUrl,
  apiKey,
  encryptionConfigured,
  canAddProvider,
  pending,
  submitDisabled,
  createError,
  customHeadersSupported = false,
  customHeadersText = "",
  onCustomHeadersTextChange,
  onProviderChange,
  onDisplayNameChange,
  onBaseUrlChange,
  onApiKeyChange,
  onSubmit,
  onCancel,
}: AiProviderAddConnectionStepProps) => {
  const { t } = useTranslation();
  const addDisabledReason = !encryptionConfigured ? t("aiModel.addDisabledReason") : undefined;
  const customHeadersDraft = resolveCustomHeadersDraft({
    text: customHeadersText,
    clear: false,
    supported: customHeadersSupported,
  });
  const customHeadersErrorMessage = customHeadersDraft.error
    ? t(customHeadersErrorMessageKey(customHeadersDraft.error.issue), {
      name: customHeadersDraft.error.header ?? "",
      count: AI_REQUEST_HEADER_LIMITS.maxHeaders,
    })
    : null;
  const handleProviderChange = (next: AiProvider) => {
    const previous = providerDefaults[provider];
    const defaults = providerDefaults[next];
    onProviderChange(next);
    if (!baseUrl || baseUrl === previous.baseUrl) onBaseUrlChange(defaults.baseUrl);
  };

  return (
    <form
      className="grid gap-5"
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (!canAddProvider || customHeadersDraft.error) return;
        onSubmit();
      }}
    >
      {!encryptionConfigured ? (
        <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{t("aiModel.encryptionKeyMissing")}
        </p>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("aiModel.displayName")}>
          <Input className="h-9 text-xs" value={displayName} onChange={(event) => onDisplayNameChange(event.target.value)} required maxLength={80} />
        </Field>
        <Field label={t("aiModel.provider")}>
          <Select value={provider} onValueChange={(value) => handleProviderChange(value as AiProvider)}>
            <SelectTrigger className="h-9 text-xs font-normal"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="openai-compatible">{t("aiModel.providers.openai-compatible")}</SelectItem>
              <SelectItem value="anthropic">{t("aiModel.providers.anthropic")}</SelectItem>
              <SelectItem value="google">{t("aiModel.providers.google")}</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <div className="sm:col-span-2">
          <Field label={t("aiModel.baseUrl")}><Input className="h-9 text-xs" value={baseUrl} onChange={(event) => onBaseUrlChange(event.target.value)} required inputMode="url" /></Field>
        </div>
        <div className="sm:col-span-2">
          <Field label={t("aiModel.apiKey")} hint={t("aiModel.apiKeyCreateHint")}>
            <Input className="h-9 text-xs" type="password" value={apiKey} onChange={(event) => onApiKeyChange(event.target.value)} required autoComplete="new-password" />
          </Field>
        </div>
        {customHeadersSupported ? (
          <div className="grid gap-1.5 sm:col-span-2">
            <Field label={t("aiModel.customHeaders")} hint={t("aiModel.customHeadersCreateHint")}>
              <Textarea
                className="min-h-20 font-mono text-xs"
                rows={3}
                value={customHeadersText}
                onChange={(event) => onCustomHeadersTextChange?.(event.target.value)}
                placeholder={t("aiModel.customHeadersPlaceholder")}
              />
            </Field>
            {customHeadersErrorMessage ? (
              <p className="text-xs font-medium text-rose-600" role="alert">{customHeadersErrorMessage}</p>
            ) : null}
          </div>
        ) : null}
      </div>
      {createError ? (
        <p className="text-xs font-medium text-rose-600" role="alert">
          {aiErrorMessage(createError, t("aiModel.failed"), t("aiModel.encryptionKeyMissing"), t("aiModel.savedCredentialsUnavailable"))}
        </p>
      ) : null}
      <DialogFooter className="gap-2 sm:space-x-0">
        <Button type="button" variant="outline" className="text-xs font-normal" onClick={onCancel}>{t("common.cancel")}</Button>
        <DisabledActionTooltip label={!canAddProvider ? addDisabledReason : undefined}>
          <Button type="submit" variant="solid" className="text-xs font-normal" disabled={submitDisabled || Boolean(customHeadersDraft.error)}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{t("aiModel.createProvider")}
          </Button>
        </DisabledActionTooltip>
      </DialogFooter>
    </form>
  );
};

export type AiProviderAddModelsStepProps = {
  discoveryState: "loading" | "error" | "complete";
  discoveryMessage: string | null;
  models: readonly { modelId: string; displayName: string }[];
  selectedIds: readonly string[];
  mainModelId: string | null;
  testResults: Readonly<Record<string, AiWizardTestState>>;
  testing: boolean;
  finishing: boolean;
  finishError: string | null;
  refreshing: boolean;
  onToggleModel: (modelId: string, checked: boolean) => void;
  onMainModelChange: (modelId: string) => void;
  onRefresh: () => void;
  onRunTests: () => void;
  onSkip: () => void;
  onFinish: () => void;
};

export const AiProviderAddModelsStep = ({
  discoveryState,
  discoveryMessage,
  models,
  selectedIds,
  mainModelId,
  testResults,
  testing,
  finishing,
  finishError,
  refreshing,
  onToggleModel,
  onMainModelChange,
  onRefresh,
  onRunTests,
  onSkip,
  onFinish,
}: AiProviderAddModelsStepProps) => {
  const { t } = useTranslation();
  const disabledByBusy = testing || finishing;

  return (
    <div className="grid gap-4">
      <p className="text-xs leading-5 text-slate-500">{t("aiModel.wizardModelsDescription")}</p>
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0 text-xs leading-5 text-slate-500">
          {discoveryState === "loading" ? (
            <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{t("aiModel.discoveryLoading")}</span>
          ) : discoveryState === "error" ? (
            <span className="block text-rose-600">{t("aiModel.discoveryFailed")}</span>
          ) : (
            <span>{t("aiModel.discoveryComplete", { count: models.length })}</span>
          )}
          {discoveryState === "error" && discoveryMessage ? (
            <span className="mt-0.5 block break-all font-medium text-rose-600">{discoveryMessage}</span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 bg-card text-xs font-normal" disabled={refreshing || disabledByBusy} onClick={onRefresh}>
            <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} />{t("aiModel.refreshModels")}
          </Button>
          <Button type="button" variant="outline" size="sm" className="h-8 bg-card text-xs font-normal" disabled={selectedIds.length === 0 || disabledByBusy} onClick={onRunTests}>
            {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}{t("aiModel.wizardTestSelected")}
          </Button>
        </div>
      </div>
      {discoveryState !== "complete" ? null : models.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-400">{t("aiModel.wizardEmptyModels")}</p>
      ) : (
        <div className="overflow-hidden rounded-lg border border-slate-200 divide-y divide-slate-100 bg-card">
          {models.map((model) => {
            const checked = selectedIds.includes(model.modelId);
            const result = testResults[model.modelId];
            return (
              <div key={model.modelId} className="flex items-start gap-2.5 p-2.5 text-xs">
                <label className="flex min-w-0 flex-1 items-start gap-2.5">
                  <Checkbox
                    className="mt-0.5"
                    checked={checked}
                    disabled={disabledByBusy}
                    aria-label={model.displayName}
                    onCheckedChange={(value) => onToggleModel(model.modelId, value === true)}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-normal text-slate-900">{model.displayName}</span>
                    <span className="block truncate font-mono text-[11px] leading-4 text-slate-400">{model.modelId}</span>
                    {result?.state === "testing" ? (
                      <span className="mt-1 flex items-center gap-1 text-slate-500">
                        <Loader2 className="h-3 w-3 animate-spin" />{t("aiModel.wizardTestRunning")}
                      </span>
                    ) : null}
                    {result?.state === "pass" ? (
                      <span className="mt-1 flex items-center gap-1 text-emerald-600">
                        <Check className="h-3 w-3" />{t("aiModel.wizardTestPassed")}
                      </span>
                    ) : null}
                    {result?.state === "fail" ? (
                      <span className="mt-1 block break-all font-medium text-rose-600" role="alert">
                        {t("aiModel.wizardTestFailed")}: {aiErrorMessage(result.error, t("aiModel.wizardTestFailed"), t("aiModel.encryptionKeyMissing"), t("aiModel.savedCredentialsUnavailable"))}
                      </span>
                    ) : null}
                  </span>
                </label>
                <label className="flex shrink-0 items-center gap-1.5 pt-0.5 text-slate-500">
                  <input
                    type="radio"
                    name="ai-provider-add-main-model"
                    className="h-3.5 w-3.5 accent-slate-900"
                    checked={mainModelId === model.modelId}
                    disabled={!checked || disabledByBusy}
                    onChange={() => onMainModelChange(model.modelId)}
                    aria-label={t("aiModel.wizardMainModel")}
                  />
                  {t("aiModel.wizardMainModel")}
                </label>
              </div>
            );
          })}
        </div>
      )}
      {finishError ? <p className="text-xs font-medium text-rose-600" role="alert">{finishError}</p> : null}
      <p className="text-xs leading-4 text-slate-400">{t("aiModel.wizardSkipHint")}</p>
      <DialogFooter className="gap-2 sm:space-x-0">
        <Button type="button" variant="outline" className="text-xs font-normal" disabled={finishing} onClick={onSkip}>{t("aiModel.wizardSkip")}</Button>
        <Button type="button" variant="solid" className="text-xs font-normal" disabled={disabledByBusy || selectedIds.length === 0} onClick={onFinish}>
          {finishing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {finishing ? t("aiModel.wizardFinishing") : t("aiModel.wizardFinish", { count: selectedIds.length })}
        </Button>
      </DialogFooter>
    </div>
  );
};

export const AiProviderAddDialog = ({
  open,
  onOpenChange,
  canAddProvider,
  encryptionConfigured,
  existingProviderIds,
  suggestedDisplayName,
  onSettingsChanged,
  customHeadersSupported = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canAddProvider: boolean;
  encryptionConfigured: boolean;
  existingProviderIds: readonly string[];
  suggestedDisplayName: string;
  onSettingsChanged: () => Promise<unknown>;
  customHeadersSupported?: boolean;
}) => {
  const { t } = useTranslation();
  const [step, setStep] = useState<1 | 2>(1);
  const [provider, setProvider] = useState<AiProvider>("openai-compatible");
  const [displayName, setDisplayName] = useState(suggestedDisplayName);
  const [baseUrl, setBaseUrl] = useState(providerDefaults["openai-compatible"].baseUrl);
  const [apiKey, setApiKey] = useState("");
  const [customHeadersText, setCustomHeadersText] = useState("");
  const [created, setCreated] = useState<CreatedProvider | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [mainModelId, setMainModelId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, AiWizardTestState>>({});
  const [testing, setTesting] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);
  const [discoveryRevision, setDiscoveryRevision] = useState(0);
  const testsCancelledRef = useRef(false);
  const prevOpenRef = useRef(false);
  const addedModelIdsRef = useRef<Set<string>>(new Set());
  const lastSettingsRef = useRef<Awaited<ReturnType<typeof api.addAiModel>> | null>(null);

  const customHeadersDraft = resolveCustomHeadersDraft({
    text: customHeadersText,
    clear: false,
    supported: customHeadersSupported,
  });

  const createMutation = useMutation({
    mutationFn: () => api.createAiProvider({
      provider,
      displayName,
      baseUrl,
      apiKey,
      isEnabled: true,
      ...(customHeadersDraft.customHeaders && Object.keys(customHeadersDraft.customHeaders).length > 0
        ? { customHeaders: customHeadersDraft.customHeaders }
        : {}),
    }),
    onSuccess: async (settings) => {
      const createdId = pickCreatedProviderId(existingProviderIds, settings);
      setApiKey("");
      setCustomHeadersText("");
      await onSettingsChanged();
      if (createdId) {
        setCreated({ id: createdId, name: trimAiText(displayName) });
        setStep(2);
      } else {
        onOpenChange(false);
      }
    },
  });

  useEffect(() => {
    if (!open) {
      testsCancelledRef.current = true;
      prevOpenRef.current = false;
      return;
    }
    // Reset only on the open false→true transition so that suggestedDisplayName
    // updates (e.g. after onSettingsChanged) cannot reset an in-flight wizard.
    if (prevOpenRef.current) return;
    prevOpenRef.current = true;
    addedModelIdsRef.current = new Set();
    lastSettingsRef.current = null;
    setStep(1);
    setProvider("openai-compatible");
    setDisplayName(suggestedDisplayName);
    setBaseUrl(providerDefaults["openai-compatible"].baseUrl);
    setApiKey("");
    setCustomHeadersText("");
    setCreated(null);
    setSelectedIds([]);
    setMainModelId(null);
    setTestResults({});
    setTesting(false);
    setFinishing(false);
    setFinishError(null);
    setDiscoveryRevision(0);
    createMutation.reset();
  }, [open, suggestedDisplayName]);

  const discoveryQuery = useQuery({
    queryKey: ["ai-provider-models", created?.id ?? "none", "add-wizard", discoveryRevision],
    queryFn: () => (created ? api.discoverAiProviderModels(created.id) : Promise.reject(new Error("No created provider"))),
    enabled: open && step === 2 && Boolean(created),
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const discoveredModels = discoveryQuery.data?.models ?? [];
  const discoveryState: "loading" | "error" | "complete" = discoveryQuery.isPending
    ? "loading"
    : discoveryQuery.isError
      ? "error"
      : "complete";
  const discoveryMessage = discoveryQuery.error instanceof Error ? discoveryQuery.error.message : null;

  useEffect(() => {
    setMainModelId((current) => nextMainModelId(selectedIds, current));
  }, [selectedIds]);

  const toggleModel = (modelId: string, checked: boolean) => {
    setSelectedIds((current) => (checked ? [...current, modelId] : current.filter((id) => id !== modelId)));
  };

  const runTests = async () => {
    if (!created || testing || finishing || selectedIds.length === 0) return;
    testsCancelledRef.current = false;
    setTestResults({});
    setTesting(true);
    await runSequentialModelTests({
      modelIds: selectedIds,
      runTest: (modelId) => api.testAiProvider(created.id, { modelId }),
      onResult: (modelId, result) => setTestResults((current) => ({ ...current, [modelId]: result })),
      isCancelled: () => testsCancelledRef.current,
    });
    setTesting(false);
  };

  const finish = async () => {
    if (!created || finishing || testing || selectedIds.length === 0) return;
    setFinishing(true);
    setFinishError(null);
    try {
      for (const add of planModelAdds(selectedIds, discoveredModels)) {
        // Skip models added by a previous (partially failed) attempt so a retry
        // cannot insert duplicate rows for the same provider.
        if (addedModelIdsRef.current.has(add.modelId)) continue;
        // Keep the latest settings snapshot so a retry can still locate the
        // main model config when every model was already added earlier.
        lastSettingsRef.current = await api.addAiModel(created.id, add);
        addedModelIdsRef.current.add(add.modelId);
      }
      const lastSettings = lastSettingsRef.current;
      const mainId = nextMainModelId(selectedIds, mainModelId);
      const mainConfig = mainId
        ? lastSettings?.providers.find((item) => item.id === created.id)?.models.find((model) => model.modelId === mainId)
        : undefined;
      if (mainId && mainConfig) await api.updateDefaultAiModel(mainConfig.id);
      await onSettingsChanged();
      onOpenChange(false);
    } catch (error) {
      setFinishError(aiErrorMessage(error, t("aiModel.failed"), t("aiModel.encryptionKeyMissing"), t("aiModel.savedCredentialsUnavailable")));
    } finally {
      setFinishing(false);
    }
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) testsCancelledRef.current = true;
    onOpenChange(next);
  };

  const submitCreate = () => {
    if (customHeadersDraft.error) return;
    createMutation.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-xs font-normal">
            {step === 1 ? t("aiModel.addProvider") : t("aiModel.wizardModelsTitle", { name: created?.name ?? "" })}
          </DialogTitle>
          <ol className="flex items-center gap-2 text-xs text-slate-400">
            <li className={cn("flex items-center gap-1.5", step === 1 && "font-medium text-slate-900")}>
              <span className="flex h-4 w-4 items-center justify-center rounded-full border border-current text-[10px] leading-none">1</span>
              {t("aiModel.wizardConnectionStep")}
              {step === 2 ? <Check className="h-3 w-3 text-emerald-600" /> : null}
            </li>
            <li aria-hidden="true" className="h-px w-5 bg-slate-200" />
            <li className={cn("flex items-center gap-1.5", step === 2 && "font-medium text-slate-900")}>
              <span className="flex h-4 w-4 items-center justify-center rounded-full border border-current text-[10px] leading-none">2</span>
              {t("aiModel.wizardModelsStep")}
            </li>
          </ol>
        </DialogHeader>
        {step === 1 ? (
          <AiProviderAddConnectionStep
            provider={provider}
            displayName={displayName}
            baseUrl={baseUrl}
            apiKey={apiKey}
            encryptionConfigured={encryptionConfigured}
            canAddProvider={canAddProvider}
            pending={createMutation.isPending}
            submitDisabled={!canAddProvider || createMutation.isPending || Boolean(customHeadersDraft.error)}
            createError={createMutation.error}
            customHeadersSupported={customHeadersSupported}
            customHeadersText={customHeadersText}
            onCustomHeadersTextChange={setCustomHeadersText}
            onProviderChange={setProvider}
            onDisplayNameChange={setDisplayName}
            onBaseUrlChange={setBaseUrl}
            onApiKeyChange={setApiKey}
            onSubmit={submitCreate}
            onCancel={() => handleOpenChange(false)}
          />
        ) : created ? (
          <AiProviderAddModelsStep
            discoveryState={discoveryState}
            discoveryMessage={discoveryMessage}
            models={discoveredModels}
            selectedIds={selectedIds}
            mainModelId={mainModelId}
            testResults={testResults}
            testing={testing}
            finishing={finishing}
            finishError={finishError}
            refreshing={discoveryQuery.isFetching}
            onToggleModel={toggleModel}
            onMainModelChange={setMainModelId}
            onRefresh={() => {
              setDiscoveryRevision((revision) => revision + 1);
            }}
            onRunTests={() => void runTests()}
            onSkip={() => handleOpenChange(false)}
            onFinish={() => void finish()}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
};

const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <label className="grid gap-1.5 text-xs font-normal leading-5 text-slate-700">
    {label}{children}{hint ? <span className="text-xs font-normal leading-4 text-slate-500">{hint}</span> : null}
  </label>
);

const DisabledActionTooltip = ({ label, children }: { label?: string; children: ReactNode }) => {
  if (!label) return children;
  return (
    <TooltipProvider delayDuration={0} skipDelayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex" tabIndex={0}>{children}</span>
        </TooltipTrigger>
        <TooltipContent side="bottom">{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};
