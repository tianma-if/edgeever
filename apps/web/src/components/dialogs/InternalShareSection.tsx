import type {
  InternalAssetShare,
  InternalMemoShare,
  InternalNotebookShare,
  InternalSharePermission,
} from "@edgeever/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Clock3,
  Eye,
  LoaderCircle,
  MapPin,
  MapPinOff,
  Pencil,
  Search,
  Settings2,
  ShieldCheck,
  UserMinus,
  UserPlus,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, ApiRequestError } from "@/lib/api";
import { ShareDialogViewStats } from "./ShareDialogFrame";
import { InternalShareSettingsFields } from "./InternalShareSettings";

type InternalShareEntry = InternalMemoShare | InternalNotebookShare | InternalAssetShare;
export type InternalShareKind = "memo" | "notebook" | "resource" | "folder";

export type InternalShareTarget = {
  key: string;
  kind: InternalShareKind;
  targetId: string;
  name?: string;
};

type BatchShares = Record<string, InternalShareEntry[]>;
type SharedUser = {
  id: string;
  username: string;
  displayName: string | null;
  entries: Array<{ target: InternalShareTarget; share: InternalShareEntry }>;
};

const listTargetShares = async (target: InternalShareTarget) => {
  switch (target.kind) {
    case "memo": return (await api.listMemoInternalShares(target.targetId)).shares;
    case "notebook": return (await api.listNotebookInternalShares(target.targetId)).shares;
    case "resource": return (await api.listResourceInternalShares(target.targetId)).shares;
    case "folder": return (await api.listFolderInternalShares(target.targetId)).shares;
  }
};

const toBatchTarget = (target: InternalShareTarget) => ({
  kind: target.kind,
  targetId: target.targetId,
});

const formatInternalDate = (value: string) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("/");
};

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
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [trackViews, setTrackViews] = useState(false);
  const [showLocation, setShowLocation] = useState(true);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editPermission, setEditPermission] = useState<InternalSharePermission>("read");
  const [editExpiresAt, setEditExpiresAt] = useState<string | null>(null);
  const [editTrackViews, setEditTrackViews] = useState(false);
  const [editShowLocation, setEditShowLocation] = useState(true);
  const [lastFeedback, setLastFeedback] = useState<{
    key: string;
    params?: Record<string, number>;
  } | null>(null);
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

  const invalidateShares = () => {
    void queryClient.invalidateQueries({ queryKey: ["internal-shares", "targets", targetSignature] });
    void queryClient.invalidateQueries({ queryKey: ["share-management"] });
  };

  const grantMutation = useMutation({
    mutationFn: (input: {
      mode: "add" | "update";
      userId: string;
      targets: InternalShareTarget[];
      permission: InternalSharePermission;
      expiresAt: string | null;
      trackViews: boolean;
      showLocation: boolean;
    }) => api.batchInternalShares({
      action: "grant",
      targets: input.targets.map(toBatchTarget),
      userId: input.userId,
      permission: input.permission,
      expiresAt: input.expiresAt,
      trackViews: input.trackViews,
      showLocation: input.showLocation,
    }),
    onMutate: () => setLastFeedback(null),
    onSuccess: (result, input) => {
      setLastFeedback(input.mode === "update"
        ? { key: "sharing.internalUpdateResult", params: { count: result.changed } }
        : { key: "sharing.internalBatchResult", params: { added: result.changed, skipped: result.skipped } });
      if (input.mode === "update") setEditingUserId(null);
      invalidateShares();
    },
  });

  const revokeMutation = useMutation({
    mutationFn: (input: { userId: string; targets: InternalShareTarget[] }) =>
      api.batchInternalShares({
        action: "revoke",
        targets: input.targets.map(toBatchTarget),
        userId: input.userId,
      }),
    onMutate: () => setLastFeedback(null),
    onSuccess: (result, input) => {
      setLastFeedback({ key: "sharing.internalBatchRevokeResult", params: { count: result.changed } });
      if (editingUserId === input.userId) setEditingUserId(null);
      invalidateShares();
    },
  });

  const sharedUsers = useMemo(() => {
    const byUser = new Map<string, SharedUser>();
    for (const [targetKey, shares] of Object.entries(sharesQuery.data ?? {})) {
      const target = targets.find((item) => item.key === targetKey);
      if (!target) continue;
      for (const share of shares) {
        const user = byUser.get(share.targetUserId) ?? {
          id: share.targetUserId,
          username: share.targetUsername,
          displayName: share.targetDisplayName,
          entries: [],
        };
        user.entries.push({ target, share });
        byUser.set(share.targetUserId, user);
      }
    }
    return [...byUser.values()].sort((first, second) => (
      (first.displayName || first.username).localeCompare(second.displayName || second.username)
    ));
  }, [sharesQuery.data, targets]);

  const sharedTargetKeysByUser = useMemo(() => {
    const coverage = new Map<string, Set<string>>();
    for (const user of sharedUsers) {
      coverage.set(user.id, new Set(user.entries.map((entry) => entry.target.key)));
    }
    return coverage;
  }, [sharedUsers]);

  const recipients = recipientsQuery.data?.recipients ?? [];
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const filteredRecipients = recipients.filter((recipient) => {
    const sharedTargetKeys = sharedTargetKeysByUser.get(recipient.id);
    if (targets.length > 0 && sharedTargetKeys?.size === targets.length) return false;
    if (!normalizedSearch) return true;
    return recipient.username.toLocaleLowerCase().includes(normalizedSearch)
      || (recipient.displayName ?? "").toLocaleLowerCase().includes(normalizedSearch);
  });
  const sharesLoading = targets.length > 0 && sharesQuery.isPending;
  const busy = sharesLoading || recipientsQuery.isPending || grantMutation.isPending || revokeMutation.isPending;
  const error = sharesQuery.error || recipientsQuery.error || grantMutation.error || revokeMutation.error;
  const expiryInvalid = [grantMutation.error, revokeMutation.error].some((item) => (
    item instanceof ApiRequestError && item.code === "share_expiry_invalid"
  ));

  const startEditing = (user: SharedUser) => {
    const permissionValues = new Set(user.entries.map((entry) => entry.share.permission));
    const expiryValues = new Set(user.entries.map((entry) => entry.share.expiresAt ?? ""));
    setEditPermission(permissionValues.size === 1 && permissionValues.has("download") ? "download" : "read");
    setEditExpiresAt(expiryValues.size === 1 ? (user.entries[0]?.share.expiresAt ?? null) : null);
    setEditTrackViews(user.entries.every((entry) => entry.share.trackViews));
    setEditShowLocation(user.entries.every((entry) => entry.share.showLocation));
    setEditingUserId(user.id);
    setLastFeedback(null);
  };

  const sharedUserSummary = (user: SharedUser) => {
    const permissions = new Set(user.entries.map((entry) => entry.share.permission));
    const expiries = new Set(user.entries.map((entry) => entry.share.expiresAt ?? ""));
    const tracking = new Set(user.entries.map((entry) => entry.share.trackViews));
    const locations = new Set(user.entries.map((entry) => entry.share.showLocation));
    const trackingState = tracking.size === 1
      ? (tracking.has(true) ? "tracked" : "untracked")
      : "mixed";
    const trackedEntries = user.entries.filter((entry) => entry.share.trackViews);
    const viewCount = trackedEntries.reduce((total, entry) => total + entry.share.viewCount, 0);
    const lastViewedAt = trackedEntries
      .map((entry) => entry.share.lastViewedAt)
      .filter((value): value is string => Boolean(value))
      .sort((first, second) => (
        (Date.parse(second) || 0) - (Date.parse(first) || 0)
      ))[0] ?? null;
    const permissionLabel = permissions.size === 1
      ? t([...permissions][0] === "download"
        ? "sharing.internalPermissionDownload"
        : "sharing.internalPermissionRead")
      : t("sharing.internalMixed");
    const expiryLabel = expiries.size === 1
      ? ([...expiries][0] ? formatInternalDate([...expiries][0]) : t("sharing.expiryNever"))
      : t("sharing.internalMixed");
    return {
      permissionLabel,
      expiryLabel,
      trackingState,
      viewCount,
      lastViewedAt,
      locationLabel: locations.size === 1
        ? (locations.has(true) ? t("sharing.locationVisibility") : t("sharing.locationHidden"))
        : t("sharing.internalMixed"),
      locationEnabled: locations.size === 1 && locations.has(true),
    };
  };

  return (
    <div className="space-y-3">
      {preview ? (
        <>
          {hint ? <p className="text-xs leading-5 text-slate-600">{hint}</p> : null}
          {preview}
        </>
      ) : null}

      <section className="overflow-hidden rounded-lg border border-slate-200 bg-card">
        <div className="flex items-center gap-1.5 px-3.5 pb-2 pt-2.5 text-[11px] font-semibold text-slate-500">
          <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t("sharing.internalSharedUsersTitle")}</span>
        </div>
        {sharesLoading ? (
          <div className="flex items-center justify-center px-3.5 pb-3.5 pt-1 text-slate-500" role="status">
            <LoaderCircle className="h-4 w-4 animate-spin" />
          </div>
        ) : sharedUsers.length === 0 ? (
          <p className="mx-3.5 mb-3.5 rounded-lg border border-dashed border-slate-200 px-3 py-2.5 text-xs text-slate-500">
            {t("sharing.internalEmpty")}
          </p>
        ) : (
          <div className="border-t border-slate-100">
            {sharedUsers.map((user) => {
              const summary = sharedUserSummary(user);
              const mutatingThisUser = revokeMutation.isPending && revokeMutation.variables?.userId === user.id;
              const editing = editingUserId === user.id;
              return (
                <div key={user.id} className="border-b border-slate-100 last:border-b-0">
                  <div className="flex items-start gap-2.5 px-3.5 py-3">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-medium text-slate-600">
                      {(user.displayName || user.username).slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="truncate text-xs font-semibold text-slate-800">
                          {user.displayName || user.username}
                        </span>
                        {user.displayName && user.displayName !== user.username ? (
                          <span className="truncate text-[11px] text-slate-500">@{user.username}</span>
                        ) : null}
                        <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] tabular-nums text-slate-500">
                          {user.entries.length}/{targets.length}
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <ShieldCheck className="h-3 w-3 shrink-0" />
                          {summary.permissionLabel}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Clock3 className="h-3 w-3 shrink-0" />
                          {summary.expiryLabel}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          {summary.locationEnabled
                            ? <MapPin className="h-3 w-3 shrink-0" />
                            : <MapPinOff className="h-3 w-3 shrink-0" />}
                          {summary.locationLabel}
                        </span>
                      </div>
                      <div className="mt-1">
                        {summary.trackingState === "mixed" ? (
                          <p className="inline-flex items-center gap-1.5 text-[11px] leading-5 text-slate-500">
                            <Eye className="h-3.5 w-3.5 shrink-0" />
                            {t("sharing.internalTrackingMixed")}
                          </p>
                        ) : (
                          <ShareDialogViewStats
                            trackViews={summary.trackingState === "tracked"}
                            viewCount={summary.viewCount}
                            lastViewedAt={summary.lastViewedAt}
                            formatDate={formatInternalDate}
                          />
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="h-7 w-7 text-slate-500"
                            disabled={busy}
                            aria-label={`${t("sharing.internalEditAction")} ${user.displayName || user.username}`}
                            aria-pressed={editing}
                            onClick={() => editing ? setEditingUserId(null) : startEditing(user)}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t("sharing.internalEditAction")}</TooltipContent>
                      </Tooltip>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            className="h-7 w-7 text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                            disabled={busy}
                            aria-label={`${t("sharing.internalRevoke")} ${user.displayName || user.username}`}
                            onClick={() => revokeMutation.mutate({ userId: user.id, targets })}
                          >
                            {mutatingThisUser
                              ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                              : <UserMinus className="h-3.5 w-3.5" />}
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>{t("sharing.internalRevoke")}</TooltipContent>
                      </Tooltip>
                    </div>
                  </div>

                  {editing ? (
                    <div className="mx-3.5 mb-3.5 space-y-3 rounded-lg border border-[var(--brand-green-border)] bg-[var(--brand-green-soft)] p-3.5">
                      <div className="space-y-1">
                        <h4 className="text-[13px] font-semibold text-slate-800">
                          {t("sharing.internalEditTitle", { name: user.displayName || user.username })}
                        </h4>
                        <p className="text-[11px] leading-4 text-slate-500">{t("sharing.internalEditHint")}</p>
                      </div>
                      <InternalShareSettingsFields
                        permission={editPermission}
                        onPermissionChange={setEditPermission}
                        expiresAt={editExpiresAt}
                        expiryExpired={Boolean(editExpiresAt && Date.parse(editExpiresAt) <= Date.now())}
                        expiryInvalid={expiryInvalid}
                        onExpiresAtChange={setEditExpiresAt}
                        trackViews={editTrackViews}
                        onTrackViewsChange={setEditTrackViews}
                        showLocation={editShowLocation}
                        onShowLocationChange={setEditShowLocation}
                        busy={busy}
                      />
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => setEditingUserId(null)}
                        >
                          {t("common.cancel")}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="brand"
                          disabled={busy}
                          onClick={() => grantMutation.mutate({
                            mode: "update",
                            userId: user.id,
                            targets: user.entries.map((entry) => entry.target),
                            permission: editPermission,
                            expiresAt: editExpiresAt,
                            trackViews: editTrackViews,
                            showLocation: editShowLocation,
                          })}
                        >
                          {grantMutation.isPending && editingUserId === user.id
                            ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                            : null}
                          {t("sharing.internalSaveSettings")}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {editingUserId === null ? (
        <>
          <section className="overflow-hidden rounded-lg border border-slate-200 bg-card">
            <div className="flex items-center gap-1.5 px-3.5 pb-2 pt-2.5 text-[11px] font-semibold text-slate-500">
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("sharing.internalNewRecipientTitle")}</span>
            </div>
            <div className="border-t border-slate-100 px-3.5 pb-3.5 pt-3">
              <InternalShareSettingsFields
                permission={permission}
                onPermissionChange={setPermission}
                expiresAt={expiresAt}
                expiryInvalid={expiryInvalid}
                onExpiresAtChange={setExpiresAt}
                trackViews={trackViews}
                onTrackViewsChange={setTrackViews}
                showLocation={showLocation}
                onShowLocationChange={setShowLocation}
                busy={busy}
              />
            </div>
          </section>

          <section className="space-y-2">
            <div className="flex items-center gap-1.5 px-0.5 text-xs font-medium text-slate-700">
              <UserPlus className="h-3.5 w-3.5 text-slate-500" />
              <span>{t("sharing.internalAddRecipientsTitle")}</span>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={t("sharing.internalSearchPlaceholder")}
                  aria-label={t("sharing.internalSearchPlaceholder")}
                  className="h-9 rounded-full border-slate-200 bg-card pl-8 text-xs shadow-none"
                />
              </div>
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
              <div className="overflow-hidden rounded-lg border border-slate-200 bg-card">
                {filteredRecipients.map((recipient) => {
                  const sharedTargetKeys = sharedTargetKeysByUser.get(recipient.id) ?? new Set<string>();
                  const sharedCount = sharedTargetKeys.size;
                  const partiallyShared = sharedCount > 0;
                  const sharingThisRecipient = grantMutation.isPending && grantMutation.variables?.userId === recipient.id;
                  const actionLabel = partiallyShared
                    ? t("sharing.internalCompleteAction")
                    : t("sharing.internalAddAction");
                  return (
                    <div
                      key={recipient.id}
                      className="flex items-center gap-3 border-b border-slate-100 px-3 py-2.5 last:border-b-0"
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
                          const missingTargets = targets.filter((target) => !sharedTargetKeys.has(target.key));
                          grantMutation.mutate({
                            mode: "add",
                            userId: recipient.id,
                            targets: missingTargets,
                            permission,
                            expiresAt,
                            trackViews,
                            showLocation,
                          });
                        }}
                        className="h-8 shrink-0 gap-1 px-2.5 text-xs"
                      >
                        {sharingThisRecipient
                          ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                          : <UserPlus className="h-3.5 w-3.5" />}
                        {actionLabel}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      ) : null}

      {lastFeedback ? (
        <p className="px-0.5 text-xs leading-5 text-[var(--brand-green-text)]" role="status">
          {t(lastFeedback.key, lastFeedback.params)}
        </p>
      ) : null}
      {error ? (
        <p className="px-0.5 text-xs leading-5 text-rose-600" role="alert">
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
