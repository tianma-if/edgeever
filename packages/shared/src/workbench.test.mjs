import { describe, expect, test } from "bun:test";
import {
  BUILTIN_WORKBENCH_WIDGET_DESCRIPTORS,
  BUILTIN_WORKBENCH_WIDGET_IDS,
  createDefaultWorkbenchPreferences,
  moveWorkbenchWidget,
  parseWorkbenchPreferences,
  pluginWorkbenchWidgetKey,
  reconcileWorkbenchWidgets,
  setWorkbenchOpenOnStartup,
  setWorkbenchWidgetConfig,
  setWorkbenchWidgetSize,
  setWorkbenchWidgetVisible,
} from "./workbench.ts";

describe("workbench layout model", () => {
  test("defaults to disabled startup and balanced built-in cards", () => {
    const prefs = createDefaultWorkbenchPreferences();
    expect(prefs.openOnStartup).toBe(false);
    expect(prefs.widgets.map((w) => [w.key, w.visible, w.size])).toEqual([
      [BUILTIN_WORKBENCH_WIDGET_IDS.quickActions, true, "wide"],
      [BUILTIN_WORKBENCH_WIDGET_IDS.overview, true, "compact"],
      [BUILTIN_WORKBENCH_WIDGET_IDS.recentNotes, true, "wide"],
      [BUILTIN_WORKBENCH_WIDGET_IDS.pinnedNotes, true, "compact"],
      [BUILTIN_WORKBENCH_WIDGET_IDS.pinnedNote, false, "compact"],
    ]);
  });

  test("parses corrupted or partial JSON safely and backfills missing built-ins", () => {
    expect(parseWorkbenchPreferences("not-json")).toEqual(createDefaultWorkbenchPreferences());
    const parsed = parseWorkbenchPreferences(JSON.stringify({
      openOnStartup: true,
      widgets: [
        { key: BUILTIN_WORKBENCH_WIDGET_IDS.recentNotes, visible: true, size: "full" },
        { key: BUILTIN_WORKBENCH_WIDGET_IDS.recentNotes, visible: false, size: "compact" },
        { key: "plugin:org.edgeever.tasks:today", visible: true, size: "invalid-size" },
      ],
    }));
    expect(parsed.openOnStartup).toBe(true);
    expect(parsed.widgets[0]).toEqual({ key: BUILTIN_WORKBENCH_WIDGET_IDS.recentNotes, visible: true, size: "full" });
    expect(parsed.widgets[1]).toEqual({ key: "plugin:org.edgeever.tasks:today", visible: true, size: "compact" });
    expect(parsed.widgets.some((w) => w.key === BUILTIN_WORKBENCH_WIDGET_IDS.quickActions)).toBe(true);
  });

  test("reconciles plugin widgets while preserving saved order and clamping allowed sizes", () => {
    const taskKey = pluginWorkbenchWidgetKey("org.edgeever.tasks", "today");
    const rssKey = pluginWorkbenchWidgetKey("org.edgeever.rss", "digest");
    const saved = {
      ...createDefaultWorkbenchPreferences(),
      widgets: [
        { key: taskKey, visible: true, size: "full" },
        ...createDefaultWorkbenchPreferences().widgets,
      ],
    };
    const reconciled = reconcileWorkbenchWidgets(saved, [
      ...BUILTIN_WORKBENCH_WIDGET_DESCRIPTORS,
      { key: taskKey, defaultSize: "compact", allowedSizes: ["compact", "wide"], defaultVisible: true },
      { key: rssKey, defaultSize: "wide", allowedSizes: ["wide", "full"], defaultVisible: true },
    ]);

    expect(reconciled[0].descriptor.key).toBe(taskKey);
    expect(reconciled[0].placement.size).toBe("compact");
    expect(reconciled.at(-1)?.descriptor.key).toBe(rssKey);
    expect(reconciled.at(-1)?.placement.size).toBe("wide");
  });

  test("updates visibility, size, config, order, and startup preference immutably", () => {
    const base = createDefaultWorkbenchPreferences();
    const withPinned = setWorkbenchWidgetVisible(base, BUILTIN_WORKBENCH_WIDGET_IDS.pinnedNote, true);
    const resized = setWorkbenchWidgetSize(withPinned, BUILTIN_WORKBENCH_WIDGET_IDS.pinnedNote, "wide");
    const configured = setWorkbenchWidgetConfig(resized, BUILTIN_WORKBENCH_WIDGET_IDS.pinnedNote, { noteId: "memo-42" });
    const moved = moveWorkbenchWidget(configured, BUILTIN_WORKBENCH_WIDGET_IDS.overview, "up");
    const startup = setWorkbenchOpenOnStartup(moved, true);

    expect(startup.openOnStartup).toBe(true);
    expect(startup.widgets[0].key).toBe(BUILTIN_WORKBENCH_WIDGET_IDS.overview);
    expect(startup.widgets.find((w) => w.key === BUILTIN_WORKBENCH_WIDGET_IDS.pinnedNote)).toEqual({
      key: BUILTIN_WORKBENCH_WIDGET_IDS.pinnedNote,
      visible: true,
      size: "wide",
      config: { noteId: "memo-42" },
    });
    expect(base.openOnStartup).toBe(false);
  });
});
