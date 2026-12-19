import type { InternalSharePermission } from "./types";

export type ShareManagementMethod = "public" | "internal";
export type ShareManagementKind = "note" | "notebook" | "asset";
export type ShareManagementStatus = "valid" | "expired";
export type ShareManagementSortBy =
  | "title"
  | "method"
  | "owner"
  | "path"
  | "permission"
  | "createdAt"
  | "expiresAt"
  | "status"
  | "viewCount";
export type ShareManagementSortDirection = "asc" | "desc";
export type ShareManagementAssetType =
  | "folder"
  | "image"
  | "pdf"
  | "text"
  | "audio"
  | "video"
  | "file";

export type ShareManagementOwner = {
  id: string;
  username: string;
  displayName: string | null;
};

export type ShareManagementRecipient = ShareManagementOwner & {
  shareId: string;
  permission: InternalSharePermission;
  expiresAt: string | null;
  status: ShareManagementStatus;
};

export type ShareManagementSearchHit = {
  id: string;
  targetType: "resource" | "folder";
  resourceId: string | null;
  title: string;
  folderId: string | null;
  relativePath: string;
  folderPath: string;
  mimeType: string | null;
  byteSize: number | null;
  assetType: ShareManagementAssetType;
};

export type ShareManagementRecord = {
  id: string;
  kind: ShareManagementKind;
  method: ShareManagementMethod;
  contentId: string;
  shareId: string;
  shareIds: string[];
  title: string;
  notebookId: string | null;
  notebookName: string | null;
  path: string;
  metadata: string[];
  searchText: string;
  owner: ShareManagementOwner | null;
  recipients: ShareManagementRecipient[];
  permission: InternalSharePermission;
  createdAt: string;
  updatedAt: string;
  expiresAt: string | null;
  status: ShareManagementStatus;
  canPreview: boolean;
  canCopy: boolean;
  canDownload: boolean;
  canTransfer: boolean;
  canManage: boolean;
  canDeleteRecord: boolean;
  inherited: boolean;
  link: string | null;
  rawLink: string | null;
  customCode: string | null;
  passwordProtected: boolean;
  password?: string | null;
  viewCount: number;
  lastViewedAt: string | null;
  trackViews: boolean;
  showLocation: boolean;
  resourceId: string | null;
  folderId: string | null;
  assetType: ShareManagementAssetType | null;
  mimeType: string | null;
  byteSize: number | null;
  noteCount: number | null;
  childNotebookCount: number | null;
  searchHits?: ShareManagementSearchHit[];
};

export type ShareManagementListResponse = {
  records: ShareManagementRecord[];
  nextCursor: string | null;
};

export type ShareManagementSectionQuery = {
  cursor?: string | null;
  limit?: number;
  q?: string;
  method?: ShareManagementMethod;
  permission?: InternalSharePermission;
  status?: ShareManagementStatus;
  sharedFrom?: string;
  sharedTo?: string;
  sortBy?: ShareManagementSortBy;
  sortDir?: ShareManagementSortDirection;
};

export type ShareManagementSection = {
  records: ShareManagementRecord[];
  totalCount: number | null;
  nextCursor: string | null;
};

export type ShareManagementResponse = {
  outgoing: {
    notes: ShareManagementSection;
    notebooks: ShareManagementSection;
    assets: ShareManagementSection;
  };
  incoming: {
    notes: ShareManagementSection;
    notebooks: ShareManagementSection;
    assets: ShareManagementSection;
  };
};

export type ShareManagementCounts = {
  outgoing: {
    notes: number;
    notebooks: number;
    assets: number;
  };
  incoming: {
    notes: number;
    notebooks: number;
    assets: number;
  };
};

export type SharedWithMeViewInput = {
  shareId: string;
  kind: ShareManagementKind;
};

export type PublicShareViewInput = {
  kind: ShareManagementKind;
  token: string;
};

export type InternalShareUpdateInput = {
  recipientIds: string[];
  permission: InternalSharePermission;
  expiresAt: string | null;
  trackViews: boolean;
  showLocation: boolean;
};

export type ShareViewRecordResponse = {
  ok: true;
  tracked: boolean;
  viewCount?: number;
  lastViewedAt?: string | null;
};

export type InternalShareBatchTarget = {
  kind: "memo" | "notebook" | "resource" | "folder";
  targetId: string;
};

export type InternalShareBatchInput = {
  action: "grant" | "revoke";
  targets: InternalShareBatchTarget[];
  userId?: string;
  username?: string;
  permission?: InternalSharePermission;
  expiresAt?: string | null;
  trackViews?: boolean;
  showLocation?: boolean;
};

export type InternalShareBatchResultItem = InternalShareBatchTarget & {
  status: "granted" | "revoked" | "skipped" | "missing";
  targetKey: string;
};

export type InternalShareBatchResponse = {
  action: "grant" | "revoke";
  changed: number;
  skipped: number;
  results: InternalShareBatchResultItem[];
};

export type ShareManagementTransferRecord = {
  kind: ShareManagementKind;
  contentId: string;
  shareId: string;
  assetSelection?: ShareManagementAssetSelection;
};

export type ShareManagementCancelItem = {
  method: ShareManagementMethod;
  kind: ShareManagementKind;
  contentId: string;
};

export type ShareManagementBatchCancelResponse = {
  ok: true;
  cancelled: number;
  missing: number;
};

export type ShareManagementAssetSelection = {
  includeNodeIds: string[];
  excludeNodeIds: string[];
};

export type ShareManagementTransferInput = {
  records: ShareManagementTransferRecord[];
  targetNotebookId?: string | null;
  targetFolderId?: string | null;
};

export type ShareManagementTransferResponse = {
  transferred: number;
  notes: number;
  notebooks: number;
  assets: number;
};

export type ShareManagementResourceInfo = {
  id: string;
  filename: string;
  mimeType: string | null;
  byteSize: number;
  kind: "image" | "attachment";
};

export type SharedContentPreview =
  | {
      kind: "note";
      id: string;
      title: string;
      notebookName: string | null;
      contentJson: unknown;
      contentMarkdown: string;
      updatedAt: string;
      permission: InternalSharePermission;
      expiresAt: string | null;
      status: ShareManagementStatus;
      owner: ShareManagementOwner | null;
    }
  | {
      kind: "notebook";
      id: string;
      title: string;
      updatedAt: string;
      permission: InternalSharePermission;
      expiresAt: string | null;
      status: ShareManagementStatus;
      owner: ShareManagementOwner | null;
      notes: Array<{
        id: string;
        title: string;
        notebookId: string;
        notebookName: string | null;
        updatedAt: string;
      }>;
    }
  | {
      kind: "asset";
      id: string;
      title: string;
      assetType: ShareManagementAssetType;
      mimeType: string | null;
      byteSize: number | null;
      permission: InternalSharePermission;
      expiresAt: string | null;
      status: ShareManagementStatus;
      owner: ShareManagementOwner | null;
      resourceId: string | null;
      folderId: string | null;
    };
