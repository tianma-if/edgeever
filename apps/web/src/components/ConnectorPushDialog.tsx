import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { ConnectorFieldSchema, ConnectorManifest } from "@edgeever/connectors";
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, Upload } from "lucide-react";
import { useTranslation } from "react-i18next";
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
import { pushMemoViaConnector } from "@/lib/connector-runner";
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
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  memoId: string;
  title: string;
  markdown: string;
  tags: string[];
  deviceId?: string | null;
  onOpenConnectorsSettings?: () => void;
}) => {
  const { t, i18n } = useTranslation();
  const isZh = i18n.language.startsWith("zh");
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
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successUrl, setSuccessUrl] = useState<string | null>(null);

  const activeConnector = pushConnectors.find((item) => item.id === selectedConnectorId)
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
      setSuccessUrl(response.link.externalUrl ?? response.link.externalId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["memo-connector-links", memoId] }),
        queryClient.invalidateQueries({ queryKey: ["connectors"] }),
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

  const renderTargetField = (field: ConnectorFieldSchema) => (
    <div key={field.key} className="space-y-1.5">
      <label className="text-xs font-medium text-slate-700">
        {isZh && field.labelZh ? field.labelZh : field.label}
      </label>
      <Input
        value={targetConfig[field.key] ?? ""}
        placeholder={isZh && field.placeholderZh ? field.placeholderZh : field.placeholder}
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
                  setSuccessUrl(null);
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {pushConnectors.map((connector) => {
                    const manifest = manifestById.get(connector.providerId);
                    const providerLabel = manifest ? (isZh ? manifest.nameZh : manifest.name) : connector.providerId;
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
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-slate-800">{t("connectors.pushDialog.linkedRemote")}</span>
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

            {(!existingLink || createNewTarget) && activeManifest?.pushTargetFields?.length ? (
              <div className="space-y-3">
                {activeManifest.pushTargetFields.map(renderTargetField)}
              </div>
            ) : null}

            {conflictMessage ? (
              <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{t("connectors.pushDialog.conflictHint")}</span>
                </div>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={isPushing}
                  onClick={() => void handlePush(true)}
                >
                  {t("connectors.pushDialog.forceOverwrite")}
                </Button>
              </div>
            ) : null}

            {errorMessage ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                {errorMessage}
              </div>
            ) : null}

            {successUrl ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  {t("connectors.pushDialog.pushedSuccess")}
                </span>
                {successUrl.startsWith("http") ? (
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

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("common.close")}
          </Button>
          {pushConnectors.length > 0 ? (
            <Button disabled={isPushing || !activeConnector} onClick={() => void handlePush(false)}>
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
