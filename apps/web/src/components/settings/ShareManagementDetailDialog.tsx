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
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { generateSharePassword, isValidShareAddress, isValidSharePassword, SHARE_ADDRESS_MAX_LENGTH, SHARE_PASSWORD_MAX_LENGTH, type ShareManagementRecord } from "@edgeever/shared";
import { AppConfirmDialog, ShareRevokeConfirmDialog } from "@/components/dialogs/ConfirmDialogs";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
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
  openLabel = "打开分享页",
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
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  const copy = async () => {
    const ok = await onCopy();
    if (!ok) return;
    setCopied(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 2200);
  };

  return (
    <div className={cn("esm-manage-field esm-manage-link-row", emphasis === "secondary" && "is-secondary")}>
      <span className="esm-manage-label-line">
        <span>{label}</span>
        {help ? <FieldHelp content={help} /> : null}
      </span>
      <div className="esm-manage-link-field">
        <Link2 className="esm-icon esm-icon-xs esm-manage-link-icon" aria-hidden="true" />
        <span className="esm-manage-link-value" aria-label={`${label}：${url}`}>{url}</span>
        <div className="esm-manage-link-actions">
          {copied ? <span className="esm-manage-link-copied" aria-live="polite">已复制</span> : null}
          <Tooltip>
            <TooltipTrigger asChild>
              <button type="button" className="esm-manage-link-action" aria-label={`复制${label}`} onClick={() => void copy()}>
                {copied ? <Check className="esm-icon esm-icon-xs" /> : <Copy className="esm-icon esm-icon-xs" />}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top" className="whitespace-nowrap">复制链接</TooltipContent>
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

const recordTypeLabel = (record: ShareManagementRecord) => {
  if (record.kind === "note") return "笔记";
  if (record.kind === "notebook") return "笔记本";
  if (record.assetType === "folder") return "附件文件夹";
  if (record.assetType === "image") return "图片附件";
  return "文件附件";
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
  return (
    <div className="esm-manage-password-input">
      <input
        type={revealed ? "text" : "password"}
        value={value}
        maxLength={SHARE_PASSWORD_MAX_LENGTH}
        autoComplete="off"
        spellCheck={false}
        placeholder="未设置密码"
        className="esm-manage-input font-mono"
        onChange={(event) => onChange(event.target.value)}
      />
      <button
        type="button"
        className="esm-inline-icon-button esm-manage-password-toggle"
        disabled={!value}
        aria-label={revealed ? "隐藏密码" : "显示密码"}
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
  const [cancelShareOpen, setCancelShareOpen] = useState(false);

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
    setCancelShareOpen(false);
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
  const rawLabel = record.kind === "note" ? "原始文本链接" : "原始文件链接";
  const rawOpenLabel = record.kind === "note" ? "查看原始文本" : "查看原始文件";
  const incoming = direction === "incoming";
  const normalizedSlug = slug.trim().toLowerCase();
  const currentSlug = (record.customCode ?? "").trim().toLowerCase();
  const slugChanged = normalizedSlug !== currentSlug;
  const slugInvalid = normalizedSlug !== "" && slugChanged && !isValidShareAddress(normalizedSlug);
  const canSaveAddress = slugChanged && !slugInvalid;
  const canExport = record.status === "valid" && record.canDownload;
  const canSaveSettings = record.method === "public" || recipientIds.length > 0;
  const downloadLabel = record.kind === "note"
    ? "下载 Markdown"
    : record.kind === "notebook"
      ? "下载 ZIP"
      : "下载";

  const updatePassword = async (passwordProtected: boolean, nextPassword?: string) => {
    if (passwordProtected && (!nextPassword || !isValidSharePassword(nextPassword))) {
      onFeedback("密码需为 4–64 位，仅限字母、数字和 - _ . ! @ # $ % & *，不含空格", "error");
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
      onFeedback(passwordProtected ? "访问密码已更新" : "访问密码已移除");
    } catch {
      onFeedback(passwordProtected ? "访问密码更新失败" : "访问密码移除失败", "error");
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
      onFeedback(next ? "自定义地址已保存" : "已恢复随机地址");
    } catch {
      onFeedback("自定义地址保存失败", "error");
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
      onFeedback("分享设置已保存");
      onOpenChange(false);
    } catch {
      onFeedback("分享设置保存失败", "error");
    } finally {
      setSaving(false);
    }
  };

  const saveInternal = async () => {
    if (recipientIds.length === 0) {
      onFeedback("至少保留一位接收人，或使用取消分享", "error");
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
      onFeedback("站内共享设置已保存");
      onOpenChange(false);
    } catch {
      onFeedback("站内共享设置保存失败", "error");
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
              {incoming ? "分享详情" : "管理分享"}
            </DialogTitle>
            <DialogDescription className="esm-dialog-subtitle">
              {incoming
                ? `来自 ${displayPersonName(record.owner) || "-"}`
                : `${SHARE_METHOD_LABEL[record.method]} · ${recordTypeLabel(record)}`}
            </DialogDescription>
          </div>
          <DialogClose asChild>
            <button type="button" className="esm-button icon-only subtle" aria-label="关闭分享详情">
              <X className="esm-icon" />
            </button>
          </DialogClose>
        </DialogHeader>

        <div className="esm-dialog-body">
          {incoming ? (
            <>
              <Section title="内容位置">
                <dl className="esm-dialog-detail-list">
                  <DetailRow label="类型">{recordTypeLabel(record)}</DetailRow>
                  <DetailRow label="来源 / 路径">
                    {record.showLocation ? (record.path || "-") : (
                      <span className="inline-flex items-center gap-1.5 text-slate-500">
                        <EyeOff className="esm-icon esm-icon-xs" />
                        {t("sharing.locationHidden")}
                      </span>
                    )}
                  </DetailRow>
                </dl>
              </Section>
              <Section title="分享来源">
                <dl className="esm-dialog-detail-list">
                  <DetailRow label="分享人">{displayPersonName(record.owner) || "-"}</DetailRow>
                  <DetailRow label="分享方式">{SHARE_METHOD_LABEL[record.method]}</DetailRow>
                  <DetailRow label="分享时间">{formatShareDate(record.createdAt)}</DetailRow>
                </dl>
              </Section>
              <Section
                title="我的访问权限"
                aside={<span className={cn("esm-status-badge", record.status)}>{SHARE_STATUS_LABEL[record.status]}</span>}
              >
                <dl className="esm-dialog-detail-list">
                  <DetailRow label="权限">{SHARE_PERMISSION_LABEL[record.permission]}</DetailRow>
                  <DetailRow label="有效期">{formatShareDate(record.expiresAt)}</DetailRow>
                </dl>
                <p className="esm-dialog-warning">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    {record.kind === "notebook"
                      ? "移除后，该笔记本及其子笔记本会立即从接收记录中消失，其中的笔记也会失去访问。源内容和其他接收者不受影响。"
                      : "移除后，这条直接授权及依赖它访问的内容会立即从接收记录中消失。源内容和其他接收者不受影响。"}
                  </span>
                </p>
              </Section>
            </>
          ) : (
            <>
              <Section title="内容信息">
                <dl className="esm-dialog-detail-list">
                  <DetailRow label="内容">{record.title}</DetailRow>
                  <DetailRow label="类型">{recordTypeLabel(record)}</DetailRow>
                  <DetailRow label="来源 / 路径">{record.path || "-"}</DetailRow>
                  <DetailRow label="分享时间">{formatShareDate(record.createdAt)}</DetailRow>
                </dl>
              </Section>
              {record.method === "public" ? (
                <Section
                  title="公开链接管理"
                  aside={<span className={cn("esm-status-badge", record.status)}>{SHARE_STATUS_LABEL[record.status]}</span>}
                >
              <div className="esm-manage-form">
                <LinkRow
                  label="当前链接"
                  url={shareUrl}
                  onOpen={() => window.open(shareUrl, "_blank", "noopener,noreferrer")}
                  openLabel="打开分享页"
                  onCopy={() => copyTextToClipboard(copyValueForRecord(record)).then((copied) => {
                    if (!copied) onFeedback("浏览器未允许剪贴板访问", "error");
                    return copied;
                  })}
                />

                {rawUrl ? (
                  <LinkRow
                    label={rawLabel}
                    help="可在浏览器中直接打开，适合复制或导出原始内容。"
                    url={rawUrl}
                    onOpen={() => window.open(rawUrl, "_blank", "noopener,noreferrer")}
                    openLabel={rawOpenLabel}
                    emphasis="secondary"
                    onCopy={() => copyTextToClipboard(rawUrl).then((ok) => {
                      if (!ok) onFeedback("浏览器未允许剪贴板访问", "error");
                      return ok;
                    })}
                  />
                ) : null}

                <div className="esm-manage-field">
                  <span className="esm-manage-label-line"><span>自定义地址</span><FieldHelp content="保存后立即更新公开链接；重置随机地址后旧地址立即失效。" /></span>
                  <div className="esm-manage-control-line esm-manage-sync-row">
                    <input
                      value={slug}
                      placeholder="8–32 位小写字母或数字"
                      maxLength={SHARE_ADDRESS_MAX_LENGTH}
                      aria-invalid={slugInvalid}
                      className="esm-manage-input esm-manage-equal-input font-mono"
                      onChange={(event) => setSlug(event.target.value.trim())}
                    />
                    <div className="esm-manage-sync-actions">
                      <button type="button" className="esm-button" disabled={!canSaveAddress || busyAction !== null || saving} onClick={() => void saveAddress(slug)}>
                        <Check className="esm-icon esm-icon-xs" />保存地址
                      </button>
                      <button type="button" className="esm-button" disabled={!record.customCode || busyAction !== null || saving} onClick={() => setResetAddressOpen(true)}>
                        <RefreshCw className="esm-icon esm-icon-xs" />重置为随机地址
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
                    <span className="esm-manage-label-line"><LockKeyhole className="esm-icon esm-icon-xs" /><span>访问密码</span><FieldHelp content="密码变更立即生效；复制链接时会附带当前密码。" /></span>
                    <span className={cn("esm-status-badge", password ? "valid" : "expired")}>{password ? "已启用" : "未启用"}</span>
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
                        <RefreshCw className="esm-icon esm-icon-xs" />随机生成
                      </button>
                      <button type="button" className="esm-button" disabled={!password || busyAction !== null || saving} onClick={() => void updatePassword(true, password)}>更新密码</button>
                      <button type="button" className="esm-button danger" disabled={!record.passwordProtected || busyAction !== null || saving} onClick={() => void updatePassword(false)}>移除密码</button>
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
                    <span className="esm-manage-label-line"><strong>访问二维码</strong><FieldHelp content={password ? "公开链接启用密码后不生成二维码；移除密码后即可生成。" : "扫码打开当前公开链接；PNG 适合分享，SVG 适合打印。"} /></span>
                    <span className={cn("esm-status-badge", password ? "expired" : "valid")}>{password ? "需移除密码" : "可生成"}</span>
                  </div>
                  {password ? (
                    <div className="esm-qr-unavailable"><LockKeyhole className="esm-icon esm-icon-xs" /><span>移除访问密码后可生成二维码</span></div>
                  ) : (
                    <ShareQrCode url={shareUrl} hint="扫码打开当前公开链接" embedded />
                  )}
                </div>
              </div>
                </Section>
              ) : (
                <Section
                  title="站内共享管理"
                  aside={<span className={cn("esm-status-badge", record.status)}>{SHARE_STATUS_LABEL[record.status]}</span>}
                >
              <div className="esm-manage-form">
                <div className="esm-manage-field">
                  <span>已共享给</span>
                  <div className="esm-chip-list">
                    {selectedRecipients.map((recipient) => (
                      <span key={recipient.id} className="esm-person-chip">
                        <span className="esm-avatar">{displayPersonName(recipient).slice(0, 1)}</span>
                        {displayPersonName(recipient)}
                        <button
                          type="button"
                          disabled={saving || busyAction !== null}
                          aria-label={`移除 ${displayPersonName(recipient)}`}
                          onClick={() => setRecipientIds((current) => current.filter((id) => id !== recipient.id))}
                        >
                          <X className="esm-icon esm-icon-xs" />
                        </button>
                      </span>
                    ))}
                    {selectedRecipients.length === 0 ? <span className="esm-dialog-section-copy">至少保留一位接收人</span> : null}
                  </div>
                </div>
                <label className="esm-manage-field">
                  <span>添加接收人</span>
                  <input
                    type="search"
                    value={recipientSearch}
                    placeholder="搜索姓名或用户名"
                    className="esm-manage-input"
                    onChange={(event) => setRecipientSearch(event.target.value)}
                  />
                  <div className="esm-recipient-candidate-list">
                    {recipientsQuery.isPending ? (
                      <div className="esm-recipient-candidate"><span className="esm-dialog-section-copy">正在加载接收人</span></div>
                    ) : availableRecipients.length === 0 ? (
                      <div className="esm-recipient-candidate"><span className="esm-dialog-section-copy">没有可添加的接收人</span></div>
                    ) : availableRecipients.map((recipient) => (
                      <div key={recipient.id} className="esm-recipient-candidate">
                        <span className="esm-recipient-candidate-name"><strong>{displayPersonName(recipient)}</strong><span>@{recipient.username}</span></span>
                        <button type="button" className="esm-button" disabled={saving || busyAction !== null} onClick={() => setRecipientIds((current) => [...current, recipient.id])}>
                          <UserPlus className="esm-icon esm-icon-xs" />添加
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
                      接收人数：{recipientIds.length} 位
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
              <button type="button" className="esm-button danger" onClick={() => onDelete(record)}><Trash2 className="esm-icon esm-icon-xs" />删除记录</button>
              <div className="esm-footer-fill-group flex flex-wrap gap-2">
                <button type="button" className="esm-button" disabled={!canExport || busyAction !== null} onClick={() => void (async () => { setBusyAction("download"); try { await onDownload(record); } finally { setBusyAction(null); } })()}>
                  {busyAction === "download" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Download className="esm-icon esm-icon-xs" />}{downloadLabel}
                </button>
                <button type="button" className="esm-button primary" disabled={!canExport || busyAction !== null} onClick={() => void (async () => { setBusyAction("transfer"); try { await onTransfer(record); } finally { setBusyAction(null); } })()}>
                  {busyAction === "transfer" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Paperclip className="esm-icon esm-icon-xs" />}转存
                </button>
              </div>
            </>
          ) : (
            <>
              <button type="button" className="esm-button danger" disabled={saving || busyAction !== null} onClick={() => setCancelShareOpen(true)}>
                {busyAction === "cancel" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Ban className="esm-icon esm-icon-xs" />}取消分享
              </button>
              <button type="button" className="esm-button primary" disabled={saving || !canSaveSettings} onClick={() => void (record.method === "public" ? savePublic() : saveInternal())}>
                {saving ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Check className="esm-icon esm-icon-xs" />}保存设置
              </button>
            </>
          )}
        </footer>
        {resetAddressOpen ? (
          <AppConfirmDialog
            title="重置为随机地址"
            description="保存后当前自定义地址会立即失效，已分发的旧链接将无法继续访问。"
            confirmLabel="确认重置"
            isWorking={busyAction === "save-address"}
            onCancel={() => { if (busyAction !== "save-address") setResetAddressOpen(false); }}
            onConfirm={() => void saveAddress("")}
          />
        ) : null}
        {cancelShareOpen ? (
          <ShareRevokeConfirmDialog
            isWorking={busyAction === "cancel"}
            onCancel={() => { if (busyAction !== "cancel") setCancelShareOpen(false); }}
            onConfirm={() => {
              void (async () => {
                setBusyAction("cancel");
                try {
                  await onCancel(record);
                  setCancelShareOpen(false);
                  onOpenChange(false);
                } catch {
                  // The owning management card reports cancellation failures.
                } finally {
                  setBusyAction(null);
                }
              })();
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
};
