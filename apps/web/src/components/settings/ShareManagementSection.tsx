import { useInfiniteQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  Ban,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronsUpDown,
  Clock3,
  Download,
  Eye,
  EyeOff,
  Info,
  Link2,
  ListChecks,
  LoaderCircle,
  LockKeyhole,
  Paperclip,
  RotateCw,
  Search,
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
import { ShareRevokeConfirmDialog, useRevokeConfirm } from "@/components/dialogs/ConfirmDialogs";
import { api } from "@/lib/api";
import { copyTextToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import {
  SHARE_KIND_LABEL,
  SHARE_METHOD_LABEL,
  SHARE_PERMISSION_LABEL,
  absoluteShareUrl,
  displayPersonName,
  formatShareDate,
  shareRecordCanBatch,
  type ShareManagementDirection,
} from "./share-management-utils";
import { useShareBlockCardMode } from "./use-share-block-card-mode";
import {
  buildRecordActions,
  CardActions,
  ContentCell,
  ExpiryCell,
  KindIcon,
  matchingSearchHits,
  OwnerCell,
  RowActions,
  SearchHitList,
  SourceCell,
  StatusBadge,
  Tip,
} from "./ShareManagementRecordParts";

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
