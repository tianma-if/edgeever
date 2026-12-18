import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Loader2, Plus, Sparkles, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AiProviderAddDialog } from "@/components/settings/AiProviderAddDialog";
import { AiProviderCard } from "@/components/settings/AiProviderCard";
import {
  aiErrorMessage,
  formatProviderOrdinal,
  isLegacyProviderDisplayName,
} from "@/components/settings/ai-provider-options";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  SETTINGS_CARD_HEADER_CLASSNAME,
  SETTINGS_CARD_ICON_CLASSNAME,
  SETTINGS_CARD_TITLE_CLASSNAME,
  SETTINGS_ITEM_TITLE_CLASSNAME,
} from "./settings-ui";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

export const AiModelCard = () => {
  const { i18n, t } = useTranslation();
  const queryClient = useQueryClient();
  const locale = i18n.resolvedLanguage ?? i18n.language;
  const settingsQuery = useQuery({
    queryKey: ["ai-settings", locale],
    queryFn: () => api.getAiSettings(locale),
  });
  const [expanded, setExpanded] = useState(true);
  const [showAdd, setShowAdd] = useState(false);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["ai-settings"] });
  const defaultMutation = useMutation({
    mutationFn: api.updateDefaultAiModel,
    onSuccess: refresh,
  });

  const settings = settingsQuery.data;
  const readOnly = settings?.readOnly ?? true;
  const encryptionConfigured = settings?.encryptionConfigured ?? false;
  const canAddProvider = !readOnly && encryptionConfigured;
  const hasUnavailableCredentials = settings?.providers.some((item) => item.credentialsUnavailable) ?? false;
  const getDefaultProviderName = (index: number) => t("aiModel.defaultProviderName", {
    ordinal: formatProviderOrdinal(index + 1, locale),
  });
  const getProviderName = (item: NonNullable<typeof settings>["providers"][number], index: number) =>
    isLegacyProviderDisplayName(item.displayName, item.provider) || !item.displayName
      ? getDefaultProviderName(index)
      : item.displayName;
  const allModels = settings?.providers.flatMap((item, index) =>
    item.models.map((model) => ({ ...model, providerName: getProviderName(item, index), providerEnabled: item.isEnabled }))) ?? [];
  const defaultModelAvailable = !settings?.defaultModelId
    || allModels.some((model) => model.id === settings.defaultModelId && model.providerEnabled);
  const error = defaultMutation.error ?? settingsQuery.error;
  const openAddDialog = () => {
    if (!canAddProvider) return;
    setShowAdd(true);
  };
  const addDisabledReason = !encryptionConfigured ? t("aiModel.addDisabledReason") : undefined;

  return (
    <Collapsible open={expanded} onOpenChange={setExpanded} asChild>
      <Card className="w-full min-w-0 overflow-hidden shadow-none">
        <CardHeader className={SETTINGS_CARD_HEADER_CLASSNAME}>
          <CollapsibleTrigger asChild>
            <button className="flex w-full min-w-0 items-start justify-between gap-3 text-left" type="button">
              <span className="min-w-0">
                <CardTitle className={SETTINGS_CARD_TITLE_CLASSNAME}>
                  <Sparkles className={SETTINGS_CARD_ICON_CLASSNAME} />
                  {t("aiModel.title")}
                </CardTitle>
              </span>
              <ChevronDown className={cn("mt-0.5 h-4 w-4 shrink-0 text-slate-400 transition-transform", expanded && "rotate-180")} />
            </button>
          </CollapsibleTrigger>
        </CardHeader>
        <CollapsibleContent asChild>
          <CardContent className="grid gap-5 p-4 pt-0 sm:px-5 sm:pb-5">
            {settingsQuery.isLoading ? (
              <p className="flex items-center gap-2 text-xs leading-5 text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />{t("common.loading")}</p>
            ) : (
              <>
                {!encryptionConfigured ? (
                  <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{t("aiModel.encryptionKeyMissing")}
                  </p>
                ) : null}
                {hasUnavailableCredentials ? (
                  <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{t("aiModel.savedCredentialsUnavailable")}
                  </p>
                ) : null}

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className={SETTINGS_ITEM_TITLE_CLASSNAME}>{t("aiModel.defaultModel")}</div>
                    </div>
                    <div className="w-56 max-w-[60%] shrink-0 sm:w-72">
                      <Select
                        value={settings?.defaultModelId ?? "none"}
                        onValueChange={(value) => defaultMutation.mutate(value === "none" ? null : value)}
                        disabled={readOnly || defaultMutation.isPending}
                      >
                        <SelectTrigger className="h-8 bg-card text-xs"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">{t("aiModel.noDefaultModel")}</SelectItem>
                          {allModels.map((model) => (
                            <SelectItem key={model.id} value={model.id} disabled={!model.providerEnabled}>
                              {model.displayName} · {model.providerName}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  {!defaultModelAvailable ? (
                    <p className="flex items-center gap-1.5 text-xs text-amber-700">
                      <TriangleAlert className="h-3.5 w-3.5 shrink-0" />
                      {t("aiModel.defaultUnavailable")}
                    </p>
                  ) : null}
                </div>

                <section className="grid gap-3">
                  <div className="flex items-center justify-end">
                    <DisabledActionTooltip label={!canAddProvider ? addDisabledReason : undefined}>
                      <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 bg-card text-xs font-normal" disabled={!canAddProvider} onClick={openAddDialog}>
                        <Plus className="h-3.5 w-3.5" />{t("aiModel.addProvider")}
                      </Button>
                    </DisabledActionTooltip>
                  </div>

                  {settings?.providers.length ? (
                    <div className="overflow-hidden rounded-lg border border-slate-200 divide-y divide-slate-100 bg-card">
                      {settings.providers.map((item, index) => (
                        <AiProviderCard
                          key={item.id}
                          provider={item}
                          defaultDisplayName={getDefaultProviderName(index)}
                          defaultModelId={settings.defaultModelId}
                          readOnly={readOnly}
                          onChanged={refresh}
                          customHeadersSupported={settings?.customRequestHeadersSupported === true}
                        />
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-lg border border-dashed border-slate-200 p-6 text-center text-xs text-slate-400">{t("aiModel.noProviders")}</p>
                  )}
                </section>

                <AiProviderAddDialog
                  open={showAdd}
                  onOpenChange={setShowAdd}
                  canAddProvider={canAddProvider}
                  encryptionConfigured={encryptionConfigured}
                  existingProviderIds={settings?.providers.map((item) => item.id) ?? []}
                  suggestedDisplayName={getDefaultProviderName(settings?.providers.length ?? 0)}
                  onSettingsChanged={refresh}
                  customHeadersSupported={settings?.customRequestHeadersSupported === true}
                />

                {error ? <p className="text-xs font-medium text-rose-600" role="alert">{aiErrorMessage(error, t("aiModel.failed"), t("aiModel.encryptionKeyMissing"), t("aiModel.savedCredentialsUnavailable"))}</p> : null}
              </>
            )}
          </CardContent>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  );
};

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
