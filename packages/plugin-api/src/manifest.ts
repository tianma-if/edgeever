import {
  ID_PATTERN,
  VERSION_PATTERN,
  isRecord,
  normalizeExtensionLocales,
  type ExtensionLocales,
  type ExtensionPlatform,
} from "./extension-common";
import {
  THEME_API_VERSION,
  normalizeThemeTokens,
  type ParseExtensionManifestOptions,
  type ThemeManifest,
} from "./theme";

export const PLUGIN_API_VERSION = "2" as const;

export const PLUGIN_PERMISSIONS = [
  "notes:read",
  "notes:write",
  "notes:delete",
  "metadata:read",
  "metadata:write",
  "resources:read",
  "resources:write",
  "templates:read",
  "templates:write",
  "network",
  "network:public",
  "ai:generate",
  "agent-sessions:read",
  "storage",
  "secrets",
  "schedules",
  "editor:read",
  "editor:write",
  "ui:commands",
  "ui:navigation",
  "ui:notices",
  "ui:panels",
  "ui:embeds",
] as const;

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

export const PLUGIN_SETTING_ICONS = [
  "agent:claude-code",
  "agent:codex",
  "agent:antigravity",
  "agent:openclaw",
  "agent:opencode",
  "agent:hermes-agent",
  "agent:grok-build",
  "agent:deepseek-harness",
  "agent:pi-agent",
  "agent:workbuddy",
  "agent:codebuddy",
] as const;

export type PluginSettingIcon = (typeof PLUGIN_SETTING_ICONS)[number];

export interface PluginSettingGroup {
  id: string;
  label: string;
  description?: string;
  locales?: Record<string, { label?: string; description?: string }>;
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
  locales?: Record<string, { label?: string; description?: string; placeholder?: string; options?: Record<string, string> }>;
  required?: boolean;
  /** Host-rendered read-only items, opened from a small entry next to the field. */
  list?: PluginSettingList;
}

export type PluginSettingField =
  | (PluginSettingBase & { type: "text"; default?: string; placeholder?: string })
  | (PluginSettingBase & { type: "secret"; placeholder?: string })
  | (PluginSettingBase & { type: "number"; default?: number; min?: number; max?: number; step?: number })
  | (PluginSettingBase & { type: "boolean"; default?: boolean })
  | (PluginSettingBase & { type: "select"; default?: string; options: Array<{ value: string; label: string }> });

export interface PluginSettingsSchema {
  /** Optional host-rendered parent setting groups for related fields. */
  groups?: PluginSettingGroup[];
  /** Host-rendered fields in display order. Arbitrary UI markup and styling are intentionally unsupported. */
  fields: PluginSettingField[];
}

export type PluginSettingValue = string | number | boolean;

export type ExtensionManifest = PluginManifest | ThemeManifest;

const assertCommonManifest = (value: Record<string, unknown>) => {
  if (typeof value.id !== "string" || !ID_PATTERN.test(value.id)) {
    throw new Error("Extension id must be a reverse-domain style identifier using lowercase letters, numbers, dots, dashes, or underscores.");
  }
  if (typeof value.name !== "string" || !value.name.trim()) {
    throw new Error("Extension name is required.");
  }
  if (typeof value.version !== "string" || !VERSION_PATTERN.test(value.version)) {
    throw new Error("Extension version must use SemVer.");
  }
};

const SETTING_KEY_PATTERN = /^[a-z][a-z0-9._-]*$/;
const SETTING_GROUP_ID_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/;
const SETTING_ICON_PATTERN = /^[a-z][a-z0-9:_-]{0,63}$/;
const ALLOWED_SETTING_ICONS = new Set<string>(PLUGIN_SETTING_ICONS);

const normalizeSettingGroupLocales = (value: unknown, groupId: string) => {
  if (value === undefined) return undefined;
  if (!isRecord(value) || Object.keys(value).length > 50) throw new Error(`Plugin setting group ${groupId} locales must be an object with at most 50 entries.`);
  const locales: NonNullable<PluginSettingGroup["locales"]> = {};
  for (const [rawLocale, copy] of Object.entries(value)) {
    let locale: string;
    try { locale = Intl.getCanonicalLocales(rawLocale.trim().replaceAll("_", "-"))[0] ?? ""; } catch { locale = ""; }
    if (!locale || Object.keys(locales).some((existing) => existing.toLocaleLowerCase() === locale.toLocaleLowerCase())) {
      throw new Error(`Plugin setting group ${groupId} has an invalid or duplicate locale: ${rawLocale}.`);
    }
    if (!isRecord(copy)) throw new Error(`Plugin setting group ${groupId} locale ${locale} must be an object.`);
    const localized: NonNullable<PluginSettingGroup["locales"]>[string] = {};
    for (const property of ["label", "description"] as const) {
      if (copy[property] === undefined) continue;
      const limit = property === "description" ? 1000 : 200;
      if (typeof copy[property] !== "string" || !copy[property].trim() || copy[property].length > limit) {
        throw new Error(`Plugin setting group ${groupId} locale ${locale} has an invalid ${property}.`);
      }
      localized[property] = copy[property].trim();
    }
    if (Object.keys(localized).length === 0) throw new Error(`Plugin setting group ${groupId} locale ${locale} must include translated copy.`);
    locales[locale] = localized;
  }
  return locales;
};

const normalizeSettingGroups = (value: unknown): PluginSettingGroup[] | undefined => {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 20) {
    throw new Error("Plugin setting groups must be an array with at most 20 items.");
  }
  const ids = new Set<string>();
  const groups = value.map((group): PluginSettingGroup => {
    if (!isRecord(group) || typeof group.id !== "string" || !SETTING_GROUP_ID_PATTERN.test(group.id)) {
      throw new Error("Plugin setting group ids must start with a lowercase letter and contain only lowercase letters, numbers, dashes, or underscores.");
    }
    if (ids.has(group.id)) throw new Error(`Duplicate plugin setting group id: ${group.id}`);
    ids.add(group.id);
    if (typeof group.label !== "string" || !group.label.trim() || group.label.length > 200) {
      throw new Error(`Plugin setting group ${group.id} requires a label of at most 200 characters.`);
    }
    if (group.description !== undefined && (typeof group.description !== "string" || group.description.length > 1000)) {
      throw new Error(`Plugin setting group ${group.id} description is too long.`);
    }
    const locales = normalizeSettingGroupLocales(group.locales, group.id);
    return {
      id: group.id,
      label: group.label.trim(),
      ...(typeof group.description === "string" && group.description.trim() ? { description: group.description.trim() } : {}),
      ...(locales ? { locales } : {}),
    };
  });
  return groups.length > 0 ? groups : undefined;
};

const normalizeSettingIcon = (value: unknown, key: string): PluginSettingIcon | undefined => {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !SETTING_ICON_PATTERN.test(value)) {
    throw new Error(`Plugin setting ${key} icon must be a valid icon token.`);
  }
  return ALLOWED_SETTING_ICONS.has(value) ? (value as PluginSettingIcon) : undefined;
};

const normalizeSettingLocales = (value: unknown, key: string, type: string, optionValues: string[]) => {
  if (value === undefined) return undefined;
  if (!isRecord(value) || Object.keys(value).length > 50) throw new Error(`Plugin setting ${key} locales must be an object with at most 50 entries.`);
  const locales: NonNullable<PluginSettingBase["locales"]> = {};
  for (const [rawLocale, copy] of Object.entries(value)) {
    let locale: string;
    try { locale = Intl.getCanonicalLocales(rawLocale.trim().replaceAll("_", "-"))[0] ?? ""; } catch { locale = ""; }
    if (!locale || Object.keys(locales).some((existing) => existing.toLocaleLowerCase() === locale.toLocaleLowerCase())) {
      throw new Error(`Plugin setting ${key} has an invalid or duplicate locale: ${rawLocale}.`);
    }
    if (!isRecord(copy)) throw new Error(`Plugin setting ${key} locale ${locale} must be an object.`);
    const localized: NonNullable<PluginSettingBase["locales"]>[string] = {};
    for (const property of ["label", "description", "placeholder"] as const) {
      if (copy[property] === undefined) continue;
      const limit = property === "description" ? 1000 : 200;
      if (typeof copy[property] !== "string" || !copy[property].trim() || copy[property].length > limit || (property === "placeholder" && type !== "text" && type !== "secret")) {
        throw new Error(`Plugin setting ${key} locale ${locale} has an invalid ${property}.`);
      }
      localized[property] = copy[property].trim();
    }
    if (copy.options !== undefined) {
      if (type !== "select" || !isRecord(copy.options) || Object.keys(copy.options).some((option) => !optionValues.includes(option))) {
        throw new Error(`Plugin setting ${key} locale ${locale} has invalid options.`);
      }
      const translatedOptions: Array<[string, string]> = [];
      for (const [option, label] of Object.entries(copy.options)) {
        if (typeof label !== "string" || !label.trim() || label.length > 200) throw new Error(`Plugin setting ${key} locale ${locale} has an invalid option label.`);
        translatedOptions.push([option, label.trim()]);
      }
      localized.options = Object.fromEntries(translatedOptions);
    }
    if (Object.keys(localized).length === 0) throw new Error(`Plugin setting ${key} locale ${locale} must include translated copy.`);
    locales[locale] = localized;
  }
  return locales;
};

const normalizeSettingList = (field: Record<string, unknown>, key: string): PluginSettingList | undefined => {
  if (field.list === undefined) return undefined;
  if (!isRecord(field.list) || !Array.isArray(field.list.items) || field.list.items.length === 0 || field.list.items.length > 100) {
    throw new Error(`Plugin setting ${key} list requires between 1 and 100 items.`);
  }
  if (field.list.title !== undefined && (typeof field.list.title !== "string" || !field.list.title.trim() || field.list.title.length > 200)) {
    throw new Error(`Plugin setting ${key} list title must be at most 200 characters.`);
  }
  if (field.list.actionLabel !== undefined && (typeof field.list.actionLabel !== "string" || !field.list.actionLabel.trim() || field.list.actionLabel.length > 40)) {
    throw new Error(`Plugin setting ${key} list action label must be at most 40 characters.`);
  }
  const items = field.list.items.map((item, index): PluginSettingListItem => {
    if (!isRecord(item) || typeof item.title !== "string" || !item.title.trim() || item.title.length > 200) {
      throw new Error(`Plugin setting ${key} list item ${index + 1} requires a title of at most 200 characters.`);
    }
    if (item.description !== undefined && (typeof item.description !== "string" || item.description.length > 200)) {
      throw new Error(`Plugin setting ${key} list item ${index + 1} description is too long.`);
    }
    return {
      title: item.title.trim(),
      ...(typeof item.description === "string" && item.description.trim() ? { description: item.description.trim() } : {}),
    };
  });
  return {
    items,
    ...(typeof field.list.title === "string" ? { title: field.list.title.trim() } : {}),
    ...(typeof field.list.actionLabel === "string" ? { actionLabel: field.list.actionLabel.trim() } : {}),
  };
};

const normalizePluginSettings = (value: unknown): PluginSettingsSchema => {
  if (!isRecord(value) || !Array.isArray(value.fields)) throw new Error("Plugin settings must contain a fields array.");
  if (value.fields.length > 50) throw new Error("Plugin settings cannot contain more than 50 fields.");
  const groups = normalizeSettingGroups(value.groups);
  const groupIds = new Set(groups?.map((group) => group.id) ?? []);
  const keys = new Set<string>();
  const fields = value.fields.map((field): PluginSettingField => {
    if (!isRecord(field) || typeof field.key !== "string" || !SETTING_KEY_PATTERN.test(field.key)) {
      throw new Error("Plugin setting keys must start with a lowercase letter and contain only lowercase letters, numbers, dots, dashes, or underscores.");
    }
    if (keys.has(field.key)) throw new Error(`Duplicate plugin setting key: ${field.key}`);
    keys.add(field.key);
    if (typeof field.label !== "string" || !field.label.trim() || field.label.length > 200) throw new Error(`Plugin setting ${field.key} requires a label of at most 200 characters.`);
    if (typeof field.description === "string" && field.description.length > 1000) throw new Error(`Plugin setting ${field.key} description is too long.`);
    if (field.group !== undefined) {
      if (typeof field.group !== "string" || !SETTING_GROUP_ID_PATTERN.test(field.group) || !groupIds.has(field.group)) {
        throw new Error(`Plugin setting ${field.key} references unknown group: ${String(field.group)}.`);
      }
    }
    const icon = normalizeSettingIcon(field.icon, field.key);
    const list = normalizeSettingList(field, field.key);
    const optionValues = field.type === "select" && Array.isArray(field.options)
      ? field.options.filter(isRecord).map((option) => String(option.value)) : [];
    const locales = normalizeSettingLocales(field.locales, field.key, String(field.type), optionValues);
    const common = {
      key: field.key,
      label: field.label.trim(),
      ...(typeof field.group === "string" ? { group: field.group } : {}),
      ...(icon ? { icon } : {}),
      ...(locales ? { locales } : {}),
      ...(typeof field.description === "string" && field.description.trim() ? { description: field.description.trim() } : {}),
      ...(field.required === true ? { required: true } : {}),
      ...(list ? { list } : {}),
    };
    if (field.type === "text" || field.type === "secret") {
      if (field.type === "secret" && field.default !== undefined) throw new Error(`Secret setting ${field.key} cannot declare a default value.`);
      if (field.default !== undefined && typeof field.default !== "string") throw new Error(`Plugin setting ${field.key} default must be a string.`);
      if (field.placeholder !== undefined && typeof field.placeholder !== "string") throw new Error(`Plugin setting ${field.key} placeholder must be a string.`);
      return {
        ...common,
        type: field.type,
        ...(typeof field.default === "string" ? { default: field.default } : {}),
        ...(typeof field.placeholder === "string" ? { placeholder: field.placeholder } : {}),
      } as PluginSettingField;
    }
    if (field.type === "number") {
      for (const key of ["default", "min", "max", "step"] as const) {
        if (field[key] !== undefined && (typeof field[key] !== "number" || !Number.isFinite(field[key]))) {
          throw new Error(`Plugin setting ${field.key} ${key} must be a finite number.`);
        }
      }
      if (typeof field.min === "number" && typeof field.max === "number" && field.min > field.max) throw new Error(`Plugin setting ${field.key} min cannot exceed max.`);
      if (typeof field.step === "number" && field.step <= 0) throw new Error(`Plugin setting ${field.key} step must be positive.`);
      if (typeof field.default === "number" && ((typeof field.min === "number" && field.default < field.min) || (typeof field.max === "number" && field.default > field.max))) {
        throw new Error(`Plugin setting ${field.key} default is outside its allowed range.`);
      }
      return { ...common, type: "number", ...Object.fromEntries(["default", "min", "max", "step"].flatMap((key) => typeof field[key] === "number" ? [[key, field[key]]] : [])) } as PluginSettingField;
    }
    if (field.type === "boolean") {
      if (field.default !== undefined && typeof field.default !== "boolean") throw new Error(`Plugin setting ${field.key} default must be a boolean.`);
      return { ...common, type: "boolean", ...(typeof field.default === "boolean" ? { default: field.default } : {}) };
    }
    if (field.type === "select") {
      if (!Array.isArray(field.options) || field.options.length === 0 || field.options.length > 100) throw new Error(`Plugin setting ${field.key} requires between 1 and 100 select options.`);
      const optionValues = new Set<string>();
      const options = field.options.map((option) => {
        if (!isRecord(option) || typeof option.value !== "string" || !option.value || typeof option.label !== "string" || !option.label.trim()) {
          throw new Error(`Plugin setting ${field.key} has an invalid select option.`);
        }
        if (optionValues.has(option.value)) throw new Error(`Plugin setting ${field.key} has a duplicate select value.`);
        optionValues.add(option.value);
        return { value: option.value, label: option.label.trim() };
      });
      if (field.default !== undefined && (typeof field.default !== "string" || !optionValues.has(field.default))) throw new Error(`Plugin setting ${field.key} default must match a select option.`);
      return { ...common, type: "select", options, ...(typeof field.default === "string" ? { default: field.default } : {}) };
    }
    throw new Error(`Plugin setting ${field.key} has an unsupported type.`);
  });
  return {
    ...(groups ? { groups } : {}),
    fields,
  };
};

export const parseExtensionManifest = (
  value: unknown,
  options?: ParseExtensionManifestOptions,
): ExtensionManifest => {
  if (!isRecord(value)) throw new Error("Extension manifest must be an object.");
  assertCommonManifest(value);
  const locales = normalizeExtensionLocales(value.locales, `Extension ${String(value.id)}`);
  const platforms = value.platforms === undefined
    ? undefined
    : Array.isArray(value.platforms) && value.platforms.every((platform) => ["web", "desktop", "android", "ios"].includes(String(platform)))
      ? [...new Set(value.platforms.map(String))] as ExtensionPlatform[]
      : (() => { throw new Error("Extension platforms contains an unsupported platform."); })();

  if (value.type === "plugin") {
    if (value.apiVersion !== PLUGIN_API_VERSION) throw new Error(`Unsupported plugin API version: ${String(value.apiVersion)}`);
    if (value.settingsUi !== "host") {
      throw new Error('Plugin API v2 requires settingsUi to be "host".');
    }
    if (typeof value.entry !== "string" || !value.entry.trim()) throw new Error("Plugin entry is required.");
    if (value.permissions !== undefined && !Array.isArray(value.permissions)) throw new Error("Plugin permissions must be an array.");
    const allowedPermissions = new Set<string>(PLUGIN_PERMISSIONS);
    const permissions = [...new Set((value.permissions ?? []).map(String))];
    const unsupported = permissions.find((permission) => !allowedPermissions.has(permission));
    if (unsupported) throw new Error(`Unsupported plugin permission: ${unsupported}`);
    const networkHosts = value.networkHosts === undefined
      ? undefined
      : Array.isArray(value.networkHosts)
        ? value.networkHosts.map(String)
        : (() => { throw new Error("networkHosts must be an array."); })();
    if (networkHosts?.some((host) => !/^(?:\*\.)?[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(host))) {
      throw new Error("networkHosts entries must be hostnames without a scheme, port, or path.");
    }
    const settings = value.settings === undefined ? undefined : normalizePluginSettings(value.settings);
    return {
      ...value,
      type: "plugin",
      permissions,
      networkHosts,
      platforms,
      settings,
      ...(locales ? { locales } : {}),
    } as PluginManifest;
  }

  if (value.type === "theme") {
    if (value.themeApiVersion !== THEME_API_VERSION) throw new Error(`Unsupported theme API version: ${String(value.themeApiVersion)}`);
    if (!Array.isArray(value.modes) || value.modes.length === 0 || value.modes.some((mode) => mode !== "light" && mode !== "dark")) {
      throw new Error("Theme modes must contain light and/or dark.");
    }
    const modes = [...new Set(value.modes)] as Array<"light" | "dark">;
    if (modes.includes("light") && value.light === undefined) {
      throw new Error('Theme modes includes "light", so light tokens are required.');
    }
    if (modes.includes("dark") && value.dark === undefined) {
      throw new Error('Theme modes includes "dark", so dark tokens are required.');
    }
    const common = value.common === undefined ? undefined : normalizeThemeTokens(value.common, options);
    const light = value.light === undefined ? undefined : normalizeThemeTokens(value.light, options);
    const dark = value.dark === undefined ? undefined : normalizeThemeTokens(value.dark, options);
    const description = typeof value.description === "string" && value.description.trim() ? value.description.trim() : undefined;
    const author = typeof value.author === "string" && value.author.trim() ? value.author.trim() : undefined;
    return {
      type: "theme",
      id: value.id as string,
      name: (value.name as string).trim(),
      version: value.version as string,
      themeApiVersion: THEME_API_VERSION,
      ...(description ? { description } : {}),
      ...(locales ? { locales } : {}),
      ...(author ? { author } : {}),
      ...(platforms ? { platforms } : {}),
      modes,
      ...(common ? { common } : {}),
      ...(light ? { light } : {}),
      ...(dark ? { dark } : {}),
    };
  }

  throw new Error("Extension type must be plugin or theme.");
};
