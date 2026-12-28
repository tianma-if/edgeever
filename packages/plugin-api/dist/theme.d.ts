import { type ExtensionLocales, type ExtensionPlatform } from "./extension-common";
export declare const THEME_API_VERSION: "1";
export declare const THEME_TOKEN_NAMES: readonly ["color.background", "color.surface", "color.surfaceMuted", "color.sidebar", "color.sidebarText", "color.sidebarTextMuted", "color.activityBar", "color.memoList", "color.editorBackground", "color.selection", "color.hover", "color.text", "color.textMuted", "color.border", "color.accent", "color.accentForeground", "color.createMemoButton", "color.createMemoButtonForeground", "color.success", "color.warning", "color.danger", "color.link", "color.codeBlockBackground", "color.codeBlockText", "color.codeBlockBorder", "color.inlineCodeBackground", "color.inlineCodeText", "color.blockquoteBackground", "color.blockquoteText", "font.body", "font.mono", "font.size", "lineHeight.body", "radius.medium", "density.scale", "editor.contentWidth", "editor.codeBlockHighlight"];
export type ThemeTokenName = (typeof THEME_TOKEN_NAMES)[number];
export type ThemeTokens = Partial<Record<ThemeTokenName, string>>;
export interface ThemeManifest {
    type: "theme";
    id: string;
    name: string;
    version: string;
    themeApiVersion: typeof THEME_API_VERSION;
    description?: string;
    /** Localized marketplace and manager copy keyed by a BCP 47 language tag. */
    locales?: ExtensionLocales;
    author?: string;
    platforms?: ExtensionPlatform[];
    modes: Array<"light" | "dark">;
    /** Optional tokens shared across supported modes. Mode-specific tokens override common values. */
    common?: ThemeTokens;
    light?: ThemeTokens;
    dark?: ThemeTokens;
}
export interface PluginThemeState {
    appearance: "light" | "dark";
    activeThemeId: string | null;
    /** False when the active theme does not declare support for the current appearance mode. */
    applied: boolean;
    tokens: ThemeTokens;
}
export interface ThemeContrastWarning {
    pair: "text-on-background" | "text-on-surface" | "textMuted-on-surface" | "sidebarText-on-sidebar" | "sidebarTextMuted-on-sidebar" | "sidebarText-on-activityBar" | "accentForeground-on-accent" | "createMemoButtonForeground-on-createMemoButton" | "codeBlockText-on-codeBlockBackground" | "inlineCodeText-on-inlineCodeBackground" | "blockquoteText-on-blockquoteBackground" | "link-on-editorBackground";
    foregroundToken: ThemeTokenName;
    backgroundToken: ThemeTokenName;
    ratio: number;
    minimum: number;
}
export interface ParseExtensionManifestOptions {
    /**
     * When true, unknown theme token keys throw an error (useful for marketplace submission checks).
     * Defaults to false so clients gracefully ignore newer optional theme tokens.
     */
    strictThemeTokens?: boolean;
    /** Optional callback receiving non-fatal normalization warnings (e.g. ignored unknown tokens). */
    onWarning?: (warning: string) => void;
}
export declare const defineTheme: <T extends ThemeManifest>(theme: T) => T;
export declare const resolveThemeTokens: (theme: Pick<ThemeManifest, "modes" | "common" | "light" | "dark">, appearance: "light" | "dark") => ThemeTokens | null;
export declare const getThemeContrastWarnings: (tokens: ThemeTokens) => ThemeContrastWarning[];
export declare const normalizeThemeTokens: (value: unknown, options?: ParseExtensionManifestOptions) => ThemeTokens;
