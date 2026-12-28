import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CloudInstanceInfo } from "@edgeever/shared";
import { CheckCircle2, Cloud, Database, ExternalLink, Loader2, Lock, TriangleAlert } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import {
  SETTINGS_CARD_DESCRIPTION_CLASSNAME,
  SETTINGS_CARD_HEADER_CLASSNAME,
  SETTINGS_CARD_ICON_CLASSNAME,
  SETTINGS_CARD_TITLE_CLASSNAME,
  SETTINGS_ITEM_TITLE_CLASSNAME,
} from "./settings-ui";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ApiRequestError, api } from "@/lib/api";
import { handleCloudBillingLinkClick } from "@/lib/cloud-billing-handoff";
import { getCloudTierBadgeClassName, isMobileAppShell, resolveBillingLink } from "@/lib/cloud-tier";
import { cn } from "@/lib/utils";

type Provider = "builtin" | "s3";

export const ObjectStorageCard = ({
  demoMode,
  allowExternalObjectStorage = true,
  cloud = null,
}: {
  demoMode: boolean;
  allowExternalObjectStorage?: boolean;
  cloud?: CloudInstanceInfo | null;
}) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({ queryKey: ["instance-object-storage"], queryFn: api.getObjectStorageSettings });
  const [provider, setProvider] = useState<Provider>("builtin");
  const [displayName, setDisplayName] = useState("S3-compatible OSS");
  const [endpoint, setEndpoint] = useState("");
  const [region, setRegion] = useState("");
  const [bucket, setBucket] = useState("");
  const [accessKeyId, setAccessKeyId] = useState("");
  const [secretAccessKey, setSecretAccessKey] = useState("");
  const [forcePathStyle, setForcePathStyle] = useState(true);
  const [objectPrefix, setObjectPrefix] = useState("");

  useEffect(() => {
    if (!settingsQuery.data) return;
    const active = settingsQuery.data.settings;
    const savedExternal = settingsQuery.data.externalSettings ?? (active.provider === "s3" ? active : null);
    setProvider(!allowExternalObjectStorage && active.provider === "s3" ? "builtin" : active.provider);
    if (!savedExternal) return;
    setDisplayName(savedExternal.displayName);
    setEndpoint(savedExternal.endpoint ?? "");
    setRegion(savedExternal.region ?? "");
    setBucket(savedExternal.bucket ?? "");
    setAccessKeyId(savedExternal.accessKeyId ?? "");
    setForcePathStyle(savedExternal.forcePathStyle);
    setObjectPrefix(savedExternal.objectPrefix);
  }, [settingsQuery.data, allowExternalObjectStorage]);

  const s3Payload = () => ({
    endpoint,
    region,
    bucket,
    accessKeyId,
    ...(secretAccessKey ? { secretAccessKey } : {}),
    forcePathStyle,
    objectPrefix,
  });

  const testMutation = useMutation({ mutationFn: () => api.testObjectStorageConnection(s3Payload()) });
  const saveMutation = useMutation({
    mutationFn: () => provider === "builtin"
      ? api.updateObjectStorageSettings({ provider: "builtin" })
      : api.updateObjectStorageSettings({ provider: "s3", displayName, ...s3Payload() }),
    onSuccess: async () => {
      setSecretAccessKey("");
      await queryClient.invalidateQueries({ queryKey: ["instance-object-storage"] });
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!allowExternalObjectStorage && provider === "s3") return;
    saveMutation.mutate();
  };

  const errorMessage = (error: unknown) => {
    if (error instanceof ApiRequestError && error.code === "object_storage_authentication_required") {
      return t("objectStorage.authenticationRequired");
    }
    if (error instanceof ApiRequestError && error.code === "external_object_storage_disabled") {
      return cloud ? t("objectStorage.externalPlanRestricted") : t("objectStorage.externalDisabled");
    }
    return error instanceof Error ? error.message : t("objectStorage.failed");
  };

  const encryptionConfigured = settingsQuery.data?.settings.encryptionConfigured ?? false;
  const activeProvider = settingsQuery.data?.settings.provider ?? "builtin";
  const hasSavedSecret = settingsQuery.data?.externalSettings?.hasSecretAccessKey
    ?? (settingsQuery.data?.settings.provider === "s3" && settingsQuery.data.settings.hasSecretAccessKey);
  const desktopClient = typeof window !== "undefined" && window.edgeeverDesktop?.isAvailable === true;
  const billingLink = isMobileAppShell() ? null : resolveBillingLink(cloud?.billingUrl, desktopClient);
  const effectiveProvider: Provider = allowExternalObjectStorage ? provider : "builtin";
  const canSaveBuiltinRevert = !allowExternalObjectStorage && activeProvider === "s3";

  return (
    <Card className="w-full min-w-0 overflow-hidden shadow-none">
      <CardHeader className={SETTINGS_CARD_HEADER_CLASSNAME}>
        <CardTitle className={SETTINGS_CARD_TITLE_CLASSNAME}>
          <Cloud className={SETTINGS_CARD_ICON_CLASSNAME} />
          {t("objectStorage.title")}
        </CardTitle>
        <CardDescription className={SETTINGS_CARD_DESCRIPTION_CLASSNAME}>
          {t("objectStorage.description")}
        </CardDescription>
      </CardHeader>
      <CardContent className="p-4 pt-0 sm:px-5 sm:pb-5">
        {settingsQuery.isLoading ? (
          <p className="flex items-center gap-2 text-xs leading-5 text-slate-500"><Loader2 className="h-4 w-4 animate-spin" />{t("common.loading")}</p>
        ) : (
          <form className="grid gap-5" onSubmit={submit}>
            <div className="grid gap-2 sm:grid-cols-2">
              {(["builtin", "s3"] as Provider[]).map((item) => {
                const locked = item === "s3" && !allowExternalObjectStorage;
                const selected = effectiveProvider === item;
                return (
                  <button
                    key={item}
                    type="button"
                    disabled={locked}
                    aria-disabled={locked || undefined}
                    data-provider={item}
                    data-locked={locked ? "true" : undefined}
                    onClick={() => {
                      if (locked) return;
                      setProvider(item);
                      testMutation.reset();
                      saveMutation.reset();
                    }}
                    className={cn(
                      "flex items-start gap-3 rounded-xl border p-3 text-left transition-colors",
                      locked
                        ? "cursor-not-allowed border-slate-200 bg-slate-50/60 opacity-70 dark:border-slate-800 dark:bg-slate-900/40"
                        : selected
                          ? "border-slate-900 bg-slate-50"
                          : "border-slate-200 hover:bg-slate-50",
                    )}
                  >
                    {item === "builtin"
                      ? <Database className="mt-0.5 h-4 w-4 shrink-0 text-slate-900" />
                      : locked
                        ? <Lock className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                        : <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-slate-900" />}
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className={cn("block", SETTINGS_ITEM_TITLE_CLASSNAME)}>{t(`objectStorage.providers.${item}.title`)}</span>
                        {locked && cloud ? (
                          <span
                            data-oss-plan-badge="ultra"
                            className={cn(
                              "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-medium leading-none",
                              getCloudTierBadgeClassName("ultra"),
                            )}
                          >
                            {t("objectStorage.externalPlanBadge")}
                          </span>
                        ) : null}
                      </span>
                      <span className="mt-0.5 block text-xs leading-5 text-slate-500">{t(`objectStorage.providers.${item}.description`)}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            {!allowExternalObjectStorage ? (
              <div
                data-oss-restricted-notice="true"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-3 text-xs leading-5 text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300"
              >
                <p className="min-w-0 flex-1">
                  {cloud ? t("objectStorage.externalPlanRestricted") : t("objectStorage.externalDisabled")}
                </p>
                {cloud && billingLink ? (
                  <a
                    href={billingLink.href}
                    target={billingLink.openInNewTab ? "_blank" : undefined}
                    rel={billingLink.openInNewTab ? "noopener noreferrer" : undefined}
                    onClick={(event) => handleCloudBillingLinkClick(event, billingLink)}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border border-slate-300 bg-card px-3 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 hover:text-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400/70 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800"
                  >
                    <span>{t("objectStorage.externalUpgradeCta")}</span>
                    {billingLink.openInNewTab ? <ExternalLink className="h-3 w-3 shrink-0 text-slate-400" aria-hidden="true" /> : null}
                  </a>
                ) : null}
              </div>
            ) : null}

            {effectiveProvider === "s3" ? (
              <div className="grid gap-4 rounded-xl border border-slate-200 bg-slate-50/50 p-4">
                {!encryptionConfigured ? (
                  <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{t("objectStorage.authenticationRequired")}
                  </p>
                ) : null}
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("objectStorage.displayName")}><Input value={displayName} onChange={(event) => setDisplayName(event.target.value)} required maxLength={80} /></Field>
                  <Field label={t("objectStorage.endpoint")}><Input value={endpoint} onChange={(event) => setEndpoint(event.target.value)} placeholder="https://s3.example.com" required inputMode="url" /></Field>
                  <Field label={t("objectStorage.region")}><Input value={region} onChange={(event) => setRegion(event.target.value)} placeholder="us-east-1" required /></Field>
                  <Field label={t("objectStorage.bucket")}><Input value={bucket} onChange={(event) => setBucket(event.target.value)} required /></Field>
                  <Field label={t("objectStorage.accessKeyId")}><Input value={accessKeyId} onChange={(event) => setAccessKeyId(event.target.value)} required autoComplete="off" /></Field>
                  <Field label={t("objectStorage.secretAccessKey")} hint={hasSavedSecret ? t("objectStorage.secretSavedHint") : undefined}><Input type="password" value={secretAccessKey} onChange={(event) => setSecretAccessKey(event.target.value)} required={!hasSavedSecret} autoComplete="new-password" placeholder={hasSavedSecret ? "••••••••••••" : ""} /></Field>
                  <Field label={t("objectStorage.objectPrefix")} hint={t("objectStorage.objectPrefixHint")}><Input value={objectPrefix} onChange={(event) => setObjectPrefix(event.target.value)} placeholder="edgeever" /></Field>
                  <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-card px-3 py-2.5 text-xs font-normal leading-5 text-slate-700">
                    <span><span className="block">{t("objectStorage.pathStyle")}</span><span className="mt-0.5 block text-xs font-normal text-slate-500">{t("objectStorage.pathStyleHint")}</span></span>
                    <Switch checked={forcePathStyle} onCheckedChange={setForcePathStyle} />
                  </label>
                </div>
              </div>
            ) : null}

            {(testMutation.isSuccess || saveMutation.isSuccess) ? <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700"><CheckCircle2 className="h-4 w-4" />{saveMutation.isSuccess ? t("objectStorage.saved") : t("objectStorage.testSucceeded")}</p> : null}
            {testMutation.isError ? <p className="text-xs font-medium text-rose-600" role="alert">{errorMessage(testMutation.error)}</p> : null}
            {saveMutation.isError ? <p className="text-xs font-medium text-rose-600" role="alert">{errorMessage(saveMutation.error)}</p> : null}

            {allowExternalObjectStorage || canSaveBuiltinRevert ? (
              <div className="flex flex-wrap justify-end gap-2">
                {effectiveProvider === "s3" ? <Button type="button" variant="outline" disabled={testMutation.isPending || saveMutation.isPending} onClick={() => testMutation.mutate()}>{testMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{t("objectStorage.test")}</Button> : null}
                {effectiveProvider === "s3" && !encryptionConfigured ? (
                  <TooltipProvider delayDuration={0} skipDelayDuration={0}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="inline-flex" tabIndex={0}>
                          <Button type="submit" disabled>{saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{t("common.save")}</Button>
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="bottom">{t("objectStorage.authenticationRequired")}</TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                ) : (
                  <Button type="submit" disabled={demoMode || saveMutation.isPending}>{saveMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{t("common.save")}</Button>
                )}
              </div>
            ) : null}
            <p className="text-xs leading-5 text-slate-500">{demoMode ? t("objectStorage.demoDisabled") : t("objectStorage.switchHint")}</p>
          </form>
        )}
      </CardContent>
    </Card>
  );
};

const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <label className="grid gap-1.5 text-xs font-normal leading-5 text-slate-700">
    {label}
    {children}
    {hint ? <span className="text-xs font-normal leading-4 text-slate-500">{hint}</span> : null}
  </label>
);
