import { describe, expect, test } from "bun:test";
import { WorkbenchWidgetRegistry } from "./workbench-widgets.ts";
import { EdgeEverPluginHost } from "./plugin-host.ts";

describe("WorkbenchWidgetRegistry", () => {
  test("registers declarative widgets, sanitizes render views, and runs actions", async () => {
    const registry = new WorkbenchWidgetRegistry();
    let changes = 0;
    const actions = [];
    const dispose = registry.register("org.edgeever.tasks", {
      id: "today",
      title: "Today Tasks",
      description: "Due today",
      icon: "list-todo",
      defaultSize: "wide",
      allowedSizes: ["compact", "wide"],
      refreshEvents: ["note.updated", "invalid.event"],
      async render({ size }) {
        return {
          summary: `Layout: ${size}`,
          stats: [{ label: "Open", value: "2" }],
          items: [{ id: "1", title: "Write tests", noteId: "memo-1", actionId: "toggle" }],
          actions: [{ id: "openAll", label: "View all", variant: "primary" }],
        };
      },
      onAction(actionId, itemId) {
        actions.push([actionId, itemId]);
      },
    }, () => { changes += 1; });

    expect(changes).toBe(1);
    expect(registry.listSnapshot()).toEqual([{
      pluginId: "org.edgeever.tasks",
      id: "today",
      title: "Today Tasks",
      description: "Due today",
      icon: "list-todo",
      defaultSize: "wide",
      allowedSizes: ["compact", "wide"],
      chrome: "card",
      defaultEnabled: true,
      refreshEvents: ["note.updated"],
      mode: "declarative",
    }]);

    const view = await registry.render("org.edgeever.tasks", "today", {
      size: "wide",
      signal: new AbortController().signal,
    });
    expect(view.summary).toBe("Layout: wide");
    expect(view.stats).toEqual([{ label: "Open", value: "2" }]);

    await registry.runAction("org.edgeever.tasks", "today", "toggle", "1");
    expect(actions).toEqual([["toggle", "1"]]);

    dispose();
    expect(changes).toBe(2);
    expect(registry.listSnapshot()).toEqual([]);
  });

  test("mounts custom widgets and cleans them up when plugin is disposed", async () => {
    const registry = new WorkbenchWidgetRegistry();
    let cleaned = 0;
    let headerActions = [];
    registry.register("org.edgeever.chart", {
      id: "activity",
      title: "Activity",
      chrome: "frameless",
      mount(_container, ctx) {
        ctx.setHeaderActions([{ id: "reload", label: "Reload", variant: "ghost" }]);
        return () => { cleaned += 1; };
      },
    }, () => {});
    expect(registry.listSnapshot()[0]?.chrome).toBe("frameless");

    const controller = new AbortController();
    await registry.mount("org.edgeever.chart", "activity", {}, {
      size: "full",
      signal: controller.signal,
      onHeaderActions: (next) => { headerActions = next; },
    });
    expect(headerActions).toEqual([{ id: "reload", label: "Reload", variant: "ghost" }]);

    registry.disposeForPlugin("org.edgeever.chart");
    expect(cleaned).toBe(1);
    expect(registry.listSnapshot()).toEqual([]);
  });

  test("rejects widgets without render or mount or with duplicate ids", () => {
    const registry = new WorkbenchWidgetRegistry();
    expect(() => registry.register("org.edgeever.bad", { id: "empty", title: "Empty" }, () => {}))
      .toThrow("must provide either a render or mount function");

    registry.register("org.edgeever.bad", { id: "ok", title: "Ok", render: () => ({}) }, () => {});
    expect(() => registry.register("org.edgeever.bad", { id: "ok", title: "Dup", render: () => ({}) }, () => {}))
      .toThrow("already exists");
  });
});

describe("EdgeEverPluginHost workbench integration", () => {
  test("exposes ui.workbench with ui:workbench permission enforcement and adapter delegation", async () => {
    const host = new EdgeEverPluginHost({
      repository: {
        listNotebooks: async () => ({ notebooks: [{ id: "nb-ops", name: "Ops" }] }),
      },
      scope: "test-workbench-scope",
    });
    let opened = 0;
    const navigatedNotebooks = [];
    const navigatedTags = [];
    host.setWorkbenchAdapter({
      openWorkbench() {
        opened += 1;
      },
    });
    host.setNavigationAdapter({
      openNote: () => {},
      openNotebook: (id) => navigatedNotebooks.push(id),
      openTag: (tag) => navigatedTags.push(tag),
    });

    const disposers = [];
    const allowedContext = host.createContext({
      type: "plugin",
      id: "org.edgeever.workbench-test",
      name: "Workbench Test",
      version: "1.0.0",
      apiVersion: "2",
      settingsUi: "host",
      entry: "./main.js",
      permissions: ["ui:navigation", "ui:workbench"],
    }, disposers);

    await allowedContext.ui.openNotebook("nb-ops");
    await allowedContext.ui.openTag("#待整理");
    expect(navigatedNotebooks).toEqual(["nb-ops"]);
    expect(navigatedTags).toEqual(["待整理"]);
    await expect(allowedContext.ui.openNotebook("missing-nb")).rejects.toThrow("Notebook not found");
    await expect(allowedContext.ui.openTag("   ")).rejects.toThrow("Tag name is invalid");

    const disposeWidget = allowedContext.ui.workbench.registerWidget({
      id: "summary",
      title: "Summary",
      render: () => ({ summary: "Hello workbench" }),
    });
    expect(host.getSnapshot().workbenchWidgets).toHaveLength(1);
    await allowedContext.ui.workbench.open();
    expect(opened).toBe(1);

    const view = await host.renderWorkbenchWidget("org.edgeever.workbench-test", "summary", {
      size: "compact",
      signal: new AbortController().signal,
    });
    expect(view.summary).toBe("Hello workbench");

    const events = [];
    const unsubscribeEvents = host.subscribePluginEvents((event) => events.push(event));
    host.emit("note.updated", { note: { id: "memo-1" } });
    expect(events).toEqual(["note.updated"]);
    unsubscribeEvents();

    disposeWidget();
    expect(host.getSnapshot().workbenchWidgets).toEqual([]);

    host.setWorkbenchAdapter(null);
    await expect(allowedContext.ui.workbench.open()).rejects.toThrow("Workbench presentation is unavailable");
  });
});
