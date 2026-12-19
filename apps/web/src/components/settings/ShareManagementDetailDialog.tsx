import { useQuery } from "@tanstack/react-query";
import {
  Ban,
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Info,
  Link2,
  LoaderCircle,
  LockKeyhole,
  Paperclip,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { generateSharePassword, isValidShareAddress, isValidSharePassword, SHARE_ADDRESS_MAX_LENGTH, SHARE_PASSWORD_MAX_LENGTH, type ShareManagementRecord } from "@edgeever/shared";
import { AppConfirmDialog, ShareRevokeConfirmDialog, useRevokeConfirm } from "@/components/dialogs/ConfirmDialogs";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import { useCopyFeedback } from "@/lib/use-copy-feedback";
import { ShareDialogSettingSwitch, ShareDialogViewStats } from "../dialogs/ShareDialogFrame";
import { InternalShareSettingsFields } from "../dialogs/InternalShareSettings";
import { ShareExpiryControls } from "../dialogs/ShareExpiryControls";
import { ShareQrCode } from "../dialogs/ShareQrCode";
import {
  SHARE_METHOD_LABEL,
  SHARE_PERMISSION_LABEL,
  SHARE_STATUS_LABEL,
  absoluteShareUrl,
  copyValueForRecord,
  displayPersonName,
  formatShareDate,
} from "./share-management-utils";

type Feedback = (message: string, tone?: "success" | "error") => void;

const FieldHelp = ({ content }: { content: string }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <button type="button" className="esm-manage-help" aria-label={content}>
        <Info className="esm-icon esm-icon-xs" />
      </button>
    </TooltipTrigger>
    <TooltipContent side="top" className="whitespace-nowrap">{content}</TooltipContent>
  </Tooltip>
);

const LinkRow = ({
  label,
  help,
  url,
  onCopy,
  onOpen,
  openLabel: openLabelProp,
  emphasis = "primary",
}: {
  label: string;
  help?: string;
  url: string;
  onCopy: () => Promise<boolean>;
  onOpen: () => void;
  openLabel?: string;
  emphasis?: "primary" | "secondary";
}) => {
  const { state: copyState, copy: runCopy } = useCopyFeedback(2200);
  const { t } = useTranslation();
  const openLabel = openLabelProp ?? t("sharing.open");
  const copied = copyState === "copied";
  const copy = () => runCopy(onCopy);

  return (
    <div className={cn("esm-manage-field esm-manage-link-row", emphasis === "secondary" && "is-secondary")}>
      <span className="esm-manage-label-line">
        <span>{label}</span>
        {help ? <FieldHelp content={help} /> : null}
      </span>
      <div className="esm-manage-link-field">
        <Link2 className="esm-icon esm-icon-xs esm-manage-link-icon" aria-hidden="true" />
        <span className="esm-manage-link-value" aria-label={`${label}: ${url}`}>{url}</span>
        <div className="esm-manage-link-actions">
          {copied ? <span className="esm-manage-link-copied" aria-live="polite">{t("common.copied")}</span> : null}
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" className="esm-manage-link-action" aria-label={t("shareManagement.detail.copyAria", { label })} onClick={() => void copy()}>
                {copied ? <Check className="esm-icon esm-icon-xs" /> : <Copy className="esm-icon esm-icon-xs" />}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" className="whitespace-nowrap">{t("sharing.copy")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" className="esm-manage-link-action" aria-label={openLabel} onClick={onOpen}>
                <ExternalLink className="esm-icon esm-icon-xs" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" className="whitespace-nowrap">{openLabel}</TooltipContent>
          </Tooltip>
        </div>
      </div>
    </div>
  );
};

const Section = ({ title, children, aside }: {
  title: string;
  children: ReactNode;
  aside?: ReactNode;
}) => (
  <section className="esm-dialog-section">
    <div className="esm-dialog-section-header">
      <h3 className="esm-dialog-section-title">{title}</h3>
      {aside}
    </div>
    {children}
  </section>
);

const DetailRow = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="esm-dialog-detail-row">
    <dt className="text-slate-500">{label}</dt>
    <dd className="min-w-0 break-words text-slate-800">{children}</dd>
  </div>
);

const recordTypeLabel = (record: ShareManagementRecord, t: (key: string) => string) => {
  if (record.kind === "note") return t("shareManagement.detail.typeNote");
  if (record.kind === "notebook") return t("shareManagement.detail.typeNotebook");
  if (record.assetType === "folder") return t("shareManagement.detail.typeAssetFolder");
  if (record.assetType === "image") return t("shareManagement.detail.typeImage");
  return t("shareManagement.detail.typeFile");
};

const PasswordEditor = ({
  value,
  onChange,
  revealed,
  onRevealedChange,
}: {
  value: string;
  onChange: (value: string) => void;
  revealed: boolean;
  onRevealedChange: (revealed: boolean) => void;
}) => {
  const { t } = useTranslation();
  return (
    <div className="esm-manage-password-input">
      <input
        type={revealed ? "text" : "password"}
        value={value}
        maxLength={SHARE_PASSWORD_MAX_LENGTH}
        autoComplete="off"
        spellCheck={false}
        placeholder={t("shareManagement.detail.passwordUnset")}
        className="esm-manage-input font-mono"
        onChange={(event) => onChange(event.target.value)}
      />
      <button
        type="button"
        className="esm-inline-icon-button esm-manage-password-toggle"
        disabled={!value}
        aria-label={revealed ? t("sharing.passwordHide") : t("sharing.passwordReveal")}
        aria-pressed={revealed}
        onClick={() => onRevealedChange(!revealed)}
      >
        {revealed ? <EyeOff className="esm-icon esm-icon-xs" /> : <Eye className="esm-icon esm-icon-xs" />}
      </button>
    </div>
  );
};

export const ShareManagementDetailDialog = ({
  record,
  direction,
  open,
  onOpenChange,
  onChanged,
  onCancel,
  onDelete,
  onDownload,
  onTransfer,
  onFeedback,
}: {
  record: ShareManagementRecord | null;
  direction: "outgoing" | "incoming";
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged: () => Promise<void> | void;
  onCancel: (record: ShareManagementRecord) => Promise<void>;
  onDelete: (record: ShareManagementRecord) => void;
  onDownload: (record: ShareManagementRecord) => Promise<void>;
  onTransfer: (record: ShareManagementRecord) => Promise<void>;
  onFeedback: Feedback;
}) => {
  const [recipientIds, setRecipientIds] = useState<string[]>([]);
  const [permission, setPermission] = useState<"read" | "download">("read");
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [passwordRevealed, setPasswordRevealed] = useState(false);
  const [slug, setSlug] = useState("");
  const { t } = useTranslation();
  const [recipientSearch, setRecipientSearch] = useState("");
  const [trackViews, setTrackViews] = useState(false);
  const [showLocation, setShowLocation] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyAction, setBusyAction] = useState<
    "cancel" | "download" | "transfer" | "save-address" | "reset-address" | "update-password" | "remove-password" | null
  >(null);
  const [resetAddressOpen, setResetAddressOpen] = useState(false);
  const revokeConfirm = useRevokeConfirm({
    isWorking: busyAction === "cancel",
    onConfirm: (close) => {
      if (!record) return;
      void (async () => {
        setBusyAction("cancel");
        try {
          await onCancel(record);
          close();
          onOpenChange(false);
        } catch {
          // The owning management card reports cancellation failures.
        } finally {
          setBusyAction(null);
        }
      })();
    },
  });

  useEffect(() => {
    if (!record) return;
    setRecipientIds(record.recipients.map((recipient) => recipient.id));
    setPermission(record.permission);
    setExpiresAt(record.expiresAt);
    setPassword(record.password ?? "");
    setPasswordRevealed(false);
    setSlug(record.customCode ?? "");
    setRecipientSearch("");
    setTrackViews(record.trackViews);
    setShowLocation(record.showLocation);
    revokeConfirm.reset();
  }, [record]);

  const recipientsQuery = useQuery({
    queryKey: ["internal-share-recipients"],
    queryFn: () => api.listInternalShareRecipients(),
    enabled: open && direction === "outgoing" && record?.method === "internal",
    retry: false,
  });
  const availableRecipients = useMemo(() => {
    const query = recipientSearch.trim().toLocaleLowerCase();
    return (recipientsQuery.data?.recipients ?? []).filter((recipient) => {
      if (recipientIds.includes(recipient.id)) return false;
      if (!query) return true;
      return recipient.username.toLocaleLowerCase().includes(query)
        || (recipient.displayName ?? "").toLocaleLowerCase().includes(query);
    });
  }, [recipientIds, recipientSearch, recipientsQuery.data?.recipients]);

  if (!record) return null;
  const recipientCatalog = new Map<string, { id: string; username: string; displayName: string | null }>();
  for (const recipient of recipientsQuery.data?.recipients ?? []) recipientCatalog.set(recipient.id, recipient);
  for (const recipient of record.recipients) recipientCatalog.set(recipient.id, recipient);
  const selectedRecipients = recipientIds.flatMap((id) => {
    const recipient = recipientCatalog.get(id);
    return recipient ? [recipient] : [];
  });
  const shareUrl = absoluteShareUrl(record.link);
  const rawUrl = absoluteShareUrl(record.rawLink);
  const rawLabel = record.kind === "note" ? t("sharing.rawTextLinkLabel") : t("sharing.rawFileLinkLabel");
  const rawOpenLabel = record.kind === "note" ? t("sharing.openRawText") : t("sharing.openRawFile");
  const incoming = direction === "incoming";
  const normalizedSlug = slug.trim().toLowerCase();
  const currentSlug = (record.customCode ?? "").trim().toLowerCase();
  const slugChanged = normalizedSlug !== currentSlug;
  const slugInvalid = normalizedSlug !== "" && slugChanged && !isValidShareAddress(normalizedSlug);
  const canSaveAddress = slugChanged && !slugInvalid;
  const canExport = record.status === "valid" && record.canDownload;
  const canSaveSettings = record.method === "public" || recipientIds.length > 0;
  const downloadLabel = record.kind === "note"
    ? t("shareManagement.actions.downloadMarkdown")
    : record.kind === "notebook"
      ? t("shareManagement.actions.downloadZip")
      : t("shareManagement.actions.download");

  const updatePassword = async (passwordProtected: boolean, nextPassword?: string) => {
    if (passwordProtected && (!nextPassword || !isValidSharePassword(nextPassword))) {
      onFeedback(t("shareManagement.detail.passwordRule"), "error");
      return;
    }
    setBusyAction(passwordProtected ? "update-password" : "remove-password");
    try {
      if (record.kind === "note") {
        await api.updateMemoShare(record.contentId, {
          passwordProtected,
          ...(passwordProtected && nextPassword ? { password: nextPassword } : {}),
        });
      } else if (record.kind === "asset") {
        await api.updateAssetShare(record.shareId, {
          passwordProtected,
          ...(passwordProtected && nextPassword ? { password: nextPassword } : {}),
        });
      } else {
        await api.updateNotebookShare(record.contentId, {
          passwordProtected,
          ...(passwordProtected && nextPassword ? { password: nextPassword } : {}),
        });
      }
      if (!passwordProtected) {
        setPassword("");
        setPasswordRevealed(false);
      }
      await onChanged();
      onFeedback(passwordProtected ? t("shareManagement.detail.passwordUpdated") : t("shareManagement.detail.passwordRemoved"));
    } catch {
      onFeedback(passwordProtected ? t("shareManagement.detail.passwordUpdateFailed") : t("shareManagement.detail.passwordRemoveFailed"), "error");
    } finally {
      setBusyAction(null);
    }
  };

  const saveAddress = async (value: string) => {
    if (slugInvalid) {
      onFeedback(t("sharing.customSlugInvalid"), "error");
      return;
    }
    if (!slugChanged) return;
    setBusyAction("save-address");
    try {
      const next = value.trim();
      if (record.kind === "note") {
        await api.updateMemoShare(record.contentId, { slug: next || null });
      } else if (record.kind === "asset") {
        await api.updateAssetShare(record.shareId, { code: next || null });
      } else {
        const current = await api.getNotebookShare(record.contentId);
        if (!current.share) throw new Error("Notebook share not found");
        await api.updateNotebookSite(record.contentId, {
          siteSlug: next || null,
          settings: current.share.siteSettings ?? {},
        });
      }
      setSlug(next);
      await onChanged();
      onFeedback(next ? t("shareManagement.detail.slugSaved") : t("shareManagement.detail.slugReset"));
    } catch {
      onFeedback(t("shareManagement.detail.slugSaveFailed"), "error");
    } finally {
      setBusyAction(null);
      setResetAddressOpen(false);
    }
  };

  const savePublic = async () => {
    setSaving(true);
    try {
      if (record.kind === "note") {
        await api.updateMemoShare(record.contentId, { expiresAt, trackViews });
      } else if (record.kind === "asset") {
        await api.updateAssetShare(record.shareId, { expiresAt, trackViews });
      } else {
        await api.updateNotebookShare(record.contentId, { expiresAt, trackViews });
      }
      await onChanged();
      onFeedback(t("shareManagement.detail.settingsSaved"));
      onOpenChange(false);
    } catch {
      onFeedback(t("shareManagement.detail.settingsSaveFailed"), "error");
    } finally {
      setSaving(false);
    }
  };

  const saveInternal = async () => {
    if (recipientIds.length === 0) {
      onFeedback(t("shareManagement.detail.keepOneRecipientOrRevoke"), "error");
      return;
    }
    setSaving(true);
    try {
      await api.updateInternalShareManagement(record.kind, record.contentId, {
        recipientIds,
        permission,
        expiresAt,
        trackViews,
        showLocation,
      });
      await onChanged();
      onFeedback(t("shareManagement.detail.internalSaved"));
      onOpenChange(false);
    } catch {
      onFeedback(t("shareManagement.detail.internalSaveFailed"), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="esm-dialog esm-management-dialog" showCloseButton={false} aria-describedby={undefined}>
        <DialogHeader className="esm-dialog-header">
          <div className="esm-dialog-heading">
            <DialogTitle className="esm-dialog-title">
              {incoming ? t("shareManagement.detail.incomingTitle") : t("shareManagement.actions.manageShare")}
            </DialogTitle>
            <DialogDescription className="esm-dialog-subtitle">
              {incoming
                ? t("shareManagement.detail.from", { name: displayPersonName(record.owner) || "-" })
                : `${t(SHARE_METHOD_LABEL[record.method])} · ${recordTypeLabel(record, t)}`}
            </DialogDescription>
          </div>
          <DialogClose asChild>
            <button type="button" className="esm-button icon-only subtle" aria-label={t("shareManagement.detail.closeAria")}>
              <X className="esm-icon" />
            </button>
          </DialogClose>
        </DialogHeader>

        <div className="esm-dialog-body">
          {incoming ? (
            <>
              <Section title={t("shareManagement.detail.sectionContentLocation")}>
                <dl className="esm-dialog-detail-list">
                  <DetailRow label={t("shareManagement.detail.labelType")}>{recordTypeLabel(record, t)}</DetailRow>
                  <DetailRow label={t("shareManagement.detail.labelSourcePath")}>
                    {record.showLocation ? (record.path || "-") : (
                      <span className="inline-flex items-center gap-1.5 text-slate-500">
                        <EyeOff className="esm-icon esm-icon-xs" />
                        {t("sharing.locationHidden")}
                      </span>
                    )}
                  </DetailRow>
                </dl>
              </Section>
              <Section title={t("shareManagement.detail.sectionShareSource")}>
                <dl className="esm-dialog-detail-list">
                  <DetailRow label={t("shareManagement.detail.labelOwner")}>{displayPersonName(record.owner) || "-"}</DetailRow>
                  <DetailRow label={t("shareManagement.detail.labelMethod")}>{t(SHARE_METHOD_LABEL[record.method])}</DetailRow>
                  <DetailRow label={t("shareManagement.detail.labelSharedAt")}>{formatShareDate(record.createdAt, t)}</DetailRow>
                </dl>
              </Section>
              <Section
                title={t("shareManagement.detail.sectionMyAccess")}
                aside={<span className={cn("esm-status-badge", record.status)}>{t(SHARE_STATUS_LABEL[record.status])}</span>}
              >
                <dl className="esm-dialog-detail-list">
                  <DetailRow label={t("shareManagement.detail.labelPermission")}>{t(SHARE_PERMISSION_LABEL[record.permission])}</DetailRow>
                  <DetailRow label={t("shareManagement.detail.labelExpiry")}>{formatShareDate(record.expiresAt, t)}</DetailRow>
                </dl>
                <p className="esm-dialog-warning">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    {record.kind === "notebook"
                      ? t("shareManagement.detail.removeNotebookDescription")
                      : t("shareManagement.detail.removeDirectDescription")}
                  </span>
                </p>
              </Section>
            </>
          ) : (
            <>
              <Section title={t("shareManagement.detail.sectionContentInfo")}>
                <dl className="esm-dialog-detail-list">
                  <DetailRow label={t("shareManagement.detail.labelContent")}>{record.title}</DetailRow>
                  <DetailRow label={t("shareManagement.detail.labelType")}>{recordTypeLabel(record, t)}</DetailRow>
                  <DetailRow label={t("shareManagement.detail.labelSourcePath")}>{record.path || "-"}</DetailRow>
                  <DetailRow label={t("shareManagement.detail.labelSharedAt")}>{formatShareDate(record.createdAt, t)}</DetailRow>
                </dl>
              </Section>
              {record.method === "public" ? (
                <Section
                  title={t("shareManagement.detail.sectionPublicLink")}
                  aside={<span className={cn("esm-status-badge", record.status)}>{t(SHARE_STATUS_LABEL[record.status])}</span>}
                >
              <div className="esm-manage-form">
                <LinkRow
                  label={t("sharing.currentLinkLabel")}
                  url={shareUrl}
                  onOpen={() => window.open(shareUrl, "_blank", "noopener,noreferrer")}
                  onCopy={() => copyTextToClipboard(copyValueForRecord(record, t)).then((copied) => {
                    if (!copied) onFeedback(t("shareManagement.clipboardBlocked"), "error");
                    return copied;
                  })}
                />

                {rawUrl ? (
                  <LinkRow
                    label={rawLabel}
                    help={t("shareManagement.detail.rawLinkHelp")}
                    url={rawUrl}
                    onOpen={() => window.open(rawUrl, "_blank", "noopener,noreferrer")}
                    openLabel={rawOpenLabel}
                    emphasis="secondary"
                    onCopy={() => copyTextToClipboard(rawUrl).then((ok) => {
                      if (!ok) onFeedback(t("shareManagement.clipboardBlocked"), "error");
                      return ok;
                    })}
                  />
                ) : null}

                <div className="esm-manage-field">
                  <span className="esm-manage-label-line"><span>{t("sharing.customSlugLabel")}</span><FieldHelp content={t("shareManagement.detail.slugHelp")} /></span>
                  <div className="esm-manage-control-line esm-manage-sync-row">
                    <input
                      value={slug}
                      placeholder={t("shareManagement.detail.slugPlaceholder")}
                      maxLength={SHARE_ADDRESS_MAX_LENGTH}
                      aria-invalid={slugInvalid}
                      className="esm-manage-input esm-manage-equal-input font-mono"
                      onChange={(event) => setSlug(event.target.value.trim())}
                    />
                    <div className="esm-manage-sync-actions">
                      <button type="button" className="esm-button" disabled={!canSaveAddress || busyAction !== null || saving} onClick={() => void saveAddress(slug)}>
                        <Check className="esm-icon esm-icon-xs" />{t("sharing.customSlugSave")}
                      </button>
                      <button type="button" className="esm-button" disabled={!record.customCode || busyAction !== null || saving} onClick={() => setResetAddressOpen(true)}>
                        <RefreshCw className="esm-icon esm-icon-xs" />{t("shareManagement.detail.resetSlug")}
                      </button>
                    </div>
                  </div>
                  {slugInvalid ? (
                    <p className="text-[11px] leading-4 text-rose-600" role="alert">{t("sharing.customSlugInvalid")}</p>
                  ) : (
                    <p className="text-[11px] leading-4 text-slate-500">{t("sharing.customSlugHint")}</p>
                  )}
                </div>

                <div className="esm-manage-divider" />

                <div className="esm-manage-field">
                  <div className="esm-manage-switch-row">
                    <span className="esm-manage-label-line"><LockKeyhole className="esm-icon esm-icon-xs" /><span>{t("sharing.passwordLabel")}</span><FieldHelp content={t("shareManagement.detail.passwordHelp")} /></span>
                    <span className={cn("esm-status-badge", password ? "valid" : "expired")}>{password ? t("shareManagement.state.enabled") : t("shareManagement.state.disabled")}</span>
                  </div>
                  <div className="esm-manage-control-line esm-manage-sync-row">
                    <PasswordEditor
                      value={password}
                      onChange={setPassword}
                      revealed={passwordRevealed}
                      onRevealedChange={setPasswordRevealed}
                    />
                    <div className="esm-manage-sync-actions">
                      <button
                        type="button"
                        className="esm-button"
                        disabled={busyAction !== null || saving}
                        onClick={() => {
                          setPassword(generateSharePassword());
                          setPasswordRevealed(true);
                        }}
                      >
                        <RefreshCw className="esm-icon esm-icon-xs" />{t("shareManagement.detail.generatePassword")}
                      </button>
                      <button type="button" className="esm-button" disabled={!password || busyAction !== null || saving} onClick={() => void updatePassword(true, password)}>{t("shareManagement.detail.updatePassword")}</button>
                      <button type="button" className="esm-button danger" disabled={!record.passwordProtected || busyAction !== null || saving} onClick={() => void updatePassword(false)}>{t("shareManagement.detail.removePassword")}</button>
                    </div>
                  </div>
                </div>

                <ShareExpiryControls
                  expiresAt={expiresAt}
                  expired={Boolean(expiresAt && Date.parse(expiresAt) <= Date.now())}
                  busy={saving || busyAction !== null}
                  invalid={false}
                  onChange={setExpiresAt}
                />

                <div className="esm-manage-field">
                  <ShareDialogSettingSwitch
                    icon={trackViews ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                    label={t("sharing.trackViews")}
                    hint={t("sharing.trackViewsHint")}
                    checked={trackViews}
                    disabled={saving || busyAction !== null}
                    onCheckedChange={setTrackViews}
                  />
                  <ShareDialogViewStats
                    trackViews={trackViews}
                    viewCount={record.viewCount}
                    lastViewedAt={record.lastViewedAt}
                  />
                </div>

                <div className="esm-qr-setting">
                  <div className="esm-qr-setting-head">
                    <span className="esm-manage-label-line"><strong>{t("shareManagement.detail.qrTitle")}</strong><FieldHelp content={password ? t("shareManagement.detail.qrHelpWithPassword") : t("shareManagement.detail.qrHelp")} /></span>
                    <span className={cn("esm-status-badge", password ? "expired" : "valid")}>{password ? t("shareManagement.detail.qrNeedsPassword") : t("shareManagement.detail.qrAvailable")}</span>
                  </div>
                  {password ? (
                    <div className="esm-qr-unavailable"><LockKeyhole className="esm-icon esm-icon-xs" /><span>{t("shareManagement.detail.qrUnavailable")}</span></div>
                  ) : (
                    <ShareQrCode url={shareUrl} hint={t("shareManagement.detail.qrHint")} embedded />
                  )}
                </div>
              </div>
                </Section>
              ) : (
                <Section
                  title={t("shareManagement.detail.sectionInternal")}
                  aside={<span className={cn("esm-status-badge", record.status)}>{t(SHARE_STATUS_LABEL[record.status])}</span>}
                >
              <div className="esm-manage-form">
                <div className="esm-manage-field">
                  <span>{t("shareManagement.detail.sharedWith")}</span>
                  <div className="esm-chip-list">
                    {selectedRecipients.map((recipient) => (
                      <span key={recipient.id} className="esm-person-chip">
                        <span className="esm-avatar">{displayPersonName(recipient).slice(0, 1)}</span>
                        {displayPersonName(recipient)}
                        <button
                          type="button"
                          disabled={saving || busyAction !== null}
                          aria-label={t("shareManagement.detail.removeRecipientAria", { name: displayPersonName(recipient) })}
                          onClick={() => setRecipientIds((current) => current.filter((id) => id !== recipient.id))}
                        >
                          <X className="esm-icon esm-icon-xs" />
                        </button>
                      </span>
                    ))}
                    {selectedRecipients.length === 0 ? <span className="esm-dialog-section-copy">{t("shareManagement.detail.keepOneRecipient")}</span> : null}
                  </div>
                </div>
                <label className="esm-manage-field">
                  <span>{t("shareManagement.detail.addRecipient")}</span>
                  <input
                    type="search"
                    value={recipientSearch}
                    placeholder={t("shareManagement.detail.recipientSearchPlaceholder")}
                    className="esm-manage-input"
                    onChange={(event) => setRecipientSearch(event.target.value)}
                  />
                  <div className="esm-recipient-candidate-list">
                    {recipientsQuery.isPending ? (
                      <div className="esm-recipient-candidate"><span className="esm-dialog-section-copy">{t("shareManagement.detail.loadingRecipients")}</span></div>
                    ) : availableRecipients.length === 0 ? (
                      <div className="esm-recipient-candidate"><span className="esm-dialog-section-copy">{t("shareManagement.detail.noRecipientsToAdd")}</span></div>
                    ) : availableRecipients.map((recipient) => (
                      <div key={recipient.id} className="esm-recipient-candidate">
                        <span className="esm-recipient-candidate-name"><strong>{displayPersonName(recipient)}</strong><span>@{recipient.username}</span></span>
                        <button type="button" className="esm-button" disabled={saving || busyAction !== null} onClick={() => setRecipientIds((current) => [...current, recipient.id])}>
                          <UserPlus className="esm-icon esm-icon-xs" />{t("shareManagement.detail.add")}
                        </button>
                      </div>
                    ))}
                  </div>
                </label>
                <div className="esm-manage-field">
                  <ShareDialogViewStats
                    trackViews={trackViews}
                    viewCount={record.viewCount}
                    lastViewedAt={record.lastViewedAt}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5 shrink-0" />
                      {t("shareManagement.detail.recipientCount", { count: recipientIds.length })}
                    </span>
                  </ShareDialogViewStats>
                </div>
                <InternalShareSettingsFields
                  permission={permission}
                  onPermissionChange={setPermission}
                  expiresAt={expiresAt}
                  expiryExpired={Boolean(expiresAt && Date.parse(expiresAt) <= Date.now())}
                  expiryInvalid={false}
                  onExpiresAtChange={setExpiresAt}
                  trackViews={trackViews}
                  onTrackViewsChange={setTrackViews}
                  showLocation={showLocation}
                  onShowLocationChange={setShowLocation}
                  busy={saving || busyAction !== null}
                />
              </div>
                </Section>
              )}
            </>
          )}
        </div>

        <footer className={cn("esm-dialog-footer esm-footer-fill", incoming && "is-incoming")}>
          {incoming ? (
            <>
              <button type="button" className="esm-button danger" onClick={() => onDelete(record)}><Trash2 className="esm-icon esm-icon-xs" />{t("shareManagement.actions.deleteRecord")}</button>
              <div className="esm-footer-fill-group flex flex-wrap gap-2">
                <button type="button" className="esm-button" disabled={!canExport || busyAction !== null} onClick={() => void (async () => { setBusyAction("download"); try { await onDownload(record); } finally { setBusyAction(null); } })()}>
                  {busyAction === "download" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Download className="esm-icon esm-icon-xs" />}{downloadLabel}
                </button>
                <button type="button" className="esm-button primary" disabled={!canExport || busyAction !== null} onClick={() => void (async () => { setBusyAction("transfer"); try { await onTransfer(record); } finally { setBusyAction(null); } })()}>
                  {busyAction === "transfer" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Paperclip className="esm-icon esm-icon-xs" />}{t("shareManagement.actions.transfer")}
                </button>
              </div>
            </>
          ) : (
            <>
              <button type="button" className="esm-button danger" disabled={saving || busyAction !== null} onClick={revokeConfirm.request}>
                {busyAction === "cancel" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Ban className="esm-icon esm-icon-xs" />}{t("sharing.revoke")}
              </button>
              <button type="button" className="esm-button primary" disabled={saving || !canSaveSettings} onClick={() => void (record.method === "public" ? savePublic() : saveInternal())}>
                {saving ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Check className="esm-icon esm-icon-xs" />}{t("shareManagement.detail.saveSettings")}
              </button>
            </>
          )}
        </footer>
        {resetAddressOpen ? (
          <AppConfirmDialog
            title={t("shareManagement.detail.resetSlug")}
            description={t("shareManagement.detail.resetSlugDescription")}
            confirmLabel={t("shareManagement.detail.confirmReset")}
            isWorking={busyAction === "save-address"}
            onCancel={() => { if (busyAction !== "save-address") setResetAddressOpen(false); }}
            onConfirm={() => void saveAddress("")}
          />
        ) : null}
        {revokeConfirm.open ? (
          <ShareRevokeConfirmDialog
            isWorking={revokeConfirm.isWorking}
            onCancel={revokeConfirm.cancel}
            onConfirm={revokeConfirm.confirm}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
};
