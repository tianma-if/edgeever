/// <reference types="vite/client" />

declare const __EDGEEVER_BUILD_ID__: string;
declare const __EDGEEVER_BUILD_LABEL__: string;
declare const __EDGEEVER_APP_VERSION__: string;
declare const __EDGEEVER_RELEASED_AT__: string;
declare const __EDGEEVER_RELEASE_SUMMARY__: {
  version: string;
  changes: Record<string, string[]>;
};
declare const __EDGEEVER_DEPLOYMENT_TRIGGER__: string;
declare const __EDGEEVER_DEPLOYMENT_METHOD__: string;
declare const __EDGEEVER_DEVELOPMENT_PROFILE__: "" | "local" | "demo";
declare const __EDGEEVER_DESKTOP_BUILD__: boolean;

interface DesktopGlobalShortcutBinding {
  key: string;
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
}

interface DesktopGlobalShortcutState {
  binding: DesktopGlobalShortcutBinding | null;
  registered: boolean;
  screenshot: DesktopGlobalShortcutBinding | null;
  screenshotRegistered: boolean;
  error?: "invalid" | "unavailable" | "saveFailed";
}

interface DesktopLoginItemState {
  supported: boolean;
  openAtLogin: boolean;
  launchMode: "window" | "tray";
  status: "disabled" | "enabled" | "requires-approval" | "disabled-by-system" | "unavailable";
  error?: "invalid" | "saveFailed";
}

interface DesktopMenuBarState {
  supported: boolean;
  autoHideMenuBar: boolean;
  toggleShortcut?: import("@/lib/app-helpers").ShortcutBinding;
  error?: "invalid" | "saveFailed";
}

/** A main-window sync result for the note shown in a note window. */
interface DesktopNoteWindowSyncUpdate {
  failed: number;
  conflicted: number;
  /** The note as acknowledged by this sync, when it was part of it. */
  memo: import("@edgeever/shared").MemoDetail | null;
}

type DesktopAcpConfigSelectEntry = {
  value: string;
  name: string;
  description?: string;
  group?: string;
};

type DesktopAcpConfigOption =
  | {
    id: string;
    name: string;
    category?: string;
    description?: string;
    type: "select";
    currentValue: string;
    options: DesktopAcpConfigSelectEntry[];
  }
  | {
    id: string;
    name: string;
    category?: string;
    description?: string;
    type: "boolean";
    currentValue: boolean;
  };

type DesktopAcpConfigValues = Record<string, string | boolean>;

interface EdgeEverDesktopBridge {
  backup<A extends keyof import("@edgeever/shared").DesktopBackupActions>(action: A, input?: import("@edgeever/shared").DesktopBackupActions[A]["input"]): Promise<import("@edgeever/shared").DesktopBackupActions[A]["output"]>;
  onBackupStatus(callback: (status: import("@edgeever/shared").DesktopBackupStatus | null) => void): () => void;
  isAvailable: boolean;
  platform?: string;
  titleBarStyle?: "hiddenInset" | "overlay" | "default";
  isFullScreen?(): boolean;
  onFullScreenChange?(callback: (fullscreen: boolean) => void): () => void;
  setTitleBarOverlay?(options: {
    dark?: boolean;
    color?: string;
    symbolColor?: string;
    height?: number;
  }): Promise<boolean>;
  canClearLocalData: boolean;
  recoveredAfterAbnormalExit: boolean;
  apiBaseUrl: string;
  setApiBaseUrl(value: string): Promise<string>;
  getSessionToken(): string;
  copyText(value: string): Promise<boolean>;
  copyHtml(html: string, plainText: string): Promise<boolean>;
  copyImage(bytes: Uint8Array): Promise<boolean>;
  copyFile(bytes: Uint8Array, filename: string): Promise<boolean>;
  readClipboard?(): Promise<{ html: string; text: string; images: Uint8Array[] }>;
  setSessionToken(value: string): Promise<{ stored: boolean }>;
  clearSessionToken(): Promise<{ stored: false }>;
  startCloudOAuth?(input?: {
    provider?: "google" | "apple" | "github";
    locale?: string;
  }): Promise<
    | { ok: true; instanceUrl: string; sessionToken: string }
    | { ok: false; code: string; message?: string }
  >;
  reopenCloudOAuth?(): Promise<{ ok: boolean }>;
  cancelCloudOAuth?(): Promise<{ ok: boolean }>;
  testPicGoConnection(input: { endpoint: string; serverKey?: string }): Promise<boolean>;
  uploadPicGoImage(input: {
    endpoint: string; serverKey?: string; bytes: Uint8Array; filename: string; mimeType: string;
    copy: import("@/lib/picgo").PicGoFailureCopy;
  }): Promise<{ url: string } | { fallback: true }>;
  testImgBedConnection?(input: { endpoint: string; token: string; uploadFolder: string; nameType: import("@/lib/imgbed").ImgBedNameType;
    uploadChannel: import("@/lib/imgbed").ImgBedUploadChannel; channelName: string; serverCompress: boolean; autoRetry: boolean }): Promise<boolean>;
  listImgBedChannels?(input: { endpoint: string; token: string }): Promise<{
    channels: Record<import("@/lib/imgbed").ImgBedUploadChannel, string[]>;
    skipped: Record<import("@/lib/imgbed").ImgBedUploadChannel, number>;
  }>;
  uploadImgBedImage?(input: {
    endpoint: string; token: string; uploadFolder: string; nameType: import("@/lib/imgbed").ImgBedNameType;
    uploadChannel: import("@/lib/imgbed").ImgBedUploadChannel; channelName: string; serverCompress: boolean; autoRetry: boolean;
    bytes: Uint8Array; filename: string; mimeType: string; copy: import("@/lib/picgo").PicGoFailureCopy;
  }): Promise<{ url: string } | { fallback: true }>;
  publicNetworkFetch(requestId: string, input: import("@edgeever/shared").PluginPublicFetchRequest): Promise<import("@edgeever/shared").PluginPublicFetchResponse>;
  cancelPublicNetworkFetch(requestId: string): Promise<void>;
  resolveVideoShortUrl?(url: string): Promise<{ resolvedUrl: string } | null>;
  fetchLinkPreview?(url: string): Promise<{
    url: string;
    title: string;
    description: string;
    faviconUrl: string;
    imageUrl: string;
    fallback?: boolean;
  } | null>;
  openAiProviderStream(requestId: string, input: {
    url: string;
    method?: string;
    headers?: Record<string, string>;
    body: string;
    bodyBytes?: Uint8Array;
  }): Promise<{ status: number; headers: Record<string, string> }>;
  cancelAiProviderStream(requestId: string): void;
  onAiProviderStreamChunk(callback: (requestId: string, chunk: {
    type: "data" | "end" | "error";
    bytes?: ArrayBuffer | Uint8Array;
    message?: string;
  }) => void): () => void;
  clearLocalData(): Promise<
    { scheduled: true }
    | { scheduled: false; errorCode: DesktopLocalDataResetErrorCode }
  >;
  recordRendererError(details: DesktopRendererErrorDetails): Promise<{ recorded: true }>;
  openRendererIssue(details: DesktopRendererErrorDetails): Promise<{ opened: true }>;
  rendererBootstrapReady(): void;
  sidecarStatus(): Promise<{ available: boolean; path: string; scope: string }>;
  systemInfo(): Promise<{
    appVersion: string;
    autoUpdateSupported: boolean;
    platform: string;
    architecture: string;
    runningUnderRosetta?: boolean;
    deviceModel: string;
    osVersion: string;
    osRelease: string;
    electron: string;
    chrome: string;
    dataDir: string;
  }>;
  globalShortcut(): Promise<DesktopGlobalShortcutState>;
  setGlobalShortcut(binding: DesktopGlobalShortcutBinding | null): Promise<DesktopGlobalShortcutState>;
  setScreenshotShortcut(binding: DesktopGlobalShortcutBinding | null): Promise<DesktopGlobalShortcutState>;
  loginItem(): Promise<DesktopLoginItemState | null>;
  setLoginItem(patch: { openAtLogin?: boolean; launchMode?: "window" | "tray" }): Promise<DesktopLoginItemState | null>;
  menuBar?(): Promise<DesktopMenuBarState | null>;
  setMenuBar?(patch: {
    autoHideMenuBar?: boolean;
    toggleShortcut?: import("@/lib/app-helpers").ShortcutBinding;
  }): Promise<DesktopMenuBarState | null>;
  windowMaterialCapabilities?(): Promise<import("@edgeever/plugin-api").PluginWindowCapabilities | null>;
  setWindowMaterial?(options: {
    material: import("@edgeever/plugin-api").PluginWindowMaterial;
    transparentBackground?: boolean;
    appearance?: "light" | "dark";
  } | null): Promise<import("@edgeever/plugin-api").PluginWindowMaterialResult>;
  listAgentSessionSources?(): Promise<import("@edgeever/plugin-api").PluginAgentSessionSourceStatus[]>;
  scanAgentSessions?(
    input?: import("@edgeever/plugin-api").PluginAgentSessionScanInput,
  ): Promise<import("@edgeever/plugin-api").PluginAgentSessionScanResult>;
  captureGlobalShortcut(capturing: boolean): Promise<boolean>;
  setAccountScope(accountId: string | null): Promise<{ ready: true; scope: string }>;
  updateStatus(): Promise<DesktopUpdateStatus>;
  checkUpdate(): Promise<DesktopUpdateStatus>;
  downloadUpdate(): Promise<unknown>;
  installUpdate(): Promise<unknown>;
  onUpdateStatus(callback: (status: DesktopUpdateStatus) => void): () => void;
  sidecarRequest<T = unknown>(method: string, params?: Record<string, unknown>): Promise<T>;
  openAttachment(input: { url: string; filename: string }): Promise<{ ok: boolean; code?: "forbidden" | "blocked" | "unavailable" | "open-failed" }>;
  downloadExternalUrl?(url: string): Promise<{
    ok: boolean;
    state: "completed" | "cancelled" | "interrupted" | "invalid" | "forbidden" | "started";
  }>;
  attachmentWritebacks?(): Promise<DesktopAttachmentWriteback[]>;
  retryAttachmentWriteback?(id: string): Promise<void>;
  revealAttachmentWriteback?(id: string): Promise<void>;
  onAttachmentResourceSaved?(callback: (resource: import("@edgeever/shared").Resource) => void): () => void;
  beginStagedResource(input: { memoId: string; name: string; type: string; size: number; sourceModifiedAt?: string | null }): Promise<{ id: string; partSize: number }>;
  appendStagedResource(id: string, bytes: ArrayBuffer): Promise<{ receivedBytes: number }>;
  completeStagedResource(id: string): Promise<{ id: string }>;
  abortStagedResource(id: string): Promise<void>;
  listStagedResources(): Promise<Array<{
    id: string;
    memoId: string;
    name: string;
    type: string;
    size: number;
    sourceModifiedAt?: string | null;
    uploadSession?: {
      uploadId: string;
      resourceId: string;
      uploadedBytes: number;
      byteSize: number;
    } | null;
  }>>;
  listStagedResourceAliases?(memoId?: string): Promise<Array<{ id: string; memoId: string; resourceId: string }>>;
  recordStagedResourceAlias?(id: string, uploadedUrl: string): Promise<{ id: string; resourceId: string }>;
  recordStagedResourceUploadSession?(
    id: string,
    uploadSession: { uploadId: string; resourceId: string; uploadedBytes: number; byteSize: number } | null,
  ): Promise<{ id: string; uploadSession: { uploadId: string; resourceId: string; uploadedBytes: number; byteSize: number } | null }>;
  remapStagedResourceMemoIds?(mappings: Array<[string, string]>): Promise<{ updated: number }>;
  readStagedResource(id: string): Promise<{ name: string; type: string; bytes: Uint8Array }>;
  readStagedResourcePart(id: string, start: number, length: number): Promise<ArrayBuffer>;
  readResource(id: string): Promise<{ type: string; bytes: Uint8Array }>;
  removeStagedResource(id: string): Promise<void>;
  onCommand(callback: (command: string) => void): () => void;
  noteWindows?(): Promise<string[]>;
  openNoteWindow?(memoId: string): Promise<{ opened: boolean }>;
  focusNoteWindow?(memoId: string): Promise<boolean>;
  onNoteWindowsChanged?(callback: (memoIds: string[]) => void): () => void;
  onNoteWindowCloseRequest?(callback: () => void): () => void;
  resolveNoteWindowClose?(allowed: boolean): void;
  notifyNoteWindowSaved?(): void;
  notifyNoteWindowReady?(): void;
  notifyNoteWindowLoadFailed?(): void;
  sendNoteWindowSync?(memoId: string, update: DesktopNoteWindowSyncUpdate): void;
  onNoteWindowSync?(callback: (update: DesktopNoteWindowSyncUpdate) => void): () => void;
  openMemoInMainWindow?(memoId: string, heading?: string): Promise<boolean>;
  setRichTextHeadingShortcutActive?(active: boolean): void;
  onHeadingShortcut?(callback: (level: number) => void): () => void;
  onHibernatePrepare?(callback: () => void | Promise<void>): () => void;
  syncScheduledTasks(tasks: import("@edgeever/shared").ScheduledTask[]): Promise<{ scheduled: number }>;
  showNotification?(payload: { title: string; body: string; memoId?: string | null }): Promise<{ shown: boolean }>;
  onScheduledTask(callback: (payload: {
    task: import("@edgeever/shared").ScheduledTask;
    scheduledFor: string;
  }) => void | Promise<void>): () => void;
  syncConnectorSchedules?(tasks: Array<{
    id: string;
    connectorId: string;
    bindingId: string;
    cronExpression: string;
    timezone: string;
    missedRunPolicy: "run-once" | "skip";
    isEnabled: boolean;
    createdAt: string;
    updatedAt: string;
    lastRun?: { scheduledFor: string | null } | null;
  }>): Promise<{ scheduled: number }>;
  onConnectorScheduleRun?(callback: (payload: {
    task: { id: string; connectorId: string; bindingId: string };
    scheduledFor: string;
  }) => void | Promise<void>): () => void;
  testConnectorLocally?(payload: {
    providerId: string;
    config: Record<string, unknown>;
    secrets: Record<string, string>;
  }): Promise<{ ok: boolean; accountLabel?: string; detail?: string }>;
  browseConnectorLocally?(payload: {
    providerId: string;
    config: Record<string, unknown>;
    secrets: Record<string, string>;
    params?: { query?: string; parentId?: string; cursor?: string; limit?: number };
  }): Promise<import("@edgeever/shared").ConnectorBrowseResponse>;
  pullConnectorLocally?(payload: {
    providerId: string;
    config: Record<string, unknown>;
    secrets: Record<string, string>;
    bindingConfig: Record<string, unknown>;
    cursor?: string | null;
    selectedExternalIds?: string[];
    limit?: number;
  }): Promise<import("@edgeever/connectors").ConnectorPullResult>;
  pushConnectorLocally?(payload: {
    providerId: string;
    config: Record<string, unknown>;
    secrets: Record<string, string>;
    params: import("@edgeever/connectors").ConnectorPushParams;
  }): Promise<import("@edgeever/connectors").ConnectorPushResult>;
  onImportMarkdown(callback: (payload: { name: string; content: string; filePath?: string }) => void): () => void;
  onImportScreenshot?(callback: (payload: import("@/lib/desktop-screenshot-import").DesktopScreenshotPayload) => void): () => void;
  readWeChatImportMedia?(importId: string, mediaId: string): Promise<{ filename: string; mimeType: string; bytes: Uint8Array }>;
  finishWeChatImport?(importId: string, success: boolean): Promise<void>;
  retryWeChatImport?(importId: string): Promise<boolean>;
  wechatShareExtensionStatus?(): Promise<"enabled" | "check-settings" | "unavailable">;
  claimWeChatShareSetup?(): Promise<boolean>;
  openWeChatShareSettings?(): Promise<boolean>;
  listAcpAdapters?(): Promise<Array<{
    id: "codex" | "claudeCode" | "antigravity" | "openClaw" | "openCode" | "hermesAgent" | "grokBuild" | "deepseekHarness" | "piAgent" | "workbuddyCn" | "workbuddyIntl" | "codebuddy";
    label: string;
    state: "not_installed" | "not_probed" | "installing" | "needs_login" | "available" | "failed";
    detail?: string;
    promptCapabilities?: { image?: boolean; embeddedContext?: boolean };
    version?: string;
    managed?: boolean;
    updateError?: string;
    customPath?: string;
    antigravityMode?: "standalone" | "cli";
    authMethods?: Array<{ id: string; name: string }>;
    configOptions?: DesktopAcpConfigOption[];
  }>>;
  setAcpAdapterMode?(mode: "standalone" | "cli"): Promise<boolean>;
  chooseAcpAdapterPath?(): Promise<string | null>;
  clearAcpAdapterPath?(): Promise<boolean>;
  probeAcpAdapter?(input: { id: "codex" | "claudeCode" | "antigravity" | "openClaw" | "openCode" | "hermesAgent" | "grokBuild" | "deepseekHarness" | "piAgent" | "workbuddyCn" | "workbuddyIntl" | "codebuddy"; path?: string }): Promise<{
    id: "codex" | "claudeCode" | "antigravity" | "openClaw" | "openCode" | "hermesAgent" | "grokBuild" | "deepseekHarness" | "piAgent" | "workbuddyCn" | "workbuddyIntl" | "codebuddy";
    label: string;
    state: "not_installed" | "needs_login" | "available" | "failed";
    detail?: string;
    promptCapabilities?: { image?: boolean; embeddedContext?: boolean };
    version?: string;
    managed?: boolean;
    authMethods?: Array<{ id: string; name: string }>;
    configOptions?: DesktopAcpConfigOption[];
  }>;
  installAcpAdapter?(id: "codex" | "claudeCode" | "antigravity" | "piAgent"): Promise<{ updated: boolean; version?: string; adapter?: {
    id: "codex" | "claudeCode" | "antigravity" | "piAgent";
    label: string;
    state: "not_installed" | "needs_login" | "available" | "failed";
    detail?: string;
    promptCapabilities?: { image?: boolean; embeddedContext?: boolean };
    authMethods?: Array<{ id: string; name: string }>;
  } }>;
  authenticateAcpAdapter?(input: { id: "codex" | "claudeCode" | "antigravity" | "openClaw" | "openCode" | "hermesAgent" | "grokBuild" | "deepseekHarness" | "piAgent" | "workbuddyCn" | "workbuddyIntl" | "codebuddy"; path?: string; methodId: string }): Promise<{
    id: "codex" | "claudeCode" | "antigravity" | "openClaw" | "openCode" | "hermesAgent" | "grokBuild" | "deepseekHarness" | "piAgent" | "workbuddyCn" | "workbuddyIntl" | "codebuddy";
    label: string;
    state: "not_installed" | "needs_login" | "available" | "failed";
    detail?: string;
    authMethods?: Array<{ id: string; name: string }>;
    configOptions?: DesktopAcpConfigOption[];
  }>;
  cancelAcpAuthentication?(id: "codebuddy"): Promise<{ cancelled: boolean }>;
  reopenAcpLoginPage?(id: "codebuddy"): Promise<{ opened: boolean }>;
  prepareAcp?(input: {
    adapterId: "codex" | "claudeCode" | "antigravity" | "openClaw" | "openCode" | "hermesAgent" | "grokBuild" | "deepseekHarness" | "piAgent" | "workbuddyCn" | "workbuddyIntl" | "codebuddy";
    path?: string;
    sessionKey?: string;
    noteAccess?: boolean;
    allowPermissions?: boolean;
    configValues?: DesktopAcpConfigValues;
  }): Promise<{ ready: boolean; configOptions?: DesktopAcpConfigOption[] }>;
  getAcpConfigOptions?(input: {
    adapterId: "codex" | "claudeCode" | "antigravity" | "openClaw" | "openCode" | "hermesAgent" | "grokBuild" | "deepseekHarness" | "piAgent" | "workbuddyCn" | "workbuddyIntl" | "codebuddy";
    path?: string;
    sessionKey?: string;
    noteAccess?: boolean;
    allowPermissions?: boolean;
    configValues?: DesktopAcpConfigValues;
    prepareIfMissing?: boolean;
  }): Promise<{ ok: boolean; configOptions: DesktopAcpConfigOption[]; live?: boolean }>;
  setAcpConfigOption?(input: {
    adapterId: "codex" | "claudeCode" | "antigravity" | "openClaw" | "openCode" | "hermesAgent" | "grokBuild" | "deepseekHarness" | "piAgent" | "workbuddyCn" | "workbuddyIntl" | "codebuddy";
    path?: string;
    sessionKey?: string;
    noteAccess?: boolean;
    allowPermissions?: boolean;
    configId: string;
    value: string | boolean;
    configValues?: DesktopAcpConfigValues;
  }): Promise<{ ok: boolean; configOptions?: DesktopAcpConfigOption[]; error?: string }>;
  promptAcp?(input: {
    adapterId: "codex" | "claudeCode" | "antigravity" | "openClaw" | "openCode" | "hermesAgent" | "grokBuild" | "deepseekHarness" | "piAgent" | "workbuddyCn" | "workbuddyIntl" | "codebuddy";
    path?: string;
    prompt: string;
    contextText?: string;
    historyText?: string;
    sessionKey?: string;
    attachments?: Array<{ filename: string; mediaType: string; dataBase64: string }>;
    noteAccess?: boolean;
    allowPermissions?: boolean;
    ephemeral?: boolean;
    configValues?: DesktopAcpConfigValues;
  }): Promise<{ requestId: string; rejectedAttachments?: Array<{ filename: string; reason: string }> }>;
  cancelAcp?(requestId: string): Promise<{ ok: true }>;
  onAcpEvent?(callback: (event:
    | { requestId: string; type: "text-delta"; text: string; messageId?: string }
    | { requestId: string; type: "reasoning"; text: string }
    | { requestId: string; type: "tool"; name: string; status: string; title?: string }
    | { requestId: string; type: "image"; id: string; mediaType: string; base64: string }
    | { requestId: string; type: "done" }
    | { requestId: string; type: "error"; message: string }
  ) => void): () => void;
  onImportWeChatChat?(callback: (payload: import("@/lib/desktop-share-import").DesktopSharePayload) => void): () => void;
}

interface DesktopUpdateNetworkDiagnostic {
  checkId: number;
  startedAt: number | null;
  elapsedMs: number;
  observedSessions: string[];
  proxyScope: string;
  omittedRequests: number;
  requests: Array<{
    checkId: number;
    requestId: string;
    session: string;
    stage: string;
    url: string | null;
    startedAt: number;
    elapsedMs: number;
    status: "pending" | "completed" | "failed" | "redirected";
    httpStatus: number | null;
    errorCode: string | null;
    redirectUrl?: string | null;
    proxy: { state: "pending" | "resolved" | "failed" | "timeout"; value: string | null; errorCode?: string };
  }>;
}

interface DesktopUpdateDiagnostic {
  at: string;
  stage: string;
  version: string;
  platform: string;
  arch: string;
  code: string | null;
  message: string;
  source: string;
  network?: DesktopUpdateNetworkDiagnostic;
}

interface DesktopUpdateDownloadProgress {
  percent: number | null;
  transferred: number | null;
  total: number | null;
  bytesPerSecond: number | null;
}

interface DesktopUpdateStatus {
  state: "idle" | "available" | "downloaded";
  version: string | null;
  error?: DesktopUpdateDiagnostic | null;
  progress?: DesktopUpdateDownloadProgress | null;
}

type DesktopLocalDataResetErrorCode =
  | "unsafe-data-directory"
  | "application-bundle-not-found"
  | "helper-start-failed"
  | "unexpected";

interface DesktopRendererErrorDetails {
  kind: string;
  message?: string;
  stack?: string;
  componentStack?: string;
  reason?: string;
  exitCode?: number;
}

interface EdgeEverPrintBridge {
  savePdf: () => Promise<Uint8Array>;
}

interface Window {
  edgeeverDesktop?: EdgeEverDesktopBridge;
  edgeeverPrint?: EdgeEverPrintBridge;
}

interface DesktopAttachmentWriteback {
  id: string;
  resourceId: string | null;
  byteSize: number | null;
  metadataAt: number;
  filename: string;
  status: "watching" | "pending" | "saving" | "saved" | "conflict" | "error";
  errorCode: string | null;
  savedAt: number | null;
}
