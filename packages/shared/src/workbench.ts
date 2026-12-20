export const WORKBENCH_WIDGET_SIZES = ["compact", "wide", "full"] as const;
export type WorkbenchWidgetSize = (typeof WORKBENCH_WIDGET_SIZES)[number];

export const BUILTIN_WORKBENCH_WIDGET_IDS = {
  quickActions: "builtin:quick-actions",
  overview: "builtin:overview",
  recentNotes: "builtin:recent-notes",
  pinnedNotes: "builtin:pinned-notes",
  pinnedNote: "builtin:pinned-note",
} as const;

export type BuiltinWorkbenchWidgetId =
  (typeof BUILTIN_WORKBENCH_WIDGET_IDS)[keyof typeof BUILTIN_WORKBENCH_WIDGET_IDS];

export type WorkbenchWidgetConfigValue = string | number | boolean | null;

export interface WorkbenchWidgetPlacement {
  key: string;
  visible: boolean;
  size: WorkbenchWidgetSize;
  config?: Record<string, WorkbenchWidgetConfigValue>;
}

export interface WorkbenchPreferences {
  version: 1;
  openOnStartup: boolean;
  widgets: WorkbenchWidgetPlacement[];
}

export interface WorkbenchWidgetDescriptor {
  key: string;
  defaultSize: WorkbenchWidgetSize;
  allowedSizes: readonly WorkbenchWidgetSize[];
  defaultVisible: boolean;
}

const VALID_SIZES = new Set<WorkbenchWidgetSize>(WORKBENCH_WIDGET_SIZES);
const MAX_STORED_WIDGETS = 80;
const MAX_CONFIG_KEYS = 20;

export const pluginWorkbenchWidgetKey = (pluginId: string, widgetId: string) =>
  `plugin:${pluginId}:${widgetId}`;

export const isPluginWorkbenchWidgetKey = (key: string) => key.startsWith("plugin:");

export const workbenchPreferencesStorageKey = (scope: string) =>
  `edgeever.workbench:${scope}:v1`;

export const BUILTIN_WORKBENCH_WIDGET_DESCRIPTORS: readonly WorkbenchWidgetDescriptor[] = [
  {
    key: BUILTIN_WORKBENCH_WIDGET_IDS.quickActions,
    defaultSize: "wide",
    allowedSizes: ["compact", "wide", "full"],
    defaultVisible: true,
  },
  {
    key: BUILTIN_WORKBENCH_WIDGET_IDS.overview,
    defaultSize: "compact",
    allowedSizes: ["compact", "wide", "full"],
    defaultVisible: true,
  },
  {
    key: BUILTIN_WORKBENCH_WIDGET_IDS.recentNotes,
    defaultSize: "wide",
    allowedSizes: ["compact", "wide", "full"],
    defaultVisible: true,
  },
  {
    key: BUILTIN_WORKBENCH_WIDGET_IDS.pinnedNotes,
    defaultSize: "compact",
    allowedSizes: ["compact", "wide", "full"],
    defaultVisible: true,
  },
  {
    key: BUILTIN_WORKBENCH_WIDGET_IDS.pinnedNote,
    defaultSize: "compact",
    allowedSizes: ["compact", "wide", "full"],
    defaultVisible: false,
  },
];

const isValidSize = (value: unknown): value is WorkbenchWidgetSize =>
  typeof value === "string" && VALID_SIZES.has(value as WorkbenchWidgetSize);

const sanitizeConfig = (raw: unknown): Record<string, WorkbenchWidgetConfigValue> | undefined => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const entries = Object.entries(raw as Record<string, unknown>);
  const next: Record<string, WorkbenchWidgetConfigValue> = {};
  let count = 0;
  for (const [key, value] of entries) {
    if (!key || key.length > 64) continue;
    if (
      value === null ||
      typeof value === "boolean" ||
      (typeof value === "number" && Number.isFinite(value)) ||
      (typeof value === "string" && value.length <= 2000)
    ) {
      next[key] = value;
      count += 1;
      if (count >= MAX_CONFIG_KEYS) break;
    }
  }
  return count > 0 ? next : undefined;
};

export const createDefaultWorkbenchPreferences = (): WorkbenchPreferences => ({
  version: 1,
  openOnStartup: false,
  widgets: BUILTIN_WORKBENCH_WIDGET_DESCRIPTORS.map((item) => ({
    key: item.key,
    visible: item.defaultVisible,
    size: item.defaultSize,
  })),
});

export const parseWorkbenchPreferences = (raw: string | null): WorkbenchPreferences => {
  const defaults = createDefaultWorkbenchPreferences();
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw) as Partial<WorkbenchPreferences> | null;
    if (!parsed || typeof parsed !== "object") return defaults;
    const seen = new Set<string>();
    const widgets: WorkbenchWidgetPlacement[] = [];
    if (Array.isArray(parsed.widgets)) {
      for (const item of parsed.widgets) {
        if (!item || typeof item !== "object") continue;
        const key = typeof item.key === "string" ? item.key.trim() : "";
        if (!key || key.length > 160 || seen.has(key)) continue;
        seen.add(key);
        const config = sanitizeConfig(item.config);
        widgets.push({
          key,
          visible: typeof item.visible === "boolean" ? item.visible : true,
          size: isValidSize(item.size) ? item.size : "compact",
          ...(config ? { config } : {}),
        });
        if (widgets.length >= MAX_STORED_WIDGETS) break;
      }
    }
    for (const builtin of defaults.widgets) {
      if (!seen.has(builtin.key)) {
        widgets.push(builtin);
      }
    }
    return {
      version: 1,
      openOnStartup: parsed.openOnStartup === true,
      widgets,
    };
  } catch {
    return defaults;
  }
};

export const clampWorkbenchWidgetSize = (
  size: WorkbenchWidgetSize,
  allowedSizes: readonly WorkbenchWidgetSize[],
  fallback: WorkbenchWidgetSize,
): WorkbenchWidgetSize => {
  if (allowedSizes.includes(size)) return size;
  if (allowedSizes.includes(fallback)) return fallback;
  return allowedSizes[0] ?? "compact";
};

export const reconcileWorkbenchWidgets = <T extends WorkbenchWidgetDescriptor>(
  preferences: WorkbenchPreferences,
  available: readonly T[],
): Array<{ descriptor: T; placement: WorkbenchWidgetPlacement }> => {
  const byKey = new Map(available.map((descriptor) => [descriptor.key, descriptor]));
  const seen = new Set<string>();
  const resolved: Array<{ descriptor: T; placement: WorkbenchWidgetPlacement }> = [];

  for (const saved of preferences.widgets) {
    const descriptor = byKey.get(saved.key);
    if (!descriptor || seen.has(saved.key)) continue;
    seen.add(saved.key);
    resolved.push({
      descriptor,
      placement: {
        ...saved,
        size: clampWorkbenchWidgetSize(saved.size, descriptor.allowedSizes, descriptor.defaultSize),
      },
    });
  }

  for (const descriptor of available) {
    if (seen.has(descriptor.key)) continue;
    seen.add(descriptor.key);
    resolved.push({
      descriptor,
      placement: {
        key: descriptor.key,
        visible: descriptor.defaultVisible,
        size: clampWorkbenchWidgetSize(descriptor.defaultSize, descriptor.allowedSizes, descriptor.defaultSize),
      },
    });
  }

  return resolved;
};

const ensureWidgetInPreferences = (
  preferences: WorkbenchPreferences,
  key: string,
  defaults?: Pick<WorkbenchWidgetDescriptor, "defaultSize" | "defaultVisible">,
): WorkbenchWidgetPlacement[] => {
  if (preferences.widgets.some((item) => item.key === key)) {
    return preferences.widgets;
  }
  return [
    ...preferences.widgets,
    {
      key,
      visible: defaults?.defaultVisible ?? true,
      size: defaults?.defaultSize ?? "compact",
    },
  ];
};

export const setWorkbenchWidgetVisible = (
  preferences: WorkbenchPreferences,
  key: string,
  visible: boolean,
  defaults?: Pick<WorkbenchWidgetDescriptor, "defaultSize" | "defaultVisible">,
): WorkbenchPreferences => {
  const widgets = ensureWidgetInPreferences(preferences, key, defaults).map((item) =>
    item.key === key ? { ...item, visible } : item,
  );
  return { ...preferences, widgets };
};

export const setWorkbenchWidgetSize = (
  preferences: WorkbenchPreferences,
  key: string,
  size: WorkbenchWidgetSize,
  defaults?: Pick<WorkbenchWidgetDescriptor, "defaultSize" | "defaultVisible">,
): WorkbenchPreferences => {
  const widgets = ensureWidgetInPreferences(preferences, key, defaults).map((item) =>
    item.key === key ? { ...item, size } : item,
  );
  return { ...preferences, widgets };
};

export const setWorkbenchWidgetConfig = (
  preferences: WorkbenchPreferences,
  key: string,
  patch: Record<string, WorkbenchWidgetConfigValue>,
  defaults?: Pick<WorkbenchWidgetDescriptor, "defaultSize" | "defaultVisible">,
): WorkbenchPreferences => {
  const widgets = ensureWidgetInPreferences(preferences, key, defaults).map((item) => {
    if (item.key !== key) return item;
    const merged = sanitizeConfig({ ...item.config, ...patch });
    return merged ? { ...item, config: merged } : { key: item.key, visible: item.visible, size: item.size };
  });
  return { ...preferences, widgets };
};

export const moveWorkbenchWidget = (
  preferences: WorkbenchPreferences,
  key: string,
  direction: "up" | "down",
  visibleKeysOrder?: readonly string[],
): WorkbenchPreferences => {
  const widgets = [...preferences.widgets];
  const currentIndex = widgets.findIndex((item) => item.key === key);
  if (currentIndex === -1) return preferences;

  if (visibleKeysOrder && visibleKeysOrder.length > 0) {
    const orderIndex = visibleKeysOrder.indexOf(key);
    const swapOrderIndex = direction === "up" ? orderIndex - 1 : orderIndex + 1;
    if (orderIndex === -1 || swapOrderIndex < 0 || swapOrderIndex >= visibleKeysOrder.length) {
      return preferences;
    }
    const targetKey = visibleKeysOrder[swapOrderIndex];
    const targetIndex = widgets.findIndex((item) => item.key === targetKey);
    if (targetIndex === -1) return preferences;
    const [moved] = widgets.splice(currentIndex, 1);
    const insertAt = widgets.findIndex((item) => item.key === targetKey);
    widgets.splice(direction === "up" ? insertAt : insertAt + 1, 0, moved);
    return { ...preferences, widgets };
  }

  const targetIndex = direction === "up" ? currentIndex - 1 : currentIndex + 1;
  if (targetIndex < 0 || targetIndex >= widgets.length) return preferences;
  const [moved] = widgets.splice(currentIndex, 1);
  widgets.splice(targetIndex, 0, moved);
  return { ...preferences, widgets };
};

export const setWorkbenchOpenOnStartup = (
  preferences: WorkbenchPreferences,
  openOnStartup: boolean,
): WorkbenchPreferences => ({
  ...preferences,
  openOnStartup,
});
