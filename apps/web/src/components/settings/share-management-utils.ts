import type {
  ShareManagementAssetType,
  ShareManagementKind,
  ShareManagementOwner,
  ShareManagementRecord,
} from "@edgeever/shared";
import { getConfiguredDesktopApiBaseUrl } from "@/lib/api";

export type ShareManagementDirection = "outgoing" | "incoming";

export const SHARE_KIND_LABEL: Record<ShareManagementKind, string> = {
  note: "笔记",
  notebook: "笔记本",
  asset: "附件",
};

export const SHARE_METHOD_LABEL = {
  public: "公开链接",
  internal: "站内共享",
} as const;

export const SHARE_PERMISSION_LABEL = {
  read: "仅查看",
  download: "可下载与转存",
} as const;

export const SHARE_STATUS_LABEL = {
  valid: "有效",
  expired: "已过期",
} as const;

export const ASSET_TYPE_LABEL: Record<ShareManagementAssetType, string> = {
  folder: "文件夹",
  image: "图片",
  pdf: "PDF",
  text: "文本",
  audio: "音频",
  video: "视频",
  file: "文件",
};

export const displayPersonName = (person: ShareManagementOwner | null | undefined) => (
  person?.displayName?.trim() || person?.username || ""
);

export const formatShareDate = (value: string | null | undefined) => {
  if (!value) return "永久有效";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getDate()).padStart(2, "0")}`;
};

export const formatShareDateTime = (value: string | null | undefined) => {
  if (!value) return "暂无访问记录";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return `${formatShareDate(value)} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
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

export const copyValueForRecord = (record: ShareManagementRecord) => {
  const link = absoluteShareUrl(record.link);
  if (!link) return "";
  return record.password
    ? `链接：${link} 密码：${record.password}`
    : `链接：${link}`;
};

export const recordMetadata = (
  record: ShareManagementRecord,
  direction: ShareManagementDirection,
) => {
  if (record.kind === "notebook") {
    return [
      `${record.noteCount ?? 0} 篇笔记`,
      `${record.childNotebookCount ?? 0} 个子笔记本`,
      `最近更新：${formatShareDate(record.updatedAt)}`,
    ];
  }
  if (record.kind === "asset") {
    return [
      `类型：${record.assetType ? ASSET_TYPE_LABEL[record.assetType] : "文件"}`,
      record.byteSize ? `大小：${formatBytes(record.byteSize)}` : null,
      `最近更新：${formatShareDate(record.updatedAt)}`,
    ].filter((item): item is string => Boolean(item));
  }
  return [
    direction === "outgoing" || record.showLocation
      ? (record.notebookName || "未分类")
      : "未公开",
    `最近更新：${formatShareDate(record.updatedAt)}`,
  ];
};

export const shareRecordCanBatch = (
  direction: ShareManagementDirection,
  record: ShareManagementRecord,
) => direction === "outgoing" || (record.status === "valid" && record.canDownload);

export const shareRecordContentId = (record: ShareManagementRecord) => (
  record.kind === "asset" ? record.folderId ?? record.resourceId ?? record.contentId : record.contentId
);

const SHARED_RESOURCE_MISSING_MESSAGE = "共享文件已被删除";

const SHARE_TRANSFER_ERROR_MESSAGES: Record<string, string> = {
  share_expired: "分享已过期，无法转存",
  forbidden: "当前分享不允许转存",
  shared_resource_missing: SHARED_RESOURCE_MISSING_MESSAGE,
  duplicate_resource_missing: "共享内容中有文件已不在存储中，无法转存",
  transfer_too_large: "转存内容超过数量或大小限制",
  duplicate_too_large: "转存内容超过数量或大小限制",
  duplicate_unsupported: "共享内容包含暂不支持转存的文件",
  resource_folder_not_found: "目标附件文件夹已不存在，请重新选择",
  notebook_required: "请选择目标笔记本",
  notebook_not_found: "目标笔记本已不存在，请重新选择",
  empty_selection: "请至少选择一个文件或文件夹",
  invalid_selection: "所选内容已不在分享范围内",
  not_found: "分享内容已不存在或已取消",
};

const shareErrorCode = (error: unknown) => {
  if (!error || typeof error !== "object" || !("code" in error)) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
};

export const shareTransferErrorMessage = (error: unknown) => {
  const code = shareErrorCode(error);
  return code
    ? SHARE_TRANSFER_ERROR_MESSAGES[code] ?? "转存失败，请稍后重试"
    : "转存失败，请稍后重试";
};

export const sharePreviewErrorMessage = (error: unknown) => {
  const code = shareErrorCode(error);
  if (code === "shared_resource_missing") return SHARED_RESOURCE_MISSING_MESSAGE;
  if (code === "share_expired") return "该分享已过期，无法预览。";
  if (code === "not_found") return "分享内容已不存在或已取消";
  return "无法加载预览，请稍后重试。";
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
