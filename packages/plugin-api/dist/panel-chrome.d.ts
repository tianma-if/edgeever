export type PluginJsonValue = null | boolean | number | string | PluginJsonValue[] | {
    [key: string]: PluginJsonValue;
};
export type PluginPanelPresentation = "dialog" | "fullscreen" | "workspace";
export type PluginPanelPurpose = "workflow" | "dashboard" | "preview" | "onboarding";
export interface PluginPanelOpenOptions {
    state?: PluginJsonValue;
}
export type PluginPanelActionVariant = "default" | "primary" | "ghost";
export interface PluginPanelAction {
    id: string;
    label: string;
    variant?: PluginPanelActionVariant;
    disabled?: boolean;
}
export interface PluginPanelSelectOption {
    value: string;
    label: string;
}
export type PluginPanelToolbarItem = {
    type: "search";
    key: string;
    placeholder?: string;
    value?: string;
} | {
    type: "tabs";
    key: string;
    value?: string;
    options: PluginPanelSelectOption[];
} | {
    type: "select";
    key: string;
    label?: string;
    value?: string;
    options: PluginPanelSelectOption[];
} | {
    type: "button";
    key: string;
    label: string;
    variant?: PluginPanelActionVariant;
    disabled?: boolean;
};
export interface PluginPanelEmptyState {
    title: string;
    description?: string;
    action?: PluginPanelAction;
}
/**
 * Host-rendered panel chrome. Plugins describe intent; EdgeEver owns layout and controls.
 * Callbacks stay in-memory and are not serialized with panel open state.
 */
export interface PluginPanelChrome {
    header?: {
        title?: string;
        /** Pass `null` to hide the host's default panel description. */
        description?: string | null;
        actions?: PluginPanelAction[];
    };
    toolbar?: PluginPanelToolbarItem[];
    empty?: PluginPanelEmptyState | null;
    onAction?: (id: string) => void;
    onChange?: (key: string, value: string) => void;
}
export interface PluginPanelShell {
    set(chrome: PluginPanelChrome): void;
}
export interface PluginPanelMountContext {
    state: PluginJsonValue | null;
    requestClose(): Promise<void>;
    /** Host-rendered header, toolbar, and empty state. `set` is a no-op when the host has no chrome adapter. */
    shell: PluginPanelShell;
}
export type PluginPanelCloseDecision = boolean | {
    title: string;
    message: string;
    confirmLabel?: string;
};
export interface PluginPanel {
    id: string;
    title: string;
    /** Business purpose of this panel. Custom settings pages are intentionally unsupported. */
    purpose: PluginPanelPurpose;
    presentation?: PluginPanelPresentation;
    mount(container: HTMLElement, context: PluginPanelMountContext): void | (() => void) | Promise<void | (() => void)>;
    beforeClose?(): PluginPanelCloseDecision | Promise<PluginPanelCloseDecision>;
}
/** Strips unknown fields and clamps sizes so host chrome rendering stays bounded. */
export declare const normalizePluginPanelChrome: (value: PluginPanelChrome | null | undefined) => PluginPanelChrome;
