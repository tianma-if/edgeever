import type { PluginNoteKind, PluginContentDocument, PluginDiagramGraph, PluginDiagramEditInput, PluginTableDocument, PluginTableEditInput, PluginPosterDocument, PluginPosterEditInput, PluginInfographicDocument, PluginInfographicEditInput } from "./structured-notes";
import type { PluginSettingValue } from "./manifest";
import type { PluginThemeState } from "./theme";
import type { PluginJsonValue, PluginPanel, PluginPanelActionVariant, PluginPanelOpenOptions } from "./panel-chrome";
export * from "./structured-notes";
export type { ExtensionPlatform, LocalizedExtensionMetadata, ExtensionLocales, } from "./extension-common";
export { PLUGIN_API_VERSION, PLUGIN_PERMISSIONS, PLUGIN_SETTING_ICONS, parseExtensionManifest, type PluginPermission, type PluginManifest, type PluginSettingIcon, type PluginSettingGroup, type PluginSettingListItem, type PluginSettingList, type PluginSettingField, type PluginSettingsSchema, type PluginSettingValue, type ExtensionManifest, } from "./manifest";
export { THEME_API_VERSION, THEME_TOKEN_NAMES, defineTheme, resolveThemeTokens, getThemeContrastWarnings, type ThemeTokenName, type ThemeTokens, type ThemeManifest, type PluginThemeState, type ThemeContrastWarning, type ParseExtensionManifestOptions, } from "./theme";
export { MARKETPLACE_REGISTRY_VERSION, isReservedMarketplacePluginId, parseMarketplaceRegistry, mergeCommunityMarketplace, rememberMarketplaceRevocations, type MarketplaceEntry, type MarketplaceRevocation, type MarketplaceRegistry, } from "./marketplace";
export { normalizePluginPanelChrome, type PluginJsonValue, type PluginPanelPresentation, type PluginPanelPurpose, type PluginPanelOpenOptions, type PluginPanelActionVariant, type PluginPanelAction, type PluginPanelSelectOption, type PluginPanelToolbarItem, type PluginPanelEmptyState, type PluginPanelChrome, type PluginPanelShell, type PluginPanelMountContext, type PluginPanelCloseDecision, type PluginPanel, } from "./panel-chrome";
export declare const PLUGIN_WINDOW_MATERIALS: readonly ["none", "glass", "mica", "sidebar", "hud"];
export type PluginWindowMaterial = (typeof PLUGIN_WINDOW_MATERIALS)[number];
export type PluginWindowPlatform = "darwin" | "win32" | "linux" | "web";
export interface PluginWindowCapabilities {
    platform: PluginWindowPlatform;
    supportsMaterial: boolean;
    materials: PluginWindowMaterial[];
}
export interface PluginWindowMaterialOptions {
    material: PluginWindowMaterial;
    /**
     * When true (default for non-"none" materials), makes the native window background
     * transparent so CSS translucent surfaces can show system vibrancy/acrylic behind them.
     */
    transparentBackground?: boolean;
}
export interface PluginWindowMaterialResult {
    applied: boolean;
    material: PluginWindowMaterial;
    transparentBackground: boolean;
}
export declare const PLUGIN_AGENT_SESSION_SOURCES: readonly ["claude-code", "codex", "antigravity", "hermes-agent", "workbuddy", "deepseek-harness"];
export type PluginAgentSessionSource = (typeof PLUGIN_AGENT_SESSION_SOURCES)[number];
export interface PluginAgentSessionSourceStatus {
    source: PluginAgentSessionSource;
    available: boolean;
    rootPath: string | null;
    sessionCount: number;
    latestUpdatedAt: string | null;
}
export interface PluginAgentSessionMessage {
    role: "user" | "assistant";
    text: string;
    timestamp: string | null;
}
export interface PluginAgentSessionRecord {
    source: PluginAgentSessionSource;
    sessionId: string;
    title: string | null;
    workspacePath: string | null;
    startedAt: string | null;
    updatedAt: string;
    messageCount: number;
    truncated: boolean;
    messages: PluginAgentSessionMessage[];
}
export interface PluginAgentSessionScanInput {
    sources?: PluginAgentSessionSource[];
    /** ISO-8601 timestamp; only sessions/messages updated after this point are included. */
    since?: string;
    /** Maximum number of sessions returned (default 40, max 200). */
    maxSessions?: number;
    /** Maximum number of messages kept per session (default 40, max 200). */
    maxMessagesPerSession?: number;
    /** Maximum characters kept per message (default 2000, max 8000). */
    maxCharsPerMessage?: number;
    /** Maximum total characters across all returned messages (default 120000, max 500000). */
    maxTotalChars?: number;
}
export interface PluginAgentSessionScanResult {
    scannedAt: string;
    sessions: PluginAgentSessionRecord[];
    skippedCount: number;
    truncated: boolean;
    warnings: string[];
}
export declare const PLUGIN_API_ERROR_CODES: readonly ["NOTE_CONFLICT", "RESOURCE_CONFLICT", "INVALID_MARKDOWN_EDIT", "STRUCTURED_NOTE_REQUIRED", "INVALID_STRUCTURED_EDIT", "NOTE_TYPE_MISMATCH", "TABLE_DATA_CHANGES_REQUIRED", "HOST_UPGRADE_REQUIRED"];
export type PluginApiErrorCode = (typeof PLUGIN_API_ERROR_CODES)[number];
export interface PluginApiError extends Error {
    code: PluginApiErrorCode;
}
export interface PluginNoteSummary {
    kind: PluginNoteKind;
    id: string;
    notebookId: string;
    title: string | null;
    excerpt: string;
    tags: string[];
    isPinned: boolean;
    createdAt: string;
    updatedAt: string;
}
export interface PluginNote extends PluginNoteSummary {
    /** Full persisted document; read-only through this API. Special payloads also live in contentMarkdown. */
    contentJson: PluginContentDocument;
    revision: number;
    contentMarkdown: string;
    contentText: string;
    contentHash: string;
}
/**
 * A replacement range in a note's Markdown source. Offsets use JavaScript
 * UTF-16 string indices and ranges are half-open: [from, to).
 */
export interface PluginMarkdownEdit {
    from: number;
    to: number;
    insert: string;
}
export interface PluginMarkdownEditInput {
    expectedRevision: number;
    expectedContentHash: string;
    edits: PluginMarkdownEdit[];
}
export interface PluginNoteQuery {
    notebookId?: string;
    text?: string;
    tags?: string[];
    /** When true, only return notes that contain Markdown task list items. */
    hasTaskItems?: boolean;
    sort?: "updated-desc" | "updated-asc" | "created-desc" | "created-asc" | "title-asc" | "title-desc";
    limit?: number;
    offset?: number;
}
export interface PluginNoteCreateInput {
    notebookId: string;
    title?: string;
    contentMarkdown?: string;
    tags?: string[];
}
export interface PluginNoteUpdateInput {
    title?: string;
    contentMarkdown?: string;
    tags?: string[];
}
export interface PluginNoteQueryResult {
    notes: PluginNoteSummary[];
    totalCount: number;
    nextOffset: number | null;
}
export interface PluginNoteContentQueryResult {
    notes: PluginNote[];
    totalCount: number;
    nextOffset: number | null;
}
export interface PluginNotebook {
    id: string;
    parentId: string | null;
    name: string;
    memoCount: number;
}
export interface PluginNoteRevision {
    id: string;
    noteId: string;
    revision: number;
    title: string | null;
    tags: string[];
    contentMarkdown: string;
    contentText: string;
    createdAt: string;
}
export interface PluginResource {
    id: string;
    noteId: string;
    kind: "image" | "attachment";
    mimeType: string | null;
    filename: string | null;
    byteSize: number;
    contentHash: string | null;
    width: number | null;
    height: number | null;
    createdAt: string;
    updatedAt: string;
    url: string;
}
export interface PluginTag {
    name: string;
    noteCount: number;
}
export interface PluginTemplate {
    id: string;
    name: string;
    description: string | null;
    title: string | null;
    contentMarkdown: string;
    tags: string[];
    createdAt: string;
    updatedAt: string;
}
export type PluginEventMap = {
    "settings.changed": {
        key: string;
    };
    "note.created": {
        note: PluginNote;
        origin?: {
            kind: "template";
            templateId: string;
        };
    };
    "note.updated": {
        note: PluginNote;
    };
    "note.deleted": {
        noteId: string;
    };
    "tag.changed": {
        previousName?: string;
        name?: string;
        deleted?: boolean;
    };
    "template.created": {
        template: PluginTemplate;
    };
    "template.updated": {
        template: PluginTemplate;
    };
    "template.deleted": {
        templateId: string;
    };
    "resource.created": {
        resource: PluginResource;
    };
    "resource.updated": {
        resource: PluginResource;
    };
    "resource.deleted": {
        resourceId: string;
    };
    "workspace.sync-queue-changed": Record<string, never>;
    "workspace.synced": {
        bootstrapped: boolean;
        changed: number;
    };
    "theme.changed": PluginThemeState;
};
export interface PluginCommand {
    id: string;
    title: string;
    /**
     * When false, the command stays in the plugin toolbar menu but is omitted from
     * marketplace and plugin-manager cards. Defaults to true.
     */
    listed?: boolean;
    /**
     * When false, the command is omitted from the plugin toolbar menu.
     * Use this for a card-only launcher that already has a dashboard panel in the menu.
     * Defaults to true.
     */
    menu?: boolean;
    run: () => void | Promise<void>;
}
export type PluginScheduleMissedRunPolicy = "run-once" | "skip";
export interface PluginScheduleInput {
    /** Stable plugin-local identifier. Reusing it updates the same persistent schedule. */
    key: string;
    name: string;
    commandId: string;
    cronExpression: string;
    timezone?: string;
    missedRunPolicy?: PluginScheduleMissedRunPolicy;
    isEnabled?: boolean;
}
export interface PluginSchedule extends Required<Omit<PluginScheduleInput, "timezone" | "missedRunPolicy" | "isEnabled">> {
    timezone: string;
    missedRunPolicy: PluginScheduleMissedRunPolicy;
    isEnabled: boolean;
    runsOnThisDevice: boolean;
    lastRun: {
        status: "running" | "succeeded" | "failed";
        scheduledFor: string;
        startedAt: string;
        finishedAt: string | null;
        errorMessage: string | null;
    } | null;
}
export interface PluginEditorSelection {
    noteId: string;
    from: number;
    to: number;
    empty: boolean;
    text: string;
    contentMarkdown: string;
}
export interface PluginEditorDocument {
    noteId: string;
    contentMarkdown: string;
    hasUnsavedChanges: boolean;
}
export interface PluginOpenNoteOptions {
    /** Opens in-note search and reveals the first exact text match. */
    search?: string;
    /**
     * When true, exits any active plugin sidebar view and returns to the
     * built-in notebooks sidebar before opening the note.
     * Defaults to false so notes open alongside the active plugin sidebar view.
     */
    exitSidebarView?: boolean;
}
export interface PluginEmbedInput {
    type: string;
    resourceId: string;
    previewResourceId?: string;
    title?: string;
    data?: PluginJsonValue;
}
export interface PluginEmbedInstance extends PluginEmbedInput {
    id: string;
    pluginId: string;
    previewResourceId: string;
    title: string;
    data: PluginJsonValue;
}
export interface PluginEmbedRenderer {
    type: string;
    mount(container: HTMLElement, embed: PluginEmbedInstance): void | (() => void) | Promise<void | (() => void)>;
}
export declare const PLUGIN_SIDEBAR_ICONS: readonly ["layout-grid", "list-todo", "calendar", "bell", "inbox", "sparkles", "bookmark", "compass", "puzzle", "rss", "network"];
export type PluginSidebarIcon = (typeof PLUGIN_SIDEBAR_ICONS)[number];
export type PluginSidebarBadgeTone = "default" | "danger";
export interface PluginSidebarItemInput {
    id: string;
    label: string;
    icon?: PluginSidebarIcon;
    badge?: number | null;
    badgeTone?: PluginSidebarBadgeTone;
    active?: boolean;
    onClick: () => void | Promise<void>;
}
export interface PluginSidebarItemUpdate {
    label?: string;
    icon?: PluginSidebarIcon;
    badge?: number | null;
    badgeTone?: PluginSidebarBadgeTone;
    active?: boolean;
}
export interface PluginSidebarItemHandle {
    update(patch: PluginSidebarItemUpdate): void;
    dispose(): void;
}
export type PluginSidebarViewLayout = "two-column" | "three-column";
export interface PluginSidebarViewMountContext {
    /** Switches the sidebar back to EdgeEver's built-in notebooks view. */
    close(): void;
}
export interface PluginSidebarView {
    id: string;
    title: string;
    icon?: PluginSidebarIcon;
    /**
     * Layout used when an EdgeEver native note is open while this sidebar view is active.
     * Defaults to "two-column" (hides the middle note list so the custom sidebar sits next to the full-width editor).
     */
    layout?: PluginSidebarViewLayout;
    mount(container: HTMLElement, context: PluginSidebarViewMountContext): void | (() => void) | Promise<void | (() => void)>;
}
export type PluginNotificationPermission = "granted" | "denied" | "default" | "unsupported";
export interface PluginNotificationAction {
    id: string;
    label: string;
    variant?: PluginPanelActionVariant;
}
export interface PluginNotificationInput {
    title: string;
    body: string;
    noteId?: string;
    subtitle?: string;
    actions?: PluginNotificationAction[];
    onClick?: () => void | Promise<void>;
    onAction?: (actionId: string) => void | Promise<void>;
}
export interface PluginNotificationResult {
    systemShown: boolean;
    bannerShown: boolean;
}
export declare const PLUGIN_EDITOR_ACTION_ICONS: readonly ["calendar-clock", "list-todo", "bell", "sparkles", "puzzle"];
export type PluginEditorActionIcon = (typeof PLUGIN_EDITOR_ACTION_ICONS)[number];
export type PluginEditorActionScope = "task-item";
export interface PluginEditorAction {
    id: string;
    title: string;
    icon?: PluginEditorActionIcon;
    scope: PluginEditorActionScope;
    run: () => void | Promise<void>;
}
export interface PluginInlineFieldClickInfo {
    key: string;
    value: string;
    noteId: string | null;
}
export interface PluginInlineFieldAction {
    id: string;
    /** Inline field keys handled by this plugin (case-insensitive, e.g. ["due", "remind"]). */
    keys: string[];
    onClick: (info: PluginInlineFieldClickInfo) => void | Promise<void>;
}
export interface PluginProgressUpdate {
    /** Current step or status message. */
    message?: string;
    /** Optional determinate completion percentage in the range 0-100. Pass null to switch back to indeterminate. */
    percent?: number | null;
}
export interface PluginProgressReporter {
    report(update: PluginProgressUpdate): void;
}
export interface PluginProgressOptions {
    /** Short title describing the running operation. */
    title: string;
    /** Optional initial step message. */
    message?: string;
    /** Optional initial completion percentage (0-100). */
    percent?: number | null;
    /** When true, shows a Cancel button wired to the AbortSignal passed to the task. Defaults to false. */
    cancellable?: boolean;
}
export declare const PLUGIN_LOG_LEVELS: readonly ["debug", "info", "warn", "error"];
export type PluginLogLevel = (typeof PLUGIN_LOG_LEVELS)[number];
export interface PluginLogger {
    debug(message: string, detail?: unknown): void;
    info(message: string, detail?: unknown): void;
    warn(message: string, detail?: unknown): void;
    error(message: string, detail?: unknown): void;
}
export interface PluginContext {
    pluginId: string;
    logger: PluginLogger;
    ai: {
        status(): Promise<{
            configured: boolean;
            modelName?: string;
        }>;
        generate(input: {
            system: string;
            prompt: string;
            maxOutputTokens?: number;
            signal?: AbortSignal;
        }): Promise<{
            text: string;
        }>;
        transcribeResource(noteId: string, resourceId: string): Promise<{
            text: string;
            resourceId: string;
            filename: string;
        }>;
        transcribeMedia(media: Blob, options?: {
            signal?: AbortSignal;
        }): Promise<{
            text: string;
        }>;
    };
    agentSessions: {
        /** Lists supported local AI agent session stores detected on this desktop device. Desktop only. */
        listSources(): Promise<PluginAgentSessionSourceStatus[]>;
        /** Scans local AI agent sessions read-only with built-in secret redaction and size bounds. Desktop only. */
        scan(input?: PluginAgentSessionScanInput): Promise<PluginAgentSessionScanResult>;
    };
    notes: {
        query(input?: PluginNoteQuery): Promise<PluginNoteQueryResult>;
        queryContent(input?: PluginNoteQuery): Promise<PluginNoteContentQueryResult>;
        get(noteId: string): Promise<PluginNote>;
        editMarkdown(noteId: string, input: PluginMarkdownEditInput): Promise<PluginNote>;
        create(input: PluginNoteCreateInput): Promise<PluginNote>;
        update(noteId: string, input: PluginNoteUpdateInput): Promise<PluginNote>;
        delete(noteId: string, options?: {
            permanent?: boolean;
        }): Promise<void>;
        move(noteIds: string[], notebookId: string): Promise<number>;
        pin(noteIds: string[], isPinned: boolean): Promise<number>;
        restore(noteId: string): Promise<PluginNote>;
        revisions: {
            list(noteId: string): Promise<PluginNoteRevision[]>;
            restore(noteId: string, revisionId: string): Promise<PluginNote>;
        };
    };
    diagrams: {
        get(noteId: string, options?: {
            includeLayout?: boolean;
        }): Promise<{
            note: PluginNote;
            diagram: PluginDiagramGraph;
            editToken: string;
        }>;
        edit(noteId: string, input: PluginDiagramEditInput): Promise<{
            note: PluginNote;
            diagram: PluginDiagramGraph;
            editToken: string;
            dryRun: boolean;
        }>;
    };
    tables: {
        get(noteId: string): Promise<{
            note: PluginNote;
            table: PluginTableDocument;
            editToken: string;
        }>;
        edit(noteId: string, input: PluginTableEditInput): Promise<{
            note: PluginNote;
            table: PluginTableDocument;
            editToken: string;
            dryRun: boolean;
            changedCellCount: number;
            removedAttachmentCount: number;
        }>;
    };
    posters: {
        capabilities(): Promise<{
            templates: string[];
            platforms: Array<{
                id: string;
                width: number;
                height: number;
            }>;
            fonts: string[];
            editableFields: string[];
            limits: {
                maxElements: number;
                maxOperations: number;
                canvasMin: number;
                canvasMax: number;
            };
        }>;
        get(noteId: string): Promise<{
            note: PluginNote;
            poster: PluginPosterDocument;
            editToken: string;
        }>;
        edit(noteId: string, input: PluginPosterEditInput): Promise<{
            note: PluginNote;
            poster: PluginPosterDocument;
            editToken: string;
            dryRun: boolean;
            changed: boolean;
        }>;
    };
    infographics: {
        capabilities(): Promise<{
            templates: string[];
            themes: string[];
            maxOperations: number;
        }>;
        get(noteId: string): Promise<{
            note: PluginNote;
            infographic: PluginInfographicDocument;
            data: Record<string, PluginJsonValue>;
            template: string;
            theme?: string;
            editToken: string;
        }>;
        edit(noteId: string, input: PluginInfographicEditInput): Promise<{
            note: PluginNote;
            infographic: PluginInfographicDocument;
            editToken: string;
            dryRun: boolean;
            changed: boolean;
        }>;
    };
    notebooks: {
        list(): Promise<PluginNotebook[]>;
        create(input: {
            name: string;
            parentId?: string | null;
        }): Promise<PluginNotebook>;
        update(notebookId: string, input: {
            name?: string;
            parentId?: string | null;
            sortOrder?: number;
        }): Promise<PluginNotebook>;
        delete(notebookId: string): Promise<void>;
    };
    tags: {
        list(): Promise<PluginTag[]>;
        rename(name: string, nextName: string): Promise<number>;
        delete(name: string): Promise<number>;
    };
    templates: {
        list(): Promise<PluginTemplate[]>;
        create(input: {
            name: string;
            description?: string | null;
            noteId?: string;
            title?: string | null;
            contentMarkdown?: string;
            tags?: string[];
        }): Promise<PluginTemplate>;
        update(templateId: string, input: {
            name?: string;
            description?: string | null;
            title?: string | null;
            contentMarkdown?: string;
            tags?: string[];
        }): Promise<PluginTemplate>;
        delete(templateId: string): Promise<void>;
        use(templateId: string, notebookId: string): Promise<PluginNote>;
    };
    commands: {
        register(command: PluginCommand): () => void;
    };
    schedules: {
        /** Creates or updates one persistent schedule owned by this plugin. Desktop only. */
        upsert(input: PluginScheduleInput): Promise<PluginSchedule>;
        list(): Promise<PluginSchedule[]>;
        remove(key: string): Promise<void>;
    };
    events: {
        on<K extends keyof PluginEventMap>(event: K, listener: (payload: PluginEventMap[K]) => void): () => void;
    };
    storage: {
        get<T>(key: string): Promise<T | null>;
        set<T>(key: string, value: T): Promise<void>;
        remove(key: string): Promise<void>;
    };
    secrets: {
        get(key: string): Promise<string | null>;
        set(key: string, value: string): Promise<void>;
        remove(key: string): Promise<void>;
    };
    editor: {
        getSelection(): Promise<PluginEditorSelection | null>;
        getDocument(): Promise<PluginEditorDocument | null>;
        editMarkdown(edits: PluginMarkdownEdit[]): Promise<PluginEditorDocument>;
        insertEmbed(input: PluginEmbedInput): Promise<PluginEmbedInstance>;
        embeds: {
            register(renderer: PluginEmbedRenderer): () => void;
        };
        registerAction(action: PluginEditorAction): () => void;
        registerInlineFieldAction(action: PluginInlineFieldAction): () => void;
        replaceSelection(contentMarkdown: string): Promise<void>;
        insertAtCursor(contentMarkdown: string): Promise<void>;
    };
    resources: {
        list(noteId?: string): Promise<PluginResource[]>;
        read(resourceId: string): Promise<Blob>;
        upload(noteId: string, file: File): Promise<PluginResource>;
        update(resourceId: string, input: {
            file: File;
            expectedContentHash: string;
        }): Promise<PluginResource>;
        rename(resourceId: string, filename: string): Promise<PluginResource>;
        delete(resourceId: string): Promise<void>;
    };
    settings: {
        get(key: string): Promise<PluginSettingValue | null>;
        set(key: string, value: PluginSettingValue): Promise<void>;
        remove(key: string): Promise<void>;
    };
    network: {
        /** direct preserves browser fetch. public uses authenticated, bounded HTTPS GET/HEAD transport. */
        fetch(input: string, init?: RequestInit & {
            transport?: "direct" | "public";
        }): Promise<Response>;
    };
    ui: {
        showNotice(message: string): void;
        withProgress<T>(options: PluginProgressOptions, task: (progress: PluginProgressReporter, signal: AbortSignal) => Promise<T> | T): Promise<T>;
        openNote(noteId: string, options?: PluginOpenNoteOptions): Promise<void>;
        openNotebook(notebookId: string): Promise<void>;
        openTag(tag: string): Promise<void>;
        sidebar: {
            registerItem(item: PluginSidebarItemInput): PluginSidebarItemHandle;
            registerView(view: PluginSidebarView): () => void;
            openView(viewId: string): Promise<void>;
            closeView(): Promise<void>;
        };
        notifications: {
            permission(): Promise<PluginNotificationPermission>;
            requestPermission(): Promise<PluginNotificationPermission>;
            send(input: PluginNotificationInput): Promise<PluginNotificationResult>;
        };
        theme: {
            get(): PluginThemeState;
        };
        window: {
            getCapabilities(): Promise<PluginWindowCapabilities>;
            setMaterial(options: PluginWindowMaterialOptions | null): Promise<PluginWindowMaterialResult>;
        };
        panels: {
            register(panel: PluginPanel): () => void;
            open(panelId: string, options?: PluginPanelOpenOptions): Promise<void>;
        };
    };
}
export interface EdgeEverPlugin {
    activate(context: PluginContext): void | (() => void) | Promise<void | (() => void)>;
    deactivate?(): void | Promise<void>;
}
export declare const definePlugin: <T extends EdgeEverPlugin>(plugin: T) => T;
