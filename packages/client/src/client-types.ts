import type {
  AiDecisionModelSettings,
  AiDecisionModelSettingsUpdateInput,
  AiPreparedDecisionModel,
  AiProvider,
  AiTranscriptionStandard,
  ApiToken,
  BackupVersion,
  DeploymentMetadata,
  InstanceUser,
  JsonBackupRevision,
  LoginDeviceSession,
  ManagedMemoShare,
  MemoDetail,
  MemoRevision,
  MemoShare,
  MemoSummary,
  MemoTemplate,
  Notebook,
  ObjectStorageSettings,
  PublicMemoShare,
  Resource,
  ResourceListItem,
  ResourceStorageSummary,
  ScheduledTask,
  ScheduledTaskRun,
  SyncBootstrapResponse,
  SyncChange,
  SyncChangesResponse,
  TagSummary,
  WorkspaceExtension,
} from "@edgeever/shared";
import type { EdgeEverClientRequestContext } from "./request-transport";

export type EdgeEverClientOptions = {
  baseUrl?: string | (() => string);
  token?: string | null | (() => string | null | undefined);
  fetch?: typeof fetch;
  /** @deprecated All AI generation now uses client-direct transport. */
  directAiGeneration?: boolean;
  /** @deprecated Use allowAiServerFallback for browser transports. */
  tryDirectAiGeneration?: boolean;
  /** Web only: retry initial network/CORS failures through the instance. */
  allowAiServerFallback?: boolean;
  /** Used only for the model provider request; defaults to `fetch`. */
  providerFetch?: typeof fetch;
  localDecisionModel?: {
    (action: "prepare"): Promise<AiPreparedDecisionModel>;
    (action: "get" | "save" | "delete", input?: AiDecisionModelSettingsUpdateInput): Promise<
      Omit<AiDecisionModelSettings, "provider" | "baseUrl" | "modelId"> & Partial<AiDecisionModelSettings>
    >;
  };
  /**
   * Reads the public models.dev catalogue when a model service reports no limits (#652);
   * defaults to the global `fetch`, and `null` turns the fallback off.
   */
  modelCatalogFetch?: typeof fetch | null;
  /**
   * Optional client-local attachment handlers for Built-in Companion so PDF
   * extraction, inline <= 4 MiB media, and audio/video transcription execute
   * on the client without loading Workers memory.
   */
  companionAttachmentTools?: {
    readResource?: (args: {
      resource: Resource;
      provider: AiProvider;
      signal?: AbortSignal;
    }) => Promise<unknown>;
    transcribeResource?: (args: {
      resource: Resource;
      signal?: AbortSignal;
    }) => Promise<unknown>;
  };
  beforeRequest?: (context: EdgeEverClientRequestContext) => void | Promise<void>;
  shouldAttachToken?: (path: string) => boolean;
  onUnauthorized?: (context: EdgeEverClientRequestContext) => void | Promise<void>;
};

export type InstanceHealth = {
  ok: true;
  tableSchemaVersion?: number;
  tableViewLayouts?: string[];
  tableCapabilities?: string[];
  name: string;
  edition?: "cloud" | "self-hosted" | string | null;
  cloudName?: string | null;
  runtime?: string | null;
  containerImageSource?: "official-ghcr" | "custom" | "unknown" | string | null;
  authMode?: string | null;
  build?: string | null;
  deployment?: DeploymentMetadata | null;
  deploymentVersionCreatedAt?: string | null;
  /** Self-hosted images only: when the container image was built. */
  buildCreatedAt?: string | null;
  /** Self-hosted images only: how the container image was built, not how it was deployed. */
  buildProvenance?: DeploymentMetadata | null;
  migration?: string | null;
  storage?: {
    database?: "d1" | "sqlite" | string | null;
    resources?: "r2" | "filesystem" | "s3" | string | null;
  } | null;
  objectStorageProvider?: "builtin" | "s3" | "unknown" | string | null;
};

export type InstanceRelease = {
  version: string;
  changes: Record<string, readonly string[]>;
};

export type MemoFilterMode = "all" | "tagged" | "untagged" | "pinned";
export type MemoSortMode = "updated-desc" | "updated-asc" | "created-desc" | "created-asc" | "title-asc" | "title-desc";

export type ListNotebooksResponse = {
  notebooks: Notebook[];
};

export type ListMemosResponse = {
  memos: MemoSummary[];
  totalCount?: number;
  nextCursor: string | null;
};

export type ListMemoRevisionsResponse = {
  revisions: MemoRevision[];
};

export type ListResourcesResponse = {
  resources: ResourceListItem[];
  summary: ResourceStorageSummary;
};

export type ListTagsResponse = {
  tags: TagSummary[];
};

export type ListApiTokensResponse = {
  apiTokens: ApiToken[];
  availableScopes: string[];
};

export type ApiTokenUpdateResponse = {
  apiToken: ApiToken;
};

export type InstanceStorageUsageResponse = {
  summary: ResourceStorageSummary;
  users: { userId: string; summary: ResourceStorageSummary }[];
};

export type ListUsersResponse = {
  users: InstanceUser[];
};

export type UserResponse = {
  user: InstanceUser;
};

export type ListLoginDeviceSessionsResponse = {
  sessions: LoginDeviceSession[];
};

export type ObjectStorageSettingsResponse = {
  settings: ObjectStorageSettings;
  externalSettings?: ObjectStorageSettings | null;
};

export type MemoResponse = {
  memo: MemoDetail;
};

export type ListTemplatesResponse = {
  templates: MemoTemplate[];
};

export type TemplateResponse = {
  template: MemoTemplate;
};

export type ListScheduledTasksResponse = {
  tasks: ScheduledTask[];
};

export type ListWorkspaceExtensionsResponse = {
  extensions: WorkspaceExtension[];
};

export type WorkspaceExtensionResponse = {
  extension: WorkspaceExtension;
};

export type ScheduledTaskResponse = {
  task: ScheduledTask;
};

export type ScheduledTaskRunResponse = {
  run: ScheduledTaskRun;
};

export type ScheduledTaskRunsResponse = {
  runs: ScheduledTaskRun[];
  totalCount: number;
  nextOffset: number | null;
};

export type ScheduledTaskRunHistoryItem = ScheduledTaskRun & {
  taskName: string;
  pluginId: string;
  ownerPluginId: string | null;
  pluginScheduleKey: string | null;
};

export type ScheduledTaskRunHistoryResponse = {
  runs: ScheduledTaskRunHistoryItem[];
  totalCount: number;
  nextOffset: number | null;
};

export type MemoShareResponse = {
  share: MemoShare | null;
};

export type ListMemoSharesResponse = {
  shares: ManagedMemoShare[];
  nextOffset: number | null;
};

export type PublicMemoShareResponse = {
  share: PublicMemoShare;
};

export type NotebookResponse = {
  notebook: Notebook;
};

export type MarkdownExportPage = {
  version?: BackupVersion;
  notebookId?: string;
  memos: MemoDetail[];
  resources: Resource[];
  totalCount?: number;
  nextOffset: number | null;
  nextCursor?: string | null;
};

export type JsonBackupPage = MarkdownExportPage & {
  revisions: JsonBackupRevision[];
};

export type AiProviderCreatePayload = {
  provider: AiProvider;
  displayName: string;
  baseUrl: string;
  apiKey: string;
  isEnabled: boolean;
  initialModelId?: string;
  customHeaders?: Record<string, string> | null;
};

export type AiProviderUpdatePayload = {
  provider: AiProvider;
  displayName: string;
  baseUrl: string;
  apiKey?: string;
  isEnabled: boolean;
  customHeaders?: Record<string, string> | null;
};

export type AiTranscriptionProviderCreatePayload = {
  provider: AiTranscriptionStandard;
  displayName: string;
  baseUrl: string;
  apiKey: string;
  isEnabled: boolean;
  initialModelId?: string;
};

export type AiTranscriptionProviderUpdatePayload = {
  provider: AiTranscriptionStandard;
  displayName: string;
  baseUrl: string;
  apiKey?: string;
  isEnabled: boolean;
};

/** @deprecated Use SyncBootstrapResponse; kept for mobile source compatibility. */
export type MobileSyncBootstrapPage = SyncBootstrapResponse;

/** @deprecated Use SyncChange; kept for mobile source compatibility. */
export type MobileSyncChange = SyncChange;

/** @deprecated Use SyncChangesResponse; kept for mobile source compatibility. */
export type MobileSyncChangesPage = SyncChangesResponse;

export type { SyncBootstrapResponse, SyncChangesResponse };
