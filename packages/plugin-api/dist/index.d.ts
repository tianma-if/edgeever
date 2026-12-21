import type { PluginNoteKind, PluginContentDocument, PluginDiagramGraph, PluginDiagramEditInput, PluginTableDocument, PluginTableEditInput, PluginPosterDocument, PluginPosterEditInput, PluginInfographicDocument, PluginInfographicEditInput } from "./structured-notes";
import type { PluginSettingValue } from "./manifest";
import type { PluginThemeState } from "./theme";
import type { PluginJsonValue, PluginPanel, PluginPanelActionVariant, PluginPanelOpenOptions } from "./panel-chrome";
export * from "./structured-notes";
export type { ExtensionPlatform, LocalizedExtensionMetadata, ExtensionLocales, } from "./extension-common";
export { PLUGIN_API_VERSION, PLUGIN_PERMISSIONS, parseExtensionManifest, type PluginPermission, type PluginManifest, type PluginSettingListItem, type PluginSettingList, type PluginSettingField, type PluginSettingsSchema, type PluginSettingValue, type ExtensionManifest, } from "./manifest";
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
    scope?: "all-notes";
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
    slug?: string | null;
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
export interface PluginWorkspaceNavigation {
    noteTitle?: string | null;
    noteId: string | null;
    notebookId: string | null;
    editorActive: boolean;
}
export type PluginEventMap = {
    "workspace.navigation-changed": PluginWorkspaceNavigation;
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
/** A host-rendered child of a notebook. IDs must be stable within a provider and parent. */
export interface PluginTreeNode {
    id: string;
    label: string;
    icon?: PluginSidebarIcon | PluginNoteKind | "star";
    /** Enables selection highlighting and native notebook drag/drop when draggable is true. */
    noteId?: string;
    detail?: string;
    draggable?: boolean;
    onClick(): void | Promise<void>;
    actions?: {
        label: string;
        run(): void | Promise<void>;
    }[];
    onDropNotes?(ids: string[]): void | Promise<void>;
}
export interface PluginTreeOptions {
    rowHeight?: number;
    indent?: number;
    fontSize?: number;
    showIcons?: boolean;
    showCounts?: boolean;
    showSearch?: boolean;
    autoReveal?: boolean;
    multiExpand?: boolean;
    expandOnSelect?: boolean;
    initialExpansion?: "selected" | "remember" | "collapsed";
}
export interface PluginNotebookTree extends Pick<PluginSidebarItemInput, "id" | "label" | "icon"> {
    options?: PluginTreeOptions;
    /** Replace the middle list for a selected notebook. Requires mapNote. */
    replaceMemoList?: boolean;
    /** The host pages direct notes, shares the active query, and handles loading/error states. */
    mapNote?(note: PluginNoteSummary): PluginTreeNode;
    /** Optional extra nodes, resolved only for expanded notebooks. */
    getChildren?(parent: PluginNotebook, signal: AbortSignal): PluginTreeNode[] | Promise<PluginTreeNode[]>;
}
/** Host-managed toggle. Users may move mounted views between docks. */
export interface PluginSidebarView extends Pick<PluginSidebarItemInput, "id" | "label" | "icon"> {
    /** Reuse the host's current paginated list under the selected notebook. */
    memoList?: "default" | "inline";
    placement?: "sidebar" | "right" | "bottom" | "top" | "status" | "activity";
    /** Additional UI isolated in a host-owned container. */
    mount?(container: HTMLElement, signal: AbortSignal): void | (() => void) | Promise<void | (() => void)>;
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
export interface PluginContext {
    pluginId: string;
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
    notes: {
        /** Up to 2,000 visible summaries from a ready web mirror. Never fetches remote pages. */
        localSnapshot?(): Promise<PluginNoteQueryResult | null>;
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
        openNote(noteId: string, options?: PluginOpenNoteOptions): Promise<void>;
        openNotebook(notebookId: string): Promise<void>;
        openTag(tag: string): Promise<void>;
        getNavigation?(): PluginWorkspaceNavigation;
        sidebar: {
            registerTree?(tree: PluginNotebookTree): {
                refresh(options?: PluginTreeOptions): void;
                dispose(): void;
            };
            registerView?(view: PluginSidebarView): {
                dispose(): void;
            };
            registerItem(item: PluginSidebarItemInput): PluginSidebarItemHandle;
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
