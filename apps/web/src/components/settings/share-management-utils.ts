import type {
  ShareManagementAssetType,
  ShareManagementKind,
  ShareManagementOwner,
  ShareManagementRecord,
} from "@edgeever/shared";
import { getConfiguredDesktopApiBaseUrl } from "@/lib/api";

export type ShareManagementDirection = "outgoing" | "incoming";

export type ShareManagementTranslate = (key: string, options?: Record<string, unknown>) => string;

export const SHARE_KIND_LABEL: Record<ShareManagementKind, string> = {
  note: "shareManagement.kind.note",
  notebook: "shareManagement.kind.notebook",
  asset: "shareManagement.kind.asset",
};

export const SHARE_METHOD_LABEL = {
  public: "shareManagement.method.public",
  internal: "shareManagement.method.internal",
} as const;

export const SHARE_PERMISSION_LABEL = {
  read: "shareManagement.permission.read",
  download: "shareManagement.permission.download",
} as const;

export const SHARE_STATUS_LABEL = {
  valid: "shareManagement.status.valid",
  expired: "shareManagement.status.expired",
} as const;

export const ASSET_TYPE_LABEL: Record<ShareManagementAssetType, string> = {
  folder: "shareManagement.assetType.folder",
  image: "shareManagement.assetType.image",
  pdf: "shareManagement.assetType.pdf",
  text: "shareManagement.assetType.text",
  audio: "shareManagement.assetType.audio",
  video: "shareManagement.assetType.video",
  file: "shareManagement.assetType.file",
};

export const displayPersonName = (person: ShareManagementOwner | null | undefined) => (
  person?.displayName?.trim() || person?.username || ""
);

export const formatShareDate = (value: string | null | undefined, t: ShareManagementTranslate) => {
  if (!value) return t("shareManagement.neverExpires");
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getDate()).padStart(2, "0")}`;
};

export const formatShareDateTime = (value: string | null | undefined, t: ShareManagementTranslate) => {
  if (!value) return t("shareManagement.noViewRecords");
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return `${formatShareDate(value, t)} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
};

export const formatBytes = (bytes: number | null | undefined) => {
  if (!bytes || bytes < 0) return "-";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
};

export const absoluteShareUrl = (value: string | null | undefined) => {
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value;
  const origin = getConfiguredDesktopApiBaseUrl() || window.location.origin;
  return `${origin.replace(/\/$/, "")}${value.startsWith("/") ? value : `/${value}`}`;
};

export const copyValueForRecord = (record: ShareManagementRecord, t: ShareManagementTranslate) => {
  const link = absoluteShareUrl(record.link);
  if (!link) return "";
  return record.password
    ? t("shareManagement.copyValue.linkWithPassword", { link, password: record.password })
    : t("shareManagement.copyValue.link", { link });
};

export const recordMetadata = (
  record: ShareManagementRecord,
  direction: ShareManagementDirection,
  t: ShareManagementTranslate,
) => {
  if (record.kind === "notebook") {
    return [
      t("shareManagement.metadata.noteCount", { count: record.noteCount ?? 0 }),
      t("shareManagement.metadata.childNotebookCount", { count: record.childNotebookCount ?? 0 }),
      t("shareManagement.metadata.lastUpdated", { date: formatShareDate(record.updatedAt, t) }),
    ];
  }
  if (record.kind === "asset") {
    return [
      t("shareManagement.metadata.type", {
        type: record.assetType ? t(ASSET_TYPE_LABEL[record.assetType]) : t(ASSET_TYPE_LABEL.file),
      }),
      record.byteSize ? t("shareManagement.metadata.size", { size: formatBytes(record.byteSize) }) : null,
      t("shareManagement.metadata.lastUpdated", { date: formatShareDate(record.updatedAt, t) }),
    ].filter((item): item is string => Boolean(item));
  }
  return [
    direction === "outgoing" || record.showLocation
      ? (record.notebookName || t("shareManagement.metadata.uncategorized"))
      : t("shareManagement.metadata.hidden"),
    t("shareManagement.metadata.lastUpdated", { date: formatShareDate(record.updatedAt, t) }),
  ];
};

export const shareRecordCanBatch = (
  direction: ShareManagementDirection,
  record: ShareManagementRecord,
) => direction === "outgoing" || (record.status === "valid" && record.canDownload);

export const shareRecordContentId = (record: ShareManagementRecord) => (
  record.kind === "asset" ? record.folderId ?? record.resourceId ?? record.contentId : record.contentId
);

const SHARE_TRANSFER_ERROR_KEYS: Record<string, string> = {
  share_expired: "shareManagement.errors.transferShareExpired",
  forbidden: "shareManagement.errors.transferForbidden",
  shared_resource_missing: "shareManagement.errors.sharedResourceMissing",
  duplicate_resource_missing: "shareManagement.errors.transferDuplicateResourceMissing",
  transfer_too_large: "shareManagement.errors.transferTooLarge",
  duplicate_too_large: "shareManagement.errors.transferTooLarge",
  duplicate_unsupported: "shareManagement.errors.transferUnsupported",
  resource_folder_not_found: "shareManagement.errors.transferFolderNotFound",
  notebook_required: "shareManagement.errors.transferNotebookRequired",
  notebook_not_found: "shareManagement.errors.transferNotebookNotFound",
  empty_selection: "shareManagement.errors.transferEmptySelection",
  invalid_selection: "shareManagement.errors.transferInvalidSelection",
  not_found: "shareManagement.errors.contentGone",
};

const shareErrorCode = (error: unknown) => {
  if (!error || typeof error !== "object" || !("code" in error)) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
};

export const shareTransferErrorMessage = (error: unknown, t: ShareManagementTranslate) => {
  const code = shareErrorCode(error);
  return code
    ? t(SHARE_TRANSFER_ERROR_KEYS[code] ?? "shareManagement.errors.transferFailed")
    : t("shareManagement.errors.transferFailed");
};

export const sharePreviewErrorMessage = (error: unknown, t: ShareManagementTranslate) => {
  const code = shareErrorCode(error);
  if (code === "shared_resource_missing") return t("shareManagement.errors.sharedResourceMissing");
  if (code === "share_expired") return t("shareManagement.errors.previewExpired");
  if (code === "not_found") return t("shareManagement.errors.contentGone");
  return t("shareManagement.errors.previewLoadFailed");
};

export const isPublicShare = (record: ShareManagementRecord) => record.method === "public";

export const refreshWorkspaceInBackground = (
  refreshWorkspace: (() => void | Promise<void>) | undefined,
) => {
  if (!refreshWorkspace) return;
  void Promise.resolve().then(refreshWorkspace).catch(() => {
    // The transfer is already committed; a later refresh can recover the workspace.
  });
};
