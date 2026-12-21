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
  locales?: Record<string, { group?: string; label?: string; description?: string; placeholder?: string; options?: Record<string, string> }>;
  required?: boolean;
  /** Host-rendered read-only items, opened from a small entry next to the field. */
  list?: PluginSettingList;
}

export type PluginSettingField =
  | (PluginSettingBase & { type: "text"; control?: "color" | "hotkey"; default?: string; placeholder?: string })
  | (PluginSettingBase & { type: "secret"; placeholder?: string })
  | (PluginSettingBase & { type: "number"; control?: "slider"; default?: number; min?: number; max?: number; step?: number })
  | (PluginSettingBase & { type: "boolean"; default?: boolean })
  | (PluginSettingBase & { type: "multi"; default?: string[]; sortable?: boolean; options: Array<{ value: string; label: string }> })
  | (PluginSettingBase & { type: "select"; default?: string; options: Array<{ value: string; label: string }> });

export interface PluginSettingsSchema {
  /** Host-rendered fields in display order. Arbitrary UI markup and styling are intentionally unsupported. */
  fields: PluginSettingField[];
  /** Registered command IDs the user may explicitly invoke in settings. */
  commands?: string[];
  version?: number;
}

export type PluginSettingValue = string | number | boolean | string[];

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
    for (const property of ["label", "description", "placeholder", "group"] as const) {
      if (copy[property] === undefined) continue;
      const limit = property === "description" ? 1000 : 200;
      if (typeof copy[property] !== "string" || !copy[property].trim() || copy[property].length > limit || (property === "placeholder" && type !== "text" && type !== "secret")) {
        throw new Error(`Plugin setting ${key} locale ${locale} has an invalid ${property}.`);
      }
      localized[property] = copy[property].trim();
    }
    if (copy.options !== undefined) {
      if ((type !== "select" && type !== "multi") || !isRecord(copy.options) || Object.keys(copy.options).some((option) => !optionValues.includes(option))) {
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
  const keys = new Set<string>();
  const fields = value.fields.map((field): PluginSettingField => {
    if (!isRecord(field) || typeof field.key !== "string" || !SETTING_KEY_PATTERN.test(field.key)) {
      throw new Error("Plugin setting keys must start with a lowercase letter and contain only lowercase letters, numbers, dots, dashes, or underscores.");
    }
    if (keys.has(field.key)) throw new Error(`Duplicate plugin setting key: ${field.key}`);
    keys.add(field.key);
    if (typeof field.label !== "string" || !field.label.trim() || field.label.length > 200) throw new Error(`Plugin setting ${field.key} requires a label of at most 200 characters.`);
    if (typeof field.description === "string" && field.description.length > 1000) throw new Error(`Plugin setting ${field.key} description is too long.`);
    const list = normalizeSettingList(field, field.key);
    const optionValues = (field.type === "select" || field.type === "multi") && Array.isArray(field.options)
      ? field.options.filter(isRecord).map((option) => String(option.value)) : [];
    const locales = normalizeSettingLocales(field.locales, field.key, String(field.type), optionValues);
    const condition = (value: unknown): SettingCondition => {
      if (!isRecord(value) || typeof value.key !== "string" || !keys.has(value.key) || value.key === field.key
        || (typeof value.equals !== "boolean" && typeof value.equals !== "string" && typeof value.equals !== "number")) {
        throw new Error("Conditions must refer to an earlier scalar setting.");
      }
      return { key: value.key, equals: value.equals };
    };
    if (field.control !== undefined && !(field.type === "number" && field.control === "slider")
      && !(field.type === "text" && (field.control === "color" || field.control === "hotkey"))) {
      throw new Error("Invalid plugin setting control.");
    }
    if (field.group !== undefined && (typeof field.group !== "string" || !field.group.trim() || field.group.length > 200)) {
      throw new Error("Invalid plugin setting group.");
    }
    if (field.previousKey !== undefined && (field.type === "secret" || typeof field.previousKey !== "string"
      || !SETTING_KEY_PATTERN.test(field.previousKey))) throw new Error("Invalid previous setting key.");
    const common = {
      key: field.key,
      ...(typeof field.previousKey === "string" ? { previousKey: field.previousKey } : {}),
      ...(typeof field.group === "string" ? { group: field.group.trim() } : {}),
      ...(field.visibleWhen !== undefined ? { visibleWhen: condition(field.visibleWhen) } : {}),
      ...(field.disabledWhen !== undefined ? { disabledWhen: condition(field.disabledWhen) } : {}),
      label: field.label.trim(),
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
        ...(field.control ? { control: field.control } : {}),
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
      if (field.control === "slider" && (field.min === undefined || field.max === undefined || field.default === undefined)) {
        throw new Error("Sliders require min, max and default.");
      }
      return { ...common, type: "number", ...(field.control ? { control: field.control } : {}), ...Object.fromEntries(["default", "min", "max", "step"].flatMap((key) => typeof field[key] === "number" ? [[key, field[key]]] : [])) } as PluginSettingField;
    }
    if (field.type === "boolean") {
      if (field.default !== undefined && typeof field.default !== "boolean") throw new Error(`Plugin setting ${field.key} default must be a boolean.`);
      return { ...common, type: "boolean", ...(typeof field.default === "boolean" ? { default: field.default } : {}) };
    }
    if (field.type === "select" || field.type === "multi") {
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
      if (field.type === "multi") {
        const selected = field.default ?? [];
        if (!Array.isArray(selected) || selected.some(v => !optionValues.has(v)) || new Set(selected).size !== selected.length
          || (field.required && !selected.length)) throw new Error("Invalid default selection.");
        return { ...common, type: "multi", options, default: [...selected], ...(field.sortable === true ? { sortable: true } : {}) };
      }
      if (field.default !== undefined && (typeof field.default !== "string" || !optionValues.has(field.default))) throw new Error(`Plugin setting ${field.key} default must match a select option.`);
      return { ...common, type: "select", options, ...(typeof field.default === "string" ? { default: field.default } : {}) };
    }
    throw new Error(`Plugin setting ${field.key} has an unsupported type.`);
  });
  const previousKeys = new Set<string>();
  for (const field of fields) {
    if (field.previousKey) {
      if (keys.has(field.previousKey) || previousKeys.has(field.previousKey)) throw new Error("Ambiguous previous setting key.");
      previousKeys.add(field.previousKey);
    }
    if (field.type === "text" && field.control === "color" && !/^#[0-9a-f]{6}$/i.test(field.default ?? "")) throw new Error("Invalid default color.");
    for (const rule of [field.visibleWhen, field.disabledWhen]) {
      if (!rule) continue;
      const target = fields.find(f => f.key === rule.key);
      if (!target || target.type === "secret" || target.type === "multi"
        || typeof rule.equals !== (target.type === "boolean" ? "boolean" : target.type === "number" ? "number" : "string")
        || (target.type === "select" && !target.options.some(o => o.value === rule.equals))) throw new Error("Invalid plugin setting condition.");
    }
  }
  const commands = value.commands;
  if (commands !== undefined && (!Array.isArray(commands) || commands.length > 20
    || commands.some(id => typeof id !== "string" || !SETTING_KEY_PATTERN.test(id)))) throw new Error("Invalid settings commands.");
  if (value.version !== undefined && (typeof value.version !== "number" || !Number.isSafeInteger(value.version) || value.version < 1)) throw new Error("Invalid settings version.");
  return { fields, ...(commands ? { commands: [...new Set<string>(commands)] } : {}),
    ...(typeof value.version === "number" ? { version: value.version } : {}) };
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
