import type { InternalAssetShare } from "@edgeever/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, LoaderCircle, Search, Trash2, UserPlus } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import {
  BulkAssetSharePreview,
  type BulkAssetSharePreviewRepository,
} from "./BulkAssetSharePreview";

export type BulkInternalShareTarget = {
  key: string;
  kind: "resource" | "folder";
  targetId: string;
  name: string;
};

type BatchShares = Record<string, InternalAssetShare[]>;

const listTargetShares = async (target: BulkInternalShareTarget) => target.kind === "resource"
  ? (await api.listResourceInternalShares(target.targetId)).shares
  : (await api.listFolderInternalShares(target.targetId)).shares;

const grantTargetShare = async (target: BulkInternalShareTarget, userId: string) => {
  if (target.kind === "resource") {
    await api.createResourceInternalShare(target.targetId, { userId });
  } else {
    await api.createFolderInternalShare(target.targetId, { userId });
  }
};

const revokeTargetShare = async (target: BulkInternalShareTarget, userId: string) => {
  if (target.kind === "resource") {
    await api.revokeResourceInternalShare(target.targetId, userId);
  } else {
    await api.revokeFolderInternalShare(target.targetId, userId);
  }
};

export const BulkInternalShareSection = ({
  repository,
  targets,
  enabled,
}: {
  repository: BulkAssetSharePreviewRepository;
  targets: BulkInternalShareTarget[];
  enabled: boolean;
}) => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [lastResult, setLastResult] = useState<{ added: number; skipped: number } | null>(null);
  const [lastRevokedCount, setLastRevokedCount] = useState<number | null>(null);
  const targetSignature = targets.map((target) => target.key).join("|");

  const sharesQuery = useQuery({
    queryKey: ["internal-shares", "batch", targetSignature],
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

  const grantMutation = useMutation({
    mutationFn: async (userId: string) => {
      const currentShares = await Promise.all(targets.map(async (target) => (
        [target.key, await listTargetShares(target)] as const
      )));
      const existingPairs = new Set<string>();
      for (const [targetKey, shares] of currentShares) {
        for (const share of shares) existingPairs.add(`${targetKey}:${share.targetUserId}`);
      }

      let added = 0;
      let skipped = 0;
      for (const target of targets) {
        if (existingPairs.has(`${target.key}:${userId}`)) {
          skipped += 1;
          continue;
        }
        await grantTargetShare(target, userId);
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
      const currentShares = await Promise.all(targets.map(async (target) => (
        [target.key, await listTargetShares(target)] as const
      )));
      let removed = 0;
      for (const [targetKey, shares] of currentShares) {
        if (!shares.some((share) => share.targetUserId === userId)) continue;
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
  const busy = sharesQuery.isPending || recipientsQuery.isPending || grantMutation.isPending || revokeMutation.isPending;
  const error = sharesQuery.error || recipientsQuery.error || grantMutation.error || revokeMutation.error;

  return (
    <div className="space-y-4">
      <p className="truncate text-xs leading-4 text-slate-600">{t("sharing.internalBatchHint")}</p>
      <BulkAssetSharePreview
        repository={repository}
        targets={targets.map((target) => target.kind === "resource"
          ? { resourceId: target.targetId, name: target.name }
          : { folderId: target.targetId, name: target.name })}
        showTitle={false}
      />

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

      {recipientsQuery.isPending || sharesQuery.isPending ? (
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
            const fullyShared = sharedCount === targets.length;
            const sharingThisRecipient = grantMutation.isPending && grantMutation.variables === recipient.id;
            const revokingThisRecipient = revokeMutation.isPending && revokeMutation.variables === recipient.id;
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
                  disabled={busy || fullyShared}
                  aria-label={`${t("sharing.internalAddAction")} ${recipient.displayName || recipient.username}`}
                  onClick={() => grantMutation.mutate(recipient.id)}
                  className="h-7 shrink-0 gap-1 px-2.5 text-xs"
                >
                  {sharingThisRecipient
                    ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                    : fullyShared ? <Check className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
                  {t("sharing.internalAddAction")}
                </Button>
                {sharedCount > 0 ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        disabled={busy}
                        aria-label={`${t("sharing.internalRevoke")} ${recipient.displayName || recipient.username}`}
                        onClick={() => revokeMutation.mutate(recipient.id)}
                        className="h-7 w-7 shrink-0 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                      >
                        {revokingThisRecipient
                          ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                          : <Trash2 className="h-3.5 w-3.5" />}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>{t("sharing.internalRevoke")}</TooltipContent>
                  </Tooltip>
                ) : null}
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
