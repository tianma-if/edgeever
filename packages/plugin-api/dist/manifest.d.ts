import { type ExtensionLocales, type ExtensionPlatform } from "./extension-common";
import { type ParseExtensionManifestOptions, type ThemeManifest } from "./theme";
export declare const PLUGIN_API_VERSION: "2";
export declare const PLUGIN_PERMISSIONS: readonly ["notes:read", "notes:write", "notes:delete", "metadata:read", "metadata:write", "resources:read", "resources:write", "templates:read", "templates:write", "network", "network:public", "ai:generate", "storage", "secrets", "schedules", "editor:read", "editor:write", "ui:commands", "ui:navigation", "ui:notices", "ui:panels", "ui:embeds"];
export type PluginPermission = (typeof PLUGIN_PERMISSIONS)[number];
export interface PluginManifest {
    type: "plugin";
    id: string;
    name: string;
    version: string;
    apiVersion: typeof PLUGIN_API_VERSION;
    /** Plugins must delegate ordinary persistent configuration to EdgeEver. */
    settingsUi: "host";
    description?: string;
    /** Localized marketplace and manager copy keyed by a BCP 47 language tag. */
    locales?: ExtensionLocales;
    author?: string;
    entry: string;
    platforms?: ExtensionPlatform[];
    permissions: PluginPermission[];
    networkHosts?: string[];
    settings?: PluginSettingsSchema;
}
export interface PluginSettingListItem {
    title: string;
    description?: string;
}
export interface PluginSettingList {
    title?: string;
    actionLabel?: string;
    items: PluginSettingListItem[];
}
/**
 * Declarative setting metadata. EdgeEver owns the layout, controls, validation,
 * state feedback, and responsive behavior; plugins cannot supply presentation code or styles.
 */
interface SettingCondition {
    key: string;
    equals: string | number | boolean;
}
interface PluginSettingBase {
    group?: string;
    /** Public key used in an earlier schema. Never applies to secret fields. */
    previousKey?: string;
    visibleWhen?: SettingCondition;
    disabledWhen?: SettingCondition;
    key: string;
    label: string;
    description?: string;
    locales?: Record<string, {
        group?: string;
        label?: string;
        description?: string;
        placeholder?: string;
        options?: Record<string, string>;
    }>;
    required?: boolean;
    /** Host-rendered read-only items, opened from a small entry next to the field. */
    list?: PluginSettingList;
}
export type PluginSettingField = (PluginSettingBase & {
    type: "text";
    control?: "color" | "hotkey";
    default?: string;
    placeholder?: string;
}) | (PluginSettingBase & {
    type: "secret";
    placeholder?: string;
}) | (PluginSettingBase & {
    type: "number";
    control?: "slider";
    default?: number;
    min?: number;
    max?: number;
    step?: number;
}) | (PluginSettingBase & {
    type: "boolean";
    default?: boolean;
}) | (PluginSettingBase & {
    type: "multi";
    default?: string[];
    sortable?: boolean;
    options: Array<{
        value: string;
        label: string;
    }>;
}) | (PluginSettingBase & {
    type: "select";
    default?: string;
    options: Array<{
        value: string;
        label: string;
    }>;
});
export interface PluginSettingsSchema {
    /** Host-rendered fields in display order. Arbitrary UI markup and styling are intentionally unsupported. */
    fields: PluginSettingField[];
    /** Registered command IDs the user may explicitly invoke in settings. */
    commands?: string[];
    version?: number;
}
export type PluginSettingValue = string | number | boolean | string[];
export type ExtensionManifest = PluginManifest | ThemeManifest;
export declare const parseExtensionManifest: (value: unknown, options?: ParseExtensionManifestOptions) => ExtensionManifest;
export {};
