// src/workbench.ts
var PLUGIN_WORKBENCH_WIDGET_SIZES = ["compact", "wide", "full"];
var PLUGIN_WORKBENCH_WIDGET_CHROME_MODES = ["card", "frameless"];
var PLUGIN_WORKBENCH_WIDGET_ICONS = [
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
  "puzzle"
];
var PLUGIN_WORKBENCH_WIDGET_ID_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
var ACTION_ID_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
var ACTION_VARIANTS = new Set(["default", "primary", "ghost"]);
var WIDGET_SIZES = new Set(PLUGIN_WORKBENCH_WIDGET_SIZES);
var WIDGET_ICONS = new Set(PLUGIN_WORKBENCH_WIDGET_ICONS);
var isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var clipText = (value, max = 200) => {
  if (typeof value !== "string")
    return "";
  const trimmed = value.trim();
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
};
var isPluginWorkbenchWidgetSize = (value) => typeof value === "string" && WIDGET_SIZES.has(value);
var normalizePluginWorkbenchWidgetChrome = (value) => value === "frameless" ? "frameless" : "card";
var normalizePluginWorkbenchWidgetIcon = (value) => typeof value === "string" && WIDGET_ICONS.has(value) ? value : undefined;
var normalizePluginWorkbenchWidgetSizes = (defaultSize, allowedSizes) => {
  const validAllowed = Array.isArray(allowedSizes) ? [...new Set(allowedSizes.filter(isPluginWorkbenchWidgetSize))] : [];
  const normalizedAllowed = validAllowed.length > 0 ? validAllowed : [...PLUGIN_WORKBENCH_WIDGET_SIZES];
  const candidateDefault = isPluginWorkbenchWidgetSize(defaultSize) ? defaultSize : "compact";
  const normalizedDefault = normalizedAllowed.includes(candidateDefault) ? candidateDefault : normalizedAllowed[0];
  return {
    defaultSize: normalizedDefault,
    allowedSizes: normalizedAllowed
  };
};
var normalizePluginWorkbenchWidgetAction = (value) => {
  if (!isRecord(value) || typeof value.id !== "string" || !ACTION_ID_PATTERN.test(value.id))
    return null;
  const label = clipText(value.label, 80);
  if (!label)
    return null;
  const variant = typeof value.variant === "string" && ACTION_VARIANTS.has(value.variant) ? value.variant : "default";
  return {
    id: value.id,
    label,
    variant,
    ...value.disabled === true ? { disabled: true } : {}
  };
};
var normalizePluginWorkbenchWidgetActions = (value, max = 4) => {
  if (!Array.isArray(value))
    return [];
  const seen = new Set;
  const actions = [];
  for (const raw of value) {
    const action = normalizePluginWorkbenchWidgetAction(raw);
    if (!action || seen.has(action.id))
      continue;
    seen.add(action.id);
    actions.push(action);
    if (actions.length >= max)
      break;
  }
  return actions;
};
var normalizePluginWorkbenchWidgetView = (value) => {
  if (!isRecord(value))
    return {};
  const result = {};
  const summary = clipText(value.summary, 320);
  if (summary)
    result.summary = summary;
  if (Array.isArray(value.stats)) {
    const stats = [];
    for (const raw of value.stats) {
      if (!isRecord(raw))
        continue;
      const label = clipText(raw.label, 60);
      const statValue = clipText(raw.value, 60);
      if (!label || !statValue)
        continue;
      const hint = clipText(raw.hint, 100);
      stats.push({ label, value: statValue, ...hint ? { hint } : {} });
      if (stats.length >= 6)
        break;
    }
    if (stats.length > 0)
      result.stats = stats;
  }
  if (Array.isArray(value.progress)) {
    const progress = [];
    for (const raw of value.progress) {
      if (!isRecord(raw))
        continue;
      const label = clipText(raw.label, 80);
      const numericValue = typeof raw.value === "number" && Number.isFinite(raw.value) ? raw.value : Number.NaN;
      if (!label || Number.isNaN(numericValue))
        continue;
      const max = typeof raw.max === "number" && Number.isFinite(raw.max) && raw.max > 0 ? raw.max : 100;
      const clampedValue = Math.max(0, Math.min(max, numericValue));
      const hint = clipText(raw.hint, 80);
      progress.push({ label, value: clampedValue, max, ...hint ? { hint } : {} });
      if (progress.length >= 4)
        break;
    }
    if (progress.length > 0)
      result.progress = progress;
  }
  if (Array.isArray(value.items)) {
    const seenIds = new Set;
    const items = [];
    for (const raw of value.items) {
      if (!isRecord(raw))
        continue;
      const id = clipText(raw.id, 120);
      const title = clipText(raw.title, 160);
      if (!id || !title || seenIds.has(id))
        continue;
      seenIds.add(id);
      const subtitle = clipText(raw.subtitle, 200);
      const meta = clipText(raw.meta, 60);
      const noteId = clipText(raw.noteId, 120);
      const actionId = typeof raw.actionId === "string" && ACTION_ID_PATTERN.test(raw.actionId) ? raw.actionId : "";
      items.push({
        id,
        title,
        ...subtitle ? { subtitle } : {},
        ...meta ? { meta } : {},
        ...noteId ? { noteId } : {},
        ...actionId ? { actionId } : {}
      });
      if (items.length >= 20)
        break;
    }
    if (items.length > 0)
      result.items = items;
  }
  const actions = normalizePluginWorkbenchWidgetActions(value.actions, 4);
  if (actions.length > 0)
    result.actions = actions;
  if (value.empty === null) {
    result.empty = null;
  } else if (isRecord(value.empty)) {
    const title = clipText(value.empty.title, 120);
    if (title) {
      const description = clipText(value.empty.description, 240);
      const action = normalizePluginWorkbenchWidgetAction(value.empty.action);
      result.empty = {
        title,
        ...description ? { description } : {},
        ...action ? { action } : {}
      };
    }
  }
  return result;
};
// src/extension-common.ts
var ID_PATTERN = /^[a-z0-9]+(?:[._-][a-z0-9]+)+$/;
var VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
var isRecord2 = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
var normalizeExtensionLocales = (value, label) => {
  if (value === undefined)
    return;
  if (!isRecord2(value))
    throw new Error(`${label} locales must be an object.`);
  const entries = Object.entries(value);
  if (entries.length > 50)
    throw new Error(`${label} cannot declare more than 50 locales.`);
  const normalizedKeys = new Set;
  const locales = {};
  for (const [rawLocale, metadata] of entries) {
    let locale;
    try {
      locale = Intl.getCanonicalLocales(rawLocale.trim().replaceAll("_", "-"))[0] ?? "";
    } catch {
      locale = "";
    }
    if (!locale)
      throw new Error(`${label} locale ${rawLocale} must be a BCP 47 language tag.`);
    const normalizedKey = locale.toLocaleLowerCase();
    if (normalizedKeys.has(normalizedKey))
      throw new Error(`${label} contains a duplicate locale: ${locale}.`);
    normalizedKeys.add(normalizedKey);
    if (!isRecord2(metadata))
      throw new Error(`${label} locale ${locale} must be an object.`);
    if (metadata.name !== undefined && (typeof metadata.name !== "string" || !metadata.name.trim() || metadata.name.length > 200)) {
      throw new Error(`${label} locale ${locale} name must be between 1 and 200 characters.`);
    }
    if (metadata.description !== undefined && (typeof metadata.description !== "string" || !metadata.description.trim() || metadata.description.length > 2000)) {
      throw new Error(`${label} locale ${locale} description must be between 1 and 2000 characters.`);
    }
    if (metadata.name === undefined && metadata.description === undefined) {
      throw new Error(`${label} locale ${locale} must declare a name or description.`);
    }
    locales[locale] = {
      ...typeof metadata.name === "string" ? { name: metadata.name.trim() } : {},
      ...typeof metadata.description === "string" ? { description: metadata.description.trim() } : {}
    };
  }
  return locales;
};

// src/theme.ts
var THEME_API_VERSION = "1";
var THEME_TOKEN_NAMES = [
  "color.background",
  "color.surface",
  "color.surfaceMuted",
  "color.sidebar",
  "color.memoList",
  "color.editorBackground",
  "color.selection",
  "color.hover",
  "color.text",
  "color.textMuted",
  "color.border",
  "color.accent",
  "color.accentForeground",
  "color.success",
  "color.warning",
  "color.danger",
  "color.link",
  "color.codeBlockBackground",
  "color.codeBlockText",
  "color.codeBlockBorder",
  "color.inlineCodeBackground",
  "color.inlineCodeText",
  "color.blockquoteBackground",
  "color.blockquoteText",
  "font.body",
  "font.mono",
  "font.size",
  "lineHeight.body",
  "radius.medium",
  "density.scale",
  "editor.contentWidth",
  "editor.codeBlockHighlight"
];
var defineTheme = (theme) => theme;
var COLOR_THEME_TOKENS = new Set([
  "color.background",
  "color.surface",
  "color.surfaceMuted",
  "color.sidebar",
  "color.memoList",
  "color.editorBackground",
  "color.selection",
  "color.hover",
  "color.text",
  "color.textMuted",
  "color.border",
  "color.accent",
  "color.accentForeground",
  "color.success",
  "color.warning",
  "color.danger",
  "color.link",
  "color.codeBlockBackground",
  "color.codeBlockText",
  "color.codeBlockBorder",
  "color.inlineCodeBackground",
  "color.inlineCodeText",
  "color.blockquoteBackground",
  "color.blockquoteText"
]);
var FONT_THEME_TOKENS = new Set(["font.body", "font.mono"]);
var parseCssDimension = (value, allowedUnits) => {
  const match = /^(\d+(?:\.\d+)?)([a-z%]*)$/i.exec(value);
  if (!match)
    return null;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  if (!Number.isFinite(amount) || !allowedUnits.includes(unit))
    return null;
  return { amount, unit };
};
var assertBoundedDimension = (key, value, boundsByUnit, formatMessage) => {
  const parsed = parseCssDimension(value, Object.keys(boundsByUnit));
  if (!parsed)
    throw new Error(formatMessage);
  const [min, max] = boundsByUnit[parsed.unit];
  if (parsed.amount < min || parsed.amount > max) {
    throw new Error(`Theme token ${key} must be between ${min}${parsed.unit} and ${max}${parsed.unit}.`);
  }
};
var validateThemeToken = (key, value) => {
  if (COLOR_THEME_TOKENS.has(key) && !/^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(value)) {
    throw new Error(`Theme color token ${key} must use #RRGGBB or #RRGGBBAA.`);
  }
  if (key === "editor.codeBlockHighlight" && value !== "light" && value !== "dark") {
    throw new Error("Theme editor.codeBlockHighlight must be light or dark.");
  }
  if (FONT_THEME_TOKENS.has(key) && (!/^[\p{L}\p{N}\p{M} ,_'"-]+$/u.test(value) || value.length > 200)) {
    throw new Error(`Theme font token ${key} contains unsupported characters.`);
  }
  if (key === "font.size") {
    assertBoundedDimension(key, value, { px: [11, 24], rem: [0.75, 1.5], em: [0.75, 1.5], "%": [75, 150] }, "Theme length token font.size must use px, rem, em, or %.");
  }
  if (key === "radius.medium") {
    assertBoundedDimension(key, value, { px: [0, 24], rem: [0, 1.5], em: [0, 1.5] }, "Theme length token radius.medium must use px, rem, or em.");
  }
  if (key === "editor.contentWidth") {
    assertBoundedDimension(key, value, { px: [480, 1600], rem: [30, 100], em: [30, 100], "%": [50, 100] }, "Theme length token editor.contentWidth must use px, rem, em, or %.");
  }
  if (key === "lineHeight.body") {
    assertBoundedDimension(key, value, { "": [1.1, 2.4], px: [14, 48], rem: [1.1, 2.4], em: [1.1, 2.4], "%": [110, 240] }, "Theme lineHeight.body must be a number or a supported CSS length.");
  }
  if (key === "density.scale") {
    if (!/^\d+(?:\.\d{1,3})?$/.test(value)) {
      throw new Error("Theme density.scale must be between 0.75 and 1.35.");
    }
    const scale = Number(value);
    if (!Number.isFinite(scale) || scale < 0.75 || scale > 1.35) {
      throw new Error("Theme density.scale must be between 0.75 and 1.35.");
    }
  }
};
var parseOpaqueHexChannels = (hex) => {
  if (!/^#[0-9a-f]{6}(?:ff)?$/i.test(hex))
    return null;
  return [
    Number.parseInt(hex.slice(1, 3), 16) / 255,
    Number.parseInt(hex.slice(3, 5), 16) / 255,
    Number.parseInt(hex.slice(5, 7), 16) / 255
  ];
};
var hexContrastRatio = (foreground, background) => {
  const fg = parseOpaqueHexChannels(foreground);
  const bg = parseOpaqueHexChannels(background);
  if (!fg || !bg)
    return null;
  const luminance = (channels) => channels.map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
};
var resolveThemeTokens = (theme, appearance) => {
  if (!theme.modes.includes(appearance))
    return null;
  const modeTokens = appearance === "dark" ? theme.dark : theme.light;
  if (!modeTokens)
    return null;
  return {
    ...theme.common,
    ...modeTokens
  };
};
var getThemeContrastWarnings = (tokens) => {
  const editorBgToken = tokens["color.editorBackground"] ? "color.editorBackground" : tokens["color.surface"] ? "color.surface" : "color.background";
  const checks = [
    { pair: "text-on-background", foregroundToken: "color.text", backgroundToken: "color.background", minimum: 4.5 },
    { pair: "text-on-surface", foregroundToken: "color.text", backgroundToken: "color.surface", minimum: 4.5 },
    { pair: "textMuted-on-surface", foregroundToken: "color.textMuted", backgroundToken: "color.surface", minimum: 4.5 },
    { pair: "accentForeground-on-accent", foregroundToken: "color.accentForeground", backgroundToken: "color.accent", minimum: 4.5 },
    { pair: "codeBlockText-on-codeBlockBackground", foregroundToken: "color.codeBlockText", backgroundToken: "color.codeBlockBackground", minimum: 4.5 },
    { pair: "inlineCodeText-on-inlineCodeBackground", foregroundToken: "color.inlineCodeText", backgroundToken: "color.inlineCodeBackground", minimum: 4.5 },
    { pair: "blockquoteText-on-blockquoteBackground", foregroundToken: "color.blockquoteText", backgroundToken: "color.blockquoteBackground", minimum: 4.5 },
    { pair: "link-on-editorBackground", foregroundToken: "color.link", backgroundToken: editorBgToken, minimum: 4.5 }
  ];
  const warnings = [];
  for (const check of checks) {
    const fg = tokens[check.foregroundToken];
    const bg = tokens[check.backgroundToken];
    if (!fg || !bg)
      continue;
    const ratio = hexContrastRatio(fg, bg);
    if (ratio !== null && ratio < check.minimum) {
      warnings.push({
        pair: check.pair,
        foregroundToken: check.foregroundToken,
        backgroundToken: check.backgroundToken,
        ratio: Math.round(ratio * 100) / 100,
        minimum: check.minimum
      });
    }
  }
  return warnings;
};
var normalizeThemeTokens = (value, options) => {
  if (!isRecord2(value))
    throw new Error("Theme tokens must be an object.");
  const allowed = new Set(THEME_TOKEN_NAMES);
  const tokens = {};
  for (const [key, tokenValue] of Object.entries(value)) {
    if (!allowed.has(key)) {
      if (options?.strictThemeTokens)
        throw new Error(`Unsupported theme token: ${key}`);
      options?.onWarning?.(`Ignored unsupported theme token: ${key}`);
      continue;
    }
    if (typeof tokenValue !== "string" || !tokenValue.trim())
      throw new Error(`Theme token ${key} must be a non-empty string.`);
    const normalizedValue = tokenValue.trim();
    validateThemeToken(key, normalizedValue);
    tokens[key] = normalizedValue;
  }
  return tokens;
};

// src/manifest.ts
var PLUGIN_API_VERSION = "2";
var PLUGIN_PERMISSIONS = [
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
  "ui:workbench"
];
var assertCommonManifest = (value) => {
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
var SETTING_KEY_PATTERN = /^[a-z][a-z0-9._-]*$/;
var normalizeSettingLocales = (value, key, type, optionValues) => {
  if (value === undefined)
    return;
  if (!isRecord2(value) || Object.keys(value).length > 50)
    throw new Error(`Plugin setting ${key} locales must be an object with at most 50 entries.`);
  const locales = {};
  for (const [rawLocale, copy] of Object.entries(value)) {
    let locale;
    try {
      locale = Intl.getCanonicalLocales(rawLocale.trim().replaceAll("_", "-"))[0] ?? "";
    } catch {
      locale = "";
    }
    if (!locale || Object.keys(locales).some((existing) => existing.toLocaleLowerCase() === locale.toLocaleLowerCase())) {
      throw new Error(`Plugin setting ${key} has an invalid or duplicate locale: ${rawLocale}.`);
    }
    if (!isRecord2(copy))
      throw new Error(`Plugin setting ${key} locale ${locale} must be an object.`);
    const localized = {};
    for (const property of ["label", "description", "placeholder"]) {
      if (copy[property] === undefined)
        continue;
      const limit = property === "description" ? 1000 : 200;
      if (typeof copy[property] !== "string" || !copy[property].trim() || copy[property].length > limit || property === "placeholder" && type !== "text" && type !== "secret") {
        throw new Error(`Plugin setting ${key} locale ${locale} has an invalid ${property}.`);
      }
      localized[property] = copy[property].trim();
    }
    if (copy.options !== undefined) {
      if (type !== "select" || !isRecord2(copy.options) || Object.keys(copy.options).some((option) => !optionValues.includes(option))) {
        throw new Error(`Plugin setting ${key} locale ${locale} has invalid options.`);
      }
      const translatedOptions = [];
      for (const [option, label] of Object.entries(copy.options)) {
        if (typeof label !== "string" || !label.trim() || label.length > 200)
          throw new Error(`Plugin setting ${key} locale ${locale} has an invalid option label.`);
        translatedOptions.push([option, label.trim()]);
      }
      localized.options = Object.fromEntries(translatedOptions);
    }
    if (Object.keys(localized).length === 0)
      throw new Error(`Plugin setting ${key} locale ${locale} must include translated copy.`);
    locales[locale] = localized;
  }
  return locales;
};
var normalizeSettingList = (field, key) => {
  if (field.list === undefined)
    return;
  if (!isRecord2(field.list) || !Array.isArray(field.list.items) || field.list.items.length === 0 || field.list.items.length > 100) {
    throw new Error(`Plugin setting ${key} list requires between 1 and 100 items.`);
  }
  if (field.list.title !== undefined && (typeof field.list.title !== "string" || !field.list.title.trim() || field.list.title.length > 200)) {
    throw new Error(`Plugin setting ${key} list title must be at most 200 characters.`);
  }
  if (field.list.actionLabel !== undefined && (typeof field.list.actionLabel !== "string" || !field.list.actionLabel.trim() || field.list.actionLabel.length > 40)) {
    throw new Error(`Plugin setting ${key} list action label must be at most 40 characters.`);
  }
  const items = field.list.items.map((item, index) => {
    if (!isRecord2(item) || typeof item.title !== "string" || !item.title.trim() || item.title.length > 200) {
      throw new Error(`Plugin setting ${key} list item ${index + 1} requires a title of at most 200 characters.`);
    }
    if (item.description !== undefined && (typeof item.description !== "string" || item.description.length > 200)) {
      throw new Error(`Plugin setting ${key} list item ${index + 1} description is too long.`);
    }
    return {
      title: item.title.trim(),
      ...typeof item.description === "string" && item.description.trim() ? { description: item.description.trim() } : {}
    };
  });
  return {
    items,
    ...typeof field.list.title === "string" ? { title: field.list.title.trim() } : {},
    ...typeof field.list.actionLabel === "string" ? { actionLabel: field.list.actionLabel.trim() } : {}
  };
};
var normalizePluginSettings = (value) => {
  if (!isRecord2(value) || !Array.isArray(value.fields))
    throw new Error("Plugin settings must contain a fields array.");
  if (value.fields.length > 50)
    throw new Error("Plugin settings cannot contain more than 50 fields.");
  const keys = new Set;
  const fields = value.fields.map((field) => {
    if (!isRecord2(field) || typeof field.key !== "string" || !SETTING_KEY_PATTERN.test(field.key)) {
      throw new Error("Plugin setting keys must start with a lowercase letter and contain only lowercase letters, numbers, dots, dashes, or underscores.");
    }
    if (keys.has(field.key))
      throw new Error(`Duplicate plugin setting key: ${field.key}`);
    keys.add(field.key);
    if (typeof field.label !== "string" || !field.label.trim() || field.label.length > 200)
      throw new Error(`Plugin setting ${field.key} requires a label of at most 200 characters.`);
    if (typeof field.description === "string" && field.description.length > 1000)
      throw new Error(`Plugin setting ${field.key} description is too long.`);
    const list = normalizeSettingList(field, field.key);
    const optionValues = field.type === "select" && Array.isArray(field.options) ? field.options.filter(isRecord2).map((option) => String(option.value)) : [];
    const locales = normalizeSettingLocales(field.locales, field.key, String(field.type), optionValues);
    const common = {
      key: field.key,
      label: field.label.trim(),
      ...locales ? { locales } : {},
      ...typeof field.description === "string" && field.description.trim() ? { description: field.description.trim() } : {},
      ...field.required === true ? { required: true } : {},
      ...list ? { list } : {}
    };
    if (field.type === "text" || field.type === "secret") {
      if (field.type === "secret" && field.default !== undefined)
        throw new Error(`Secret setting ${field.key} cannot declare a default value.`);
      if (field.default !== undefined && typeof field.default !== "string")
        throw new Error(`Plugin setting ${field.key} default must be a string.`);
      if (field.placeholder !== undefined && typeof field.placeholder !== "string")
        throw new Error(`Plugin setting ${field.key} placeholder must be a string.`);
      return {
        ...common,
        type: field.type,
        ...typeof field.default === "string" ? { default: field.default } : {},
        ...typeof field.placeholder === "string" ? { placeholder: field.placeholder } : {}
      };
    }
    if (field.type === "number") {
      for (const key of ["default", "min", "max", "step"]) {
        if (field[key] !== undefined && (typeof field[key] !== "number" || !Number.isFinite(field[key]))) {
          throw new Error(`Plugin setting ${field.key} ${key} must be a finite number.`);
        }
      }
      if (typeof field.min === "number" && typeof field.max === "number" && field.min > field.max)
        throw new Error(`Plugin setting ${field.key} min cannot exceed max.`);
      if (typeof field.step === "number" && field.step <= 0)
        throw new Error(`Plugin setting ${field.key} step must be positive.`);
      if (typeof field.default === "number" && (typeof field.min === "number" && field.default < field.min || typeof field.max === "number" && field.default > field.max)) {
        throw new Error(`Plugin setting ${field.key} default is outside its allowed range.`);
      }
      return { ...common, type: "number", ...Object.fromEntries(["default", "min", "max", "step"].flatMap((key) => typeof field[key] === "number" ? [[key, field[key]]] : [])) };
    }
    if (field.type === "boolean") {
      if (field.default !== undefined && typeof field.default !== "boolean")
        throw new Error(`Plugin setting ${field.key} default must be a boolean.`);
      return { ...common, type: "boolean", ...typeof field.default === "boolean" ? { default: field.default } : {} };
    }
    if (field.type === "select") {
      if (!Array.isArray(field.options) || field.options.length === 0 || field.options.length > 100)
        throw new Error(`Plugin setting ${field.key} requires between 1 and 100 select options.`);
      const optionValues2 = new Set;
      const options = field.options.map((option) => {
        if (!isRecord2(option) || typeof option.value !== "string" || !option.value || typeof option.label !== "string" || !option.label.trim()) {
          throw new Error(`Plugin setting ${field.key} has an invalid select option.`);
        }
        if (optionValues2.has(option.value))
          throw new Error(`Plugin setting ${field.key} has a duplicate select value.`);
        optionValues2.add(option.value);
        return { value: option.value, label: option.label.trim() };
      });
      if (field.default !== undefined && (typeof field.default !== "string" || !optionValues2.has(field.default)))
        throw new Error(`Plugin setting ${field.key} default must match a select option.`);
      return { ...common, type: "select", options, ...typeof field.default === "string" ? { default: field.default } : {} };
    }
    throw new Error(`Plugin setting ${field.key} has an unsupported type.`);
  });
  return { fields };
};
var parseExtensionManifest = (value, options) => {
  if (!isRecord2(value))
    throw new Error("Extension manifest must be an object.");
  assertCommonManifest(value);
  const locales = normalizeExtensionLocales(value.locales, `Extension ${String(value.id)}`);
  const platforms = value.platforms === undefined ? undefined : Array.isArray(value.platforms) && value.platforms.every((platform) => ["web", "desktop", "android", "ios"].includes(String(platform))) ? [...new Set(value.platforms.map(String))] : (() => {
    throw new Error("Extension platforms contains an unsupported platform.");
  })();
  if (value.type === "plugin") {
    if (value.apiVersion !== PLUGIN_API_VERSION)
      throw new Error(`Unsupported plugin API version: ${String(value.apiVersion)}`);
    if (value.settingsUi !== "host") {
      throw new Error('Plugin API v2 requires settingsUi to be "host".');
    }
    if (typeof value.entry !== "string" || !value.entry.trim())
      throw new Error("Plugin entry is required.");
    if (value.permissions !== undefined && !Array.isArray(value.permissions))
      throw new Error("Plugin permissions must be an array.");
    const allowedPermissions = new Set(PLUGIN_PERMISSIONS);
    const permissions = [...new Set((value.permissions ?? []).map(String))];
    const unsupported = permissions.find((permission) => !allowedPermissions.has(permission));
    if (unsupported)
      throw new Error(`Unsupported plugin permission: ${unsupported}`);
    const networkHosts = value.networkHosts === undefined ? undefined : Array.isArray(value.networkHosts) ? value.networkHosts.map(String) : (() => {
      throw new Error("networkHosts must be an array.");
    })();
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
      ...locales ? { locales } : {}
    };
  }
  if (value.type === "theme") {
    if (value.themeApiVersion !== THEME_API_VERSION)
      throw new Error(`Unsupported theme API version: ${String(value.themeApiVersion)}`);
    if (!Array.isArray(value.modes) || value.modes.length === 0 || value.modes.some((mode) => mode !== "light" && mode !== "dark")) {
      throw new Error("Theme modes must contain light and/or dark.");
    }
    const modes = [...new Set(value.modes)];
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
      id: value.id,
      name: value.name.trim(),
      version: value.version,
      themeApiVersion: THEME_API_VERSION,
      ...description ? { description } : {},
      ...locales ? { locales } : {},
      ...author ? { author } : {},
      ...platforms ? { platforms } : {},
      modes,
      ...common ? { common } : {},
      ...light ? { light } : {},
      ...dark ? { dark } : {}
    };
  }
  throw new Error("Extension type must be plugin or theme.");
};
// src/marketplace.ts
var MARKETPLACE_REGISTRY_VERSION = "1";
var normalizeChecksum = (value, label) => {
  if (typeof value !== "string" || !/^[0-9a-f]{64}$/i.test(value))
    throw new Error(`${label} must be a SHA-256 hex digest.`);
  return value.toLocaleLowerCase();
};
var GITHUB_REPOSITORY_PATTERN = /^https:\/\/github\.com\/[^/]+\/[^/]+\/?$/i;
var SPDX_PATTERN = /^[A-Za-z0-9][A-Za-z0-9.+-]{0,63}$/;
var COMMIT_SHA_PATTERN = /^[0-9a-f]{40}$/;
var API_VERSION_PATTERN = /^\d+(?:\.\d+){0,3}$/;
var NETWORK_HOST_PATTERN = /^(?:\*\.)?[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;
var isReservedMarketplacePluginId = (id) => id === "org.edgeever" || id.startsWith("org.edgeever.");
var readOptionalToken = (value, pattern, label, normalize) => {
  if (value === undefined)
    return;
  if (typeof value !== "string" || !pattern.test(value))
    throw new Error(label);
  return normalize ? normalize(value) : value;
};
var readAdmittedSnapshot = (value, id) => {
  if (value === undefined)
    return;
  if (!isRecord2(value) || !Array.isArray(value.permissions) || !Array.isArray(value.networkHosts)) {
    throw new Error(`Marketplace entry ${id} has an invalid admission snapshot.`);
  }
  const allowedPermissions = new Set(PLUGIN_PERMISSIONS);
  const permissions = [...new Set(value.permissions.map(String))];
  const unsupported = permissions.find((permission) => !allowedPermissions.has(permission));
  if (unsupported)
    throw new Error(`Marketplace entry ${id} has an unsupported admitted permission.`);
  const networkHosts = [...new Set(value.networkHosts.map(String))];
  if (networkHosts.some((host) => !NETWORK_HOST_PATTERN.test(host))) {
    throw new Error(`Marketplace entry ${id} has an invalid admitted network host.`);
  }
  return { permissions, networkHosts };
};
var readRevocations = (value) => {
  if (value === undefined)
    return;
  if (!Array.isArray(value))
    throw new Error("Marketplace revocations must be an array.");
  const ids = new Set;
  return value.map((item) => {
    if (!isRecord2(item) || typeof item.id !== "string" || !ID_PATTERN.test(item.id)) {
      throw new Error("Marketplace revocation id is invalid.");
    }
    if (ids.has(item.id))
      throw new Error(`Duplicate marketplace revocation id: ${item.id}`);
    ids.add(item.id);
    if (typeof item.reason !== "string" || !item.reason.trim() || item.reason.trim().length > 500) {
      throw new Error(`Marketplace revocation ${item.id} is missing a reason.`);
    }
    if (typeof item.revokedAt !== "string" || Number.isNaN(Date.parse(item.revokedAt))) {
      throw new Error(`Marketplace revocation ${item.id} has an invalid revokedAt.`);
    }
    return { id: item.id, reason: item.reason.trim(), revokedAt: item.revokedAt };
  });
};
var isInstallableCommunityEntry = (entry) => {
  if (entry.apiVersion && entry.themeApiVersion)
    return false;
  if (entry.apiVersion)
    return entry.apiVersion === PLUGIN_API_VERSION;
  if (entry.themeApiVersion)
    return entry.themeApiVersion === THEME_API_VERSION;
  return false;
};
var parseMarketplaceRegistry = (value) => {
  if (!isRecord2(value) || value.registryVersion !== MARKETPLACE_REGISTRY_VERSION || !Array.isArray(value.entries)) {
    throw new Error("Unsupported marketplace registry format.");
  }
  if (typeof value.updatedAt !== "string" || Number.isNaN(Date.parse(value.updatedAt))) {
    throw new Error("Marketplace registry updatedAt must be an ISO date.");
  }
  const ids = new Set;
  const entries = value.entries.map((item) => {
    if (!isRecord2(item) || typeof item.id !== "string" || !ID_PATTERN.test(item.id))
      throw new Error("Marketplace entry id is invalid.");
    if (ids.has(item.id))
      throw new Error(`Duplicate marketplace entry id: ${item.id}`);
    ids.add(item.id);
    for (const field of ["name", "description", "author", "category", "repositoryUrl"]) {
      if (typeof item[field] !== "string" || !item[field].trim())
        throw new Error(`Marketplace entry ${item.id} is missing ${field}.`);
    }
    const name = item.name;
    const description = item.description;
    const author = item.author;
    const locales = normalizeExtensionLocales(item.locales, `Marketplace entry ${item.id}`);
    if (item.publisher !== undefined && item.publisher !== "edgeever") {
      throw new Error(`Marketplace entry ${item.id} has an invalid publisher.`);
    }
    const category = item.category;
    const repositoryUrl = item.repositoryUrl;
    if (!GITHUB_REPOSITORY_PATTERN.test(repositoryUrl))
      throw new Error(`Marketplace entry ${item.id} repositoryUrl must be a GitHub repository.`);
    if (!isRecord2(item.distribution) || item.distribution.type !== "github" && item.distribution.type !== "manifest") {
      throw new Error(`Marketplace entry ${item.id} has an invalid distribution.`);
    }
    const distribution = item.distribution.type === "github" ? typeof item.distribution.repositoryUrl === "string" && GITHUB_REPOSITORY_PATTERN.test(item.distribution.repositoryUrl) ? { type: "github", repositoryUrl: item.distribution.repositoryUrl } : (() => {
      throw new Error(`Marketplace entry ${item.id} has an invalid GitHub repository.`);
    })() : typeof item.distribution.manifestUrl === "string" && (/^https:\/\//i.test(item.distribution.manifestUrl) || item.distribution.manifestUrl.startsWith("/")) ? { type: "manifest", manifestUrl: item.distribution.manifestUrl } : (() => {
      throw new Error(`Marketplace entry ${item.id} has an invalid manifest URL.`);
    })();
    if (!isRecord2(item.verification) || typeof item.verification.version !== "string" || !VERSION_PATTERN.test(item.verification.version)) {
      throw new Error(`Marketplace entry ${item.id} has an invalid verified version.`);
    }
    const checksums = item.verification.checksums === undefined ? undefined : isRecord2(item.verification.checksums) ? Object.fromEntries(Object.entries(item.verification.checksums).map(([key, checksum]) => {
      if (!["manifestJson", "mainJs", "stylesCss"].includes(key))
        throw new Error(`Marketplace entry ${item.id} has an unsupported checksum.`);
      return [key, normalizeChecksum(checksum, `${item.id} ${key}`)];
    })) : (() => {
      throw new Error(`Marketplace entry ${item.id} checksums must be an object.`);
    })();
    if (!checksums?.manifestJson)
      throw new Error(`Marketplace entry ${item.id} must pin the manifest.json checksum.`);
    const licenseSpdx = readOptionalToken(item.licenseSpdx, SPDX_PATTERN, `Marketplace entry ${item.id} has an invalid SPDX license.`);
    const sourceRevision = readOptionalToken(item.sourceRevision, COMMIT_SHA_PATTERN, `Marketplace entry ${item.id} has an invalid source revision.`, (revision) => revision.toLocaleLowerCase());
    const apiVersion = readOptionalToken(item.apiVersion, API_VERSION_PATTERN, `Marketplace entry ${item.id} has an invalid apiVersion.`);
    const themeApiVersion = readOptionalToken(item.themeApiVersion, API_VERSION_PATTERN, `Marketplace entry ${item.id} has an invalid themeApiVersion.`);
    const admitted = readAdmittedSnapshot(item.admitted, item.id);
    return {
      id: item.id,
      name: name.trim(),
      description: description.trim(),
      ...locales ? { locales } : {},
      author: author.trim(),
      ...item.publisher === "edgeever" ? { publisher: "edgeever" } : {},
      category: category.trim(),
      repositoryUrl: repositoryUrl.trim(),
      distribution,
      verification: { version: item.verification.version, checksums },
      ...licenseSpdx ? { licenseSpdx } : {},
      ...sourceRevision ? { sourceRevision } : {},
      ...apiVersion ? { apiVersion } : {},
      ...themeApiVersion ? { themeApiVersion } : {},
      ...admitted ? { admitted } : {}
    };
  });
  const revocations = readRevocations(value.revocations);
  return {
    registryVersion: MARKETPLACE_REGISTRY_VERSION,
    updatedAt: value.updatedAt,
    entries,
    ...revocations ? { revocations } : {}
  };
};
var mergeCommunityMarketplace = (bundled, community, revokedIds) => {
  const bundledIds = new Set(bundled.entries.map((entry) => entry.id));
  const entries = bundled.entries.filter((entry) => !revokedIds.has(entry.id));
  for (const entry of community?.entries ?? []) {
    if (entry.publisher)
      continue;
    if (isReservedMarketplacePluginId(entry.id) || bundledIds.has(entry.id) || revokedIds.has(entry.id))
      continue;
    if (entry.distribution.type !== "github" || !isInstallableCommunityEntry(entry))
      continue;
    const { publisher, listing, ...rest } = entry;
    entries.push({ ...rest, listing: "community" });
  }
  return {
    registryVersion: bundled.registryVersion,
    updatedAt: bundled.updatedAt,
    entries,
    ...bundled.revocations ? { revocations: bundled.revocations } : {}
  };
};
var rememberMarketplaceRevocations = (existing, incoming) => {
  const byId = new Map(existing.map((item) => [item.id, item]));
  for (const item of incoming) {
    const current = byId.get(item.id);
    if (!current || Date.parse(item.revokedAt) >= Date.parse(current.revokedAt))
      byId.set(item.id, item);
  }
  return [...byId.values()].sort((left, right) => left.id.localeCompare(right.id));
};
// src/panel-chrome.ts
var PANEL_CHROME_ID = /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/;
var PANEL_ACTION_VARIANTS = new Set(["default", "primary", "ghost"]);
var clipChromeText = (value, fallback = "", max = 200) => {
  if (typeof value !== "string")
    return fallback;
  const trimmed = value.trim();
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
};
var normalizePanelAction = (value) => {
  if (!isRecord2(value) || typeof value.id !== "string" || !PANEL_CHROME_ID.test(value.id))
    return null;
  const label = clipChromeText(value.label);
  if (!label)
    return null;
  const variant = PANEL_ACTION_VARIANTS.has(value.variant) ? value.variant : undefined;
  return { id: value.id, label, ...variant ? { variant } : {}, ...value.disabled === true ? { disabled: true } : {} };
};
var normalizePanelOptions = (value) => {
  if (!Array.isArray(value))
    return [];
  const options = [];
  for (const item of value.slice(0, 24)) {
    if (!isRecord2(item) || typeof item.value !== "string" || !item.value || item.value.length > 64)
      continue;
    const label = clipChromeText(item.label, item.value);
    options.push({ value: item.value, label });
  }
  return options;
};
var normalizeToolbarItem = (value) => {
  if (!isRecord2(value) || typeof value.key !== "string" || !PANEL_CHROME_ID.test(value.key))
    return null;
  if (value.type === "search") {
    return {
      type: "search",
      key: value.key,
      ...typeof value.placeholder === "string" ? { placeholder: clipChromeText(value.placeholder, "", 80) } : {},
      ...typeof value.value === "string" ? { value: value.value.slice(0, 200) } : {}
    };
  }
  if (value.type === "tabs" || value.type === "select") {
    const options = normalizePanelOptions(value.options);
    if (!options.length)
      return null;
    const selected = typeof value.value === "string" && options.some((option) => option.value === value.value) ? value.value : options[0].value;
    return {
      type: value.type,
      key: value.key,
      value: selected,
      options,
      ...value.type === "select" && typeof value.label === "string" ? { label: clipChromeText(value.label, "", 40) } : {}
    };
  }
  if (value.type === "button") {
    const action = normalizePanelAction({ ...value, id: value.key });
    if (!action)
      return null;
    return { type: "button", key: value.key, label: action.label, ...action.variant ? { variant: action.variant } : {}, ...action.disabled ? { disabled: true } : {} };
  }
  return null;
};
var normalizePluginPanelChrome = (value) => {
  if (!isRecord2(value))
    return {};
  const chrome = {};
  if (isRecord2(value.header)) {
    const actions = Array.isArray(value.header.actions) ? value.header.actions.map(normalizePanelAction).filter((action) => Boolean(action)).slice(0, 8) : [];
    chrome.header = {
      ...typeof value.header.title === "string" ? { title: clipChromeText(value.header.title, "", 80) } : {},
      ...value.header.description === null ? { description: null } : typeof value.header.description === "string" ? { description: clipChromeText(value.header.description, "", 200) } : {},
      ...actions.length ? { actions } : {}
    };
  }
  if (Array.isArray(value.toolbar)) {
    chrome.toolbar = value.toolbar.map(normalizeToolbarItem).filter((item) => Boolean(item)).slice(0, 16);
  }
  if (value.empty === null)
    chrome.empty = null;
  else if (isRecord2(value.empty)) {
    const title = clipChromeText(value.empty.title, "", 80);
    if (title) {
      chrome.empty = {
        title,
        ...typeof value.empty.description === "string" ? { description: clipChromeText(value.empty.description) } : {},
        ...normalizePanelAction(value.empty.action) ? { action: normalizePanelAction(value.empty.action) } : {}
      };
    }
  }
  if (typeof value.onAction === "function")
    chrome.onAction = value.onAction;
  if (typeof value.onChange === "function")
    chrome.onChange = value.onChange;
  return chrome;
};

// src/index.ts
var PLUGIN_WINDOW_MATERIALS = [
  "none",
  "glass",
  "mica",
  "sidebar",
  "hud"
];
var PLUGIN_API_ERROR_CODES = [
  "NOTE_CONFLICT",
  "RESOURCE_CONFLICT",
  "INVALID_MARKDOWN_EDIT",
  "STRUCTURED_NOTE_REQUIRED",
  "INVALID_STRUCTURED_EDIT",
  "NOTE_TYPE_MISMATCH",
  "TABLE_DATA_CHANGES_REQUIRED",
  "HOST_UPGRADE_REQUIRED"
];
var PLUGIN_SIDEBAR_ICONS = [
  "list-todo",
  "calendar",
  "bell",
  "inbox",
  "sparkles",
  "bookmark",
  "compass",
  "puzzle",
  "rss",
  "network"
];
var PLUGIN_EDITOR_ACTION_ICONS = [
  "calendar-clock",
  "list-todo",
  "bell",
  "sparkles",
  "puzzle"
];
var definePlugin = (plugin) => plugin;
export {
  resolveThemeTokens,
  rememberMarketplaceRevocations,
  parseMarketplaceRegistry,
  parseExtensionManifest,
  normalizePluginWorkbenchWidgetView,
  normalizePluginWorkbenchWidgetSizes,
  normalizePluginWorkbenchWidgetIcon,
  normalizePluginWorkbenchWidgetChrome,
  normalizePluginWorkbenchWidgetActions,
  normalizePluginWorkbenchWidgetAction,
  normalizePluginPanelChrome,
  mergeCommunityMarketplace,
  isReservedMarketplacePluginId,
  isPluginWorkbenchWidgetSize,
  getThemeContrastWarnings,
  defineTheme,
  definePlugin,
  THEME_TOKEN_NAMES,
  THEME_API_VERSION,
  PLUGIN_WORKBENCH_WIDGET_SIZES,
  PLUGIN_WORKBENCH_WIDGET_ID_PATTERN,
  PLUGIN_WORKBENCH_WIDGET_ICONS,
  PLUGIN_WORKBENCH_WIDGET_CHROME_MODES,
  PLUGIN_WINDOW_MATERIALS,
  PLUGIN_SIDEBAR_ICONS,
  PLUGIN_PERMISSIONS,
  PLUGIN_EDITOR_ACTION_ICONS,
  PLUGIN_API_VERSION,
  PLUGIN_API_ERROR_CODES,
  MARKETPLACE_REGISTRY_VERSION
};
