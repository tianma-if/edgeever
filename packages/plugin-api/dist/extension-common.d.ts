export type ExtensionPlatform = "web" | "desktop" | "android" | "ios";
export interface LocalizedExtensionMetadata {
    name?: string;
    description?: string;
}
export type ExtensionLocales = Record<string, LocalizedExtensionMetadata>;
export declare const ID_PATTERN: RegExp;
export declare const VERSION_PATTERN: RegExp;
export declare const isRecord: (value: unknown) => value is Record<string, unknown>;
export declare const normalizeExtensionLocales: (value: unknown, label: string) => ExtensionLocales | undefined;
