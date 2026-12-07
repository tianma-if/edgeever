import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ConnectorFieldSchema, ConnectorManifest } from "@edgeever/connectors";
import { AlertTriangle, CheckCircle2, Download, ExternalLink, Loader2, Upload } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import { api } from "@/lib/api";
import { prefersChineseContent } from "@/lib/bilingual-content-locale";
import { pullMemoViaConnector, pushMemoViaConnector } from "@/lib/connector-runner";
import { ConnectorProviderIcon } from "./settings/ConnectorProviderIcon";

export const ConnectorPushDialog = ({
  open,
  onOpenChange,
  memoId,
  title,
  markdown,
  tags,
  deviceId,
  onOpenConnectorsSettings,
  onMemoUpdated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  memoId: string;
  title: string;
  markdown: string;
  tags: string[];
  deviceId?: string | null;
  onOpenConnectorsSettings?: () => void;
  onMemoUpdated?: () => void;
}) => {
  const { t, i18n } = useTranslation();
  const useZhContent = prefersChineseContent(i18n.resolvedLanguage ?? i18n.language);
  const pickBilingualText = (fallback: string, zhText?: string | null) =>
    useZhContent && zhText ? zhText : fallback;
  const queryClient = useQueryClient();

  const providersQuery = useQuery({
    queryKey: ["connector-providers"],
    queryFn: () => api.listConnectorProviders(),
    enabled: open,
  });

  const connectorsQuery = useQuery({
    queryKey: ["connectors"],
    queryFn: () => api.listConnectors(),
    enabled: open,
  });

  const linksQuery = useQuery({
    queryKey: ["memo-connector-links", memoId],
    queryFn: () => api.listMemoConnectorLinks(memoId),
    enabled: open && Boolean(memoId),
  });

  const manifestById = useMemo(() => {
    const map = new Map<string, ConnectorManifest>();
    for (const item of providersQuery.data?.providers ?? []) {
      map.set(item.id, item);
    }
    return map;
  }, [providersQuery.data?.providers]);

  const pushConnectors = useMemo(
    () => (connectorsQuery.data?.connectors ?? []).filter((connector) => {
      if (!connector.isEnabled) return false;
      const manifest = manifestById.get(connector.providerId);
      return Boolean(manifest?.capabilities.includes("push"));
    }),
    [connectorsQuery.data?.connectors, manifestById],
  );

  const [selectedConnectorId, setSelectedConnectorId] = useState<string>("");
  const [targetConfig, setTargetConfig] = useState<Record<string, string>>({});
  const [createNewTarget, setCreateNewTarget] = useState(false);
  const [isPushing, setIsPushing] = useState(false);
  const [isPulling, setIsPulling] = useState(false);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [successUrl, setSuccessUrl] = useState<string | null>(null);

  const activeConnector = pushConnectors.find((item) => item.id === selectedConnectorId)
    ?? pushConnectors.find((item) => (linksQuery.data?.links ?? []).some((link) => link.connectorId === item.id))
    ?? pushConnectors[0]
    ?? null;
  const activeManifest = activeConnector ? manifestById.get(activeConnector.providerId) ?? null : null;
  const existingLink = activeConnector
    ? (linksQuery.data?.links ?? []).find((link) => link.connectorId === activeConnector.id) ?? null
    : null;

  const handlePush = async (force = false) => {
    if (!activeConnector || !activeManifest) return;
    setIsPushing(true);
    setErrorMessage(null);
    setConflictMessage(null);
    setSuccessMessage(null);
    setSuccessUrl(null);
    try {
      const response = await pushMemoViaConnector({
        memoId,
        title,
        markdown,
        tags,
        connector: activeConnector,
        manifest: activeManifest,
        existingLink: createNewTarget ? null : existingLink,
        force,
        targetConfig,
        deviceId,
      });
      setSuccessMessage(t("connectors.pushDialog.pushedSuccess"));
      setSuccessUrl(response.link.externalUrl ?? response.link.externalId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["memo-connector-links", memoId] }),
        queryClient.invalidateQueries({ queryKey: ["connectors"] }),
        queryClient.invalidateQueries({ queryKey: ["memos"] }),
      ]);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("modified remotely") || message.includes("conflict")) {
        setConflictMessage(message);
      } else {
        setErrorMessage(message);
      }
    } finally {
      setIsPushing(false);
    }
  };

  const handlePullRemote = async () => {
    if (!activeConnector || !activeManifest || !existingLink) return;
    setIsPulling(true);
    setErrorMessage(null);
    setConflictMessage(null);
    setSuccessMessage(null);
    setSuccessUrl(null);
    try {
      const response = await pullMemoViaConnector({
        memoId,
        connector: activeConnector,
        manifest: activeManifest,
        existingLink,
        deviceId,
      });
      setSuccessMessage(
        response.updated
          ? t("connectors.pushDialog.pulledSuccess")
          : t("connectors.pushDialog.pulledNoChange"),
      );
      setSuccessUrl(response.link.externalUrl ?? null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["memo-connector-links", memoId] }),
        queryClient.invalidateQueries({ queryKey: ["connectors"] }),
        queryClient.invalidateQueries({ queryKey: ["memos"] }),
        queryClient.invalidateQueries({ queryKey: ["memo", memoId] }),
      ]);
      onMemoUpdated?.();
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setIsPulling(false);
    }
  };

  const renderTargetField = (field: ConnectorFieldSchema) => (
    <div key={field.key} className="space-y-1.5">
      <label className="text-xs font-medium text-slate-700">
        {pickBilingualText(field.label, field.labelZh)}
      </label>
      <Input
        value={targetConfig[field.key] ?? ""}
        placeholder={useZhContent && field.placeholderZh ? field.placeholderZh : field.placeholder}
        onChange={(event) => setTargetConfig((prev) => ({ ...prev, [field.key]: event.target.value }))}
      />
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("connectors.pushDialog.title")}</DialogTitle>
          <DialogDescription>{t("connectors.pushDialog.description")}</DialogDescription>
        </DialogHeader>

        {connectorsQuery.isLoading || providersQuery.isLoading ? (
          <div className="flex items-center gap-2 py-6 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("connectors.loading")}
          </div>
        ) : pushConnectors.length === 0 ? (
          <div className="space-y-3 rounded-lg border border-dashed border-slate-200 p-4 text-sm text-slate-600">
            <p>{t("connectors.pushDialog.noConnectors")}</p>
            {onOpenConnectorsSettings ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  onOpenChange(false);
                  onOpenConnectorsSettings();
                }}
              >
                {t("connectors.pushDialog.openSettings")}
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-700">
                {t("connectors.pushDialog.selectConnector")}
              </label>
              <Select
                value={activeConnector?.id ?? ""}
                onValueChange={(value) => {
                  setSelectedConnectorId(value);
                  setCreateNewTarget(false);
                  setConflictMessage(null);
                  setErrorMessage(null);
                  setSuccessMessage(null);
                  setSuccessUrl(null);
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {pushConnectors.map((connector) => {
                    const manifest = manifestById.get(connector.providerId);
                    const providerLabel = manifest ? pickBilingualText(manifest.name, manifest.nameZh) : connector.providerId;
                    return (
                      <SelectItem key={connector.id} value={connector.id}>
                        <span className="inline-flex items-center gap-2">
                          <ConnectorProviderIcon
                            providerId={connector.providerId}
                            category={manifest?.category}
                            className="size-4"
                          />
                          <span>{connector.name} ({providerLabel})</span>
                        </span>
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>

            {existingLink ? (
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-slate-800">{t("connectors.pushDialog.linkedRemote")}</span>
                    <Badge
                      variant={
                        existingLink.syncState === "conflict" || existingLink.syncState === "error"
                          ? "destructive"
                          : existingLink.hasLocalChanges
                            ? "outline"
                            : "secondary"
                      }
                      className="text-[10px]"
                    >
                      {existingLink.syncState === "conflict"
                        ? t("connectors.pushDialog.statusConflict")
                        : existingLink.syncState === "error"
                          ? t("connectors.pushDialog.statusError")
                          : existingLink.hasLocalChanges
                            ? t("connectors.pushDialog.statusLocalChanges")
                            : t("connectors.pushDialog.statusSynced")}
                    </Badge>
                  </div>
                  {existingLink.externalUrl ? (
                    <a
                      href={existingLink.externalUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-slate-600 underline hover:text-slate-950"
                    >
                      {t("connectors.pushDialog.openRemote")}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={!createNewTarget ? "solid" : "outline"}
                    className="h-7 text-xs"
                    onClick={() => setCreateNewTarget(false)}
                  >
                    {t("connectors.pushDialog.updateLinked")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={createNewTarget ? "solid" : "outline"}
                    className="h-7 text-xs"
                    onClick={() => setCreateNewTarget(true)}
                  >
                    {t("connectors.pushDialog.createNew")}
                  </Button>
                </div>
              </div>
            ) : null}

            {existingLink && !createNewTarget && existingLink.syncState === "conflict" ? (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 space-y-2.5">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{t("connectors.pushDialog.linkConflictBanner")}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={isPushing || isPulling}
                    onClick={() => void handlePush(true)}
                  >
                    {isPushing ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-1.5 h-3.5 w-3.5" />}
                    {t("connectors.pushDialog.keepLocalOverwriteRemote")}
                  </Button>
                  {activeManifest?.capabilities.includes("pull") ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isPushing || isPulling}
                      onClick={() => void handlePullRemote()}
                    >
                      {isPulling ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Download className="mr-1.5 h-3.5 w-3.5" />}
                      {t("connectors.pushDialog.keepRemoteOverwriteLocal")}
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : null}

            {(!existingLink || createNewTarget) && activeManifest?.pushTargetFields?.length ? (
              <div className="space-y-3">
                {activeManifest.pushTargetFields.map(renderTargetField)}
              </div>
            ) : null}

            {conflictMessage && existingLink?.syncState !== "conflict" ? (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{t("connectors.pushDialog.conflictHint")}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={isPushing || isPulling}
                    onClick={() => void handlePush(true)}
                  >
                    {t("connectors.pushDialog.forceOverwrite")}
                  </Button>
                  {existingLink && !createNewTarget && activeManifest?.capabilities.includes("pull") ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isPushing || isPulling}
                      onClick={() => void handlePullRemote()}
                    >
                      {t("connectors.pushDialog.keepRemoteOverwriteLocal")}
                    </Button>
                  ) : null}
                </div>
              </div>
            ) : null}

            {errorMessage ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                {errorMessage}
              </div>
            ) : null}

            {successMessage ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  {successMessage}
                </span>
                {successUrl && successUrl.startsWith("http") ? (
                  <a
                    href={successUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 underline"
                  >
                    {t("connectors.pushDialog.openRemote")}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
              </div>
            ) : null}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
          {existingLink && !createNewTarget && activeManifest?.capabilities.includes("pull") ? (
            <Button
              variant="outline"
              disabled={isPushing || isPulling || !activeConnector}
              onClick={() => void handlePullRemote()}
            >
              {isPulling ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
              {isPulling ? t("connectors.pushDialog.pullingRemote") : t("connectors.pushDialog.pullRemote")}
            </Button>
          ) : null}
          {pushConnectors.length > 0 ? (
            <Button disabled={isPushing || isPulling || !activeConnector} onClick={() => void handlePush(false)}>
              {isPushing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Upload className="mr-1.5 h-4 w-4" />}
              {existingLink && !createNewTarget
                ? t("connectors.pushDialog.pushUpdate")
                : t("connectors.pushDialog.pushCreate")}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
