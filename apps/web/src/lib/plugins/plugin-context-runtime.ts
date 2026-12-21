import {
  PLUGIN_API_VERSION,
  type PluginCommand,
  type PluginContext,
  type PluginEditorAction,
  type PluginEmbedInstance,
  type PluginEmbedRenderer,
  type PluginEventMap,
  type PluginInlineFieldAction,
  type PluginInlineFieldClickInfo,
  type PluginManifest,
  type PluginPanel,
  type PluginSettingValue,
  type PluginSidebarItemInput,
  type PluginThemeState,
} from "@edgeever/plugin-api";
import { createClientUuid } from "@/lib/client-id";
import type { EdgeEverRepository } from "@/lib/repository";
import type { PluginSecretStorage } from "@/lib/plugins/plugin-secret-store";
import { assertPluginMarkdownNote, structuredApiError } from "./structured-note-api";
import type { PluginWindowMaterialRegistry } from "./plugin-window-material-adapter";
import {
  EVENT_PERMISSIONS,
  MAX_EDITOR_ACTIONS_PER_PLUGIN,
  MAX_SIDEBAR_ITEMS_PER_PLUGIN,
  STORAGE_PREFIX,
  applyPluginMarkdownEdits,
  assertPermission,
  normalizeEditorActionIcon,
  normalizePanelPresentation,
  normalizePanelState,
  normalizePluginOpenTag,
  normalizeSidebarBadge,
  normalizeSidebarBadgeTone,
  normalizeSidebarIcon,
  normalizeSidebarLabel,
  readStorageItem,
  removeStorageItem,
  resolvePluginOpenNotebookId,
  writeStorageItem,
} from "./plugin-host-helpers";
import type {
  PluginEditorAdapter,
  PluginHostOptions,
  PluginNavigationAdapter,
  PluginNotificationAdapter,
  PluginPanelAdapter,
  PluginScheduleAdapter,
  RegisteredPluginEditorAction,
  RegisteredPluginSidebarItem,
} from "./plugin-host-types";

export interface PluginRuntimeContextDeps {
  manifest: PluginManifest;
  disposers: Array<() => void>;
  scope: string;
  repository: EdgeEverRepository;
  aiAdapter?: PluginHostOptions["aiAdapter"];
  publicNetworkAdapter?: PluginHostOptions["publicNetworkAdapter"];
  secretStorage: PluginSecretStorage;
  scheduleAdapter?: PluginScheduleAdapter;
  onNotice?: (message: string) => void;
  getEditorAdapter: () => PluginEditorAdapter | null;
  getNavigation: () => PluginEventMap["workspace.navigation-changed"];
  getNavigationAdapter: () => PluginNavigationAdapter | null;
  getPanelAdapter: () => PluginPanelAdapter | null;
  getNotificationAdapter: () => PluginNotificationAdapter | null;
  getThemeState: () => PluginThemeState;
  getSettingValue: (extensionId: string, key: string, revealSecret: boolean) => Promise<PluginSettingValue | null>;
  setSettingValue: (extensionId: string, key: string, value: PluginSettingValue) => Promise<void>;
  removeSettingValue: (extensionId: string, key: string) => Promise<void>;
  commands: Map<string, PluginCommand & { pluginId: string }>;
  panels: Map<string, PluginPanel & { pluginId: string }>;
  embeds: Map<string, PluginEmbedRenderer & { pluginId: string }>;
  mountedEmbeds: Map<string, Set<() => void>>;
  sidebarItems: Map<string, RegisteredPluginSidebarItem & { onClick: () => void | Promise<void> }>;
  editorActions: Map<string, RegisteredPluginEditorAction & { run: () => void | Promise<void> }>;
  inlineFieldActions: Map<string, { pluginId: string; id: string; keys: Set<string>; onClick: (info: PluginInlineFieldClickInfo) => void | Promise<void> }>;
  windowMaterialRegistry: PluginWindowMaterialRegistry;
  eventListeners: Map<keyof PluginEventMap, Set<{ pluginId: string; listener: (payload: never) => void }>>;
  refreshSnapshot: () => void;
}

export const createPluginRuntimeContext = (
  deps: PluginRuntimeContextDeps,
): Pick<
  PluginContext,
  "ai" | "commands" | "schedules" | "events" | "storage" | "secrets" | "editor" | "settings" | "network" | "ui"
> => {
  const {
    manifest,
    disposers,
    scope,
    repository,
    aiAdapter,
    publicNetworkAdapter,
    secretStorage,
    scheduleAdapter,
    onNotice,
    getEditorAdapter,
    getNavigationAdapter,
    getPanelAdapter,
    getNotificationAdapter,
    getThemeState,
    getSettingValue,
    setSettingValue,
    removeSettingValue,
    commands,
    panels,
    embeds,
    mountedEmbeds,
    sidebarItems,
    editorActions,
    inlineFieldActions,
    windowMaterialRegistry,
    eventListeners,
    refreshSnapshot,
  } = deps;

  const storagePrefix = `${STORAGE_PREFIX}:${scope}:${manifest.id}:`;
  const secretNamespace = `${scope}:${manifest.id}`;
  const lifetime = new AbortController();
  disposers.push(() => lifetime.abort());

  const registerSidebarItem = (item: PluginSidebarItemInput, view?: RegisteredPluginSidebarItem["view"]): ReturnType<PluginContext["ui"]["sidebar"]["registerItem"]> => {
    if (lifetime.signal.aborted) throw new Error("Plugin is no longer active.");
    assertPermission(manifest, "ui:navigation");
    if (!/^[a-z0-9][a-z0-9._-]*$/i.test(item.id)) throw new Error("Plugin sidebar item id is invalid.");
    if (typeof item.onClick !== "function") throw new Error("Plugin sidebar item requires an onClick function.");
    const key = `${manifest.id}:${item.id}`;
    if (sidebarItems.has(key)) throw new Error(`Plugin sidebar item already exists: ${item.id}`);
    let pluginCount = 0;
    for (const existing of sidebarItems.values()) {
      if (existing.pluginId === manifest.id) pluginCount += 1;
    }
    if (pluginCount >= MAX_SIDEBAR_ITEMS_PER_PLUGIN) {
      throw new Error(`Plugins can register at most ${MAX_SIDEBAR_ITEMS_PER_PLUGIN} sidebar items.`);
    }
    const entry = {
      pluginId: manifest.id,
      id: item.id,
      label: normalizeSidebarLabel(item.label),
      icon: normalizeSidebarIcon(item.icon),
      badge: normalizeSidebarBadge(item.badge),
      badgeTone: normalizeSidebarBadgeTone(item.badgeTone),
      active: !view && item.active === true,
      ...(view && { view }),
      onClick: item.onClick,
    };
    sidebarItems.set(key, entry);
    refreshSnapshot();
    let disposed = false;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      if (!sidebarItems.delete(key)) return;
      refreshSnapshot();
    };
    disposers.push(dispose);
    return {
      update: (patch) => {
        if (disposed) return;
        const current = sidebarItems.get(key);
        if (!current) return;
        let changed = false;
        if (patch.label !== undefined) {
          const nextLabel = normalizeSidebarLabel(patch.label);
          if (nextLabel !== current.label) {
            current.label = nextLabel;
            changed = true;
          }
        }
        if (patch.icon !== undefined) {
          const nextIcon = normalizeSidebarIcon(patch.icon);
          if (nextIcon !== current.icon) {
            current.icon = nextIcon;
            changed = true;
          }
        }
        if (patch.badge !== undefined) {
          const nextBadge = normalizeSidebarBadge(patch.badge);
          if (nextBadge !== current.badge) {
            current.badge = nextBadge;
            changed = true;
          }
        }
        if (patch.badgeTone !== undefined) {
          const nextTone = normalizeSidebarBadgeTone(patch.badgeTone);
          if (nextTone !== current.badgeTone) {
            current.badgeTone = nextTone;
            changed = true;
          }
        }
        if (patch.active !== undefined) {
          const nextActive = patch.active === true;
          if (nextActive !== current.active) {
            current.active = nextActive;
            changed = true;
          }
        }
        if (changed) refreshSnapshot();
      },
      dispose,
    };
  };

  const assertEditorMarkdown = async () => {
    const adapter = getEditorAdapter();
    const document = adapter?.getDocument();
    if (!document) throw new Error("No note editor is currently active.");
    assertPluginMarkdownNote({ contentMarkdown: document.contentMarkdown });
    if (document.noteId) assertPluginMarkdownNote((await repository.getMemo(document.noteId)).memo);
    const latest = getEditorAdapter()?.getDocument();
    if (adapter !== getEditorAdapter() || latest?.noteId !== document.noteId || latest?.contentMarkdown !== document.contentMarkdown) {
      throw structuredApiError("NOTE_CONFLICT", "The active editor changed while the plugin was preparing an edit.");
    }
  };

  return {
    ai: {
      status: async () => {
        assertPermission(manifest, "ai:generate"); lifetime.signal.throwIfAborted();
        if (!aiAdapter) return { configured: false };
        const result = await aiAdapter.status(); lifetime.signal.throwIfAborted(); return result;
      },
      generate: async (input) => {
        assertPermission(manifest, "ai:generate"); lifetime.signal.throwIfAborted();
        if (!aiAdapter) throw new Error("AI generation is unavailable in this host.");
        const signal = AbortSignal.any([lifetime.signal, ...(input.signal ? [input.signal] : [])]);
        const result = await aiAdapter.generate({ ...input, signal }); signal.throwIfAborted(); return result;
      },
      transcribeResource: async (noteId, resourceId) => {
        assertPermission(manifest, "ai:generate");
        assertPermission(manifest, "resources:read");
        lifetime.signal.throwIfAborted();
        const { transcribeNoteResource } = await import("@/lib/transcribe-note-resource");
        const result = await transcribeNoteResource(noteId, resourceId, lifetime.signal);
        lifetime.signal.throwIfAborted();
        return result;
      },
      transcribeMedia: async (media, options) => {
        assertPermission(manifest, "ai:generate");
        lifetime.signal.throwIfAborted();
        const signal = AbortSignal.any([lifetime.signal, ...(options?.signal ? [options.signal] : [])]);
        const { transcribeMediaBlob } = await import("@/lib/transcribe-note-resource");
        const result = await transcribeMediaBlob(media, signal);
        signal.throwIfAborted();
        return result;
      },
    },
    commands: {
      register: (command) => {
        assertPermission(manifest, "ui:commands");
        if (!/^[a-z0-9][a-z0-9._-]*$/i.test(command.id)) throw new Error("Plugin command id is invalid.");
        const key = `${manifest.id}:${command.id}`;
        if (commands.has(key)) throw new Error(`Plugin command already exists: ${command.id}`);
        commands.set(key, { ...command, pluginId: manifest.id });
        refreshSnapshot();
        const dispose = () => {
          commands.delete(key);
          refreshSnapshot();
        };
        disposers.push(dispose);
        return dispose;
      },
    },
    schedules: {
      upsert: async (input) => {
        assertPermission(manifest, "schedules");
        if (!scheduleAdapter) throw new Error("Plugin schedules are only available in the EdgeEver desktop app.");
        if (!/^[a-z0-9][a-z0-9._-]*$/i.test(input.key) || input.key.length > 120) {
          throw new Error("Plugin schedule key is invalid.");
        }
        if (!commands.has(`${manifest.id}:${input.commandId}`)) {
          throw new Error(`Plugin command must be registered before it can be scheduled: ${input.commandId}`);
        }
        return scheduleAdapter.upsert(manifest.id, input);
      },
      list: async () => {
        assertPermission(manifest, "schedules");
        if (!scheduleAdapter) throw new Error("Plugin schedules are only available in the EdgeEver desktop app.");
        return scheduleAdapter.list(manifest.id);
      },
      remove: async (key) => {
        assertPermission(manifest, "schedules");
        if (!scheduleAdapter) throw new Error("Plugin schedules are only available in the EdgeEver desktop app.");
        if (!/^[a-z0-9][a-z0-9._-]*$/i.test(key) || key.length > 120) {
          throw new Error("Plugin schedule key is invalid.");
        }
        await scheduleAdapter.remove(manifest.id, key);
      },
    },
    events: {
      on: (event, listener) => {
        const permission = EVENT_PERMISSIONS[event];
        if (permission) assertPermission(manifest, permission);
        const listeners = eventListeners.get(event) ?? new Set();
        const entry = { pluginId: manifest.id, listener: listener as (payload: never) => void };
        listeners.add(entry);
        eventListeners.set(event, listeners);
        const dispose = () => listeners.delete(entry);
        disposers.push(dispose);
        return dispose;
      },
    },
    storage: {
      get: async <T>(key: string) => {
        assertPermission(manifest, "storage");
        const stored = readStorageItem(`${storagePrefix}${key}`);
        return stored === null ? null : JSON.parse(stored) as T;
      },
      set: async <T>(key: string, value: T) => {
        assertPermission(manifest, "storage");
        writeStorageItem(`${storagePrefix}${key}`, JSON.stringify(value));
      },
      remove: async (key: string) => {
        assertPermission(manifest, "storage");
        removeStorageItem(`${storagePrefix}${key}`);
      },
    },
    secrets: {
      get: async (key) => {
        assertPermission(manifest, "secrets");
        return secretStorage.get(secretNamespace, key);
      },
      set: async (key, value) => {
        assertPermission(manifest, "secrets");
        await secretStorage.set(secretNamespace, key, value);
      },
      remove: async (key) => {
        assertPermission(manifest, "secrets");
        await secretStorage.remove(secretNamespace, key);
      },
    },
    editor: {
      getSelection: async () => {
        assertPermission(manifest, "editor:read");
        return getEditorAdapter()?.getSelection() ?? null;
      },
      getDocument: async () => {
        assertPermission(manifest, "editor:read");
        return getEditorAdapter()?.getDocument() ?? null;
      },
      editMarkdown: async (edits) => {
        await assertEditorMarkdown();
        assertPermission(manifest, "editor:read");
        assertPermission(manifest, "editor:write");
        const editorAdapter = getEditorAdapter();
        if (!editorAdapter) throw new Error("No note editor is currently active.");
        const current = editorAdapter.getDocument();
        if (!current) throw new Error("No note editor is currently active.");
        const contentMarkdown = applyPluginMarkdownEdits(current.contentMarkdown, edits);
        assertPluginMarkdownNote({ contentMarkdown });
        if (contentMarkdown !== current.contentMarkdown) editorAdapter.replaceDocument(contentMarkdown);
        return { ...current, contentMarkdown, hasUnsavedChanges: contentMarkdown !== current.contentMarkdown || current.hasUnsavedChanges };
      },
      insertEmbed: async (input) => {
        await assertEditorMarkdown();
        assertPermission(manifest, "editor:write");
        assertPermission(manifest, "ui:embeds");
        const editorAdapter = getEditorAdapter();
        if (!editorAdapter) throw new Error("No note editor is currently active.");
        const type = input?.type?.trim();
        const resourceId = input?.resourceId?.trim();
        if (!type || !/^[a-z0-9][a-z0-9._-]*$/i.test(type) || !resourceId) {
          throw new Error("Plugin embeds require a valid type and resource id.");
        }
        if (!embeds.has(`${manifest.id}:${type}`)) {
          throw new Error("Register the plugin embed renderer before inserting an embed.");
        }
        const data = normalizePanelState(input.data);
        const embed: PluginEmbedInstance = {
          id: `embed_${createClientUuid().replace(/-/g, "")}`,
          pluginId: manifest.id,
          type,
          resourceId,
          previewResourceId: input.previewResourceId?.trim() ?? "",
          title: input.title?.trim().slice(0, 500) ?? "",
          data,
        };
        editorAdapter.insertEmbed(embed);
        return embed;
      },
      embeds: {
        register: (renderer) => {
          assertPermission(manifest, "ui:embeds");
          const type = renderer.type?.trim();
          if (!type || !/^[a-z0-9][a-z0-9._-]*$/i.test(type)) throw new Error("Plugin embed type is invalid.");
          const key = `${manifest.id}:${type}`;
          if (embeds.has(key)) throw new Error(`Plugin embed renderer already exists: ${type}`);
          embeds.set(key, { ...renderer, type, pluginId: manifest.id });
          refreshSnapshot();
          const dispose = () => {
            embeds.delete(key);
            for (const mountedDispose of Array.from(mountedEmbeds.get(key) ?? [])) mountedDispose();
            refreshSnapshot();
          };
          disposers.push(dispose);
          return dispose;
        },
      },
      registerAction: (action: PluginEditorAction) => {
        assertPermission(manifest, "editor:write");
        assertPermission(manifest, "ui:commands");
        if (!/^[a-z0-9][a-z0-9._-]*$/i.test(action.id)) throw new Error("Plugin editor action id is invalid.");
        const title = typeof action.title === "string" ? action.title.trim().slice(0, 80) : "";
        if (!title) throw new Error("Plugin editor action title is required.");
        if (action.scope !== "task-item") throw new Error("Unsupported plugin editor action scope.");
        if (typeof action.run !== "function") throw new Error("Plugin editor action requires a run function.");
        const key = `${manifest.id}:${action.id}`;
        if (editorActions.has(key)) throw new Error(`Plugin editor action already exists: ${action.id}`);
        let pluginCount = 0;
        for (const existing of editorActions.values()) {
          if (existing.pluginId === manifest.id) pluginCount += 1;
        }
        if (pluginCount >= MAX_EDITOR_ACTIONS_PER_PLUGIN) {
          throw new Error(`Plugins can register at most ${MAX_EDITOR_ACTIONS_PER_PLUGIN} editor actions.`);
        }
        editorActions.set(key, {
          pluginId: manifest.id,
          id: action.id,
          title,
          icon: normalizeEditorActionIcon(action.icon),
          scope: action.scope,
          run: action.run,
        });
        refreshSnapshot();
        const dispose = () => {
          if (!editorActions.delete(key)) return;
          refreshSnapshot();
        };
        disposers.push(dispose);
        return dispose;
      },
      registerInlineFieldAction: (action: PluginInlineFieldAction) => {
        assertPermission(manifest, "editor:write");
        if (!/^[a-z0-9][a-z0-9._-]*$/i.test(action.id)) throw new Error("Plugin inline field action id is invalid.");
        if (!Array.isArray(action.keys) || action.keys.length === 0) {
          throw new Error("Plugin inline field action requires at least one field key.");
        }
        if (typeof action.onClick !== "function") throw new Error("Plugin inline field action requires an onClick function.");
        const keys = new Set(
          action.keys
            .map((entry) => (typeof entry === "string" ? entry.trim().toLowerCase() : ""))
            .filter((entry) => /^[a-z0-9_-]{1,32}$/.test(entry)),
        );
        if (keys.size === 0) throw new Error("Plugin inline field action keys are invalid.");
        const key = `${manifest.id}:${action.id}`;
        if (inlineFieldActions.has(key)) throw new Error(`Plugin inline field action already exists: ${action.id}`);
        inlineFieldActions.set(key, {
          pluginId: manifest.id,
          id: action.id,
          keys,
          onClick: action.onClick,
        });
        refreshSnapshot();
        const dispose = () => {
          if (!inlineFieldActions.delete(key)) return;
          refreshSnapshot();
        };
        disposers.push(dispose);
        return dispose;
      },
      replaceSelection: async (contentMarkdown) => {
        await assertEditorMarkdown();
        assertPermission(manifest, "editor:write");
        const editorAdapter = getEditorAdapter();
        if (!editorAdapter) throw new Error("No note editor is currently active.");
        assertPluginMarkdownNote({ contentMarkdown });
        editorAdapter.replaceSelection(contentMarkdown);
      },
      insertAtCursor: async (contentMarkdown) => {
        await assertEditorMarkdown();
        assertPermission(manifest, "editor:write");
        const editorAdapter = getEditorAdapter();
        if (!editorAdapter) throw new Error("No note editor is currently active.");
        assertPluginMarkdownNote({ contentMarkdown });
        editorAdapter.insertAtCursor(contentMarkdown);
      },
    },
    settings: {
      get: (key) => getSettingValue(manifest.id, key, true),
      set: (key, value) => setSettingValue(manifest.id, key, value),
      remove: (key) => removeSettingValue(manifest.id, key),
    },
    network: {
      fetch: async (input, init) => {
        assertPermission(manifest, "network");
        lifetime.signal.throwIfAborted();
        const url = new URL(input);
        if (!["http:", "https:"].includes(url.protocol)) {
          throw new Error("Plugin network requests must use HTTP or HTTPS.");
        }
        const { transport = "direct", ...requestInit } = init ?? {};
        const signal = AbortSignal.any([lifetime.signal, ...(requestInit.signal ? [requestInit.signal] : [])]);
        if (transport === "public") {
          assertPermission(manifest, "network:public");
          if (!publicNetworkAdapter) throw new Error("Public network transport is unavailable in this host.");
          const method = (requestInit.method ?? "GET").toUpperCase();
          if (!["GET", "HEAD"].includes(method) || requestInit.body != null || requestInit.credentials === "include") {
            throw new Error("Public transport supports credential-free GET/HEAD only.");
          }
          const data = await publicNetworkAdapter.fetchPublic(
            { url: url.href, method: method as "GET" | "HEAD", headers: Object.fromEntries(new Headers(requestInit.headers)) },
            { signal },
          );
          signal.throwIfAborted();
          if (requestInit.redirect === "error" && data.status >= 300 && data.status < 400) {
            throw new Error("Public request returned a redirect.");
          }
          const response = new Response(
            method === "HEAD" || [204, 205, 304].includes(data.status) ? null : data.body,
            { status: data.status, statusText: data.statusText, headers: data.headers },
          );
          Object.defineProperty(response, "url", { value: data.url });
          return response;
        }
        if (transport !== "direct") throw new Error("Unsupported network transport.");
        return window.fetch(url, { ...requestInit, signal });
      },
    },
    ui: {
      getNavigation: () => {
        assertPermission(manifest, "notes:read");
        return deps.getNavigation();
      },
      showNotice: (message) => {
        assertPermission(manifest, "ui:notices");
        onNotice?.(message);
      },
      openNote: async (noteId, options) => {
        assertPermission(manifest, "ui:navigation");
        const navigationAdapter = getNavigationAdapter();
        if (!navigationAdapter) throw new Error("Note navigation is unavailable in this host.");
        if (options?.search !== undefined && (typeof options.search !== "string" || !options.search.trim() || options.search.length > 500)) {
          throw new Error("Note navigation search must contain between 1 and 500 characters.");
        }
        const note = (await repository.getMemo(noteId)).memo;
        if (note.isDeleted) throw new Error("Deleted notes cannot be opened from a plugin.");
        await navigationAdapter.openNote(note.id, note.notebookId, options?.search ? { search: options.search } : undefined);
      },
      openNotebook: async (notebookId) => {
        assertPermission(manifest, "ui:navigation");
        const navigationAdapter = getNavigationAdapter();
        if (!navigationAdapter?.openNotebook) throw new Error("Notebook navigation is unavailable in this host.");
        await navigationAdapter.openNotebook(await resolvePluginOpenNotebookId(notebookId, () => repository.listNotebooks()));
      },
      openTag: async (tag) => {
        assertPermission(manifest, "ui:navigation");
        const navigationAdapter = getNavigationAdapter();
        if (!navigationAdapter?.openTag) throw new Error("Tag navigation is unavailable in this host.");
        await navigationAdapter.openTag(normalizePluginOpenTag(tag));
      },
      sidebar: {
        registerItem: (item) => registerSidebarItem(item),
        registerTree: (tree) => {
          assertPermission(manifest, "ui:panels");
          assertPermission(manifest, "metadata:read");
          if (tree.mapNote) assertPermission(manifest, "notes:read");
          if ((tree.mapNote !== undefined && typeof tree.mapNote !== "function")
            || (tree.getChildren !== undefined && typeof tree.getChildren !== "function")
            || (!tree.mapNote && !tree.getChildren)
            || (tree.replaceMemoList !== undefined && typeof tree.replaceMemoList !== "boolean")
            || (tree.replaceMemoList && !tree.mapNote)) {
            throw new Error("Invalid notebook tree provider.");
          }
          const { id, label, icon } = tree;
          const key = manifest.id + ":" + id;
          const view = { id, label, icon, tree: Object.freeze({ ...tree }) };
          const { dispose } = registerSidebarItem({ id, label, icon, onClick: () => {} }, view);
          const entry = sidebarItems.get(key);
          return {
            dispose,
            refresh(options) {
              if (!entry || sidebarItems.get(key) !== entry) return;
              entry.view = { ...view, tree: Object.freeze({ ...entry.view?.tree, ...view.tree, options: options ?? entry.view?.tree?.options }) };
              refreshSnapshot();
            },
          };
        },
        registerView: (view) => {
          if ("tree" in view) throw new Error("Use registerTree for notebook children.");
          assertPermission(manifest, "ui:panels");
          if (view.placement !== undefined && !["sidebar", "right", "bottom", "top", "status", "activity"].includes(view.placement)) {
            throw new Error("Unsupported workspace placement.");
          }
          if (view.memoList !== undefined && view.memoList !== "inline" && view.memoList !== "default") {
            throw new Error("Unsupported sidebar list placement.");
          }
          if ((view.mount !== undefined || view.memoList !== "inline") && typeof view.mount !== "function") {
            throw new Error("Sidebar view requires a mount function or inline list.");
          }
          const { dispose } = registerSidebarItem({ ...view, onClick: () => {} }, Object.freeze({ ...view }));
          return { dispose };
        },
      },
      notifications: {
        permission: async () => {
          assertPermission(manifest, "ui:notices");
          const notificationAdapter = getNotificationAdapter();
          if (!notificationAdapter) return "unsupported";
          return await notificationAdapter.permission();
        },
        requestPermission: async () => {
          assertPermission(manifest, "ui:notices");
          const notificationAdapter = getNotificationAdapter();
          if (!notificationAdapter) return "unsupported";
          return await notificationAdapter.requestPermission();
        },
        send: async (input) => {
          assertPermission(manifest, "ui:notices");
          const title = typeof input?.title === "string" ? input.title.trim().slice(0, 120) : "";
          const body = typeof input?.body === "string" ? input.body.trim().slice(0, 240) : "";
          if (!title || !body) throw new Error("Plugin notifications require title and body.");
          const subtitle = typeof input.subtitle === "string" ? input.subtitle.trim().slice(0, 120) : undefined;
          const actions = Array.isArray(input.actions)
            ? input.actions
              .slice(0, 3)
              .filter((action) => action && typeof action.id === "string" && action.id.trim() && typeof action.label === "string" && action.label.trim())
              .map((action) => ({
                id: action.id.trim().slice(0, 64),
                label: action.label.trim().slice(0, 40),
                variant: (action.variant === "primary" || action.variant === "ghost" ? action.variant : "default") as "default" | "primary" | "ghost",
              }))
            : undefined;
          const notificationAdapter = getNotificationAdapter();
          if (!notificationAdapter) {
            onNotice?.(`${title}: ${body}`);
            return { systemShown: false, bannerShown: true };
          }
          return await notificationAdapter.send(manifest.id, {
            title,
            body,
            ...(typeof input.noteId === "string" && input.noteId.trim() ? { noteId: input.noteId.trim() } : {}),
            ...(subtitle ? { subtitle } : {}),
            ...(actions?.length ? { actions } : {}),
            ...(typeof input.onClick === "function" ? { onClick: input.onClick } : {}),
            ...(typeof input.onAction === "function" ? { onAction: input.onAction } : {}),
          });
        },
      },
      theme: {
        get: () => getThemeState(),
      },
      window: {
        getCapabilities: () => windowMaterialRegistry.getCapabilities(),
        setMaterial: async (options) => {
          lifetime.signal.throwIfAborted();
          return windowMaterialRegistry.setForPlugin(manifest.id, options, getThemeState().appearance);
        },
      },
      panels: {
        register: (panel) => {
          assertPermission(manifest, "ui:panels");
          if (!/^[a-z0-9][a-z0-9._-]*$/i.test(panel.id)) throw new Error("Plugin panel id is invalid.");
          if (!panel.title.trim()) throw new Error("Plugin panel title is required.");
          const allowedPurposes = new Set(["workflow", "dashboard", "preview", "onboarding"]);
          if (manifest.apiVersion === PLUGIN_API_VERSION && !allowedPurposes.has(panel.purpose)) {
            throw new Error("Plugin API v2 panels require a supported business purpose; custom settings panels are not allowed.");
          }
          const key = `${manifest.id}:${panel.id}`;
          if (panels.has(key)) throw new Error(`Plugin panel already exists: ${panel.id}`);
          panels.set(key, {
            ...panel,
            presentation: normalizePanelPresentation(panel.presentation),
            pluginId: manifest.id,
          });
          refreshSnapshot();
          const dispose = () => {
            panels.delete(key);
            refreshSnapshot();
          };
          disposers.push(dispose);
          return dispose;
        },
        open: async (panelId, options) => {
          assertPermission(manifest, "ui:panels");
          if (!panels.has(`${manifest.id}:${panelId}`)) throw new Error("Plugin panel is not registered.");
          const panelAdapter = getPanelAdapter();
          if (!panelAdapter) throw new Error("Plugin panel presentation is unavailable in this host.");
          await panelAdapter.openPanel(manifest.id, panelId, {
            state: normalizePanelState(options?.state),
          });
        },
      },
    },
  };
};
