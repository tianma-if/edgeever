import {
  PLUGIN_EDITOR_ACTION_ICONS,
  PLUGIN_SIDEBAR_ICONS,
  parseExtensionManifest,
  type ExtensionManifest,
  type ExtensionPlatform,
  type MarketplaceRevocation,
  type PluginApiErrorCode,
  type PluginEditorActionIcon,
  type PluginEventMap,
  type PluginManifest,
  type PluginMarkdownEdit,
  type PluginNote,
  type PluginNoteQuery,
  type PluginNoteRevision,
  type PluginNoteSummary,
  type PluginPanelOpenOptions,
  type PluginPermission,
  type PluginResource,
  type PluginSettingField,
  type PluginSettingValue,
  type PluginSidebarBadgeTone,
  type PluginSidebarIcon,
  type PluginSidebarView,
  type PluginSidebarViewLayout,
  type PluginTemplate,
} from "@edgeever/plugin-api";
import type { MemoDetail } from "@edgeever/shared";
import type { EdgeEverRepository } from "@/lib/repository";
import type { RepositoryMutationEvent } from "@/lib/repository-events";
import { extensionManifestsEqual } from "@/lib/plugins/github-plugin-distribution";
import { pluginNoteKind } from "./structured-note-api";
import type {
  ActivePluginProgress,
  ExtensionInstallSource,
  InstalledExtension,
  PluginHostSnapshot,
  RegisteredPluginEditorAction,
  RegisteredPluginSidebarItem,
  RegisteredPluginSidebarView,
  RunningPluginCommand,
} from "./plugin-host-types";
import type {
  PluginCommand,
  PluginEmbedRenderer,
  PluginInlineFieldClickInfo,
  PluginPanel,
  PluginPanelPresentation,
  PluginThemeState,
} from "@edgeever/plugin-api";

export const INSTALLED_EXTENSIONS_STORAGE_KEY = "edgeever.extensions.installed.v1";
export const ACTIVE_THEME_STORAGE_KEY = "edgeever.extensions.active-theme.v1";
export const STORAGE_PREFIX = "edgeever.plugin-data.v1";
export const SETTINGS_STORAGE_PREFIX = "edgeever.plugin-settings.v1";
/**
 * Bump whenever `parseExtensionManifest` starts preserving new manifest fields
 * (e.g. v2: `settings.groups`, `field.group`, `field.icon`) so extensions
 * installed by an older host automatically re-parse from cached/pinned manifests.
 */
export const CURRENT_EXTENSION_MANIFEST_SCHEMA_VERSION = 2;

export const needsExtensionManifestRefresh = (extension: Pick<InstalledExtension, "manifestSchemaVersion">): boolean => (
  (typeof extension.manifestSchemaVersion === "number" && Number.isInteger(extension.manifestSchemaVersion)
    ? extension.manifestSchemaVersion
    : 1) < CURRENT_EXTENSION_MANIFEST_SCHEMA_VERSION
);

export const MAX_SIDEBAR_ITEMS_PER_PLUGIN = 2;
export const MAX_SIDEBAR_VIEWS_PER_PLUGIN = 1;
export const MAX_EDITOR_ACTIONS_PER_PLUGIN = 4;

export const readStorageItem = (key: string) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

export const writeStorageItem = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    throw new Error("Browser storage is unavailable or full.");
  }
};

export const removeStorageItem = (key: string) => {
  try {
    window.localStorage.removeItem(key);
  } catch {
    throw new Error("Browser storage is unavailable.");
  }
};

export const clearStoragePrefix = (prefix: string) => {
  const keys: string[] = [];
  try {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (key?.startsWith(prefix)) keys.push(key);
    }
    for (const key of keys) window.localStorage.removeItem(key);
  } catch {
    throw new Error("Browser storage is unavailable.");
  }
};

export const toPluginNoteSummary = (note: Awaited<ReturnType<EdgeEverRepository["listMemos"]>>["memos"][number]): PluginNoteSummary => ({
  kind: pluginNoteKind(note),
  id: note.id,
  notebookId: note.notebookId,
  title: note.title,
  excerpt: note.excerpt,
  tags: [...note.tags],
  isPinned: note.isPinned,
  createdAt: note.createdAt,
  updatedAt: note.updatedAt,
});

export const toPluginNote = (note: Awaited<ReturnType<EdgeEverRepository["getMemo"]>>["memo"]): PluginNote => ({
  ...toPluginNoteSummary(note),
  contentJson: structuredClone(note.contentJson),
  revision: note.revision,
  contentMarkdown: note.contentMarkdown,
  contentText: note.contentText,
  contentHash: note.contentHash,
});

export const toPluginNotebook = (notebook: Awaited<ReturnType<EdgeEverRepository["listNotebooks"]>>["notebooks"][number]) => ({
  id: notebook.id,
  parentId: notebook.parentId,
  name: notebook.name,
  memoCount: notebook.memoCount,
});

export const toPluginRevision = (revision: Awaited<ReturnType<EdgeEverRepository["listMemoRevisions"]>>["revisions"][number]): PluginNoteRevision => ({
  id: revision.id,
  noteId: revision.memoId,
  revision: revision.revision,
  title: revision.title,
  tags: [...revision.tags],
  contentMarkdown: revision.contentMarkdown,
  contentText: revision.contentText,
  createdAt: revision.createdAt,
});

export const toPluginResource = (resource: Awaited<ReturnType<EdgeEverRepository["uploadMemoResource"]>>["resource"]): PluginResource => ({
  id: resource.id,
  noteId: resource.memoId,
  kind: resource.kind,
  mimeType: resource.mimeType,
  filename: resource.filename,
  byteSize: resource.byteSize,
  contentHash: resource.sha256,
  width: resource.width,
  height: resource.height,
  createdAt: resource.createdAt,
  updatedAt: resource.updatedAt,
  url: resource.url,
});

export const toPluginTemplate = (template: Awaited<ReturnType<EdgeEverRepository["listTemplates"]>>["templates"][number]): PluginTemplate => ({
  id: template.id,
  name: template.name,
  description: template.description,
  title: template.title,
  contentMarkdown: template.contentMarkdown,
  tags: [...template.tags],
  createdAt: template.createdAt,
  updatedAt: template.updatedAt,
});

export const getErrorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

export const formatRevocationError = (extensionId: string, revocation: MarketplaceRevocation | null) => {
  const reason = revocation?.reason?.trim();
  return reason
    ? `Extension ${extensionId} was revoked: ${reason}`
    : `Extension ${extensionId} was revoked and can no longer be enabled.`;
};

export const createPluginApiError = (code: PluginApiErrorCode, message: string) => Object.assign(new Error(message), { code });

const isUtf16Boundary = (value: string, offset: number) => {
  if (offset <= 0 || offset >= value.length) return true;
  const previous = value.charCodeAt(offset - 1);
  const current = value.charCodeAt(offset);
  return !(previous >= 0xd800 && previous <= 0xdbff && current >= 0xdc00 && current <= 0xdfff);
};

export const applyPluginMarkdownEdits = (contentMarkdown: string, edits: PluginMarkdownEdit[]) => {
  if (!Array.isArray(edits) || edits.length === 0) {
    throw createPluginApiError("INVALID_MARKDOWN_EDIT", "At least one Markdown edit is required.");
  }
  const ordered = edits.map((edit) => ({ ...edit })).sort((left, right) => left.from - right.from || left.to - right.to);
  for (let index = 0; index < ordered.length; index += 1) {
    const edit = ordered[index];
    if (!Number.isSafeInteger(edit.from) || !Number.isSafeInteger(edit.to) || typeof edit.insert !== "string") {
      throw createPluginApiError("INVALID_MARKDOWN_EDIT", "Markdown edit offsets must be safe integers and insert must be a string.");
    }
    if (edit.from < 0 || edit.to < edit.from || edit.to > contentMarkdown.length) {
      throw createPluginApiError("INVALID_MARKDOWN_EDIT", "Markdown edit range is outside the current note.");
    }
    if (!isUtf16Boundary(contentMarkdown, edit.from) || !isUtf16Boundary(contentMarkdown, edit.to)) {
      throw createPluginApiError("INVALID_MARKDOWN_EDIT", "Markdown edit range cannot split a Unicode surrogate pair.");
    }
    if (index > 0 && edit.from < ordered[index - 1].to) {
      throw createPluginApiError("INVALID_MARKDOWN_EDIT", "Markdown edit ranges cannot overlap.");
    }
  }
  return ordered.reduceRight(
    (markdown, edit) => `${markdown.slice(0, edit.from)}${edit.insert}${markdown.slice(edit.to)}`,
    contentMarkdown,
  );
};

export const normalizeInstallSource = (value: unknown): ExtensionInstallSource => {
  if (!value || typeof value !== "object") return { kind: "manifest", verified: false };
  const candidate = value as Partial<ExtensionInstallSource>;
  if (candidate.kind !== "manifest" && candidate.kind !== "github" && candidate.kind !== "marketplace") {
    return { kind: "manifest", verified: false };
  }
  return {
    kind: candidate.kind,
    verified: candidate.kind === "marketplace" && candidate.verified === true,
    ...(typeof candidate.repositoryUrl === "string" ? { repositoryUrl: candidate.repositoryUrl } : {}),
    ...(typeof candidate.releaseTag === "string" ? { releaseTag: candidate.releaseTag } : {}),
    ...(candidate.publisher === "edgeever" ? { publisher: "edgeever" } : {}),
  };
};

export const readInstalledExtensions = (): InstalledExtension[] => {
  try {
    const parsed = JSON.parse(readStorageItem(INSTALLED_EXTENSIONS_STORAGE_KEY) ?? "[]") as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      try {
        if (!item || typeof item !== "object") return [];
        const candidate = item as Partial<InstalledExtension>;
        if (typeof candidate.manifestUrl !== "string") return [];
        const installedAt = typeof candidate.installedAt === "string" ? candidate.installedAt : new Date().toISOString();
        const manifestSchemaVersion = typeof candidate.manifestSchemaVersion === "number"
          && Number.isInteger(candidate.manifestSchemaVersion)
          && candidate.manifestSchemaVersion > 0
          ? candidate.manifestSchemaVersion
          : undefined;
        return [{
          manifestUrl: candidate.manifestUrl,
          manifest: parseExtensionManifest(candidate.manifest),
          ...(manifestSchemaVersion !== undefined ? { manifestSchemaVersion } : {}),
          enabled: Boolean(candidate.enabled),
          installedAt,
          catalogUpdatedAt: typeof candidate.catalogUpdatedAt === "string" ? candidate.catalogUpdatedAt : installedAt,
          error: typeof candidate.error === "string" ? candidate.error : null,
          source: normalizeInstallSource(candidate.source),
        }];
      } catch {
        return [];
      }
    });
  } catch {
    return [];
  }
};

export const assertPermission = (manifest: PluginManifest, permission: PluginPermission) => {
  // Enabled plugins are trusted code. Capability declarations are descriptive metadata,
  // retained for compatibility and user review rather than runtime authorization.
  void manifest;
  void permission;
};

export const EVENT_PERMISSIONS: Partial<Record<keyof PluginEventMap, PluginPermission>> = {
  "note.created": "notes:read",
  "note.updated": "notes:read",
  "note.deleted": "notes:read",
  "tag.changed": "metadata:read",
  "template.created": "templates:read",
  "template.updated": "templates:read",
  "template.deleted": "templates:read",
  "resource.created": "resources:read",
  "resource.updated": "resources:read",
  "resource.deleted": "resources:read",
};

export const resolveManifestEntry = (manifestUrl: string, entry: string) => new URL(entry, manifestUrl).href;

export const assertConfirmedManifest = (confirmedManifest: ExtensionManifest | undefined, downloadedManifest: ExtensionManifest) => {
  if (confirmedManifest && !extensionManifestsEqual(confirmedManifest, downloadedManifest)) {
    throw new Error("The extension manifest changed after update confirmation. Review the update again.");
  }
};

export const requireSettingField = (manifest: PluginManifest, key: string) => {
  const field = manifest.settings?.fields.find((candidate) => candidate.key === key);
  if (!field) throw new Error(`${manifest.name} has not declared the ${key} setting.`);
  return field;
};

export const validateSettingValue = (field: PluginSettingField, value: PluginSettingValue) => {
  if (field.type === "text" || field.type === "secret") {
    if (typeof value !== "string") throw new Error(`${field.label} must be a string.`);
    if (field.required && !value.trim()) throw new Error(`${field.label} is required.`);
    return value;
  }
  if (field.type === "number") {
    if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${field.label} must be a finite number.`);
    if (field.min !== undefined && value < field.min) throw new Error(`${field.label} must be at least ${field.min}.`);
    if (field.max !== undefined && value > field.max) throw new Error(`${field.label} must be at most ${field.max}.`);
    return value;
  }
  if (field.type === "boolean") {
    if (typeof value !== "boolean") throw new Error(`${field.label} must be true or false.`);
    return value;
  }
  if (typeof value !== "string" || !field.options.some((option) => option.value === value)) {
    throw new Error(`${field.label} must match an available option.`);
  }
  return value;
};

const ALLOWED_SIDEBAR_ICONS = new Set<string>(PLUGIN_SIDEBAR_ICONS);
const ALLOWED_EDITOR_ACTION_ICONS = new Set<string>(PLUGIN_EDITOR_ACTION_ICONS);
const TASK_MARKDOWN_HINT = /(?:^|\n)\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[[ xX/-]\]/;

const hasTaskItemsInDoc = (node: unknown): boolean => {
  if (!node || typeof node !== "object") return false;
  const candidate = node as { type?: unknown; content?: unknown };
  if (candidate.type === "taskItem") return true;
  if (Array.isArray(candidate.content)) {
    for (const child of candidate.content) {
      if (hasTaskItemsInDoc(child)) return true;
    }
  }
  return false;
};

export const memoHasTaskItems = (note: { contentJson?: unknown; contentMarkdown?: string }) =>
  hasTaskItemsInDoc(note.contentJson) || TASK_MARKDOWN_HINT.test(note.contentMarkdown ?? "");

export const normalizeSidebarLabel = (label: unknown) => {
  if (typeof label !== "string") throw new Error("Plugin sidebar item label must be a string.");
  const trimmed = label.trim().slice(0, 40);
  if (!trimmed) throw new Error("Plugin sidebar item label is required.");
  return trimmed;
};

export const normalizeSidebarIcon = (icon: unknown): PluginSidebarIcon => {
  if (icon === undefined) return "puzzle";
  if (typeof icon !== "string" || !ALLOWED_SIDEBAR_ICONS.has(icon)) {
    throw new Error("Unsupported plugin sidebar icon.");
  }
  return icon as PluginSidebarIcon;
};

export const normalizeSidebarViewTitle = (title: unknown) => {
  if (typeof title !== "string") throw new Error("Plugin sidebar view title must be a string.");
  const trimmed = title.trim().slice(0, 40);
  if (!trimmed) throw new Error("Plugin sidebar view title is required.");
  return trimmed;
};

export const normalizeSidebarViewLayout = (layout: unknown): PluginSidebarViewLayout => {
  if (layout === undefined) return "two-column";
  if (layout === "two-column" || layout === "three-column") return layout;
  throw new Error("Unsupported plugin sidebar view layout.");
};

export const normalizeSidebarBadge = (badge: unknown): number | null => {
  if (badge === undefined || badge === null) return null;
  if (typeof badge !== "number" || !Number.isFinite(badge) || badge < 0) {
    throw new Error("Plugin sidebar badge must be a non-negative number or null.");
  }
  return Math.floor(badge);
};

export const normalizeSidebarBadgeTone = (tone: unknown): PluginSidebarBadgeTone =>
  tone === "danger" ? "danger" : "default";

export const normalizeEditorActionIcon = (icon: unknown): PluginEditorActionIcon => {
  if (icon === undefined) return "puzzle";
  if (typeof icon !== "string" || !ALLOWED_EDITOR_ACTION_ICONS.has(icon)) {
    throw new Error("Unsupported plugin editor action icon.");
  }
  return icon as PluginEditorActionIcon;
};

export const sortPluginNotes = (notes: MemoDetail[], sort: PluginNoteQuery["sort"]) => {
  const mode = sort ?? "updated-desc";
  return notes.slice().sort((a, b) => {
    if (mode === "updated-asc") return a.updatedAt.localeCompare(b.updatedAt);
    if (mode === "created-asc") return a.createdAt.localeCompare(b.createdAt);
    if (mode === "created-desc") return b.createdAt.localeCompare(a.createdAt);
    if (mode === "title-asc") return (a.title ?? "").localeCompare(b.title ?? "");
    if (mode === "title-desc") return (b.title ?? "").localeCompare(a.title ?? "");
    return b.updatedAt.localeCompare(a.updatedAt);
  });
};

export const normalizePanelState = (state: PluginPanelOpenOptions["state"] | undefined) => {
  if (state === undefined) return null;
  let serialized: string;
  try {
    serialized = JSON.stringify(state);
  } catch {
    throw new Error("Plugin panel state must be JSON-serializable.");
  }
  if (serialized === undefined || serialized.length > 64 * 1024) {
    throw new Error("Plugin panel state must be JSON-serializable and at most 64 KiB.");
  }
  return JSON.parse(serialized) as NonNullable<PluginPanelOpenOptions["state"]>;
};

export const emitRepositoryMutationEvent = (
  event: RepositoryMutationEvent,
  emit: <K extends keyof PluginEventMap>(event: K, payload: PluginEventMap[K]) => void,
) => {
  if (event.type === "note.adopted") return;
  if (event.type === "note.created") return emit(event.type, {
    note: toPluginNote(event.note),
    ...(event.origin ? { origin: { ...event.origin } } : {}),
  });
  if (event.type === "note.updated") return emit(event.type, { note: toPluginNote(event.note) });
  if (event.type === "note.deleted") return emit(event.type, { noteId: event.noteId });
  if (event.type === "tag.changed") return emit(event.type, {
    ...(event.previousName ? { previousName: event.previousName } : {}),
    ...(event.name ? { name: event.name } : {}),
    ...(event.deleted ? { deleted: true } : {}),
  });
  if (event.type === "template.created") return emit(event.type, { template: toPluginTemplate(event.template) });
  if (event.type === "template.updated") return emit(event.type, { template: toPluginTemplate(event.template) });
  if (event.type === "template.deleted") return emit(event.type, { templateId: event.templateId });
  if (event.type === "resource.created") return emit(event.type, { resource: toPluginResource(event.resource) });
  if (event.type === "resource.updated") return emit(event.type, { resource: toPluginResource(event.resource) });
  if (event.type === "resource.deleted") return emit(event.type, { resourceId: event.resourceId });
  emit("workspace.synced", { bootstrapped: event.bootstrapped, changed: event.changed });
};

export const createEmptyPluginHostSnapshot = (): PluginHostSnapshot => ({
  catalogErrors: [],
  extensions: [],
  commands: [],
  runningCommands: [],
  activeProgress: [],
  panels: [],
  embeds: [],
  sidebarItems: [],
  sidebarViews: [],
  editorActions: [],
  inlineFieldActionKeys: [],
  activeThemeId: null,
  themeState: { appearance: "light", activeThemeId: null, applied: false, tokens: {} },
});

export const createPluginHostSnapshot = (input: {
  catalogErrors: PluginHostSnapshot["catalogErrors"];
  extensions: InstalledExtension[];
  commands: Map<string, PluginCommand & { pluginId: string }>;
  runningCommands: Map<string, RunningPluginCommand>;
  activeProgress: ActivePluginProgress[];
  panels: Map<string, PluginPanel & { pluginId: string }>;
  embeds: Map<string, PluginEmbedRenderer & { pluginId: string }>;
  sidebarItems: Map<string, RegisteredPluginSidebarItem & { onClick: () => void | Promise<void> }>;
  sidebarViews: Map<string, PluginSidebarView & { pluginId: string; icon: PluginSidebarIcon; layout: PluginSidebarViewLayout }>;
  editorActions: Map<string, RegisteredPluginEditorAction & { run: () => void | Promise<void> }>;
  inlineFieldActions: Map<string, { pluginId: string; id: string; keys: Set<string>; onClick: (info: PluginInlineFieldClickInfo) => void | Promise<void> }>;
  activeThemeId: string | null;
  themeState: PluginThemeState;
}): PluginHostSnapshot => ({
  catalogErrors: input.catalogErrors.map((item) => ({ ...item })),
  extensions: input.extensions.map((item) => ({ ...item, manifest: { ...item.manifest } })),
  commands: [...input.commands.values()].map(({ pluginId, id, title, listed, menu }) => ({
    pluginId,
    id,
    title,
    listed: listed === false ? false : undefined,
    menu: menu === false ? false : undefined,
  })),
  runningCommands: [...input.runningCommands.values()].map((item) => ({ ...item })),
  activeProgress: input.activeProgress.map((item) => ({ ...item })),
  panels: [...input.panels.values()].map(({ pluginId, id, title, purpose, presentation }) => ({
    pluginId,
    id,
    title,
    purpose,
    presentation: normalizePanelPresentation(presentation),
  })),
  embeds: [...input.embeds.values()].map(({ pluginId, type }) => ({ pluginId, type })),
  sidebarItems: [...input.sidebarItems.values()].map(({ pluginId, id, label, icon, badge, badgeTone, active }) => ({
    pluginId,
    id,
    label,
    icon,
    badge,
    badgeTone,
    active,
  })),
  sidebarViews: [...input.sidebarViews.values()].map(({ pluginId, id, title, icon, layout }): RegisteredPluginSidebarView => ({
    pluginId,
    id,
    title,
    icon,
    layout,
  })),
  editorActions: [...input.editorActions.values()].map(({ pluginId, id, title, icon, scope }) => ({
    pluginId,
    id,
    title,
    icon,
    scope,
  })),
  inlineFieldActionKeys: [...new Set([...input.inlineFieldActions.values()].flatMap((entry) => [...entry.keys]))],
  activeThemeId: input.activeThemeId,
  themeState: input.themeState,
});

export const normalizePanelPresentation = (value: unknown): PluginPanelPresentation => (
  value === "fullscreen" || value === "workspace" ? value : "dialog"
);

export const resolvePluginOpenNotebookId = async (
  notebookId: unknown,
  listNotebooks: () => Promise<{ notebooks: ReadonlyArray<{ id: string }> }>,
): Promise<string> => {
  const id = typeof notebookId === "string" ? notebookId.trim() : "";
  if (!id) throw new Error("Notebook id is required.");
  const { notebooks } = await listNotebooks();
  if (!notebooks.some((nb) => nb.id === id)) throw new Error("Notebook not found.");
  return id;
};

export const normalizePluginOpenTag = (tag: unknown): string => {
  const normalized = typeof tag === "string" ? tag.trim().replace(/^#+/, "") : "";
  if (!normalized || normalized.length > 100) throw new Error("Tag name is invalid.");
  return normalized;
};

export const trackMountedContribution = (
  mountedMap: Map<string, Set<() => void>>,
  key: string,
  isStillRegistered: () => boolean,
  pluginDispose: void | (() => void),
  removedMessage: string,
): (() => void) => {
  const mounted = mountedMap.get(key) ?? new Set<() => void>();
  mountedMap.set(key, mounted);
  if (!isStillRegistered()) {
    if (typeof pluginDispose === "function") pluginDispose();
    throw new Error(removedMessage);
  }
  let active = true;
  const dispose = () => {
    if (!active) return;
    active = false;
    mounted.delete(dispose);
    if (mounted.size === 0) mountedMap.delete(key);
    if (typeof pluginDispose === "function") pluginDispose();
  };
  mounted.add(dispose);
  return dispose;
};

export const getCurrentExtensionPlatform = (): ExtensionPlatform => (
  typeof window !== "undefined" && window.edgeeverDesktop?.isAvailable ? "desktop" : "web"
);

export const isExtensionSupportedOnPlatform = (
  manifest: Pick<ExtensionManifest, "platforms">,
  platform: ExtensionPlatform = getCurrentExtensionPlatform(),
): boolean => !manifest.platforms?.length || manifest.platforms.includes(platform);

export const getUnsupportedExtensionPlatformNoticeKey = (
  manifest: Pick<ExtensionManifest, "platforms">,
  platform: ExtensionPlatform = getCurrentExtensionPlatform(),
): "plugins.platform.desktopOnly" | "plugins.platform.unsupported" | null => {
  if (isExtensionSupportedOnPlatform(manifest, platform)) return null;
  return manifest.platforms?.length === 1 && manifest.platforms[0] === "desktop"
    ? "plugins.platform.desktopOnly"
    : "plugins.platform.unsupported";
};

const PLATFORM_MISMATCH_ERROR_PATTERN = / does not support the (?:web|desktop|android|ios) platform\.$/;

export const isPlatformMismatchErrorMessage = (message: string | null | undefined): boolean => (
  typeof message === "string" && PLATFORM_MISMATCH_ERROR_PATTERN.test(message)
);
