import {
  PLUGIN_WORKBENCH_WIDGET_ID_PATTERN,
  normalizePluginWorkbenchWidgetActions,
  normalizePluginWorkbenchWidgetChrome,
  normalizePluginWorkbenchWidgetIcon,
  normalizePluginWorkbenchWidgetSizes,
  normalizePluginWorkbenchWidgetView,
  type PluginWorkbenchWidget,
  type PluginWorkbenchWidgetAction,
  type PluginWorkbenchWidgetChrome,
  type PluginWorkbenchWidgetIcon,
  type PluginWorkbenchWidgetMountContext,
  type PluginWorkbenchWidgetRenderContext,
  type PluginWorkbenchWidgetSize,
  type PluginWorkbenchWidgetView,
} from "@edgeever/plugin-api";

export interface RegisteredPluginWorkbenchWidget {
  pluginId: string;
  id: string;
  title: string;
  description?: string;
  icon: PluginWorkbenchWidgetIcon;
  defaultSize: PluginWorkbenchWidgetSize;
  allowedSizes: PluginWorkbenchWidgetSize[];
  chrome: PluginWorkbenchWidgetChrome;
  defaultEnabled: boolean;
  refreshEvents: string[];
  mode: "declarative" | "custom";
}

export interface PluginWorkbenchAdapter {
  openWorkbench(): void | Promise<void>;
}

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

export interface WorkbenchWidgetMountOptions {
  size: PluginWorkbenchWidgetSize;
  signal: AbortSignal;
  onHeaderActions?: (actions: PluginWorkbenchWidgetAction[], onAction?: (actionId: string) => void) => void;
  onRequestRefresh?: () => void;
}

interface StoredWorkbenchWidget {
  meta: RegisteredPluginWorkbenchWidget;
  widget: PluginWorkbenchWidget;
}

const VALID_REFRESH_EVENTS = new Set([
  "note.created",
  "note.updated",
  "note.deleted",
  "tag.changed",
  "template.created",
  "template.updated",
  "template.deleted",
  "settings.changed",
  "theme.changed",
]);

export class WorkbenchWidgetRegistry {
  private readonly widgets = new Map<string, StoredWorkbenchWidget>();
  private readonly mountedWidgets = new Map<string, Set<() => void>>();

  register(pluginId: string, widget: PluginWorkbenchWidget, onChanged: () => void): () => void {
    if (!widget || typeof widget !== "object") {
      throw new Error("Plugin workbench widget definition is required.");
    }
    if (typeof widget.id !== "string" || !PLUGIN_WORKBENCH_WIDGET_ID_PATTERN.test(widget.id)) {
      throw new Error("Plugin workbench widget id is invalid.");
    }
    const title = typeof widget.title === "string" ? widget.title.trim().slice(0, 80) : "";
    if (!title) {
      throw new Error("Plugin workbench widget title is required.");
    }
    const hasRender = typeof widget.render === "function";
    const hasMount = typeof widget.mount === "function";
    if (!hasRender && !hasMount) {
      throw new Error("Plugin workbench widget must provide either a render or mount function.");
    }
    const key = `${pluginId}:${widget.id}`;
    if (this.widgets.has(key)) {
      throw new Error(`Plugin workbench widget already exists: ${widget.id}`);
    }

    const { defaultSize, allowedSizes } = normalizePluginWorkbenchWidgetSizes(
      widget.defaultSize,
      widget.allowedSizes,
    );
    const description = typeof widget.description === "string" ? widget.description.trim().slice(0, 200) : "";
    const refreshEvents = Array.isArray(widget.refreshEvents)
      ? [...new Set(widget.refreshEvents.filter((event): event is string => typeof event === "string" && VALID_REFRESH_EVENTS.has(event)))]
      : [];

    const meta: RegisteredPluginWorkbenchWidget = {
      pluginId,
      id: widget.id,
      title,
      ...(description ? { description } : {}),
      icon: normalizePluginWorkbenchWidgetIcon(widget.icon) ?? "layout-grid",
      defaultSize,
      allowedSizes,
      chrome: normalizePluginWorkbenchWidgetChrome(widget.chrome),
      defaultEnabled: widget.defaultEnabled !== false,
      refreshEvents,
      mode: hasRender ? "declarative" : "custom",
    };

    this.widgets.set(key, { meta, widget });
    onChanged();

    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      const changed = this.widgets.delete(key);
      this.disposeMountedKey(key);
      if (changed) onChanged();
    };
  }

  listSnapshot(): RegisteredPluginWorkbenchWidget[] {
    return [...this.widgets.values()].map(({ meta }) => ({
      ...meta,
      allowedSizes: [...meta.allowedSizes],
      refreshEvents: [...meta.refreshEvents],
    }));
  }

  async render(
    pluginId: string,
    widgetId: string,
    context: PluginWorkbenchWidgetRenderContext,
  ): Promise<PluginWorkbenchWidgetView> {
    const entry = this.widgets.get(`${pluginId}:${widgetId}`);
    if (!entry) throw new Error("Plugin workbench widget is not registered.");
    if (typeof entry.widget.render !== "function") {
      throw new Error("Plugin workbench widget does not provide a declarative renderer.");
    }
    const view = await entry.widget.render(context);
    return normalizePluginWorkbenchWidgetView(view);
  }

  async runAction(pluginId: string, widgetId: string, actionId: string, itemId?: string): Promise<void> {
    const entry = this.widgets.get(`${pluginId}:${widgetId}`);
    if (!entry) throw new Error("Plugin workbench widget is not registered.");
    await entry.widget.onAction?.(actionId, itemId);
  }

  async mount(
    pluginId: string,
    widgetId: string,
    container: HTMLElement,
    options: WorkbenchWidgetMountOptions,
  ): Promise<() => void> {
    const key = `${pluginId}:${widgetId}`;
    const entry = this.widgets.get(key);
    if (!entry) throw new Error("Plugin workbench widget is not registered.");
    if (typeof entry.widget.mount !== "function") {
      throw new Error("Plugin workbench widget does not provide a custom mount renderer.");
    }
    const mounted = this.mountedWidgets.get(key) ?? new Set<() => void>();
    this.mountedWidgets.set(key, mounted);

    const context: PluginWorkbenchWidgetMountContext = {
      size: options.size,
      signal: options.signal,
      setHeaderActions: (actions, onAction) => {
        options.onHeaderActions?.(normalizePluginWorkbenchWidgetActions(actions, 4), onAction);
      },
      requestRefresh: () => {
        options.onRequestRefresh?.();
      },
    };

    const pluginDispose = await entry.widget.mount(container, context);
    if (this.widgets.get(key) !== entry || options.signal.aborted) {
      if (typeof pluginDispose === "function") pluginDispose();
      throw new Error("Plugin workbench widget was removed while mounting.");
    }

    let active = true;
    const dispose = () => {
      if (!active) return;
      active = false;
      mounted.delete(dispose);
      if (mounted.size === 0) this.mountedWidgets.delete(key);
      if (typeof pluginDispose === "function") pluginDispose();
    };
    mounted.add(dispose);
    return dispose;
  }

  disposeForPlugin(pluginId: string): void {
    const prefix = `${pluginId}:`;
    for (const key of Array.from(this.widgets.keys())) {
      if (key.startsWith(prefix)) this.widgets.delete(key);
    }
    for (const key of Array.from(this.mountedWidgets.keys())) {
      if (key.startsWith(prefix)) this.disposeMountedKey(key);
    }
  }

  private disposeMountedKey(key: string): void {
    const disposers = this.mountedWidgets.get(key);
    if (!disposers) return;
    for (const dispose of Array.from(disposers)) {
      try { dispose(); } catch { /* Widget cleanup must not strand the plugin. */ }
    }
    this.mountedWidgets.delete(key);
  }
}
