export declare const PLUGIN_WORKBENCH_WIDGET_SIZES: readonly ["compact", "wide", "full"];
export type PluginWorkbenchWidgetSize = (typeof PLUGIN_WORKBENCH_WIDGET_SIZES)[number];
export declare const PLUGIN_WORKBENCH_WIDGET_CHROME_MODES: readonly ["card", "frameless"];
export type PluginWorkbenchWidgetChrome = (typeof PLUGIN_WORKBENCH_WIDGET_CHROME_MODES)[number];
export declare const PLUGIN_WORKBENCH_WIDGET_ICONS: readonly ["layout-grid", "sparkles", "list-todo", "calendar", "clock", "bookmark", "file-text", "table", "rss", "compass", "activity", "inbox", "puzzle"];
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
export declare const PLUGIN_WORKBENCH_WIDGET_ID_PATTERN: RegExp;
export declare const isPluginWorkbenchWidgetSize: (value: unknown) => value is PluginWorkbenchWidgetSize;
export declare const normalizePluginWorkbenchWidgetChrome: (value: unknown) => PluginWorkbenchWidgetChrome;
export declare const normalizePluginWorkbenchWidgetIcon: (value: unknown) => PluginWorkbenchWidgetIcon | undefined;
export declare const normalizePluginWorkbenchWidgetSizes: (defaultSize?: PluginWorkbenchWidgetSize, allowedSizes?: readonly PluginWorkbenchWidgetSize[]) => {
    defaultSize: PluginWorkbenchWidgetSize;
    allowedSizes: PluginWorkbenchWidgetSize[];
};
export declare const normalizePluginWorkbenchWidgetAction: (value: unknown) => PluginWorkbenchWidgetAction | null;
export declare const normalizePluginWorkbenchWidgetActions: (value: unknown, max?: number) => PluginWorkbenchWidgetAction[];
export declare const normalizePluginWorkbenchWidgetView: (value: unknown) => PluginWorkbenchWidgetView;
