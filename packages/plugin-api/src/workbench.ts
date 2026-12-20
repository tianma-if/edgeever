export const PLUGIN_WORKBENCH_WIDGET_SIZES = ["compact", "wide", "full"] as const;
export type PluginWorkbenchWidgetSize = (typeof PLUGIN_WORKBENCH_WIDGET_SIZES)[number];
export const PLUGIN_WORKBENCH_WIDGET_CHROME_MODES = ["card", "frameless"] as const;
export type PluginWorkbenchWidgetChrome = (typeof PLUGIN_WORKBENCH_WIDGET_CHROME_MODES)[number];

export const PLUGIN_WORKBENCH_WIDGET_ICONS = [
  "layout-grid",
  "sparkles",
  "list-todo",
  "calendar",
  "clock",
  "bookmark",
  "file-text",
  "table",
  "rss",
  "compass",
  "activity",
  "inbox",
  "puzzle",
] as const;

export type PluginWorkbenchWidgetIcon = (typeof PLUGIN_WORKBENCH_WIDGET_ICONS)[number];
export type PluginWorkbenchWidgetActionVariant = "default" | "primary" | "ghost";

export interface PluginWorkbenchWidgetAction {
  id: string;
  label: string;
  variant?: PluginWorkbenchWidgetActionVariant;
  disabled?: boolean;
}

export interface PluginWorkbenchWidgetStat {
  label: string;
  value: string;
  hint?: string;
}

export interface PluginWorkbenchWidgetProgress {
  label: string;
  value: number;
  max?: number;
  hint?: string;
}

export interface PluginWorkbenchWidgetListItem {
  id: string;
  title: string;
  subtitle?: string;
  meta?: string;
  /** Opens the referenced note directly when clicked. */
  noteId?: string;
  /** Invokes `onAction(actionId, item.id)` when clicked. */
  actionId?: string;
}

export interface PluginWorkbenchWidgetEmptyState {
  title: string;
  description?: string;
  action?: PluginWorkbenchWidgetAction;
}

/**
 * Host-rendered declarative workbench widget view.
 * EdgeEver owns the layout, typography, theme tokens, and responsive behavior.
 */
export interface PluginWorkbenchWidgetView {
  summary?: string;
  stats?: PluginWorkbenchWidgetStat[];
  progress?: PluginWorkbenchWidgetProgress[];
  items?: PluginWorkbenchWidgetListItem[];
  actions?: PluginWorkbenchWidgetAction[];
  empty?: PluginWorkbenchWidgetEmptyState | null;
}

export interface PluginWorkbenchWidgetRenderContext {
  size: PluginWorkbenchWidgetSize;
  signal: AbortSignal;
}

export interface PluginWorkbenchWidgetMountContext {
  size: PluginWorkbenchWidgetSize;
  signal: AbortSignal;
  /** Sets host-rendered header actions for a custom-mounted widget. */
  setHeaderActions(actions: PluginWorkbenchWidgetAction[], onAction?: (actionId: string) => void): void;
  /** Requests the host to re-run this widget's render/mount cycle. */
  requestRefresh(): void;
}

export interface PluginWorkbenchWidget {
  id: string;
  title: string;
  description?: string;
  icon?: PluginWorkbenchWidgetIcon;
  defaultSize?: PluginWorkbenchWidgetSize;
  allowedSizes?: PluginWorkbenchWidgetSize[];
  /** Visual container chrome. `"card"` (default) wraps in a host card; `"frameless"` renders directly on the canvas. */
  chrome?: PluginWorkbenchWidgetChrome;
  /** Whether the widget is shown automatically when first discovered. Defaults to true. */
  defaultEnabled?: boolean;
  /** Optional plugin event names that trigger an automatic refresh while the workbench is visible. */
  refreshEvents?: string[];
  /** Declarative view renderer (preferred; host-styled and portable across clients). */
  render?: (context: PluginWorkbenchWidgetRenderContext) => PluginWorkbenchWidgetView | Promise<PluginWorkbenchWidgetView>;
  /** Handles declarative widget action or list-item clicks. */
  onAction?: (actionId: string, itemId?: string) => void | Promise<void>;
  /** Optional custom DOM renderer for interactive visualizations or full-canvas widgets. */
  mount?: (container: HTMLElement, context: PluginWorkbenchWidgetMountContext) => void | (() => void) | Promise<void | (() => void)>;
}

export const PLUGIN_WORKBENCH_WIDGET_ID_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;

const ACTION_ID_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
const ACTION_VARIANTS = new Set<PluginWorkbenchWidgetActionVariant>(["default", "primary", "ghost"]);
const WIDGET_SIZES = new Set<PluginWorkbenchWidgetSize>(PLUGIN_WORKBENCH_WIDGET_SIZES);
const WIDGET_ICONS = new Set<PluginWorkbenchWidgetIcon>(PLUGIN_WORKBENCH_WIDGET_ICONS);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const clipText = (value: unknown, max = 200): string => {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
};

export const isPluginWorkbenchWidgetSize = (value: unknown): value is PluginWorkbenchWidgetSize =>
  typeof value === "string" && WIDGET_SIZES.has(value as PluginWorkbenchWidgetSize);

export const normalizePluginWorkbenchWidgetChrome = (value: unknown): PluginWorkbenchWidgetChrome =>
  value === "frameless" ? "frameless" : "card";

export const normalizePluginWorkbenchWidgetIcon = (value: unknown): PluginWorkbenchWidgetIcon | undefined =>
  typeof value === "string" && WIDGET_ICONS.has(value as PluginWorkbenchWidgetIcon)
    ? value as PluginWorkbenchWidgetIcon
    : undefined;

export const normalizePluginWorkbenchWidgetSizes = (
  defaultSize?: PluginWorkbenchWidgetSize,
  allowedSizes?: readonly PluginWorkbenchWidgetSize[],
): { defaultSize: PluginWorkbenchWidgetSize; allowedSizes: PluginWorkbenchWidgetSize[] } => {
  const validAllowed = Array.isArray(allowedSizes)
    ? [...new Set(allowedSizes.filter(isPluginWorkbenchWidgetSize))]
    : [];
  const normalizedAllowed: PluginWorkbenchWidgetSize[] = validAllowed.length > 0
    ? validAllowed
    : [...PLUGIN_WORKBENCH_WIDGET_SIZES];
  const candidateDefault = isPluginWorkbenchWidgetSize(defaultSize) ? defaultSize : "compact";
  const normalizedDefault = normalizedAllowed.includes(candidateDefault)
    ? candidateDefault
    : normalizedAllowed[0];
  return {
    defaultSize: normalizedDefault,
    allowedSizes: normalizedAllowed,
  };
};

export const normalizePluginWorkbenchWidgetAction = (value: unknown): PluginWorkbenchWidgetAction | null => {
  if (!isRecord(value) || typeof value.id !== "string" || !ACTION_ID_PATTERN.test(value.id)) return null;
  const label = clipText(value.label, 80);
  if (!label) return null;
  const variant = typeof value.variant === "string" && ACTION_VARIANTS.has(value.variant as PluginWorkbenchWidgetActionVariant)
    ? value.variant as PluginWorkbenchWidgetActionVariant
    : "default";
  return {
    id: value.id,
    label,
    variant,
    ...(value.disabled === true ? { disabled: true } : {}),
  };
};

export const normalizePluginWorkbenchWidgetActions = (value: unknown, max = 4): PluginWorkbenchWidgetAction[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const actions: PluginWorkbenchWidgetAction[] = [];
  for (const raw of value) {
    const action = normalizePluginWorkbenchWidgetAction(raw);
    if (!action || seen.has(action.id)) continue;
    seen.add(action.id);
    actions.push(action);
    if (actions.length >= max) break;
  }
  return actions;
};

export const normalizePluginWorkbenchWidgetView = (value: unknown): PluginWorkbenchWidgetView => {
  if (!isRecord(value)) return {};
  const result: PluginWorkbenchWidgetView = {};

  const summary = clipText(value.summary, 320);
  if (summary) result.summary = summary;

  if (Array.isArray(value.stats)) {
    const stats: PluginWorkbenchWidgetStat[] = [];
    for (const raw of value.stats) {
      if (!isRecord(raw)) continue;
      const label = clipText(raw.label, 60);
      const statValue = clipText(raw.value, 60);
      if (!label || !statValue) continue;
      const hint = clipText(raw.hint, 100);
      stats.push({ label, value: statValue, ...(hint ? { hint } : {}) });
      if (stats.length >= 6) break;
    }
    if (stats.length > 0) result.stats = stats;
  }

  if (Array.isArray(value.progress)) {
    const progress: PluginWorkbenchWidgetProgress[] = [];
    for (const raw of value.progress) {
      if (!isRecord(raw)) continue;
      const label = clipText(raw.label, 80);
      const numericValue = typeof raw.value === "number" && Number.isFinite(raw.value) ? raw.value : Number.NaN;
      if (!label || Number.isNaN(numericValue)) continue;
      const max = typeof raw.max === "number" && Number.isFinite(raw.max) && raw.max > 0 ? raw.max : 100;
      const clampedValue = Math.max(0, Math.min(max, numericValue));
      const hint = clipText(raw.hint, 80);
      progress.push({ label, value: clampedValue, max, ...(hint ? { hint } : {}) });
      if (progress.length >= 4) break;
    }
    if (progress.length > 0) result.progress = progress;
  }

  if (Array.isArray(value.items)) {
    const seenIds = new Set<string>();
    const items: PluginWorkbenchWidgetListItem[] = [];
    for (const raw of value.items) {
      if (!isRecord(raw)) continue;
      const id = clipText(raw.id, 120);
      const title = clipText(raw.title, 160);
      if (!id || !title || seenIds.has(id)) continue;
      seenIds.add(id);
      const subtitle = clipText(raw.subtitle, 200);
      const meta = clipText(raw.meta, 60);
      const noteId = clipText(raw.noteId, 120);
      const actionId = typeof raw.actionId === "string" && ACTION_ID_PATTERN.test(raw.actionId) ? raw.actionId : "";
      items.push({
        id,
        title,
        ...(subtitle ? { subtitle } : {}),
        ...(meta ? { meta } : {}),
        ...(noteId ? { noteId } : {}),
        ...(actionId ? { actionId } : {}),
      });
      if (items.length >= 20) break;
    }
    if (items.length > 0) result.items = items;
  }

  const actions = normalizePluginWorkbenchWidgetActions(value.actions, 4);
  if (actions.length > 0) result.actions = actions;

  if (value.empty === null) {
    result.empty = null;
  } else if (isRecord(value.empty)) {
    const title = clipText(value.empty.title, 120);
    if (title) {
      const description = clipText(value.empty.description, 240);
      const action = normalizePluginWorkbenchWidgetAction(value.empty.action);
      result.empty = {
        title,
        ...(description ? { description } : {}),
        ...(action ? { action } : {}),
      };
    }
  }

  return result;
};
