import type { InternalAssetShare, InternalMemoShare, InternalNotebookShare } from "@edgeever/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LoaderCircle, Search, Trash2, UserPlus, Users } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";

type InternalShareEntry = InternalMemoShare | InternalNotebookShare | InternalAssetShare;
type InternalShareKind = "memo" | "notebook" | "resource" | "folder";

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
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const sharesQueryKey = useMemo(
    () => ["internal-shares", kind, targetId] as const,
    [kind, targetId],
  );

  const listShares = () => {
    switch (kind) {
      case "memo": return api.listMemoInternalShares(targetId);
      case "notebook": return api.listNotebookInternalShares(targetId);
      case "resource": return api.listResourceInternalShares(targetId);
      case "folder": return api.listFolderInternalShares(targetId);
    }
  };

  const grantShare = (userId: string) => {
    switch (kind) {
      case "memo": return api.createMemoInternalShare(targetId, { userId });
      case "notebook": return api.createNotebookInternalShare(targetId, { userId });
      case "resource": return api.createResourceInternalShare(targetId, { userId });
      case "folder": return api.createFolderInternalShare(targetId, { userId });
    }
  };

  const revokeShare = (userId: string) => {
    switch (kind) {
      case "memo": return api.revokeMemoInternalShare(targetId, userId);
      case "notebook": return api.revokeNotebookInternalShare(targetId, userId);
      case "resource": return api.revokeResourceInternalShare(targetId, userId);
      case "folder": return api.revokeFolderInternalShare(targetId, userId);
    }
  };

  const sharesQuery = useQuery<{ shares: InternalShareEntry[] }>({
    queryKey: sharesQueryKey,
    queryFn: listShares,
    enabled,
    retry: false,
  });
  const recipientsQuery = useQuery({
    queryKey: ["internal-share-recipients"] as const,
    queryFn: () => api.listInternalShareRecipients(),
    enabled,
    retry: false,
  });

  const grantMutation = useMutation<{ share: InternalShareEntry }, Error, string>({
    mutationFn: grantShare,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: sharesQueryKey });
    },
  });

  const revokeMutation = useMutation({
    mutationFn: revokeShare,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: sharesQueryKey });
    },
  });

  const shares = sharesQuery.data?.shares ?? [];
  const sharedUserIds = useMemo(
    () => new Set(shares.map((item) => item.targetUserId)),
    [shares],
  );

  const availableRecipients = useMemo(() => {
    const recipients = recipientsQuery.data?.recipients ?? [];
    const normalized = search.trim().toLocaleLowerCase();
    return recipients.filter((recipient) => {
      if (sharedUserIds.has(recipient.id)) return false;
      if (!normalized) return true;
      return (
        recipient.username.toLocaleLowerCase().includes(normalized) ||
        (recipient.displayName ?? "").toLocaleLowerCase().includes(normalized)
      );
    });
  }, [recipientsQuery.data?.recipients, search, sharedUserIds]);

  const busy =
    sharesQuery.isPending ||
    recipientsQuery.isPending ||
    grantMutation.isPending ||
    revokeMutation.isPending;

  const error =
    sharesQuery.error ||
    recipientsQuery.error ||
    grantMutation.error ||
    revokeMutation.error;

  return (
    <div className="space-y-4">
      <p className="text-xs leading-5 text-slate-600">
        {t(kind === "memo"
          ? "sharing.internalMemoHint"
          : kind === "notebook"
            ? "sharing.internalNotebookHint"
            : "sharing.internalAssetHint")}
      </p>

      <div className="space-y-2">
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

        {recipientsQuery.isPending ? (
          <div className="flex items-center justify-center py-4 text-slate-500" role="status">
            <LoaderCircle className="h-4 w-4 animate-spin" />
          </div>
        ) : (recipientsQuery.data?.recipients.length ?? 0) === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 px-3 py-2.5 text-xs text-slate-500">
            {t("sharing.internalNoRecipients")}
          </p>
        ) : availableRecipients.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 px-3 py-2.5 text-xs text-slate-500">
            {t("sharing.internalNoMatches")}
          </p>
        ) : (
          <ul className="max-h-40 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-card">
            {availableRecipients.map((recipient) => (
              <li
                key={recipient.id}
                className="flex items-center justify-between gap-2 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium text-slate-800">
                    {recipient.displayName || recipient.username}
                  </div>
                  {recipient.displayName && recipient.displayName !== recipient.username ? (
                    <div className="truncate text-[11px] text-slate-500">
                      @{recipient.username}
                    </div>
                  ) : null}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => grantMutation.mutate(recipient.id)}
                  className="h-7 shrink-0 gap-1 px-2.5 text-xs"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  {t("sharing.internalAddAction")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-2 border-t border-slate-100 pt-3">
        <div className="flex items-center gap-1.5 text-xs font-medium text-slate-700">
          <Users className="h-3.5 w-3.5 text-slate-500" />
          <span>{t("sharing.internalSharedUsersTitle")}</span>
        </div>

        {sharesQuery.isPending ? (
          <div className="flex items-center justify-center py-4 text-slate-500" role="status">
            <LoaderCircle className="h-4 w-4 animate-spin" />
          </div>
        ) : shares.length === 0 ? (
          <p className="text-xs text-slate-500">{t("sharing.internalEmpty")}</p>
        ) : (
          <ul className="max-h-44 divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 bg-card">
            {shares.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-xs font-medium text-slate-800">
                      {item.targetDisplayName || item.targetUsername}
                    </span>
                    <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                      {t("sharing.internalReadOnlyBadge")}
                    </span>
                  </div>
                  {item.targetDisplayName && item.targetDisplayName !== item.targetUsername ? (
                    <div className="truncate text-[11px] text-slate-500">
                      @{item.targetUsername}
                    </div>
                  ) : null}
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  aria-label={`${t("sharing.internalRevoke")} ${item.targetUsername}`}
                  onClick={() => revokeMutation.mutate(item.targetUserId)}
                  className="h-7 shrink-0 gap-1 px-2 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {t("sharing.internalRevoke")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {error ? (
        <p role="alert" className="text-xs text-rose-600">
          {t("sharing.internalShareFailed")}
        </p>
      ) : null}
    </div>
  );
};
