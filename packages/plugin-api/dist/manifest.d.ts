import { type ExtensionLocales, type ExtensionPlatform } from "./extension-common";
import { type ParseExtensionManifestOptions, type ThemeManifest } from "./theme";
export declare const PLUGIN_API_VERSION: "2";
export declare const PLUGIN_PERMISSIONS: readonly ["notes:read", "notes:write", "notes:delete", "metadata:read", "metadata:write", "resources:read", "resources:write", "templates:read", "templates:write", "network", "network:public", "ai:generate", "agent-sessions:read", "storage", "secrets", "schedules", "editor:read", "editor:write", "ui:commands", "ui:navigation", "ui:notices", "ui:panels", "ui:embeds"];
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
export declare const PLUGIN_SETTING_ICONS: readonly ["agent:claude-code", "agent:codex", "agent:antigravity", "agent:openclaw", "agent:opencode", "agent:hermes-agent", "agent:grok-build", "agent:deepseek-harness", "agent:pi-agent", "agent:workbuddy", "agent:codebuddy"];
export type PluginSettingIcon = (typeof PLUGIN_SETTING_ICONS)[number];
export interface PluginSettingGroup {
    id: string;
    label: string;
    description?: string;
    locales?: Record<string, {
        label?: string;
        description?: string;
    }>;
}
/**
 * Declarative setting metadata. EdgeEver owns the layout, controls, validation,
 * state feedback, and responsive behavior; plugins cannot supply presentation code or styles.
 */
interface PluginSettingBase {
    key: string;
    label: string;
    description?: string;
    /** Optional group ID from settings.groups. When omitted, a matching dot-namespace prefix binds automatically. */
    group?: string;
    /** Optional host-managed icon token from PLUGIN_SETTING_ICONS. */
    icon?: PluginSettingIcon;
    locales?: Record<string, {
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
    default?: string;
    placeholder?: string;
}) | (PluginSettingBase & {
    type: "secret";
    placeholder?: string;
}) | (PluginSettingBase & {
    type: "number";
    default?: number;
    min?: number;
    max?: number;
    step?: number;
}) | (PluginSettingBase & {
    type: "boolean";
    default?: boolean;
}) | (PluginSettingBase & {
    type: "select";
    default?: string;
    options: Array<{
        value: string;
        label: string;
    }>;
});
export interface PluginSettingsSchema {
    /** Optional host-rendered parent setting groups for related fields. */
    groups?: PluginSettingGroup[];
    /** Host-rendered fields in display order. Arbitrary UI markup and styling are intentionally unsupported. */
    fields: PluginSettingField[];
}
export type PluginSettingValue = string | number | boolean;
export type ExtensionManifest = PluginManifest | ThemeManifest;
export declare const parseExtensionManifest: (value: unknown, options?: ParseExtensionManifestOptions) => ExtensionManifest;
export {};
