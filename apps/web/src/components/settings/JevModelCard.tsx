import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronDown, FolderInput, Loader2, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { api, ApiRequestError } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  SETTINGS_CARD_HEADER_CLASSNAME,
  SETTINGS_CARD_ICON_CLASSNAME,
  SETTINGS_CARD_TITLE_CLASSNAME,
  SETTINGS_ITEM_DESCRIPTION_CLASSNAME,
  SETTINGS_ITEM_TITLE_CLASSNAME,
} from "./settings-ui";

const JevField = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <label className="grid gap-1.5">
    <span className={SETTINGS_ITEM_TITLE_CLASSNAME}>{label}</span>
    {children}
    {hint ? <span className={SETTINGS_ITEM_DESCRIPTION_CLASSNAME}>{hint}</span> : null}
  </label>
);

export const JevModelCard = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({
    queryKey: ["jev-settings"],
    queryFn: () => api.getJevSettings(),
  });
  const [expanded, setExpanded] = useState(true);
  const [modelId, setModelId] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [isEnabled, setIsEnabled] = useState(true);

  const settings = settingsQuery.data;
  useEffect(() => {
    if (!settings) return;
    setModelId(settings.modelId);
    setBaseUrl(settings.baseUrl);
    setIsEnabled(settings.isEnabled);
    setApiKey("");
  }, [settings]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["jev-settings"] });
  const saveMutation = useMutation({
    mutationFn: () => api.updateJevSettings({
      modelId: modelId.trim(),
      baseUrl: baseUrl.trim(),
      isEnabled,
      ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
    }),
    onSuccess: async () => {
      setApiKey("");
      await refresh();
    },
  });
  const testMutation = useMutation({
    mutationFn: () => api.testJevSettings(),
  });
  const readOnly = settings?.readOnly ?? true;
  const encryptionConfigured = settings?.encryptionConfigured ?? false;
  const busy = saveMutation.isPending || testMutation.isPending;
  const dirty = Boolean(settings) && (
    modelId.trim() !== settings!.modelId
    || baseUrl.trim() !== settings!.baseUrl
    || Boolean(apiKey.trim())
    || isEnabled !== settings!.isEnabled
  );
  const error = saveMutation.error ?? testMutation.error ?? settingsQuery.error;

  const errorText = (caught: unknown) => {
    if (caught instanceof ApiRequestError) {
      if (caught.code === "ai_encryption_key_missing") return t("aiModel.encryptionKeyMissing");
      if (caught.code === "jev_credentials_unavailable" || caught.code === "ai_credentials_unavailable") {
        return t("aiModel.jevCredentialsUnavailable");
      }
      if (caught.code === "jev_credentials_rejected") return t("aiModel.jevCredentialsRejected");
      if (caught.code === "jev_network_failed") return t("aiModel.jevNetworkFailed");
      if (caught.status === 404) return t("aiModel.jevUnavailable");
    }
    return caught instanceof Error && caught.message ? caught.message : t("aiModel.failed");
  };

  const resetFeedback = () => {
    if (saveMutation.isSuccess) saveMutation.reset();
    if (testMutation.isSuccess || testMutation.isError) testMutation.reset();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    testMutation.reset();
    saveMutation.mutate();
  };

  return (
    <Collapsible open={expanded} onOpenChange={setExpanded} asChild>
      <Card className="w-full min-w-0 overflow-hidden shadow-none">
        <CardHeader className={SETTINGS_CARD_HEADER_CLASSNAME}>
          <CollapsibleTrigger asChild>
            <button className="flex w-full min-w-0 items-start justify-between gap-3 text-left" type="button">
              <span className="min-w-0">
                <CardTitle className={SETTINGS_CARD_TITLE_CLASSNAME}>
                  <FolderInput className={SETTINGS_CARD_ICON_CLASSNAME} />
                  {t("aiModel.jevTitle")}
                </CardTitle>
              </span>
              <ChevronDown className={cn("mt-0.5 h-4 w-4 shrink-0 text-slate-400 transition-transform", expanded && "rotate-180")} />
            </button>
          </CollapsibleTrigger>
        </CardHeader>
        <CollapsibleContent asChild>
          <CardContent className="grid gap-4 p-4 pt-0 sm:px-5 sm:pb-5">
            {settingsQuery.isLoading ? (
              <p className="flex items-center gap-2 text-xs leading-5 text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" />{t("common.loading")}
              </p>
            ) : !settings ? (
              <div className="grid gap-3 rounded-lg border border-rose-200 bg-rose-50/50 p-3 text-xs text-rose-700" role="alert">
                <p className="break-words font-medium">{errorText(settingsQuery.error)}</p>
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 bg-card text-xs font-normal"
                    disabled={settingsQuery.isFetching}
                    onClick={() => void settingsQuery.refetch()}
                  >
                    {settingsQuery.isFetching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    {t("common.retry")}
                  </Button>
                </div>
              </div>
            ) : (
              <form className="grid gap-4" onSubmit={submit}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <p className={SETTINGS_ITEM_DESCRIPTION_CLASSNAME}>{t("aiModel.jevDescription")}</p>
                  {settings ? (
                    <span className={settings.configured
                      ? "shrink-0 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700"
                      : "shrink-0 rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800"}>
                      {t(settings.configured ? "aiModel.jevConfigured" : "aiModel.jevNotConfigured")}
                    </span>
                  ) : null}
                </div>
                {!encryptionConfigured ? (
                  <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{t("aiModel.encryptionKeyMissing")}
                  </p>
                ) : null}
                {settings?.credentialsUnavailable ? (
                  <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{t("aiModel.jevCredentialsUnavailable")}
                  </p>
                ) : null}
                <div className="grid gap-4 sm:grid-cols-2">
                  <JevField label={t("aiModel.jevModelId")} hint={t("aiModel.jevModelIdHint")}>
                    <Input
                      value={modelId}
                      onChange={(event) => { setModelId(event.target.value); resetFeedback(); }}
                      required
                      maxLength={200}
                      placeholder="jev-latest"
                      disabled={readOnly}
                    />
                  </JevField>
                  <JevField label={t("aiModel.jevBaseUrl")}>
                    <Input
                      value={baseUrl}
                      onChange={(event) => { setBaseUrl(event.target.value); resetFeedback(); }}
                      required
                      inputMode="url"
                      maxLength={500}
                      placeholder="https://api.typesafe.ai/v1"
                      disabled={readOnly}
                    />
                  </JevField>
                  <div className="sm:col-span-2">
                    <JevField label={t("aiModel.jevApiKey")} hint={t("aiModel.jevApiKeySavedHint")}>
                      <Input
                        type="password"
                        value={apiKey}
                        onChange={(event) => { setApiKey(event.target.value); resetFeedback(); }}
                        autoComplete="new-password"
                        maxLength={4096}
                        placeholder={settings?.hasApiKey ? t("aiModel.jevApiKeyStoredPlaceholder") : undefined}
                        disabled={readOnly}
                      />
                    </JevField>
                  </div>
                  <div className="flex items-center justify-between gap-3 sm:col-span-2">
                    <span className={SETTINGS_ITEM_TITLE_CLASSNAME}>{t("aiModel.jevEnabled")}</span>
                    <Switch
                      checked={isEnabled}
                      disabled={readOnly}
                      aria-label={t("aiModel.jevEnabled")}
                      onCheckedChange={(checked) => { setIsEnabled(checked); resetFeedback(); }}
                    />
                  </div>
                </div>
                {saveMutation.isSuccess ? (
                  <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" />{t("aiModel.jevSaved")}
                  </p>
                ) : null}
                {testMutation.isSuccess ? (
                  <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" />{t("aiModel.jevTestSucceeded")}
                  </p>
                ) : null}
                {error ? (
                  <p className="text-xs font-medium text-rose-600" role="alert">{errorText(error)}</p>
                ) : null}
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 bg-card text-xs font-normal"
                    disabled={readOnly || busy || dirty || !settings?.hasApiKey || !settings?.isEnabled || Boolean(settings?.credentialsUnavailable)}
                    onClick={() => testMutation.mutate()}
                  >
                    {testMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    {t("aiModel.test")}
                  </Button>
                  <Button
                    type="submit"
                    variant="solid"
                    size="sm"
                    className="h-8 text-xs"
                    disabled={readOnly || busy || !modelId.trim() || !baseUrl.trim() || (!settings?.hasApiKey && !apiKey.trim())}
                  >
                    {saveMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                    {t("common.save")}
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  );
};
