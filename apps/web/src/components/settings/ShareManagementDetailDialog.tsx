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
  LoaderCircle,
  LockKeyhole,
  Paperclip,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { ShareManagementRecord } from "@edgeever/shared";
import { AppConfirmDialog } from "@/components/dialogs/ConfirmDialogs";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import { ShareQrCode } from "../dialogs/ShareQrCode";
import {
  SHARE_KIND_LABEL,
  SHARE_METHOD_LABEL,
  SHARE_PERMISSION_LABEL,
  SHARE_STATUS_LABEL,
  absoluteShareUrl,
  copyValueForRecord,
  displayPersonName,
  formatShareDate,
  formatShareDateTime,
} from "./share-management-utils";

type Feedback = (message: string, tone?: "success" | "error") => void;

const FieldHelp = ({ content }: { content: string }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <button type="button" className="inline-flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={content}>
        <Info className="h-3.5 w-3.5" />
      </button>
    </TooltipTrigger>
    <TooltipContent side="top" className="whitespace-nowrap">{content}</TooltipContent>
  </Tooltip>
);

const Section = ({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) => (
  <section className="space-y-3 border-b border-slate-100 pb-5 last:border-b-0 last:pb-0">
    <div className="flex items-center justify-between gap-3">
      <h3 className="text-xs font-semibold text-slate-800">{title}</h3>
      {aside}
    </div>
    {children}
  </section>
);

const DetailRow = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid grid-cols-[96px_minmax(0,1fr)] gap-3 text-xs leading-5">
    <dt className="text-slate-500">{label}</dt>
    <dd className="min-w-0 break-words text-slate-800">{children}</dd>
  </div>
);

const toDateInput = (value: string | null) => value ? value.slice(0, 10) : "";
const fromDateInput = (value: string) => value ? new Date(`${value}T23:59:59.999`).toISOString() : null;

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
    <div className="relative min-w-0 w-full">
      <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
      <input
        type={revealed ? "text" : "password"}
        value={value}
        autoComplete="new-password"
        placeholder="未设置密码"
        className="h-9 w-full rounded-md border border-slate-300 bg-white pl-9 pr-9 font-mono text-xs text-slate-800 outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-300/40"
        onChange={(event) => onChange(event.target.value)}
      />
      <button
        type="button"
        className="absolute right-1.5 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:text-slate-300"
        disabled={!value}
        aria-label={revealed ? "隐藏密码" : "显示密码"}
        aria-pressed={revealed}
        onClick={() => onRevealedChange(!revealed)}
      >
        {revealed ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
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
  const [expiry, setExpiry] = useState("");
  const [password, setPassword] = useState("");
  const [passwordRevealed, setPasswordRevealed] = useState(false);
  const [slug, setSlug] = useState("");
  const [recipientSearch, setRecipientSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [busyAction, setBusyAction] = useState<
    "cancel" | "download" | "transfer" | "save-address" | "reset-address" | "update-password" | "remove-password" | null
  >(null);
  const [resetAddressOpen, setResetAddressOpen] = useState(false);

  useEffect(() => {
    if (!record) return;
    setRecipientIds(record.recipients.map((recipient) => recipient.id));
    setPermission(record.permission);
    setExpiry(toDateInput(record.expiresAt));
    setPassword(record.password ?? "");
    setPasswordRevealed(false);
    setSlug(record.customCode ?? "");
    setRecipientSearch("");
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
  const shareUrl = absoluteShareUrl(record.link);
  const rawUrl = absoluteShareUrl(record.rawLink);
  const incoming = direction === "incoming";
  const canExport = record.status === "valid" && record.canDownload;

  const updatePassword = async (passwordProtected: boolean, nextPassword?: string) => {
    if (passwordProtected && (nextPassword?.trim().length ?? 0) < 4) {
      onFeedback("访问密码至少需要 4 个字符", "error");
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
      const expiresAt = expiry ? fromDateInput(expiry) : null;
      if (record.kind === "note") {
        await api.updateMemoShare(record.contentId, { expiresAt });
      } else if (record.kind === "asset") {
        await api.updateAssetShare(record.shareId, { expiresAt });
      } else {
        await api.updateNotebookShare(record.contentId, { expiresAt });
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
    setSaving(true);
    try {
      await api.updateInternalShareManagement(record.kind, record.contentId, {
        recipientIds,
        permission,
        expiresAt: expiry ? fromDateInput(expiry) : null,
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
      <DialogContent className="esm-dialog max-h-[92dvh] w-[calc(100%-2rem)] max-w-[640px] overflow-y-auto p-0" aria-describedby={undefined}>
        <DialogHeader className="border-b border-slate-100 px-5 py-4 text-left">
          <DialogTitle className="text-base font-semibold text-slate-900">
            {incoming ? "分享详情" : record.method === "public" ? "管理公开链接" : "管理站内共享"}
          </DialogTitle>
          <DialogDescription className="text-xs leading-5 text-slate-500">
            {incoming
              ? "查看内容位置、分享来源与我的访问权限。"
              : `${SHARE_METHOD_LABEL[record.method]} · ${SHARE_KIND_LABEL[record.kind]}`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 px-5 py-4">
          {incoming ? (
            <>
              <Section title="内容位置">
                <dl className="space-y-2">
                  <DetailRow label="类型">{SHARE_KIND_LABEL[record.kind]}</DetailRow>
                  <DetailRow label="来源 / 路径">{record.path || "-"}</DetailRow>
                </dl>
              </Section>
              <Section title="分享来源">
                <dl className="space-y-2">
                  <DetailRow label="分享人">{displayPersonName(record.owner) || "-"}</DetailRow>
                  <DetailRow label="分享方式">{SHARE_METHOD_LABEL[record.method]}</DetailRow>
                  <DetailRow label="分享时间">{formatShareDate(record.createdAt)}</DetailRow>
                </dl>
              </Section>
              <Section
                title="我的访问权限"
                aside={<span className={cn("esm-status-badge", record.status)}>{SHARE_STATUS_LABEL[record.status]}</span>}
              >
                <dl className="space-y-2">
                  <DetailRow label="权限">{SHARE_PERMISSION_LABEL[record.permission]}</DetailRow>
                  <DetailRow label="有效期">{formatShareDate(record.expiresAt)}</DetailRow>
                  <DetailRow label="最近访问">{record.lastViewedAt ? formatShareDateTime(record.lastViewedAt) : "暂无访问记录"}</DetailRow>
                </dl>
                <p className="flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] leading-5 text-slate-600">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>
                    {record.inherited
                      ? "此记录来自笔记本共享的继承权限。删除后只会撤销当前账号的直接接收记录，不会删除源内容。"
                      : "删除后只会移除当前账号的接收授权，不会删除源内容，也不影响其他接收者。"}
                  </span>
                </p>
              </Section>
            </>
          ) : record.method === "public" ? (
            <Section
              title="公开链接管理"
              aside={<span className={cn("esm-status-badge", record.status)}>{SHARE_STATUS_LABEL[record.status]}</span>}
            >
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <span className="text-[11px] font-medium text-slate-500">当前链接</span>
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_240px] sm:items-center">
                    <button type="button" className="min-w-0 truncate text-left font-mono text-xs text-blue-700 hover:underline" onClick={() => window.open(shareUrl, "_blank", "noopener,noreferrer")}>
                      {shareUrl}
                    </button>
                    <button type="button" className="esm-button w-full" onClick={async () => {
                      const copied = await copyTextToClipboard(copyValueForRecord(record));
                      onFeedback(copied ? (record.password ? "链接与密码已复制" : "链接已复制") : "浏览器未允许剪贴板访问", copied ? "success" : "error");
                    }}>
                      <Copy className="esm-icon esm-icon-xs" />复制链接
                    </button>
                  </div>
                </div>

                {rawUrl ? (
                  <div className="space-y-1.5">
                    <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                      原始文本链接
                      <FieldHelp content="可在浏览器中直接打开，适合复制或导出原始内容。" />
                    </span>
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_240px] sm:items-center">
                      <button type="button" className="min-w-0 truncate text-left font-mono text-xs text-blue-700 hover:underline" onClick={() => window.open(rawUrl, "_blank", "noopener,noreferrer")}>{rawUrl}</button>
                      <div className="grid grid-cols-2 gap-2">
                        <button type="button" className="esm-button" onClick={() => void copyTextToClipboard(rawUrl).then((ok) => onFeedback(ok ? "原始文本链接已复制" : "浏览器未允许剪贴板访问", ok ? "success" : "error"))}>
                          <Copy className="esm-icon esm-icon-xs" />复制
                        </button>
                        <button type="button" className="esm-button" onClick={() => window.open(rawUrl, "_blank", "noopener,noreferrer")}>
                          <ExternalLink className="esm-icon esm-icon-xs" />打开
                        </button>
                      </div>
                    </div>
                  </div>
                ) : null}

                <div className="border-t border-slate-100 pt-4">
                  <div className="space-y-1.5">
                    <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                      自定义地址
                      <FieldHelp content="保存后立即更新公开链接；重置为随机地址后旧地址会立即失效。" />
                    </span>
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,400px)_240px] sm:justify-start">
                      <input
                        value={slug}
                        placeholder="留空使用随机地址"
                        className="h-9 w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 font-mono text-xs text-slate-800 outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-300/40"
                        onChange={(event) => setSlug(event.target.value.trim())}
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <button type="button" className="esm-button" disabled={busyAction !== null || saving} onClick={() => void saveAddress(slug)}>
                          <Check className="esm-icon esm-icon-xs" />保存地址
                        </button>
                        <button type="button" className="esm-button" disabled={!record.customCode || busyAction !== null || saving} onClick={() => setResetAddressOpen(true)}>
                          <RefreshCw className="esm-icon esm-icon-xs" />重置
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex min-h-5 items-center justify-between gap-2">
                    <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                      访问密码
                      <FieldHelp content="密码变更立即生效；复制链接时会附带当前密码。" />
                    </span>
                    <span className={cn("esm-status-badge", password ? "valid" : "expired")}>{password ? "已启用" : "未启用"}</span>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-[minmax(0,400px)_240px] sm:justify-start">
                    <PasswordEditor
                      value={password}
                      onChange={setPassword}
                      revealed={passwordRevealed}
                      onRevealedChange={setPasswordRevealed}
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        className="esm-button px-1.5"
                        disabled={busyAction !== null || saving}
                        onClick={() => {
                          const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
                          const bytes = crypto.getRandomValues(new Uint8Array(8));
                          setPassword(`EV${Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("")}`);
                          setPasswordRevealed(true);
                        }}
                      >
                        <RefreshCw className="esm-icon esm-icon-xs" />随机
                      </button>
                      <button type="button" className="esm-button px-1.5" disabled={!password || busyAction !== null || saving} onClick={() => void updatePassword(true, password)}>
                        <Check className="esm-icon esm-icon-xs" />更新
                      </button>
                      <button type="button" className="esm-button danger px-1.5" disabled={!record.passwordProtected || busyAction !== null || saving} onClick={() => void updatePassword(false)}>
                        <X className="esm-icon esm-icon-xs" />移除
                      </button>
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                    有效期
                    <FieldHelp content="不设置即永久有效；自定义日期在当天 23:59 失效。" />
                  </span>
                  <div className={cn("grid w-full gap-2", expiry && "sm:grid-cols-2")}>
                    <select
                      className="esm-compact-select h-9 w-full min-w-0"
                      value={expiry ? "custom" : "never"}
                      onChange={(event) => {
                        if (event.target.value === "never") setExpiry("");
                        else {
                          const date = new Date();
                          date.setDate(date.getDate() + Number(event.target.value));
                          setExpiry(toDateInput(date.toISOString()));
                        }
                      }}
                    >
                      <option value="never">永久有效</option>
                      <option value="1">1 天</option>
                      <option value="7">7 天</option>
                      <option value="30">30 天</option>
                      <option value="custom">自定义日期</option>
                    </select>
                    {expiry ? <input type="date" value={expiry} className="h-9 w-full min-w-0 rounded-md border border-slate-300 px-2 text-xs text-slate-800" onChange={(event) => setExpiry(event.target.value)} /> : null}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-[11px] font-medium text-slate-500">访问情况</span>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="rounded-md bg-slate-50 px-3 py-2 text-xs"><span className="text-slate-500">累计访问：</span><strong className="text-slate-800">{record.viewCount} 次访问</strong></div>
                    <div className="rounded-md bg-slate-50 px-3 py-2 text-xs"><span className="text-slate-500">最近访问：</span><strong className="text-slate-800">{record.lastViewedAt ? formatShareDateTime(record.lastViewedAt) : "暂无访问记录"}</strong></div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                      访问二维码
                      <FieldHelp content={password ? "公开链接启用密码后不生成二维码；移除密码后即可生成。" : "扫码打开当前公开链接；PNG 适合分享，SVG 适合打印。"} />
                    </span>
                    <span className={cn("esm-status-badge", password ? "expired" : "valid")}>{password ? "需移除密码" : "可生成"}</span>
                  </div>
                  {password ? (
                    <div className="flex min-h-20 items-center gap-2 rounded-md border border-dashed border-slate-300 bg-slate-50 px-3 py-4 text-xs text-slate-600">
                      <LockKeyhole className="h-4 w-4" />移除访问密码后可生成二维码
                    </div>
                  ) : (
                    <ShareQrCode url={shareUrl} hint="扫码打开当前公开链接" embedded />
                  )}
                </div>
              </div>
            </Section>
          ) : (
            <>
              <Section title="已共享给">
                <div className="flex flex-wrap gap-2">
                  {record.recipients.map((recipient) => (
                    <span key={recipient.id} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 py-1 pl-1.5 pr-1 text-xs text-slate-700">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-white text-[9px] font-semibold text-slate-600">{displayPersonName(recipient).slice(0, 1)}</span>
                      {displayPersonName(recipient)}
                      <button
                        type="button"
                        className="inline-flex h-5 w-5 items-center justify-center rounded-full text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                        aria-label={`移除 ${displayPersonName(recipient)}`}
                        onClick={() => setRecipientIds((current) => current.filter((id) => id !== recipient.id))}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </Section>
              <Section title="添加接收人">
                <input
                  type="search"
                  value={recipientSearch}
                  placeholder="搜索姓名或用户名"
                  className="h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-xs text-slate-800 outline-none focus:border-slate-500 focus:ring-2 focus:ring-slate-300/40"
                  onChange={(event) => setRecipientSearch(event.target.value)}
                />
                <div className="max-h-40 overflow-y-auto rounded-md border border-slate-200">
                  {recipientsQuery.isPending ? (
                    <div className="flex h-20 items-center justify-center"><LoaderCircle className="h-4 w-4 animate-spin text-slate-400" /></div>
                  ) : availableRecipients.length === 0 ? (
                    <p className="px-3 py-4 text-center text-xs text-slate-500">没有可添加的接收人</p>
                  ) : availableRecipients.map((recipient) => (
                    <div key={recipient.id} className="flex items-center justify-between gap-3 border-b border-slate-100 px-3 py-2 last:border-b-0">
                      <span className="min-w-0"><strong className="block truncate text-xs text-slate-800">{displayPersonName(recipient)}</strong><span className="block truncate text-[10px] text-slate-500">@{recipient.username}</span></span>
                      <button type="button" className="esm-button shrink-0" onClick={() => setRecipientIds((current) => [...current, recipient.id])}>
                        <UserPlus className="esm-icon esm-icon-xs" />添加
                      </button>
                    </div>
                  ))}
                </div>
              </Section>
              <Section title="访问范围">
                <div className="grid gap-2 sm:grid-cols-2">
                  <div className="rounded-md bg-slate-50 px-3 py-2 text-xs"><span className="text-slate-500">接收人数：</span><strong className="text-slate-800">{recipientIds.length} 位</strong></div>
                  <div className="rounded-md bg-slate-50 px-3 py-2 text-xs"><span className="text-slate-500">访问情况：</span><strong className="text-slate-800">{record.viewCount} 次访问</strong></div>
                </div>
              </Section>
              <div className="grid gap-3 sm:grid-cols-2">
                <Section title="统一权限" aside={<FieldHelp content="仅查看：可预览，禁止复制、下载和转存。可下载与转存：可预览、复制、下载和转存，不能编辑。" />}>
                  <div className="grid h-9 grid-cols-2 rounded-md bg-slate-100 p-1">
                    {(["read", "download"] as const).map((value) => (
                      <button key={value} type="button" aria-pressed={permission === value} className={cn("rounded px-2 text-[11px] font-medium", permission === value ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-800")} onClick={() => setPermission(value)}>
                        {SHARE_PERMISSION_LABEL[value]}
                      </button>
                    ))}
                  </div>
                </Section>
                <Section title="有效期">
                  <div className="flex h-9 items-center gap-2">
                    <select className="esm-compact-select h-9 min-w-0 flex-1" value={expiry ? "custom" : "never"} onChange={(event) => {
                      if (event.target.value === "never") setExpiry("");
                      else {
                        const date = new Date();
                        date.setDate(date.getDate() + Number(event.target.value));
                        setExpiry(toDateInput(date.toISOString()));
                      }
                    }}>
                      <option value="never">永久有效</option>
                      <option value="1">1 天</option>
                      <option value="7">7 天</option>
                      <option value="30">30 天</option>
                      <option value="custom">自定义</option>
                    </select>
                    {expiry ? <input type="date" value={expiry} className="h-9 min-w-0 flex-1 rounded-md border border-slate-300 px-2 text-xs" onChange={(event) => setExpiry(event.target.value)} /> : null}
                  </div>
                </Section>
              </div>
            </>
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-5 py-3">
          {incoming ? (
            <>
              <button type="button" className="esm-button danger" onClick={() => onDelete(record)}><Trash2 className="esm-icon esm-icon-xs" />删除记录</button>
              <div className="ml-auto flex flex-wrap gap-2">
                <button type="button" className="esm-button" onClick={() => onOpenChange(false)}>关闭</button>
                <button type="button" className="esm-button" disabled={!canExport || busyAction !== null} onClick={() => void (async () => { setBusyAction("download"); try { await onDownload(record); } finally { setBusyAction(null); } })()}>
                  {busyAction === "download" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Download className="esm-icon esm-icon-xs" />}下载
                </button>
                <button type="button" className="esm-button primary" disabled={!canExport || busyAction !== null} onClick={() => void (async () => { setBusyAction("transfer"); try { await onTransfer(record); } finally { setBusyAction(null); } })()}>
                  {busyAction === "transfer" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Paperclip className="esm-icon esm-icon-xs" />}转存
                </button>
              </div>
            </>
          ) : (
            <>
              <button type="button" className="esm-button danger" disabled={saving || busyAction !== null} onClick={() => void (async () => { setBusyAction("cancel"); try { await onCancel(record); onOpenChange(false); } finally { setBusyAction(null); } })()}>
                {busyAction === "cancel" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Ban className="esm-icon esm-icon-xs" />}取消分享
              </button>
              <button type="button" className="esm-button primary" disabled={saving} onClick={() => void (record.method === "public" ? savePublic() : saveInternal())}>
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
      </DialogContent>
    </Dialog>
  );
};
