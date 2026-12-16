import { useInfiniteQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  Ban,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Clock3,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileAudio,
  FileText,
  FileVideo,
  Folder,
  Image as ImageIcon,
  Info,
  Link2,
  ListChecks,
  LoaderCircle,
  LockKeyhole,
  NotebookText,
  Paperclip,
  RotateCw,
  Search,
  Settings2,
  ShieldCheck,
  Trash2,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type {
  ShareManagementKind,
  ShareManagementRecord,
  ShareManagementSearchHit,
  ShareManagementSortBy,
  ShareManagementSortDirection,
} from "@edgeever/shared";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import {
  SHARE_KIND_LABEL,
  SHARE_PERMISSION_LABEL,
  SHARE_STATUS_LABEL,
  absoluteShareUrl,
  copyValueForRecord,
  displayPersonName,
  formatShareDate,
  recordMetadata,
  shareRecordCanBatch,
  type ShareManagementDirection,
} from "./share-management-utils";

type StatusFilter = "" | "valid" | "expired";
type MethodFilter = "" | "public" | "internal";
type PermissionFilter = "" | "read" | "download";

type Props = {
  direction: ShareManagementDirection;
  kind: ShareManagementKind;
  userId: string | null;
  onPreview: (record: ShareManagementRecord, hit?: ShareManagementSearchHit | null) => void;
  onManage: (record: ShareManagementRecord) => void;
  onCancel: (records: ShareManagementRecord[]) => Promise<void>;
  onDelete: (record: ShareManagementRecord) => void;
  onDeleteMany: (records: ShareManagementRecord[]) => void;
  onDownload: (records: ShareManagementRecord[]) => Promise<void>;
  onTransfer: (records: ShareManagementRecord[]) => Promise<void>;
  onDownloadSearchHit?: (record: ShareManagementRecord, hit: ShareManagementSearchHit) => Promise<void>;
  onTransferSearchHit?: (record: ShareManagementRecord, hit: ShareManagementSearchHit) => void;
  onFeedback: (message: string, tone?: "success" | "error") => void;
  onSelectFolder?: (record: ShareManagementRecord) => void;
};

const DEFAULT_SORT_BY: ShareManagementSortBy = "createdAt";
const DEFAULT_SORT_DIR: ShareManagementSortDirection = "desc";
const defaultSortDirection = (sortBy: ShareManagementSortBy): ShareManagementSortDirection => (
  sortBy === "createdAt" || sortBy === "expiresAt" || sortBy === "viewCount" ? "desc" : "asc"
);

const Tip = ({ content, children }: { content: string; children: ReactNode }) => (
  <Tooltip>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <TooltipContent side="top" className="whitespace-nowrap">{content}</TooltipContent>
  </Tooltip>
);

const SortableHeader = ({
  label,
  column,
  sortBy,
  sortDir,
  onSort,
  className,
  description,
}: {
  label: string;
  column: ShareManagementSortBy;
  sortBy: ShareManagementSortBy;
  sortDir: ShareManagementSortDirection;
  onSort: (column: ShareManagementSortBy) => void;
  className?: string;
  description?: string;
}) => {
  const active = sortBy === column;
  const button = (
    <button
      type="button"
      className={cn("esm-sort-button", active && "is-active")}
      aria-label={description ? `${label}，${description}` : `按${label}排序`}
      onClick={() => onSort(column)}
    >
      <span>{label}</span>
      {active
        ? sortDir === "asc"
          ? <ArrowUp className="esm-icon esm-icon-xs" />
          : <ArrowDown className="esm-icon esm-icon-xs" />
        : <ChevronsUpDown className="esm-icon esm-icon-xs" />}
    </button>
  );
  return (
    <th
      className={className}
      aria-sort={active ? (sortDir === "asc" ? "ascending" : "descending") : "none"}
    >
      {description ? <Tip content={description}>{button}</Tip> : button}
    </th>
  );
};

const ActionButton = ({
  label,
  danger = false,
  disabled = false,
  onClick,
  children,
}: {
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) => (
  <Tip content={label}>
    <button
      type="button"
      className={cn("esm-action-button", danger && "danger")}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  </Tip>
);

const KindIcon = ({ kind, assetType }: Pick<ShareManagementRecord, "kind" | "assetType">) => {
  if (kind === "notebook") return <NotebookText className="esm-icon" />;
  if (kind === "note") return <FileText className="esm-icon" />;
  if (assetType === "folder") return <Folder className="esm-icon" />;
  if (assetType === "image") return <ImageIcon className="esm-icon" />;
  if (assetType === "audio") return <FileAudio className="esm-icon" />;
  if (assetType === "video") return <FileVideo className="esm-icon" />;
  return <Paperclip className="esm-icon" />;
};

const PasswordValue = ({
  record,
  onFeedback,
}: {
  record: ShareManagementRecord;
  onFeedback: Props["onFeedback"];
}) => {
  const [revealed, setRevealed] = useState(false);
  useEffect(() => setRevealed(false), [record.id]);
  if (!record.passwordProtected || !record.password) {
    return (
      <>
        <Tip content="密码：未设置">
          <span className="esm-share-info-main" tabIndex={0}>
            <LockKeyhole className="esm-icon esm-icon-xs" />
            <span className="esm-truncate">未设置密码</span>
          </span>
        </Tip>
        <Tip content="密码状态：未启用">
          <span className="esm-share-info-end" tabIndex={0}>
            <X className="esm-icon esm-icon-xs" />未启用
          </span>
        </Tip>
      </>
    );
  }
  return (
    <>
      <span className="esm-share-info-main">
        <LockKeyhole className="esm-icon esm-icon-xs" />
        <Tip content="点击复制密码">
          <button
            type="button"
            className="esm-password-display"
            onClick={async () => {
              const copied = await copyTextToClipboard(record.password ?? "");
              onFeedback(copied ? "密码已复制" : "浏览器未允许剪贴板访问", copied ? "success" : "error");
            }}
          >
            {revealed ? record.password : "••••••"}
          </button>
        </Tip>
        <Tip content={revealed ? "隐藏密码" : "显示密码"}>
          <button
            type="button"
            className="esm-inline-icon-button"
            aria-label={revealed ? "隐藏密码" : "显示密码"}
            aria-pressed={revealed}
            onClick={() => setRevealed((current) => !current)}
          >
            {revealed ? <EyeOff className="esm-icon esm-icon-xs" /> : <Eye className="esm-icon esm-icon-xs" />}
          </button>
        </Tip>
      </span>
      <Tip content="密码状态：已启用">
        <span className="esm-share-info-end" tabIndex={0}>
          <Check className="esm-icon esm-icon-xs" />已启用
        </span>
      </Tip>
    </>
  );
};

const RecipientStack = ({ record }: { record: ShareManagementRecord }) => {
  const names = record.recipients.map((recipient) => displayPersonName(recipient)).filter(Boolean);
  const visible = record.recipients.slice(0, 4);
  const overflow = Math.max(0, record.recipients.length - visible.length);
  return (
    <Tip content={`接收人：${names.join("、") || "-"}`}>
      <span className="esm-share-info-main esm-avatar-stack" tabIndex={0}>
        <UserRound className="esm-icon esm-icon-xs" />
        <span className="esm-avatars">
          {visible.map((recipient, index) => (
            <span
              key={recipient.id}
              className={cn("esm-avatar", ["one", "two", "three"][index] || "")}
            >
              {displayPersonName(recipient).slice(0, 1)}
            </span>
          ))}
          {overflow ? <span className="esm-avatar more">+{overflow}</span> : null}
        </span>
      </span>
    </Tip>
  );
};

const ShareInfoCell = ({
  record,
  onFeedback,
}: {
  record: ShareManagementRecord;
  onFeedback: Props["onFeedback"];
}) => {
  const { t } = useTranslation();
  const viewText = record.trackViews
    ? t("sharing.viewsCount", { count: record.viewCount })
    : t("sharing.viewsNone");
  const recent = record.trackViews
    ? t("sharing.viewsLast", { date: record.lastViewedAt ? formatShareDate(record.lastViewedAt) : "-" })
    : null;
  if (record.method === "public") {
    return (
      <div className="esm-share-info">
        <PasswordValue record={record} onFeedback={onFeedback} />
        <Tip content={viewText}>
          <span className="esm-share-info-main" tabIndex={0}>
            {record.trackViews
              ? <Eye className="esm-icon esm-icon-xs" />
              : <EyeOff className="esm-icon esm-icon-xs" />}
            <span className="esm-truncate">{viewText}</span>
          </span>
        </Tip>
        {recent ? (
          <Tip content={recent}>
            <span className="esm-share-info-end" tabIndex={0}>
              <Clock3 className="esm-icon esm-icon-xs" />
              {recent}
            </span>
          </Tip>
        ) : null}
      </div>
    );
  }
  return (
    <div className="esm-share-info">
      <RecipientStack record={record} />
      <Tip content={`权限：${SHARE_PERMISSION_LABEL[record.permission]}`}>
        <span className="esm-share-info-end" tabIndex={0}>
          <ShieldCheck className="esm-icon esm-icon-xs" />
          {SHARE_PERMISSION_LABEL[record.permission]}
        </span>
      </Tip>
      <Tip content={viewText}>
        <span className="esm-share-info-main" tabIndex={0}>
          {record.trackViews
            ? <Eye className="esm-icon esm-icon-xs" />
            : <EyeOff className="esm-icon esm-icon-xs" />}
          <span className="esm-truncate">{viewText}</span>
        </span>
      </Tip>
      {recent ? (
        <Tip content={recent}>
          <span className="esm-share-info-end" tabIndex={0}>
            <Clock3 className="esm-icon esm-icon-xs" />
            {recent}
          </span>
        </Tip>
      ) : null}
    </div>
  );
};

const DateFilter = ({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}) => {
  const [open, setOpen] = useState(false);
  const [draftFrom, setDraftFrom] = useState(from);
  const [draftTo, setDraftTo] = useState(to);
  useEffect(() => setDraftFrom(from), [from]);
  useEffect(() => setDraftTo(to), [to]);
  const active = Boolean(from || to);
  const setRecentDays = (days: number) => {
    const end = new Date();
    const start = new Date(end);
    start.setDate(end.getDate() - days + 1);
    const format = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    setDraftFrom(format(start));
    setDraftTo(format(end));
  };
  return (
    <div className="esm-date-filter">
      <Tip content="按分享时间段筛选">
        <button
          type="button"
          className={cn("esm-button", active && "primary")}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <CalendarDays className="esm-icon esm-icon-xs" />
          {active ? `${from || "不限"} - ${to || "不限"}` : "分享时间"}
        </button>
      </Tip>
      {open ? (
        <div className="esm-date-filter-panel">
          <div className="esm-date-filter-grid">
            <label className="esm-date-filter-field">
              <span>开始日期</span>
              <input type="date" value={draftFrom} onChange={(event) => setDraftFrom(event.target.value)} />
            </label>
            <label className="esm-date-filter-field">
              <span>结束日期</span>
              <input type="date" value={draftTo} onChange={(event) => setDraftTo(event.target.value)} />
            </label>
          </div>
          <div className="esm-date-filter-quick">
            {[7, 30, 90, 365].map((days) => (
              <button key={days} type="button" className="esm-button" onClick={() => setRecentDays(days)}>
                最近 {days} 天
              </button>
            ))}
          </div>
          <div className="esm-date-filter-actions">
            <button
              type="button"
              className="esm-button subtle"
              onClick={() => {
                setDraftFrom("");
                setDraftTo("");
                onChange("", "");
                setOpen(false);
              }}
            >
              清除
            </button>
            <button
              type="button"
              className="esm-button primary"
              onClick={() => {
                onChange(draftFrom, draftTo);
                setOpen(false);
              }}
            >
              应用
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
};

const MethodBadge = ({ record }: { record: ShareManagementRecord }) => {
  if (record.method === "internal") {
    return (
      <Tip content="分享方式：站内共享">
        <span className="esm-method-badge internal" tabIndex={0}>
          <Users className="esm-icon esm-icon-xs" />站内共享
        </span>
      </Tip>
    );
  }
  const url = absoluteShareUrl(record.link);
  return (
    <Tip content={`链接：${url}`}>
      <button
        type="button"
        className="esm-method-badge public"
        onClick={() => window.open(url, "_blank", "noopener,noreferrer")}
      >
        <Link2 className="esm-icon esm-icon-xs" />公开链接
      </button>
    </Tip>
  );
};

const matchingSearchHits = (record: ShareManagementRecord, search: string) => {
  const query = search.trim().toLocaleLowerCase();
  if (!query) return [];
  const seen = new Set<string>();
  return (record.searchHits ?? []).filter((hit) => {
    if (seen.has(hit.resourceId)) return false;
    if (!(hit.title + " " + hit.relativePath).toLocaleLowerCase().includes(query)) return false;
    seen.add(hit.resourceId);
    return true;
  });
};

const ContentCell = ({
  record,
  direction,
  searchHits,
  hitsExpanded,
  onToggleHits,
  onPreview,
  onSelectFolder,
}: {
  record: ShareManagementRecord;
  direction: ShareManagementDirection;
  searchHits: ShareManagementSearchHit[];
  hitsExpanded: boolean;
  onToggleHits?: () => void;
  onPreview: (hit?: ShareManagementSearchHit | null) => void;
  onSelectFolder?: () => void;
}) => {
  const metadata = recordMetadata(record, direction);
  const metadataText = metadata.join(" · ");
  const firstHit = searchHits[0];
  const multipleHits = searchHits.length > 1;
  return (
    <div className="esm-cell-content">
      <span className={cn("esm-content-icon", record.assetType === "folder" && "folder")}>
        <KindIcon kind={record.kind} assetType={record.assetType} />
      </span>
      <span className="esm-content-body">
        <Tip content={record.title}>
          <button type="button" className="esm-content-title-button" onClick={() => onPreview()}>{record.title}</button>
        </Tip>
        <span className="esm-content-meta">
          {multipleHits ? (
            <Tip content={hitsExpanded ? "折叠命中文件" : "展开命中文件"}>
              <button
                type="button"
                className="esm-content-search-hit esm-content-search-summary"
                aria-expanded={hitsExpanded}
                onClick={onToggleHits}
              >
                <Search className="esm-icon esm-icon-xs" />
                <span className="esm-content-search-hit-name">
                  文件夹内命中 <strong>{searchHits.length}</strong> 个文件
                </span>
                {hitsExpanded
                  ? <ChevronDown className="esm-content-search-chevron esm-icon esm-icon-xs" />
                  : <ChevronRight className="esm-content-search-chevron esm-icon esm-icon-xs" />}
              </button>
            </Tip>
          ) : firstHit ? (
            <Tip content={"文件夹内命中：" + firstHit.relativePath}>
              <button
                type="button"
                className="esm-content-search-hit"
                aria-label={"预览文件夹内命中文件：" + firstHit.relativePath}
                onClick={() => onPreview(firstHit)}
              >
                <Search className="esm-icon esm-icon-xs" />
                <span className="esm-content-search-hit-name">{firstHit.title}</span>
                {firstHit.folderPath ? <span className="dot" aria-hidden="true">·</span> : null}
                {firstHit.folderPath ? <span className="esm-content-search-hit-path">{firstHit.folderPath}</span> : null}
              </button>
            </Tip>
          ) : (
            <Tip content={metadataText}>
              <span className="esm-content-meta-item esm-content-meta-summary" tabIndex={0}>
                <span className="esm-truncate">{metadataText}</span>
              </span>
            </Tip>
          )}
        </span>
        {!multipleHits && !firstHit && onSelectFolder ? (
          <span className="esm-content-meta-action-row">
            <button type="button" className="esm-folder-picker-button" onClick={onSelectFolder}>
              <ListChecks className="esm-icon esm-icon-xs" />
              选择部分内容
            </button>
          </span>
        ) : null}
      </span>
    </div>
  );
};

const SearchHitList = ({
  record,
  direction,
  hits,
  onPreview,
  onDownload,
  onTransfer,
}: {
  record: ShareManagementRecord;
  direction: ShareManagementDirection;
  hits: ShareManagementSearchHit[];
  onPreview: (hit: ShareManagementSearchHit) => void;
  onDownload?: (hit: ShareManagementSearchHit) => Promise<void>;
  onTransfer?: (hit: ShareManagementSearchHit) => void;
}) => {
  const canExport = direction === "incoming" && record.status === "valid" && record.canDownload;
  return (
    <div className="esm-search-hit-list">
      {hits.map((hit) => (
        <div key={record.id + ":" + hit.resourceId} className="esm-search-hit-item">
          <Tip content={"预览：" + hit.relativePath}>
            <button
              type="button"
              className="esm-search-hit-main"
              aria-label={"预览文件夹内命中文件：" + hit.relativePath}
              onClick={() => onPreview(hit)}
            >
              <span className="esm-search-hit-icon">
                <KindIcon kind="asset" assetType={hit.assetType} />
              </span>
              <span className="esm-search-hit-name">{hit.title}</span>
              <span className="dot" aria-hidden="true">·</span>
              <span className="esm-search-hit-path">{hit.folderPath || "共享根目录"}</span>
              <Eye className="esm-search-hit-preview esm-icon esm-icon-xs" aria-hidden="true" />
            </button>
          </Tip>
          {canExport && (onDownload || onTransfer) ? (
            <div className="esm-search-hit-actions">
              {onDownload ? (
                <ActionButton label="下载" onClick={() => void onDownload(hit).catch(() => undefined)}>
                  <Download className="esm-icon esm-icon-xs" />
                </ActionButton>
              ) : null}
              {onTransfer ? (
                <ActionButton label="转存" onClick={() => onTransfer(hit)}>
                  <Paperclip className="esm-icon esm-icon-xs" />
                </ActionButton>
              ) : null}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
};

const OwnerCell = ({ record }: { record: ShareManagementRecord }) => {
  const name = displayPersonName(record.owner) || "-";
  return (
    <Tip content={`分享人：${name}`}>
      <span className="esm-owner-cell" tabIndex={0}>
        <span className="esm-avatar owner-avatar one">{name.slice(0, 1)}</span>
      </span>
    </Tip>
  );
};

const SourceCell = ({ record }: { record: ShareManagementRecord }) => {
  const { t } = useTranslation();
  const hidden = !record.showLocation;
  const label = hidden ? t("sharing.locationHidden") : (record.path || record.title);
  return (
    <Tip content={hidden ? label : `来源 / 路径：${label}`}>
      <span className="esm-info-line" tabIndex={0}>
        {hidden
          ? <EyeOff className="esm-icon esm-icon-xs" />
          : <Folder className="esm-icon esm-icon-xs" />}
        <span className="esm-truncate">{label}</span>
      </span>
    </Tip>
  );
};

const ExpiryCell = ({ record }: { record: ShareManagementRecord }) => {
  const value = formatShareDate(record.expiresAt);
  return (
    <Tip content={`有效期：${value}`}>
      <span
        className={cn(
          "esm-expiry-value esm-info-line",
          !record.expiresAt && "permanent",
          record.status === "expired" && "expired-text",
        )}
        tabIndex={0}
      >
        {record.status === "expired"
          ? <Clock3 className="esm-icon esm-icon-xs" />
          : <CalendarDays className="esm-icon esm-icon-xs" />}
        {value}
      </span>
    </Tip>
  );
};

const StatusBadge = ({ record }: { record: ShareManagementRecord }) => (
  <Tip content={`状态：${SHARE_STATUS_LABEL[record.status]}`}>
    <span className={cn("esm-status-badge", record.status)} tabIndex={0}>
      {record.status === "valid"
        ? <Check className="esm-icon esm-icon-xs" />
        : <Clock3 className="esm-icon esm-icon-xs" />}
      {SHARE_STATUS_LABEL[record.status]}
    </span>
  </Tip>
);

const RowActions = ({
  record,
  direction,
  onPreview,
  onManage,
  onCancel,
  onDelete,
  onDownload,
  onTransfer,
  onFeedback,
}: {
  record: ShareManagementRecord;
  direction: ShareManagementDirection;
  onPreview: () => void;
  onManage: () => void;
  onCancel: () => Promise<void>;
  onDelete: () => void;
  onDownload: () => Promise<void>;
  onTransfer: () => Promise<void>;
  onFeedback: Props["onFeedback"];
}) => {
  const copyLink = async () => {
    const copied = await copyTextToClipboard(copyValueForRecord(record));
    onFeedback(copied ? (record.password ? "链接与密码已复制" : "链接已复制") : "浏览器未允许剪贴板访问", copied ? "success" : "error");
  };
  if (direction === "incoming") {
    const canExport = record.status === "valid" && record.canDownload;
    return (
      <div className="esm-row-actions">
        <ActionButton label="预览" onClick={onPreview}><Eye className="esm-icon esm-icon-xs" /></ActionButton>
        <ActionButton
          label={record.status === "expired" ? "分享已过期" : record.canDownload ? "下载" : "仅查看分享不可下载"}
          disabled={!canExport}
          onClick={() => void onDownload().catch(() => undefined)}
        >
          <Download className="esm-icon esm-icon-xs" />
        </ActionButton>
        <ActionButton
          label={record.status === "expired" ? "分享已过期" : record.canDownload ? "转存" : "仅查看分享不可转存"}
          disabled={!canExport}
          onClick={() => void onTransfer().catch(() => undefined)}
        >
          <Paperclip className="esm-icon esm-icon-xs" />
        </ActionButton>
        <ActionButton label="分享详情" onClick={onManage}><Info className="esm-icon esm-icon-xs" /></ActionButton>
        {record.canDeleteRecord ? (
          <ActionButton label="删除记录" danger onClick={onDelete}><Trash2 className="esm-icon esm-icon-xs" /></ActionButton>
        ) : null}
      </div>
    );
  }
  return (
    <div className="esm-row-actions">
      <ActionButton label="预览" onClick={onPreview}><Eye className="esm-icon esm-icon-xs" /></ActionButton>
      <ActionButton
        label={record.method === "public" ? "复制链接" : "站内共享没有公开链接"}
        disabled={record.method !== "public"}
        onClick={() => void copyLink().catch(() => undefined)}
      >
        <Copy className="esm-icon esm-icon-xs" />
      </ActionButton>
      <ActionButton label={record.method === "public" ? "管理分享" : "管理站内共享"} onClick={onManage}>
        <Settings2 className="esm-icon esm-icon-xs" />
      </ActionButton>
      <ActionButton label="取消分享" danger onClick={() => void onCancel().catch(() => undefined)}>
        <Ban className="esm-icon esm-icon-xs" />
      </ActionButton>
    </div>
  );
};

export const ShareManagementSection = ({
  direction,
  kind,
  userId,
  onPreview,
  onManage,
  onCancel,
  onDelete,
  onDeleteMany,
  onDownload,
  onTransfer,
  onDownloadSearchHit,
  onTransferSearchHit,
  onFeedback,
  onSelectFolder,
}: Props) => {
  const incoming = direction === "incoming";
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [method, setMethod] = useState<MethodFilter>("");
  const [permission, setPermission] = useState<PermissionFilter>("");
  const [status, setStatus] = useState<StatusFilter>("");
  const [sharedFrom, setSharedFrom] = useState("");
  const [sharedTo, setSharedTo] = useState("");
  const [sortBy, setSortBy] = useState<ShareManagementSortBy>(DEFAULT_SORT_BY);
  const [sortDir, setSortDir] = useState<ShareManagementSortDirection>(DEFAULT_SORT_DIR);
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [collapsedSearchIds, setCollapsedSearchIds] = useState<Set<string>>(() => new Set());
  const [busyAction, setBusyAction] = useState<"cancel" | "download" | "transfer" | "delete" | null>(null);

  useEffect(() => {
    const normalized = search.trim();
    const timer = window.setTimeout(() => setDebouncedSearch(normalized), normalized ? 280 : 0);
    return () => window.clearTimeout(timer);
  }, [search]);

  const query = useInfiniteQuery({
    queryKey: [
      "share-management",
      direction,
      kind,
      userId,
      debouncedSearch,
      method,
      permission,
      status,
      sharedFrom,
      sharedTo,
      sortBy,
      sortDir,
    ],
    queryFn: ({ pageParam, signal }) => api.getShareManagementSection(direction, kind, {
      cursor: pageParam,
      q: debouncedSearch || undefined,
      method: !incoming && method ? method : undefined,
      permission: incoming && permission ? permission : undefined,
      status: status || undefined,
      sharedFrom: sharedFrom || undefined,
      sharedTo: sharedTo || undefined,
      sortBy,
      sortDir,
      signal,
    }),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: Boolean(userId),
    retry: false,
    refetchOnMount: "always",
  });
  const records = useMemo(
    () => query.data?.pages.flatMap((page) => page.records) ?? [],
    [query.data],
  );
  const totalCount = query.data?.pages[0]?.totalCount ?? null;
  const initialLoading = Boolean(userId) && query.isPending;

  const eligible = useMemo(
    () => records.filter((record) => (
      shareRecordCanBatch(direction, record) || (incoming && record.canDeleteRecord)
    )),
    [direction, incoming, records],
  );
  const selectedRecords = useMemo(
    () => records.filter((record) => selectedIds.has(record.id)),
    [records, selectedIds],
  );
  const exportableSelectedRecords = useMemo(
    () => selectedRecords.filter((record) => shareRecordCanBatch(direction, record)),
    [direction, selectedRecords],
  );
  const deletableSelectedRecords = useMemo(
    () => selectedRecords.filter((record) => incoming && record.canDeleteRecord),
    [incoming, selectedRecords],
  );
  const filtersActive = Boolean(search || method || permission || status || sharedFrom || sharedTo);
  const allEligibleSelected = eligible.length > 0 && eligible.every((record) => selectedIds.has(record.id));

  useEffect(() => {
    setSelectedIds((current) => {
      if (current.size === 0) return current;
      const available = new Set(records.map((record) => record.id));
      const next = new Set([...current].filter((id) => available.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [records]);

  useEffect(() => {
    setSelectedIds(new Set());
    setCollapsedSearchIds(new Set());
  }, [debouncedSearch, method, permission, sharedFrom, sharedTo, sortBy, sortDir, status]);

  const handleSort = (column: ShareManagementSortBy) => {
    if (sortBy === column) {
      setSortDir((current) => current === "asc" ? "desc" : "asc");
      return;
    }
    setSortBy(column);
    setSortDir(defaultSortDirection(column));
  };

  const toggleSelecting = () => {
    setSelecting((current) => {
      if (current) setSelectedIds(new Set());
      return !current;
    });
  };
  const toggleAll = () => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (allEligibleSelected) eligible.forEach((record) => next.delete(record.id));
      else eligible.forEach((record) => next.add(record.id));
      return next;
    });
  };
  const toggleSearchHits = (id: string) => {
    setCollapsedSearchIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const runBatch = async (
    action: "cancel" | "download" | "transfer" | "delete",
    targets: ShareManagementRecord[] = selectedRecords,
  ) => {
    if (targets.length === 0) return;
    setBusyAction(action);
    try {
      if (action === "cancel") await onCancel(targets);
      if (action === "download") await onDownload(targets);
      if (action === "transfer") await onTransfer(targets);
      if (action === "delete") await onDeleteMany(targets);
      setSelectedIds(new Set());
    } finally {
      setBusyAction(null);
    }
  };
  const clearFilters = () => {
    setSearch("");
    setMethod("");
    setPermission("");
    setStatus("");
    setSharedFrom("");
    setSharedTo("");
  };

  return (
    <article className={cn("esm-share-block", selecting && "is-selecting")} data-kind={kind}>
      <header className="esm-block-header">
        <div className="esm-block-title-group">
          <span className="esm-block-title-icon">
            <KindIcon kind={kind} assetType={kind === "asset" ? "file" : null} />
          </span>
          <h2 className="esm-block-title">{SHARE_KIND_LABEL[kind]}</h2>
          <span className="esm-block-count">
            {initialLoading || query.isError ? "—" : totalCount ?? records.length} 条
          </span>
        </div>
        <div className="esm-block-tools">
          <label className="esm-search-field">
            <Search className="esm-icon esm-icon-xs" />
            <input
              type="search"
              value={search}
              placeholder={kind === "asset" ? "搜索附件及文件夹内文件" : `搜索${SHARE_KIND_LABEL[kind]}`}
              aria-label={kind === "asset" ? "搜索附件及文件夹内文件" : `搜索${SHARE_KIND_LABEL[kind]}`}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          {incoming ? (
            <select
              className="esm-compact-select"
              value={permission}
              aria-label="筛选权限"
              onChange={(event) => setPermission(event.target.value as PermissionFilter)}
            >
              <option value="">全部权限</option>
              <option value="read">仅查看</option>
              <option value="download">可下载与转存</option>
            </select>
          ) : (
            <select
              className="esm-compact-select"
              value={method}
              aria-label="筛选分享方式"
              onChange={(event) => setMethod(event.target.value as MethodFilter)}
            >
              <option value="">全部方式</option>
              <option value="public">公开链接</option>
              <option value="internal">站内共享</option>
            </select>
          )}
          <select
            className="esm-compact-select"
            value={status}
            aria-label="筛选状态"
            onChange={(event) => setStatus(event.target.value as StatusFilter)}
          >
            <option value="">全部状态</option>
            <option value="valid">有效</option>
            <option value="expired">已过期</option>
          </select>
          <DateFilter
            from={sharedFrom}
            to={sharedTo}
            onChange={(from, to) => {
              setSharedFrom(from);
              setSharedTo(to);
            }}
          />
          <button
            type="button"
            className="esm-button esm-selection-toggle"
            aria-pressed={selecting}
            onClick={toggleSelecting}
          >
            <ListChecks className="esm-icon esm-icon-xs" />
            {selecting ? "完成" : "多选"}
          </button>
        </div>
      </header>

      {selecting ? (
        <div className="esm-bulk-bar">
          <div className="esm-bulk-summary">
            <span>已选择 <span className="esm-bulk-count">{selectedRecords.length}</span> 项</span>
            <span className="esm-bulk-warning">
              {incoming && selectedRecords.length > 0
                ? "下载与转存仅限可用记录；删除仅限直接接收记录"
                : ""}
            </span>
          </div>
          <div className="esm-bulk-actions">
            {incoming ? (
              <>
                <button
                  type="button"
                  className="esm-button"
                  disabled={exportableSelectedRecords.length === 0 || busyAction !== null}
                  onClick={() => void runBatch("download", exportableSelectedRecords)}
                >
                  {busyAction === "download" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Download className="esm-icon esm-icon-xs" />}
                  下载
                </button>
                <button
                  type="button"
                  className="esm-button primary"
                  disabled={exportableSelectedRecords.length === 0 || busyAction !== null}
                  onClick={() => void runBatch("transfer", exportableSelectedRecords)}
                >
                  {busyAction === "transfer" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Paperclip className="esm-icon esm-icon-xs" />}
                  转存
                </button>
                <button
                  type="button"
                  className="esm-button danger"
                  disabled={deletableSelectedRecords.length === 0 || busyAction !== null}
                  onClick={() => void runBatch("delete", deletableSelectedRecords)}
                >
                  {busyAction === "delete" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Trash2 className="esm-icon esm-icon-xs" />}
                  删除
                </button>
              </>
            ) : (
              <button
                type="button"
                className="esm-button danger"
                disabled={selectedRecords.length === 0 || busyAction !== null}
                onClick={() => void runBatch("cancel")}
              >
                {busyAction === "cancel" ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : <Ban className="esm-icon esm-icon-xs" />}
                取消分享
              </button>
            )}
          </div>
        </div>
      ) : null}

      <div className="esm-table-wrap">
        <table className="esm-share-table">
          <thead>
            <tr>
              <th className="esm-select-column">
                <input
                  className="esm-checkbox"
                  type="checkbox"
                  checked={allEligibleSelected}
                  disabled={eligible.length === 0}
                  aria-label="选择当前已加载的全部记录"
                  onChange={toggleAll}
                />
              </th>
              <SortableHeader label="内容" column="title" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} className="esm-col-content" />
              {incoming ? (
                <>
                  <SortableHeader label="分享人" column="owner" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} className="esm-col-owner" />
                  <SortableHeader label="来源 / 路径" column="path" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} className="esm-col-source" />
                  <SortableHeader label="权限" column="permission" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} className="esm-col-permission" />
                </>
              ) : (
                <>
                  <SortableHeader label="分享方式" column="method" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} className="esm-col-method" />
                  <SortableHeader
                    label="分享信息"
                    column="viewCount"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={handleSort}
                    className="esm-col-share-info"
                    description="按访问次数排序"
                  />
                </>
              )}
              <SortableHeader label="分享时间" column="createdAt" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} className="esm-col-date" />
              <SortableHeader label="有效期" column="expiresAt" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} className="esm-col-expiry" />
              <SortableHeader label="状态" column="status" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} className="esm-col-status" />
              <th className="esm-col-actions">操作</th>
            </tr>
          </thead>
          <tbody>
            {records.map((record) => {
              const canBatch = shareRecordCanBatch(direction, record) || (incoming && record.canDeleteRecord);
              const searchHits = kind === "asset" ? matchingSearchHits(record, debouncedSearch) : [];
              const hitsExpanded = searchHits.length > 1 && !collapsedSearchIds.has(record.id);
              return (
                <Fragment key={record.id}>
                  <tr className={cn(record.status === "expired" && "is-expired", hitsExpanded && "has-expanded-search-hits")}>
                    <td className="esm-select-column">
                      <input
                        className="esm-checkbox"
                        type="checkbox"
                        checked={selectedIds.has(record.id)}
                        disabled={!canBatch}
                        aria-label={"选择 " + record.title}
                        onChange={(event) => {
                          setSelectedIds((current) => {
                            const next = new Set(current);
                            if (event.target.checked) next.add(record.id);
                            else next.delete(record.id);
                            return next;
                          });
                        }}
                      />
                    </td>
                    <td className="esm-cell-main">
                      <ContentCell
                        record={record}
                        direction={direction}
                        searchHits={searchHits}
                        hitsExpanded={hitsExpanded}
                        onToggleHits={searchHits.length > 1 ? () => toggleSearchHits(record.id) : undefined}
                        onPreview={(hit) => onPreview(record, hit)}
                        onSelectFolder={incoming && record.kind === "asset" && record.assetType === "folder"
                          && record.status === "valid" && record.canDownload && onSelectFolder
                          ? () => onSelectFolder(record)
                          : undefined}
                      />
                    </td>
                    {incoming ? (
                      <>
                        <td className="esm-cell-owner" data-label="分享人"><OwnerCell record={record} /></td>
                        <td className="esm-cell-source" data-label="来源 / 路径"><SourceCell record={record} /></td>
                        <td className="esm-cell-permission" data-label="权限">
                          <Tip content={"权限：" + SHARE_PERMISSION_LABEL[record.permission]}>
                            <span className={cn("esm-permission-badge", record.permission === "download" && "edit")} tabIndex={0}>
                              {record.permission === "download"
                                ? <Download className="esm-icon esm-icon-xs" />
                                : <Eye className="esm-icon esm-icon-xs" />}
                              {SHARE_PERMISSION_LABEL[record.permission]}
                            </span>
                          </Tip>
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="esm-cell-method" data-label="分享方式"><MethodBadge record={record} /></td>
                        <td className="esm-cell-share-info" data-label="分享信息">
                          <ShareInfoCell record={record} onFeedback={onFeedback} />
                        </td>
                      </>
                    )}
                    <td className="esm-cell-date" data-label="分享时间">
                      <Tip content={"分享时间：" + formatShareDate(record.createdAt)}>
                        <span className="esm-date-value" tabIndex={0}>{formatShareDate(record.createdAt)}</span>
                      </Tip>
                    </td>
                    <td className="esm-cell-expiry" data-label="有效期"><ExpiryCell record={record} /></td>
                    <td className="esm-cell-status" data-label="状态"><StatusBadge record={record} /></td>
                    <td className="esm-cell-actions">
                      <RowActions
                        record={record}
                        direction={direction}
                        onPreview={() => onPreview(record)}
                        onManage={() => onManage(record)}
                        onCancel={() => onCancel([record])}
                        onDelete={() => onDelete(record)}
                        onDownload={() => onDownload([record])}
                        onTransfer={() => onTransfer([record])}
                        onFeedback={onFeedback}
                      />
                    </td>
                  </tr>
                  {hitsExpanded ? (
                    <tr className="esm-search-children-row">
                      <td colSpan={incoming ? 9 : 8}>
                        <SearchHitList
                          record={record}
                          direction={direction}
                          hits={searchHits}
                          onPreview={(hit) => onPreview(record, hit)}
                          onDownload={onDownloadSearchHit ? (hit) => onDownloadSearchHit(record, hit) : undefined}
                          onTransfer={onTransferSearchHit ? (hit) => onTransferSearchHit(record, hit) : undefined}
                        />
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        {initialLoading ? (
          <div className="esm-empty-state" role="status">
            <LoaderCircle className="esm-icon esm-spin" />
            <strong>正在加载{SHARE_KIND_LABEL[kind]}</strong>
          </div>
        ) : query.isError ? (
          <div className="esm-empty-state" role="alert">
            <strong>加载失败</strong>
            <button type="button" className="esm-button" onClick={() => void query.refetch()}>
              <RotateCw className="esm-icon esm-icon-xs" />
              重试
            </button>
          </div>
        ) : records.length === 0 ? (
          <div className="esm-empty-state">
            <Search className="esm-icon" />
            <strong>
              {!filtersActive
                ? direction === "incoming" ? "暂无接收记录" : "暂无分享记录"
                : "没有匹配的记录"}
            </strong>
          </div>
        ) : null}
      </div>
      {records.length > 0 || filtersActive ? (
        <footer className="esm-block-footer">
          <span>
            {records.length > 0
              ? `已加载 ${records.length} 条${totalCount !== null ? ` / 共 ${totalCount} 条` : ""}`
              : "当前筛选结果"}
          </span>
          <div className="esm-block-footer-actions">
            {query.isFetchNextPageError ? <span className="esm-footer-error">加载更多失败</span> : null}
            {filtersActive ? (
              <button type="button" className="esm-text-link" onClick={clearFilters}>清除筛选</button>
            ) : null}
            {query.hasNextPage ? (
              <button
                type="button"
                className="esm-button esm-load-more"
                disabled={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
              >
                {query.isFetchingNextPage ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : null}
                {query.isFetchingNextPage ? "正在加载" : "加载更多"}
              </button>
            ) : null}
          </div>
        </footer>
      ) : null}
    </article>
  );
};
