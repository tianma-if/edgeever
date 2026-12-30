import { useEffect, useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Globe, LoaderCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { CloudInstanceInfo } from "@edgeever/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  CloudAccountRequestError,
  fetchCloudAccountStatus,
  updateCloudHandle,
  type CloudAccountStatus,
} from "@/lib/cloud-account";
import {
  SETTINGS_CARD_DESCRIPTION_CLASSNAME,
  SETTINGS_CARD_HEADER_CLASSNAME,
  SETTINGS_CARD_ICON_CLASSNAME,
  SETTINGS_CARD_TITLE_CLASSNAME,
} from "./settings-ui";

export const CloudShareDomainCard = ({ cloud }: { cloud: CloudInstanceInfo }) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; message: string } | null>(null);

  const statusQuery = useQuery({
    queryKey: ["cloud", "account-status", cloud.billingUrl ?? "same-origin"],
    queryFn: () => fetchCloudAccountStatus(cloud),
    retry: false,
  });

  const currentHandle = statusQuery.data?.tenant.handle ?? "";
  const canRenameHandle = Boolean(
    statusQuery.data &&
      statusQuery.data.tenant.planCode !== "free" &&
      !statusQuery.data.tenant.isTrialing &&
      statusQuery.data.tenant.effectiveStatus === "active",
  );

  useEffect(() => {
    if (currentHandle) {
      setDraft((prev) => (prev ? prev : currentHandle));
    }
  }, [currentHandle]);

  const renameMutation = useMutation({
    mutationFn: (nextHandle: string) => updateCloudHandle(nextHandle, cloud),
    onSuccess: (result) => {
      setDraft(result.handle);
      setFeedback({
        kind: "ok",
        message: t("cloudAccount.handleUpdated", { domain: `${result.handle}.edgeever.link` }),
      });
      queryClient.setQueryData<CloudAccountStatus | undefined>(
        ["cloud", "account-status", cloud.billingUrl ?? "same-origin"],
        (previous) =>
          previous
            ? {
                ...previous,
                tenant: {
                  ...previous.tenant,
                  handle: result.handle,
                  handleChangedAt: result.handleChangedAt,
                },
              }
            : previous,
      );
    },
    onError: (error) => {
      const message = error instanceof CloudAccountRequestError && error.message
        ? error.message
        : t("cloudAccount.actionFailed");
      setFeedback({ kind: "error", message });
    },
  });

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const normalized = draft.trim().toLowerCase();
    if (!normalized || !canRenameHandle || renameMutation.isPending) return;
    setFeedback(null);
    renameMutation.mutate(normalized);
  };

  return (
    <Card className="w-full min-w-0 overflow-hidden shadow-none">
      <CardHeader className={SETTINGS_CARD_HEADER_CLASSNAME}>
        <CardTitle className={SETTINGS_CARD_TITLE_CLASSNAME}>
          <Globe className={SETTINGS_CARD_ICON_CLASSNAME} />
          {t("cloudAccount.handleTitle")}
        </CardTitle>
        <CardDescription className={SETTINGS_CARD_DESCRIPTION_CLASSNAME}>
          {currentHandle
            ? t("cloudAccount.handleDescription", { domain: `${currentHandle}.edgeever.link` })
            : t("cloudAccount.handleDescriptionFallback")}
        </CardDescription>
      </CardHeader>
      <CardContent className="border-t border-slate-100 p-4 dark:border-slate-800">
        {statusQuery.isPending ? (
          <div className="flex items-center gap-2 text-xs text-slate-500" role="status">
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
            <span>{t("cloudAccount.loading")}</span>
          </div>
        ) : statusQuery.isError ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-rose-600" role="alert">
              {t("cloudAccount.loadFailed")}
            </p>
            <Button size="sm" variant="outline" onClick={() => void statusQuery.refetch()}>
              {t("sharing.retry")}
            </Button>
          </div>
        ) : (
          <div className="space-y-2.5">
            <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2" noValidate>
              <div className="flex min-w-0 flex-1 items-center rounded-md border border-slate-200 bg-card focus-within:ring-2 focus-within:ring-slate-900/15 dark:border-slate-700">
                <Input
                  type="text"
                  value={draft}
                  maxLength={32}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={!canRenameHandle || renameMutation.isPending}
                  onChange={(event) => setDraft(event.target.value)}
                  aria-label={t("cloudAccount.handleInputLabel")}
                  className="h-8 min-w-0 flex-1 border-0 bg-transparent px-2.5 text-xs font-mono shadow-none focus-visible:ring-0"
                />
                <span className="shrink-0 border-l border-slate-200 px-2.5 text-xs font-mono text-slate-500 dark:border-slate-700 dark:text-slate-400">
                  .edgeever.link
                </span>
              </div>
              <Button
                type="submit"
                size="sm"
                variant="outline"
                disabled={
                  !canRenameHandle ||
                  renameMutation.isPending ||
                  !draft.trim() ||
                  draft.trim().toLowerCase() === currentHandle.toLowerCase()
                }
              >
                {renameMutation.isPending ? t("cloudAccount.saving") : t("cloudAccount.handleSave")}
              </Button>
            </form>
            {!canRenameHandle ? (
              <p className="text-xs leading-5 text-slate-500">
                {t("cloudAccount.handlePaidOnly")}
              </p>
            ) : null}
            {feedback ? (
              <p
                role={feedback.kind === "error" ? "alert" : "status"}
                className={
                  feedback.kind === "error"
                    ? "text-xs leading-5 text-rose-600"
                    : "text-xs leading-5 text-slate-600 dark:text-slate-300"
                }
              >
                {feedback.message}
              </p>
            ) : null}
          </div>
        )}
      </CardContent>
    </Card>
  );
};
