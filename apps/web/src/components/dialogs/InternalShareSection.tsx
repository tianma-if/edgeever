import type {
  InternalAssetShare,
  InternalMemoShare,
  InternalNotebookShare,
  InternalSharePermission,
} from "@edgeever/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Search, ShieldCheck, UserMinus, UserPlus } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

type InternalShareEntry = InternalMemoShare | InternalNotebookShare | InternalAssetShare;
export type InternalShareKind = "memo" | "notebook" | "resource" | "folder";

export type InternalShareTarget = {
  key: string;
  kind: InternalShareKind;
  targetId: string;
  name?: string;
};

type BatchShares = Record<string, InternalShareEntry[]>;

const listTargetShares = async (target: InternalShareTarget) => {
  switch (target.kind) {
    case "memo": return (await api.listMemoInternalShares(target.targetId)).shares;
    case "notebook": return (await api.listNotebookInternalShares(target.targetId)).shares;
    case "resource": return (await api.listResourceInternalShares(target.targetId)).shares;
    case "folder": return (await api.listFolderInternalShares(target.targetId)).shares;
  }
};

const grantTargetShare = async (
  target: InternalShareTarget,
  userId: string,
  permission: InternalSharePermission,
) => {
  switch (target.kind) {
    case "memo": return api.createMemoInternalShare(target.targetId, { userId, permission });
    case "notebook": return api.createNotebookInternalShare(target.targetId, { userId, permission });
    case "resource": return api.createResourceInternalShare(target.targetId, { userId, permission });
    case "folder": return api.createFolderInternalShare(target.targetId, { userId, permission });
  }
};

const revokeTargetShare = async (target: InternalShareTarget, userId: string) => {
  switch (target.kind) {
    case "memo": return api.revokeMemoInternalShare(target.targetId, userId);
    case "notebook": return api.revokeNotebookInternalShare(target.targetId, userId);
    case "resource": return api.revokeResourceInternalShare(target.targetId, userId);
    case "folder": return api.revokeFolderInternalShare(target.targetId, userId);
  }
};

const PERMISSION_OPTIONS = [
  {
    value: "read",
    labelKey: "sharing.internalPermissionRead",
    hintKey: "sharing.internalPermissionReadHint",
  },
  {
    value: "download",
    labelKey: "sharing.internalPermissionDownload",
    hintKey: "sharing.internalPermissionDownloadHint",
  },
] as const;

export const InternalShareTargetsPanel = ({
  targets,
  enabled,
  hint,
  preview,
}: {
  targets: InternalShareTarget[];
  enabled: boolean;
  hint: string;
  preview?: ReactNode;
}) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [permission, setPermission] = useState<InternalSharePermission>("read");
  const [lastResult, setLastResult] = useState<{ added: number; skipped: number } | null>(null);
  const [lastRevokedCount, setLastRevokedCount] = useState<number | null>(null);
  const targetSignature = targets.map((target) => target.key).join("|");

  const sharesQuery = useQuery({
    queryKey: ["internal-shares", "targets", targetSignature],
    queryFn: async () => {
      const entries = await Promise.all(targets.map(async (target) => (
        [target.key, await listTargetShares(target)] as const
      )));
      return Object.fromEntries(entries) as BatchShares;
    },
    enabled: enabled && targets.length > 0,
    retry: false,
  });
  const recipientsQuery = useQuery({
    queryKey: ["internal-share-recipients"],
    queryFn: () => api.listInternalShareRecipients(),
    enabled,
    retry: false,
  });

  const loadCurrentShares = async () => {
    const entries = await Promise.all(targets.map(async (target) => (
      [target.key, await listTargetShares(target)] as const
    )));
    return Object.fromEntries(entries) as BatchShares;
  };

  const grantMutation = useMutation({
    mutationFn: async (input: { userId: string; permission: InternalSharePermission }) => {
      const currentShares = await loadCurrentShares();
      const existingPairs = new Set<string>();
      for (const [targetKey, shares] of Object.entries(currentShares)) {
        for (const share of shares) existingPairs.add(`${targetKey}:${share.targetUserId}`);
      }

      let added = 0;
      let skipped = 0;
      for (const target of targets) {
        if (existingPairs.has(`${target.key}:${input.userId}`)) {
          skipped += 1;
          continue;
        }
        await grantTargetShare(target, input.userId, input.permission);
        added += 1;
      }
      return { added, skipped };
    },
    onMutate: () => {
      setLastResult(null);
      setLastRevokedCount(null);
    },
    onSuccess: (result) => {
      setLastResult(result);
      void queryClient.invalidateQueries({ queryKey: ["internal-shares"] });
    },
  });
  const revokeMutation = useMutation({
    mutationFn: async (userId: string) => {
      const currentShares = await loadCurrentShares();
      let removed = 0;
      for (const targetKey of Object.keys(currentShares)) {
        if (!currentShares[targetKey]?.some((share) => share.targetUserId === userId)) continue;
        const target = targets.find((item) => item.key === targetKey);
        if (!target) continue;
        await revokeTargetShare(target, userId);
        removed += 1;
      }
      return removed;
    },
    onMutate: () => {
      setLastResult(null);
      setLastRevokedCount(null);
    },
    onSuccess: (removed) => {
      setLastRevokedCount(removed);
      void queryClient.invalidateQueries({ queryKey: ["internal-shares"] });
    },
  });

  const coverageByUser = useMemo(() => {
    const coverage = new Map<string, number>();
    if (!sharesQuery.data) return coverage;
    for (const shares of Object.values(sharesQuery.data)) {
      const userIds = new Set(shares.map((share) => share.targetUserId));
      for (const userId of userIds) coverage.set(userId, (coverage.get(userId) ?? 0) + 1);
    }
    return coverage;
  }, [sharesQuery.data]);

  const recipients = recipientsQuery.data?.recipients ?? [];
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const filteredRecipients = recipients.filter((recipient) => {
    if (!normalizedSearch) return true;
    return recipient.username.toLocaleLowerCase().includes(normalizedSearch)
      || (recipient.displayName ?? "").toLocaleLowerCase().includes(normalizedSearch);
  });
  const sharesLoading = targets.length > 0 && sharesQuery.isPending;
  const busy = sharesLoading || recipientsQuery.isPending || grantMutation.isPending || revokeMutation.isPending;
  const error = sharesQuery.error || recipientsQuery.error || grantMutation.error || revokeMutation.error;

  return (
    <div className="space-y-4">
      <p className="text-xs leading-5 text-slate-600">{hint}</p>
      {preview}

      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
          <ShieldCheck className="h-3.5 w-3.5 text-slate-500" />
          <span>{t("sharing.internalPermissionLabel")}</span>
        </div>
        <div
          className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1"
          role="group"
          aria-label={t("sharing.internalPermissionLabel")}
        >
          {PERMISSION_OPTIONS.map((option) => (
            <Tooltip key={option.value}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-pressed={permission === option.value}
                  disabled={busy}
                  onClick={() => setPermission(option.value)}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-60",
                    permission === option.value
                      ? "bg-card text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900",
                  )}
                >
                  {t(option.labelKey)}
                </button>
              </TooltipTrigger>
              <TooltipContent side="top">{t(option.hintKey)}</TooltipContent>
            </Tooltip>
          ))}
        </div>
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        <Input
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={t("sharing.internalSearchPlaceholder")}
          aria-label={t("sharing.internalSearchPlaceholder")}
          className="h-8 pl-8 text-xs"
        />
      </div>

      {recipientsQuery.isPending || sharesLoading ? (
        <div className="flex items-center justify-center py-4 text-slate-500" role="status">
          <LoaderCircle className="h-4 w-4 animate-spin" />
        </div>
      ) : recipients.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 px-3 py-2.5 text-xs text-slate-500">
          {t("sharing.internalNoRecipients")}
        </p>
      ) : filteredRecipients.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 px-3 py-2.5 text-xs text-slate-500">
          {t("sharing.internalNoMatches")}
        </p>
      ) : (
        <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 bg-card">
          {filteredRecipients.map((recipient) => {
            const sharedCount = coverageByUser.get(recipient.id) ?? 0;
            const fullyShared = targets.length > 0 && sharedCount === targets.length;
            const sharingThisRecipient = grantMutation.isPending && grantMutation.variables?.userId === recipient.id;
            const revokingThisRecipient = revokeMutation.isPending && revokeMutation.variables === recipient.id;
            const mutatingThisRecipient = sharingThisRecipient || revokingThisRecipient;
            const actionLabel = fullyShared ? t("sharing.internalRevoke") : t("sharing.internalAddAction");
            return (
              <div
                key={recipient.id}
                className="flex items-center gap-3 border-b border-slate-100 px-3 py-2 last:border-b-0"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-medium text-slate-800">
                    {recipient.displayName || recipient.username}
                  </span>
                  {recipient.displayName && recipient.displayName !== recipient.username ? (
                    <span className="block truncate text-[11px] text-slate-500">@{recipient.username}</span>
                  ) : null}
                </span>
                <span className="shrink-0 text-[11px] tabular-nums text-slate-500">
                  {sharedCount}/{targets.length}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  aria-label={`${actionLabel} ${recipient.displayName || recipient.username}`}
                  onClick={() => {
                    if (fullyShared) revokeMutation.mutate(recipient.id);
                    else grantMutation.mutate({ userId: recipient.id, permission });
                  }}
                  className={cn(
                    "h-7 shrink-0 gap-1 px-2.5 text-xs",
                    fullyShared && "border-rose-200 text-rose-600 hover:bg-rose-50 hover:text-rose-700",
                  )}
                >
                  {mutatingThisRecipient
                    ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                    : fullyShared
                      ? <UserMinus className="h-3.5 w-3.5" />
                      : <UserPlus className="h-3.5 w-3.5" />}
                  {actionLabel}
                </Button>
              </div>
            );
          })}
        </div>
      )}

      {lastResult ? (
        <p className="text-xs leading-5 text-emerald-700" role="status">
          {t("sharing.internalBatchResult", { added: lastResult.added, skipped: lastResult.skipped })}
        </p>
      ) : null}
      {lastRevokedCount !== null ? (
        <p className="text-xs leading-5 text-emerald-700" role="status">
          {t("sharing.internalBatchRevokeResult", { count: lastRevokedCount })}
        </p>
      ) : null}
      {error ? (
        <p className="text-xs leading-5 text-rose-600" role="alert">
          {t("sharing.internalShareFailed")}
        </p>
      ) : null}
    </div>
  );
};

export const InternalShareSection = ({
  kind,
  targetId,
  enabled,
}: {
  kind: InternalShareKind;
  targetId: string;
  enabled: boolean;
}) => {
  const { t } = useTranslation();
  const hint = t(kind === "memo"
    ? "sharing.internalMemoHint"
    : kind === "notebook"
      ? "sharing.internalNotebookHint"
      : "sharing.internalAssetHint");

  return (
    <InternalShareTargetsPanel
      key={`${kind}:${targetId}`}
      targets={[{ key: `${kind}:${targetId}`, kind, targetId }]}
      enabled={enabled}
      hint={hint}
    />
  );
};
