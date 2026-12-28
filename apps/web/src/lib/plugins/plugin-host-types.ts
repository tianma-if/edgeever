import type {
  EdgeEverPlugin,
  ExtensionManifest,
  PluginContext,
  PluginEditorActionIcon,
  PluginEditorActionScope,
  PluginEditorDocument,
  PluginEditorSelection,
  PluginEmbedInstance,
  PluginNotificationInput,
  PluginNotificationPermission,
  PluginNotificationResult,
  PluginOpenNoteOptions,
  PluginPanelChrome,
  PluginPanelOpenOptions,
  PluginPanelPresentation,
  PluginSchedule,
  PluginScheduleInput,
  PluginSidebarBadgeTone,
  PluginSidebarIcon,
  PluginSidebarViewLayout,
  PluginThemeState,
} from "@edgeever/plugin-api";
import type { EdgeEverRepository } from "@/lib/repository";
import type { PluginSecretStorage } from "@/lib/plugins/plugin-secret-store";
import type { PluginPackageStorage } from "@/lib/plugins/plugin-package-store";
import type { CommunityRegistryStorage } from "@/lib/plugins/community-registry-store";
import type { PluginCatalogAdapter } from "@/lib/plugins/plugin-catalog-sync";
import type { PluginAgentSessionsAdapter } from "./plugin-agent-sessions-adapter";
import type { PluginWindowMaterialAdapter } from "./plugin-window-material-adapter";
import type { PluginLogEntry, PluginLogErrorDetail, PluginLogSource, PluginLogStorage } from "./plugin-log-store";
import type { ActivePluginProgress, PluginProgressStatus } from "./plugin-progress";

export type { ActivePluginProgress, PluginLogEntry, PluginLogErrorDetail, PluginLogSource, PluginLogStorage, PluginProgressStatus };

export interface RunningPluginCommand {
  pluginId: string;
  commandId: string;
  title: string;
  startedAt: string;
}

export interface InstalledExtension {
  manifestUrl: string;
  manifest: ExtensionManifest;
  /** Schema revision of the host parser that normalized `manifest`. */
  manifestSchemaVersion?: number;
  enabled: boolean;
  installedAt: string;
  catalogUpdatedAt: string;
  error: string | null;
  source: ExtensionInstallSource;
}

export interface ExtensionInstallSource {
  kind: "manifest" | "github" | "marketplace";
  repositoryUrl?: string;
  releaseTag?: string;
  verified: boolean;
  publisher?: "edgeever";
}

export interface RegisteredPluginCommand {
  pluginId: string;
  id: string;
  title: string;
  listed?: boolean;
  menu?: boolean;
}

export interface RegisteredPluginPanel {
  pluginId: string;
  id: string;
  title: string;
  purpose?: "workflow" | "dashboard" | "preview" | "onboarding";
  presentation: PluginPanelPresentation;
}

export interface RegisteredPluginEmbed {
  pluginId: string;
  type: string;
}

export interface RegisteredPluginSidebarItem {
  pluginId: string;
  id: string;
  label: string;
  icon: PluginSidebarIcon;
  badge: number | null;
  badgeTone: PluginSidebarBadgeTone;
  active: boolean;
}

export interface RegisteredPluginSidebarView {
  pluginId: string;
  id: string;
  title: string;
  icon: PluginSidebarIcon;
  layout: PluginSidebarViewLayout;
}

export interface PluginSidebarViewAdapter {
  openSidebarView(pluginId: string, viewId: string): void | Promise<void>;
  closeSidebarView(): void | Promise<void>;
}

export interface RegisteredPluginEditorAction {
  pluginId: string;
  id: string;
  title: string;
  icon: PluginEditorActionIcon;
  scope: PluginEditorActionScope;
}

export interface PluginNotificationAdapter {
  permission(): PluginNotificationPermission | Promise<PluginNotificationPermission>;
  requestPermission(): PluginNotificationPermission | Promise<PluginNotificationPermission>;
  send(pluginId: string, input: PluginNotificationInput): PluginNotificationResult | Promise<PluginNotificationResult>;
  dismissForPlugin?(pluginId: string): void;
}

export interface RegisteredPluginAction {
  pluginId: string;
  id: string;
  title: string;
  type: "command" | "panel";
}

export interface PluginEditorAdapter {
  getSelection(): PluginEditorSelection | null;
  getDocument(): PluginEditorDocument | null;
  replaceDocument(contentMarkdown: string): void;
  insertEmbed(embed: PluginEmbedInstance): void;
  replaceSelection(contentMarkdown: string): void;
  insertAtCursor(contentMarkdown: string): void;
}

export interface PluginNavigationAdapter {
  openNote(noteId: string, notebookId: string, options?: PluginOpenNoteOptions): void | Promise<void>;
  openNotebook?(notebookId: string): void | Promise<void>;
  openTag?(tag: string): void | Promise<void>;
}

export interface PluginPanelChromeAdapter {
  set(chrome: PluginPanelChrome): void;
}

export interface PluginPanelAdapter {
  openPanel(pluginId: string, panelId: string, options?: PluginPanelOpenOptions): void | Promise<void>;
}

export interface PluginScheduleAdapter {
  upsert(pluginId: string, input: PluginScheduleInput): Promise<PluginSchedule>;
  list(pluginId: string): Promise<PluginSchedule[]>;
  remove(pluginId: string, key: string): Promise<void>;
}

export interface PluginHostSnapshot {
  catalogErrors: { extensionId: string | null; message: string }[];
  extensions: InstalledExtension[];
  commands: RegisteredPluginCommand[];
  runningCommands: RunningPluginCommand[];
  activeProgress: ActivePluginProgress[];
  panels: RegisteredPluginPanel[];
  embeds: RegisteredPluginEmbed[];
  sidebarItems: RegisteredPluginSidebarItem[];
  sidebarViews: RegisteredPluginSidebarView[];
  editorActions: RegisteredPluginEditorAction[];
  inlineFieldActionKeys: string[];
  activeThemeId: string | null;
  themeState: PluginThemeState;
}

export interface PluginHostOptions {
  repository: EdgeEverRepository;
  scope: string;
  aiAdapter?: Pick<PluginContext["ai"], "status" | "generate">;
  publicNetworkAdapter?: {
    fetchPublic(
      input: { url: string; method: "GET" | "HEAD"; headers: Record<string, string> },
      options?: { signal?: AbortSignal },
    ): Promise<{ status: number; statusText: string; url: string; headers: Record<string, string>; body: ArrayBuffer }>;
  };
  onWorkspaceChanged?: () => void | Promise<void>;
  onNotice?: (message: string) => void;
  secretStorage?: PluginSecretStorage;
  packageStorage?: PluginPackageStorage;
  logStorage?: PluginLogStorage;
  progressImplicitDelayMs?: number;
  communityRegistryStorage?: CommunityRegistryStorage;
  scheduleAdapter?: PluginScheduleAdapter;
  catalogAdapter?: PluginCatalogAdapter;
  windowMaterialAdapter?: PluginWindowMaterialAdapter;
  agentSessionsAdapter?: PluginAgentSessionsAdapter;
}

export interface ActivePlugin {
  plugin: EdgeEverPlugin;
  disposers: Array<() => void>;
}
