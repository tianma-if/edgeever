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
import { Trans, useTranslation } from "react-i18next";
import type {
  ShareManagementKind,
  ShareManagementRecord,
  ShareManagementSearchHit,
  ShareManagementSortBy,
  ShareManagementSortDirection,
} from "@edgeever/shared";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ShareRevokeConfirmDialog, useRevokeConfirm } from "@/components/dialogs/ConfirmDialogs";
import { api } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import {
  SHARE_KIND_LABEL,
  SHARE_METHOD_LABEL,
  SHARE_PERMISSION_LABEL,
  SHARE_STATUS_LABEL,
  absoluteShareUrl,
  copyValueForRecord,
  displayPersonName,
  formatShareDate,
  recordMetadata,
  shareRecordCanBatch,
  type ShareManagementDirection,
  type ShareManagementTranslate,
} from "./share-management-utils";
import { useShareBlockCardMode } from "./use-share-block-card-mode";

export type ShareManagementFilters = {
  search: string;
  debouncedSearch: string;
  kind: "" | ShareManagementKind;
  method: "" | "public" | "internal";
  permission: "" | "read" | "download";
  status: "" | "valid" | "expired";
  sharedFrom: string;
  sharedTo: string;
};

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
  filters: ShareManagementFilters;
  filtersActive: boolean;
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
  const { t } = useTranslation();
  const active = sortBy === column;
  const button = (
    <button
      type="button"
      className={cn("esm-sort-button", active && "is-active")}
      aria-label={description
        ? t("shareManagement.section.sortWithDescription", { label, description })
        : t("shareManagement.section.sortByAria", { label })}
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

const BulkActionButton = ({
  label,
  tone,
  disabled = false,
  busy = false,
  onClick,
  icon,
}: {
  label: string;
  tone?: "primary" | "danger";
  disabled?: boolean;
  busy?: boolean;
  onClick: () => void;
  icon: ReactNode;
}) => (
  <Tip content={label}>
    <button
      type="button"
      className={cn("esm-button", tone, busy && "is-busy")}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {busy ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : icon}
      <span className="esm-bulk-action-label">{label}</span>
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
  const { t } = useTranslation();
  const [revealed, setRevealed] = useState(false);
  useEffect(() => setRevealed(false), [record.id]);
  if (!record.passwordProtected || !record.password) {
    return (
      <>
        <Tip content={t("shareManagement.section.passwordUnsetTip")}>
          <span className="esm-share-info-main" tabIndex={0}>
            <LockKeyhole className="esm-icon esm-icon-xs" />
            <span className="esm-truncate">{t("shareManagement.section.passwordUnset")}</span>
          </span>
        </Tip>
        <Tip content={t("shareManagement.section.passwordDisabledTip")}>
          <span className="esm-share-info-end" tabIndex={0}>
            <X className="esm-icon esm-icon-xs" />{t("shareManagement.state.disabled")}
          </span>
        </Tip>
      </>
    );
  }
  return (
    <>
      <span className="esm-share-info-main">
        <LockKeyhole className="esm-icon esm-icon-xs" />
        <Tip content={t("shareManagement.section.copyPasswordTip")}>
          <button
            type="button"
            className="esm-password-display"
            onClick={async () => {
              const copied = await copyTextToClipboard(record.password ?? "");
              onFeedback(
                copied ? t("shareManagement.section.passwordCopied") : t("shareManagement.clipboardBlocked"),
                copied ? "success" : "error"
              );
            }}
          >
            {revealed ? record.password : "••••••"}
          </button>
        </Tip>
        <Tip content={revealed ? t("sharing.passwordHide") : t("sharing.passwordReveal")}>
          <button
            type="button"
            className="esm-inline-icon-button"
            aria-label={revealed ? t("sharing.passwordHide") : t("sharing.passwordReveal")}
            aria-pressed={revealed}
            onClick={() => setRevealed((current) => !current)}
          >
            {revealed ? <EyeOff className="esm-icon esm-icon-xs" /> : <Eye className="esm-icon esm-icon-xs" />}
          </button>
        </Tip>
      </span>
      <Tip content={t("shareManagement.section.passwordEnabledTip")}>
        <span className="esm-share-info-end" tabIndex={0}>
          <Check className="esm-icon esm-icon-xs" />{t("shareManagement.state.enabled")}
        </span>
      </Tip>
    </>
  );
};

const RecipientStack = ({ record }: { record: ShareManagementRecord }) => {
  const { t, i18n } = useTranslation();
  const names = record.recipients.map((recipient) => displayPersonName(recipient)).filter(Boolean);
  const separator = /^(zh|ja)/i.test(i18n.language ?? "") ? "、" : ", ";
  const visible = record.recipients.slice(0, 4);
  const overflow = Math.max(0, record.recipients.length - visible.length);
  return (
    <Tip content={t("shareManagement.section.recipientsTip", { names: names.join(separator) || "-" })}>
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
    : t("sharing.viewsCountUntracked");
  const recent = record.trackViews
    ? t("sharing.viewsLast", { date: record.lastViewedAt ? formatShareDate(record.lastViewedAt, t) : "-" })
    : t("sharing.viewsTimeUntracked");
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
        <Tip content={recent}>
          <span className="esm-share-info-end" tabIndex={0}>
            <Clock3 className="esm-icon esm-icon-xs" />
            {recent}
          </span>
        </Tip>
      </div>
    );
  }
  return (
    <div className="esm-share-info">
      <RecipientStack record={record} />
      <Tip content={t("shareManagement.section.permissionTip", { permission: t(SHARE_PERMISSION_LABEL[record.permission]) })}>
        <span className="esm-share-info-end" tabIndex={0}>
          <ShieldCheck className="esm-icon esm-icon-xs" />
          {t(SHARE_PERMISSION_LABEL[record.permission])}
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
      <Tip content={recent}>
        <span className="esm-share-info-end" tabIndex={0}>
          <Clock3 className="esm-icon esm-icon-xs" />
          {recent}
        </span>
      </Tip>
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
  const { t } = useTranslation();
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
      <Tip content={t("shareManagement.section.filterByDateTip")}>
        <button
          type="button"
          className={cn("esm-button", active && "primary")}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <CalendarDays className="esm-icon esm-icon-xs" />
          {active
            ? `${from || t("shareManagement.section.unlimited")} - ${to || t("shareManagement.section.unlimited")}`
            : t("shareManagement.columns.sharedAt")}
        </button>
      </Tip>
      {open ? (
        <div className="esm-date-filter-panel">
          <div className="esm-date-filter-grid">
            <label className="esm-date-filter-field">
              <span>{t("shareManagement.section.startDate")}</span>
              <input type="date" value={draftFrom} onChange={(event) => setDraftFrom(event.target.value)} />
            </label>
            <label className="esm-date-filter-field">
              <span>{t("shareManagement.section.endDate")}</span>
              <input type="date" value={draftTo} onChange={(event) => setDraftTo(event.target.value)} />
            </label>
          </div>
          <div className="esm-date-filter-quick">
            {[7, 30, 90, 365].map((days) => (
              <button key={days} type="button" className="esm-button" onClick={() => setRecentDays(days)}>
                {t("shareManagement.section.recentDays", { days })}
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
              {t("shareManagement.section.clear")}
            </button>
            <button
              type="button"
              className="esm-button primary"
              onClick={() => {
                onChange(draftFrom, draftTo);
                setOpen(false);
              }}
            >
              {t("shareManagement.section.apply")}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
};

const MethodBadge = ({ record }: { record: ShareManagementRecord }) => {
  const { t } = useTranslation();
  if (record.method === "internal") {
    return (
      <Tip content={t("shareManagement.section.internalMethodTip")}>
        <span className="esm-method-badge internal" tabIndex={0}>
          <Users className="esm-icon esm-icon-xs" />{t(SHARE_METHOD_LABEL.internal)}
        </span>
      </Tip>
    );
  }
  const url = absoluteShareUrl(record.link);
  return (
    <Tip content={t("shareManagement.section.linkTip", { url })}>
      <button
        type="button"
        className="esm-method-badge public"
        onClick={() => window.open(url, "_blank", "noopener,noreferrer")}
      >
        <Link2 className="esm-icon esm-icon-xs" />{t(SHARE_METHOD_LABEL.public)}
      </button>
    </Tip>
  );
};

const matchingSearchHits = (record: ShareManagementRecord, search: string) => {
  const query = search.trim().toLocaleLowerCase();
  if (!query) return [];
  const seen = new Set<string>();
  return (record.searchHits ?? []).filter((hit) => {
    const key = `${hit.targetType}:${hit.id}`;
    if (seen.has(key)) return false;
    if (!(hit.title + " " + hit.relativePath).toLocaleLowerCase().includes(query)) return false;
    seen.add(key);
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
  cardSelected,
  cardActionsId,
  onToggleCard,
}: {
  record: ShareManagementRecord;
  direction: ShareManagementDirection;
  searchHits: ShareManagementSearchHit[];
  hitsExpanded: boolean;
  onToggleHits?: () => void;
  onPreview: (hit?: ShareManagementSearchHit | null) => void;
  onSelectFolder?: () => void;
  cardSelected: boolean;
  cardActionsId: string;
  onToggleCard: () => void;
}) => {
  const { t } = useTranslation();
  const metadata = recordMetadata(record, direction, t);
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
            <Tip content={hitsExpanded
              ? t("shareManagement.section.collapseHits")
              : t("shareManagement.section.expandHits")}>
              <button
                type="button"
                className="esm-content-search-hit esm-content-search-summary"
                aria-expanded={hitsExpanded}
                onClick={onToggleHits}
              >
                <Search className="esm-icon esm-icon-xs" />
                <span className="esm-content-search-hit-name">
                  <Trans
                    i18nKey="shareManagement.section.folderHits"
                    values={{ count: searchHits.length }}
                    components={{ strong: <strong /> }}
                  />
                </span>
                {hitsExpanded
                  ? <ChevronDown className="esm-content-search-chevron esm-icon esm-icon-xs" />
                  : <ChevronRight className="esm-content-search-chevron esm-icon esm-icon-xs" />}
              </button>
            </Tip>
          ) : firstHit ? (
            <Tip content={t("shareManagement.section.folderHitTip", { path: firstHit.relativePath })}>
              <button
                type="button"
                className="esm-content-search-hit"
                aria-label={t(firstHit.targetType === "folder"
                  ? "shareManagement.section.openFolderHitAria"
                  : "shareManagement.section.previewFolderHitAria", { path: firstHit.relativePath })}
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
              {t("shareManagement.section.selectPartial")}
            </button>
          </span>
        ) : null}
      </span>
      <button
        type="button"
        className={cn("esm-card-toggle", cardSelected && "is-open")}
        aria-label={cardSelected
          ? t("shareManagement.section.collapseActionsAria", { title: record.title })
          : t("shareManagement.section.expandActionsAria", { title: record.title })}
        aria-expanded={cardSelected}
        aria-controls={cardActionsId}
        onClick={onToggleCard}
      >
        <ChevronDown className="esm-icon esm-icon-xs" />
      </button>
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
  const { t } = useTranslation();
  const canExport = direction === "incoming" && record.status === "valid" && record.canDownload;
  return (
    <div className="esm-search-hit-list">
      {hits.map((hit) => {
        const isFolder = hit.targetType === "folder";
        return (
          <div key={record.id + ":" + hit.id} className="esm-search-hit-item">
            <Tip content={isFolder
              ? t("shareManagement.section.folderHitTip", { path: hit.relativePath })
              : t("shareManagement.section.previewTip", { path: hit.relativePath })}>
              <button
                type="button"
                className="esm-search-hit-main"
                aria-label={t(isFolder
                  ? "shareManagement.section.openFolderHitAria"
                  : "shareManagement.section.previewFolderHitAria", { path: hit.relativePath })}
                onClick={() => onPreview(hit)}
              >
                <span className="esm-search-hit-icon">
                  <KindIcon kind="asset" assetType={hit.assetType} />
                </span>
                <span className="esm-search-hit-name">{hit.title}</span>
                <span className="dot" aria-hidden="true">·</span>
                <span className="esm-search-hit-path">{hit.folderPath || t("shareManagement.section.sharedRoot")}</span>
                {!isFolder
                  ? <Eye className="esm-search-hit-preview esm-icon esm-icon-xs" aria-hidden="true" />
                  : null}
              </button>
            </Tip>
            {isFolder ? (
              <div className="esm-search-hit-actions">
                <ActionButton
                  label={t("shareManagement.section.openFolderHitAria", { path: hit.relativePath })}
                  onClick={() => onPreview(hit)}
                >
                  <ChevronRight className="esm-icon esm-icon-xs" />
                </ActionButton>
              </div>
            ) : canExport && (onDownload || onTransfer) ? (
              <div className="esm-search-hit-actions">
                {onDownload ? (
                  <ActionButton label={t("shareManagement.actions.download")} onClick={() => void onDownload(hit).catch(() => undefined)}>
                    <Download className="esm-icon esm-icon-xs" />
                  </ActionButton>
                ) : null}
                {onTransfer ? (
                  <ActionButton label={t("shareManagement.actions.transfer")} onClick={() => onTransfer(hit)}>
                    <Paperclip className="esm-icon esm-icon-xs" />
                  </ActionButton>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
};

const OwnerCell = ({ record }: { record: ShareManagementRecord }) => {
  const { t } = useTranslation();
  const name = displayPersonName(record.owner) || "-";
  return (
    <Tip content={t("shareManagement.section.ownerTip", { name })}>
      <span className="esm-owner-cell" tabIndex={0}>
        <span className="esm-avatar owner-avatar one">{name.slice(0, 1)}</span>
        <span className="esm-owner-name">{name}</span>
      </span>
    </Tip>
  );
};

const SourceCell = ({ record }: { record: ShareManagementRecord }) => {
  const { t } = useTranslation();
  const hidden = !record.showLocation;
  const label = hidden ? t("sharing.locationHidden") : (record.path || record.title);
  return (
    <Tip content={hidden ? label : t("shareManagement.section.sourceTip", { path: label })}>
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
  const { t } = useTranslation();
  const value = formatShareDate(record.expiresAt, t);
  return (
    <Tip content={t("shareManagement.section.expiryTip", { date: value })}>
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

const StatusBadge = ({ record }: { record: ShareManagementRecord }) => {
  const { t } = useTranslation();
  return (
    <Tip content={t("shareManagement.section.statusTip", { status: t(SHARE_STATUS_LABEL[record.status]) })}>
      <span className={cn("esm-status-badge", record.status)} tabIndex={0}>
        {record.status === "valid"
          ? <Check className="esm-icon esm-icon-xs" />
          : <Clock3 className="esm-icon esm-icon-xs" />}
        {t(SHARE_STATUS_LABEL[record.status])}
      </span>
    </Tip>
  );
};

type RecordAction = {
  id: string;
  label: string;
  shortLabel: string;
  icon: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
};

const buildRecordActions = ({
  record,
  direction,
  onPreview,
  onManage,
  onCancel,
  onDelete,
  onDownload,
  onTransfer,
  onFeedback,
  t,
}: {
  record: ShareManagementRecord;
  direction: ShareManagementDirection;
  onPreview: () => void;
  onManage: () => void;
  onCancel: () => void;
  onDelete: () => void;
  onDownload: () => Promise<void>;
  onTransfer: () => Promise<void>;
  onFeedback: Props["onFeedback"];
  t: ShareManagementTranslate;
}): RecordAction[] => {
  if (direction === "incoming") {
    const canExport = record.status === "valid" && record.canDownload;
    const actions: RecordAction[] = [
      {
        id: "preview",
        label: t("shareManagement.actions.preview"),
        shortLabel: t("shareManagement.actions.preview"),
        icon: <Eye className="esm-icon esm-icon-xs" />,
        onClick: onPreview,
      },
      {
        id: "download",
        label: record.status === "expired"
          ? t("shareManagement.section.shareExpired")
          : record.canDownload
            ? t("shareManagement.actions.download")
            : t("shareManagement.section.readOnlyNoDownload"),
        shortLabel: t("shareManagement.actions.download"),
        icon: <Download className="esm-icon esm-icon-xs" />,
        disabled: !canExport,
        onClick: () => void onDownload().catch(() => undefined),
      },
      {
        id: "transfer",
        label: record.status === "expired"
          ? t("shareManagement.section.shareExpired")
          : record.canDownload
            ? t("shareManagement.actions.transfer")
            : t("shareManagement.section.readOnlyNoTransfer"),
        shortLabel: t("shareManagement.actions.transfer"),
        icon: <Paperclip className="esm-icon esm-icon-xs" />,
        disabled: !canExport,
        onClick: () => void onTransfer().catch(() => undefined),
      },
      {
        id: "manage",
        label: t("shareManagement.actions.shareDetails"),
        shortLabel: t("shareManagement.actions.details"),
        icon: <Info className="esm-icon esm-icon-xs" />,
        onClick: onManage,
      },
    ];
    if (record.canDeleteRecord) {
      actions.push({
        id: "delete",
        label: t("shareManagement.actions.deleteRecord"),
        shortLabel: t("shareManagement.actions.delete"),
        icon: <Trash2 className="esm-icon esm-icon-xs" />,
        danger: true,
        onClick: onDelete,
      });
    }
    return actions;
  }

  const actions: RecordAction[] = [
    {
      id: "preview",
      label: t("shareManagement.actions.preview"),
      shortLabel: t("shareManagement.actions.preview"),
      icon: <Eye className="esm-icon esm-icon-xs" />,
      onClick: onPreview,
    },
  ];
  // Internal shares keep the copy slot so every row stays aligned; it stays greyed out
  // because there is no public link to copy.
  actions.push({
    id: "copy",
    label: record.method === "public"
      ? t("shareManagement.actions.copyLink")
      : t("shareManagement.section.noPublicLink"),
    shortLabel: t("shareManagement.actions.copy"),
    icon: <Copy className="esm-icon esm-icon-xs" />,
    disabled: record.method !== "public",
    onClick: () => {
      void copyTextToClipboard(copyValueForRecord(record, t)).then((copied) => {
        onFeedback(
          copied
            ? (record.password
              ? t("shareManagement.section.linkAndPasswordCopied")
              : t("shareManagement.section.linkCopied"))
            : t("shareManagement.clipboardBlocked"),
          copied ? "success" : "error",
        );
      });
    },
  });
  actions.push(
    {
      id: "manage",
      label: record.method === "public"
        ? t("shareManagement.actions.manageShare")
        : t("shareManagement.section.manageInternal"),
      shortLabel: t("shareManagement.actions.manage"),
      icon: <Settings2 className="esm-icon esm-icon-xs" />,
      onClick: onManage,
    },
    {
      id: "cancel",
      label: t("sharing.revoke"),
      shortLabel: t("shareManagement.actions.revokeShort"),
      icon: <Ban className="esm-icon esm-icon-xs" />,
      danger: true,
      onClick: onCancel,
    },
  );
  return actions;
};

const RowActions = ({ actions }: { actions: RecordAction[] }) => (
  <div className="esm-row-actions">
    {actions.map((action) => (
      <ActionButton
        key={action.id}
        label={action.label}
        danger={action.danger}
        disabled={action.disabled}
        onClick={action.onClick}
      >
        {action.icon}
      </ActionButton>
    ))}
  </div>
);

const CardActions = ({ actions }: { actions: RecordAction[] }) => (
  <div className="esm-card-action-panel-inner">
    <div className="esm-card-actions">
      {actions.map((action) => (
        <button
          key={action.id}
          type="button"
          className={cn("esm-card-action", action.danger && "danger")}
          disabled={action.disabled}
          aria-label={action.label}
          onClick={action.onClick}
        >
          {action.icon}
          <span>{action.shortLabel}</span>
        </button>
      ))}
    </div>
  </div>
);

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
  filters,
  filtersActive,
}: Props) => {
  const { t } = useTranslation();
  const incoming = direction === "incoming";
  const [sortBy, setSortBy] = useState<ShareManagementSortBy>(DEFAULT_SORT_BY);
  const [sortDir, setSortDir] = useState<ShareManagementSortDirection>(DEFAULT_SORT_DIR);
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [collapsedSearchIds, setCollapsedSearchIds] = useState<Set<string>>(() => new Set());
  const [expandedRecordId, setExpandedRecordId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<"cancel" | "download" | "transfer" | "delete" | null>(null);
  const { blockRef, cardMode } = useShareBlockCardMode();

  const query = useInfiniteQuery({
    queryKey: [
      "share-management",
      direction,
      kind,
      userId,
      filters.debouncedSearch,
      filters.method,
      filters.permission,
      filters.status,
      filters.sharedFrom,
      filters.sharedTo,
      sortBy,
      sortDir,
    ],
    queryFn: ({ pageParam, signal }) => api.getShareManagementSection(direction, kind, {
      cursor: pageParam,
      q: filters.debouncedSearch || undefined,
      method: !incoming && filters.method ? filters.method : undefined,
      permission: incoming && filters.permission ? filters.permission : undefined,
      status: filters.status || undefined,
      sharedFrom: filters.sharedFrom || undefined,
      sharedTo: filters.sharedTo || undefined,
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
    setExpandedRecordId(null);
  }, [
    filters.debouncedSearch,
    filters.method,
    filters.permission,
    filters.sharedFrom,
    filters.sharedTo,
    filters.status,
    sortBy,
    sortDir,
  ]);

  useEffect(() => {
    if (!cardMode || !expandedRecordId) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const rows = Array.from(blockRef.current?.querySelectorAll("[data-record-card-id]") ?? []);
      const withinExpanded = rows.some((row) => (
        row.getAttribute("data-record-card-id") === expandedRecordId && row.contains(target)
      ));
      if (!withinExpanded) setExpandedRecordId(null);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [blockRef, cardMode, expandedRecordId]);

  useEffect(() => {
    if (!cardMode) setExpandedRecordId(null);
  }, [cardMode]);

  const handleSort = (column: ShareManagementSortBy) => {
    if (sortBy === column) {
      setSortDir((current) => current === "asc" ? "desc" : "asc");
      return;
    }
    setSortBy(column);
    setSortDir(defaultSortDirection(column));
  };
  const revokeConfirm = useRevokeConfirm<ShareManagementRecord[]>({
    isWorking: busyAction === "cancel",
    onConfirm: (close, targets) => {
      if (!targets || targets.length === 0) return;
      void runBatch("cancel", targets).then(close);
    },
  });

  const toggleSelecting = () => {
    setSelecting((current) => {
      if (current) setSelectedIds(new Set());
      setExpandedRecordId(null);
      return !current;
    });
  };
  const toggleCardSelection = (recordId: string) => {
    if (selecting || !cardMode) return;
    setExpandedRecordId((current) => current === recordId ? null : recordId);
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
    } catch {
      // The owning share-management card reports the concrete failure as feedback.
    } finally {
      setBusyAction(null);
    }
  };
  const sortValue = `${sortBy}:${sortDir}`;
  const presetSortValues = new Set([
    "createdAt:desc",
    "createdAt:asc",
    "expiresAt:asc",
    "title:asc",
    "viewCount:desc",
    "status:asc",
  ]);
  const handleCardSort = (value: string) => {
    const [nextSortBy, nextSortDir] = value.split(":") as [ShareManagementSortBy, ShareManagementSortDirection];
    setSortBy(nextSortBy);
    setSortDir(nextSortDir);
  };
  const emptyUnfiltered = !initialLoading && !query.isError && records.length === 0 && !filtersActive;

  return (
    <article ref={blockRef} className={cn("esm-share-block", incoming && "is-incoming", selecting && "is-selecting")} data-kind={kind}>
      <header className="esm-block-header">
        <div className="esm-block-title-group">
          <span className="esm-block-title-icon">
            <KindIcon kind={kind} assetType={kind === "asset" ? "file" : null} />
          </span>
          <h2 className="esm-block-title">{t(SHARE_KIND_LABEL[kind])}</h2>
          <span className="esm-block-count">
            {initialLoading || query.isError
              ? "—"
              : t("shareManagement.section.recordCount", { count: totalCount ?? records.length })}
          </span>
        </div>
        <div className="esm-block-tools">
          {selecting ? (
            <div className="esm-bulk-tools">
              <div className="esm-bulk-summary" aria-live="polite">
                {incoming && selectedRecords.length > 0 ? (
                  <Tip content={t("shareManagement.section.bulkHint")}>
                    <span className="esm-bulk-count-trigger" tabIndex={0}>
                      <span className="esm-bulk-count-label">
                        <Trans
                          i18nKey="shareManagement.section.selectedCount"
                          values={{ count: selectedRecords.length }}
                          components={{ count: <span className="esm-bulk-count" /> }}
                        />
                      </span>
                      <Info
                        className="esm-icon esm-icon-xs esm-bulk-warning-icon"
                        role="img"
                        aria-label={t("shareManagement.section.bulkHint")}
                      />
                    </span>
                  </Tip>
                ) : (
                  <span className="esm-bulk-count-label">
                    <Trans
                      i18nKey="shareManagement.section.selectedCount"
                      values={{ count: selectedRecords.length }}
                      components={{ count: <span className="esm-bulk-count" /> }}
                    />
                  </span>
                )}
                {incoming && selectedRecords.length > 0 ? (
                  <span className="esm-bulk-warning">
                    {t("shareManagement.section.bulkHint")}
                  </span>
                ) : null}
              </div>
              <div className="esm-bulk-actions">
                {incoming ? (
                  <>
                    <BulkActionButton
                      label={t("shareManagement.actions.download")}
                      disabled={exportableSelectedRecords.length === 0 || busyAction !== null}
                      busy={busyAction === "download"}
                      onClick={() => void runBatch("download", exportableSelectedRecords)}
                      icon={<Download className="esm-icon esm-icon-xs" />}
                    />
                    <BulkActionButton
                      label={t("shareManagement.actions.transfer")}
                      tone="primary"
                      disabled={exportableSelectedRecords.length === 0 || busyAction !== null}
                      busy={busyAction === "transfer"}
                      onClick={() => void runBatch("transfer", exportableSelectedRecords)}
                      icon={<Paperclip className="esm-icon esm-icon-xs" />}
                    />
                    <BulkActionButton
                      label={t("shareManagement.actions.delete")}
                      tone="danger"
                      disabled={deletableSelectedRecords.length === 0 || busyAction !== null}
                      busy={busyAction === "delete"}
                      onClick={() => void runBatch("delete", deletableSelectedRecords)}
                      icon={<Trash2 className="esm-icon esm-icon-xs" />}
                    />
                  </>
                ) : (
                  <BulkActionButton
                    label={t("sharing.revoke")}
                    tone="danger"
                    disabled={selectedRecords.length === 0 || busyAction !== null}
                    busy={busyAction === "cancel"}
                    onClick={() => revokeConfirm.request(selectedRecords)}
                    icon={<Ban className="esm-icon esm-icon-xs" />}
                  />
                )}
              </div>
            </div>
          ) : null}
          <label className="esm-card-sort">
            <span className="sr-only">{t("shareManagement.section.sort")}</span>
            <select
              className="esm-compact-select"
              value={sortValue}
              aria-label={t("shareManagement.section.sortKindAria", { kind: t(SHARE_KIND_LABEL[kind]) })}
              onChange={(event) => handleCardSort(event.target.value)}
            >
              {!presetSortValues.has(sortValue)
                ? <option value={sortValue} disabled>{t("shareManagement.section.currentSort")}</option>
                : null}
              <option value="createdAt:desc">{t("shareManagement.section.sortNewest")}</option>
              <option value="createdAt:asc">{t("shareManagement.section.sortOldest")}</option>
              <option value="expiresAt:asc">{t("shareManagement.section.sortExpiring")}</option>
              <option value="title:asc">{t("shareManagement.section.sortTitle")}</option>
              <option value="viewCount:desc">{t("shareManagement.section.sortViews")}</option>
              <option value="status:asc">{t("shareManagement.section.sortStatus")}</option>
            </select>
            <ChevronDown className="esm-card-sort-chevron esm-icon esm-icon-xs" aria-hidden="true" />
          </label>
          <button
            type="button"
            className="esm-button esm-selection-toggle"
            aria-pressed={selecting}
            onClick={toggleSelecting}
          >
            <ListChecks className="esm-icon esm-icon-xs" />
            {selecting ? t("shareManagement.actions.done") : t("shareManagement.actions.multiSelect")}
          </button>
        </div>
      </header>

      {!emptyUnfiltered ? (
        <>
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
                  aria-label={t("shareManagement.section.selectAllLoadedAria")}
                  onChange={toggleAll}
                />
              </th>
              <SortableHeader label={t("shareManagement.columns.content")} column="title" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} className="esm-col-content" />
              {incoming ? (
                <>
                  <SortableHeader label={t("shareManagement.columns.owner")} column="owner" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} className="esm-col-owner" />
                  <SortableHeader label={t("shareManagement.columns.sourcePath")} column="path" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} className="esm-col-source" />
                  <SortableHeader label={t("shareManagement.columns.permission")} column="permission" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} className="esm-col-permission" />
                </>
              ) : (
                <>
                  <SortableHeader label={t("shareManagement.columns.method")} column="method" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} className="esm-col-method" />
                  <SortableHeader
                    label={t("shareManagement.columns.shareInfo")}
                    column="viewCount"
                    sortBy={sortBy}
                    sortDir={sortDir}
                    onSort={handleSort}
                    className="esm-col-share-info"
                    description={t("shareManagement.section.sortViews")}
                  />
                </>
              )}
              <SortableHeader label={t("shareManagement.columns.sharedAt")} column="createdAt" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} className="esm-col-date" />
              <SortableHeader label={t("shareManagement.columns.expiry")} column="expiresAt" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} className="esm-col-expiry" />
              <SortableHeader label={t("shareManagement.columns.status")} column="status" sortBy={sortBy} sortDir={sortDir} onSort={handleSort} className="esm-col-status" />
              <th className="esm-col-actions">{t("shareManagement.columns.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {records.map((record) => {
              const canBatch = shareRecordCanBatch(direction, record) || (incoming && record.canDeleteRecord);
              const searchHits = kind === "asset" ? matchingSearchHits(record, filters.debouncedSearch) : [];
              const hitsExpanded = searchHits.length > 1 && !collapsedSearchIds.has(record.id);
              const cardSelected = expandedRecordId === record.id;
              const actions = buildRecordActions({
                record,
                direction,
                onPreview: () => onPreview(record),
                onManage: () => onManage(record),
                onCancel: () => revokeConfirm.request([record]),
                onDelete: () => onDelete(record),
                onDownload: () => onDownload([record]),
                onTransfer: () => onTransfer([record]),
                onFeedback,
                t,
              });
              return (
                <Fragment key={record.id}>
                  <tr
                    data-record-card-id={record.id}
                    tabIndex={selecting || !cardMode ? -1 : 0}
                    aria-expanded={cardMode ? cardSelected : undefined}
                    aria-controls={cardMode ? `record-card-actions-${record.id}` : undefined}
                    className={cn(
                      record.status === "expired" && "is-expired",
                      hitsExpanded && "has-expanded-search-hits",
                      cardSelected && "is-card-selected",
                      selectedIds.has(record.id) && "is-bulk-selected",
                    )}
                    onClick={cardMode ? (event) => {
                      if (selecting) return;
                      const target = event.target instanceof Element ? event.target : null;
                      if (target?.closest("button,input,a,select,textarea,label")) return;
                      toggleCardSelection(record.id);
                    } : undefined}
                    onKeyDown={cardMode ? (event) => {
                      if (event.target !== event.currentTarget || selecting) return;
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        toggleCardSelection(record.id);
                      } else if (event.key === "Escape" && cardSelected) {
                        setExpandedRecordId(null);
                      }
                    } : undefined}
                  >
                    <td className="esm-select-column">
                      <input
                        className="esm-checkbox"
                        type="checkbox"
                        checked={selectedIds.has(record.id)}
                        disabled={!canBatch}
                        aria-label={t("shareManagement.section.selectRecordAria", { title: record.title })}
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
                        cardSelected={cardSelected}
                        cardActionsId={`record-card-actions-${record.id}`}
                        onToggleCard={() => toggleCardSelection(record.id)}
                      />
                    </td>
                    {incoming ? (
                      <>
                        <td className="esm-cell-owner" data-label={t("shareManagement.columns.owner")}><OwnerCell record={record} /></td>
                        <td className="esm-cell-source" data-label={t("shareManagement.columns.sourcePath")}><SourceCell record={record} /></td>
                        <td className="esm-cell-permission" data-label={t("shareManagement.columns.permission")}>
                          <Tip content={t("shareManagement.section.permissionTip", { permission: t(SHARE_PERMISSION_LABEL[record.permission]) })}>
                            <span className={cn("esm-permission-badge", record.permission === "download" && "edit")} tabIndex={0}>
                              {record.permission === "download"
                                ? <Download className="esm-icon esm-icon-xs" />
                                : <Eye className="esm-icon esm-icon-xs" />}
                              {t(SHARE_PERMISSION_LABEL[record.permission])}
                            </span>
                          </Tip>
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="esm-cell-method" data-label={t("shareManagement.columns.method")}><MethodBadge record={record} /></td>
                        <td className="esm-cell-share-info" data-label={t("shareManagement.columns.shareInfo")}>
                          <ShareInfoCell record={record} onFeedback={onFeedback} />
                        </td>
                      </>
                    )}
                    <td className="esm-cell-date" data-label={t("shareManagement.columns.sharedAt")}>
                      <Tip content={t("shareManagement.section.sharedAtTip", { date: formatShareDate(record.createdAt, t) })}>
                        <span className="esm-date-value esm-info-line" tabIndex={0}>
                          <CalendarDays className="esm-icon esm-icon-xs" />
                          {formatShareDate(record.createdAt, t)}
                        </span>
                      </Tip>
                    </td>
                    <td className="esm-cell-expiry" data-label={t("shareManagement.columns.expiry")}><ExpiryCell record={record} /></td>
                    <td className="esm-cell-status" data-label={t("shareManagement.columns.status")}><StatusBadge record={record} /></td>
                    <td className="esm-cell-actions">
                      <div className="esm-desktop-actions">
                        <RowActions actions={actions} />
                      </div>
                      <div className="esm-card-action-panel" id={`record-card-actions-${record.id}`}>
                        <CardActions actions={actions} />
                      </div>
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
            <strong>{t("shareManagement.section.loadingKind", { kind: t(SHARE_KIND_LABEL[kind]) })}</strong>
          </div>
        ) : query.isError ? (
          <div className="esm-empty-state" role="alert">
            <strong>{t("shareManagement.section.loadFailed")}</strong>
            <button type="button" className="esm-button" onClick={() => void query.refetch()}>
              <RotateCw className="esm-icon esm-icon-xs" />
              {t("common.retry")}
            </button>
          </div>
        ) : records.length === 0 && filtersActive ? (
          <div className="esm-empty-inline">
            <Search className="esm-icon esm-icon-xs" />
            <span>{t("shareManagement.section.noMatchingRecords")}</span>
          </div>
        ) : null}
      </div>
      {records.length > 0 || query.hasNextPage || query.isFetchNextPageError ? (
        <footer className="esm-block-footer">
          <span>
            {records.length > 0
              ? (totalCount !== null
                ? t("shareManagement.section.loadedOfTotal", { count: records.length, total: totalCount })
                : t("shareManagement.section.loadedCount", { count: records.length }))
              : t("shareManagement.section.currentFilterResult")}
          </span>
          <div className="esm-block-footer-actions">
            {query.isFetchNextPageError
              ? <span className="esm-footer-error">{t("shareManagement.section.loadMoreFailed")}</span>
              : null}
            {query.hasNextPage ? (
              <button
                type="button"
                className="esm-button esm-load-more"
                disabled={query.isFetchingNextPage}
                onClick={() => void query.fetchNextPage()}
              >
                {query.isFetchingNextPage ? <LoaderCircle className="esm-icon esm-icon-xs esm-spin" /> : null}
                {query.isFetchingNextPage ? t("common.loading") : t("sharing.loadMore")}
              </button>
            ) : null}
          </div>
        </footer>
      ) : null}
        </>
      ) : null}
      {emptyUnfiltered ? (
        <div className="esm-table-wrap">
          <div className="esm-empty-state">
            <Search className="esm-icon" />
            <strong>
              {incoming
                ? t("shareManagement.section.noReceivedRecords")
                : t("shareManagement.section.noSharedRecords")}
            </strong>
          </div>
        </div>
      ) : null}
      {revokeConfirm.open && revokeConfirm.payload ? (
        <ShareRevokeConfirmDialog
          count={revokeConfirm.payload.length}
          isWorking={revokeConfirm.isWorking}
          onCancel={revokeConfirm.cancel}
          onConfirm={revokeConfirm.confirm}
        />
      ) : null}
    </article>
  );
};
