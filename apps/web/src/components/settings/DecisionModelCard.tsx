import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AI_DECISION_MODEL_PROVIDER_PRESETS as presets, isAiDecisionModelProviderId, type AiDecisionModelSettings, type AiDecisionModelSettingsUpdateInput } from "@edgeever/shared";
import { Workflow } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { SETTINGS_CARD_HEADER_CLASSNAME, SETTINGS_CARD_ICON_CLASSNAME, SETTINGS_CARD_TITLE_CLASSNAME } from "./settings-ui";

const queryKey = ["decision-model-settings"];

export const DecisionModelCard = ({ demoMode = false }: { demoMode?: boolean }) => {
  const { t } = useTranslation();
  const settings = useQuery({ queryKey, queryFn: api.getDecisionModelSettings, retry: false });
  return (
    <Card className="w-full min-w-0 shadow-none">
      <CardHeader className={SETTINGS_CARD_HEADER_CLASSNAME}>
        <CardTitle className={SETTINGS_CARD_TITLE_CLASSNAME}>
          <Workflow className={SETTINGS_CARD_ICON_CLASSNAME} />{t("aiModel.decisionTitle")}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 p-4 pt-0 text-sm sm:px-5 sm:pb-5">
        {typeof window !== "undefined" && window.edgeeverDesktop?.decisionModel &&
          <p className="text-xs text-slate-500">{t("aiModel.decisionLocal")}</p>}
        {demoMode && <p role="alert" className="text-xs text-amber-700">{t("aiModel.decisionDemoDisabled")}</p>}
        {settings.data ? <DecisionForm saved={settings.data} demoMode={demoMode} /> :
          <p role="status">{settings.error ? settings.error.message : t("common.loading")}</p>}
      </CardContent>
    </Card>
  );
};

const DecisionForm = ({ saved, demoMode }: { saved: AiDecisionModelSettings; demoMode: boolean }) => {
  const { t } = useTranslation();
  const client = useQueryClient();
  const [draft, setDraft] = useState<AiDecisionModelSettingsUpdateInput | null>(null);
  const value = draft ?? saved;
  const preset = presets[value.provider];
  const reusable = saved.hasApiKey && !saved.credentialsUnavailable && value.provider === saved.provider
    && value.baseUrl.trim().replace(/\/+$/, "") === saved.baseUrl;
  const mutation = useMutation({
    mutationFn: async (action: "save" | "test" | "delete") => {
      if (action === "test") {
        await api.testDecisionModelSettings();
        return;
      }
      if (action === "delete") return api.deleteDecisionModelSettings();
      const { provider, baseUrl, modelId, isEnabled } = value;
      return api.updateDecisionModelSettings({ provider, baseUrl, modelId, isEnabled, apiKey: draft?.apiKey?.trim() || undefined });
    },
    onSuccess: (result) => {
      if (result) {
        client.setQueryData(queryKey, result);
        setDraft(null);
      }
    },
  });
  const change = (patch: Partial<AiDecisionModelSettingsUpdateInput>) => {
    mutation.reset();
    setDraft({ ...value, ...patch });
  };
  const locked = demoMode || saved.readOnly || mutation.isPending;
  return (
    <>
      <p className="text-xs text-slate-500">{t("aiModel.decisionHint")}</p>
      {!saved.encryptionConfigured && <p role="alert">{t("aiModel.encryptionKeyMissing")}</p>}
      {saved.credentialsUnavailable && <p role="alert">{t("aiModel.savedCredentialsUnavailable")}</p>}
      <fieldset disabled={locked} className="grid min-w-0 gap-3 sm:grid-cols-2">
        <div className="grid gap-1">
          <span id="decision-service">{t("aiModel.displayName")}</span>
          <Select disabled={locked} value={value.provider} onValueChange={(provider) => {
            if (!isAiDecisionModelProviderId(provider)) return;
            const { baseUrl, modelId } = presets[provider];
            change({ provider, baseUrl, modelId, apiKey: "" });
          }}>
            <SelectTrigger aria-labelledby="decision-service"><SelectValue /></SelectTrigger>
            <SelectContent>{Object.values(presets).map(item =>
              <SelectItem key={item.id} value={item.id}>{item.displayName}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <label className="grid gap-1">{t("aiModel.modelId")}
          <Input list="decision-models" value={value.modelId} onChange={e => change({ modelId: e.target.value })} />
          <datalist id="decision-models">{preset.models.map(id => <option key={id} value={id} />)}</datalist>
        </label>
        <label className="grid gap-1 sm:col-span-2">{t("aiModel.baseUrl")}
          <Input type="url" value={value.baseUrl} placeholder={preset.baseUrlPlaceholder}
            onChange={e => change({ baseUrl: e.target.value, apiKey: "" })} />
        </label>
        <label className="grid gap-1 sm:col-span-2">{t("aiModel.apiKey")}
          <Input type="password" autoComplete="new-password" value={draft?.apiKey ?? ""}
            placeholder={reusable ? t("aiModel.apiKeyStoredPlaceholder") : t("aiModel.apiKey")}
            onChange={e => change({ apiKey: e.target.value })} />
        </label>
        <label className="flex items-center gap-2">
          <Switch checked={value.isEnabled} onCheckedChange={isEnabled => change({ isEnabled })} />
          {t("aiModel.serviceEnabled")}
        </label>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" type="button" disabled={locked || !draft || !saved.encryptionConfigured || !value.modelId.trim()
          || !value.baseUrl.trim() || (!reusable && !draft.apiKey?.trim())} onClick={() => mutation.mutate("save")}>{t("common.save")}</Button>
        <Button size="sm" variant="outline" type="button" disabled={locked || !!draft || !saved.configured}
          onClick={() => mutation.mutate("test")}>{t("aiModel.test")}</Button>
        {draft && <Button size="sm" variant="ghost" type="button" disabled={locked}
          onClick={() => { setDraft(null); mutation.reset(); }}>{t("common.cancel")}</Button>}
        {saved.hasApiKey && <Button size="sm" variant="ghost" type="button" disabled={locked}
          onClick={() => { if (window.confirm(t("aiModel.decisionDelete"))) mutation.mutate("delete"); }}>{t("common.delete")}</Button>}
      </div>
      <p role="status" className="text-xs">
        {mutation.isPending ? t("common.loading") : mutation.error ? mutation.error.message :
          mutation.isSuccess && mutation.variables !== "delete" ? t(mutation.variables === "test" ? "aiModel.testSucceeded" : "aiModel.saved") : null}
      </p>
    </>
  );
};