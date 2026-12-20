import type { ReactNode } from "react";
import { Trans, useTranslation } from "react-i18next";
import {
  Ban,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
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
  ListChecks,
  NotebookText,
  Paperclip,
  Search,
  Settings2,
  Trash2,
} from "lucide-react";
import type { ShareManagementRecord, ShareManagementSearchHit } from "@edgeever/shared";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { copyTextToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import {
  SHARE_STATUS_LABEL,
  copyValueForRecord,
  displayPersonName,
  formatShareDate,
  recordMetadata,
  type ShareManagementDirection,
  type ShareManagementTranslate,
} from "./share-management-utils";

export const Tip = ({ content, children }: { content: string; children: ReactNode }) => (
  <Tooltip>
    <TooltipTrigger asChild>{children}</TooltipTrigger>
    <TooltipContent side="top" className="whitespace-nowrap">{content}</TooltipContent>
  </Tooltip>
);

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

export const KindIcon = ({ kind, assetType }: Pick<ShareManagementRecord, "kind" | "assetType">) => {
  if (kind === "notebook") return <NotebookText className="esm-icon" />;
  if (kind === "note") return <FileText className="esm-icon" />;
  if (assetType === "folder") return <Folder className="esm-icon" />;
  if (assetType === "image") return <ImageIcon className="esm-icon" />;
  if (assetType === "audio") return <FileAudio className="esm-icon" />;
  if (assetType === "video") return <FileVideo className="esm-icon" />;
  return <Paperclip className="esm-icon" />;
};

export const matchingSearchHits = (record: ShareManagementRecord, search: string) => {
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

export const ContentCell = ({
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

export const SearchHitList = ({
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

export const OwnerCell = ({ record }: { record: ShareManagementRecord }) => {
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

export const SourceCell = ({ record }: { record: ShareManagementRecord }) => {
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

export const ExpiryCell = ({ record }: { record: ShareManagementRecord }) => {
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

export const StatusBadge = ({ record }: { record: ShareManagementRecord }) => {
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

export const buildRecordActions = ({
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
  onFeedback: (message: string, tone?: "success" | "error") => void;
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

export const RowActions = ({ actions }: { actions: RecordAction[] }) => (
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

export const CardActions = ({ actions }: { actions: RecordAction[] }) => (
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
