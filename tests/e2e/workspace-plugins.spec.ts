import { expect, test, type Page } from "@playwright/test";

async function mockWorkspacePlugins(page: Page) {
  async function serve(path: string, name: string, settings: object, body: string) {
    await page.route("**/extensions/" + path + "/manifest.json", route => route.fulfill({ json: {
      id: "org.example." + path, name, version: "1.0.0", type: "plugin", settings,
      apiVersion: "2", entry: "./main.js", settingsUi: "host", platforms: ["web"],
      permissions: ["ui:navigation", "ui:panels", "metadata:read", "notes:read", "ui:commands"],
    } }));
    await page.route("**/extensions/" + path + "/main.js", route =>
      route.fulfill({ contentType: "text/javascript", body }));
  }
  await serve("outline", "测试目录", { fields: [
    { key: "icons", label: "显示笔记图标", type: "boolean", default: true },
    { key: "drag", label: "允许拖动笔记", type: "boolean", default: true },
  ] }, `export default {
    async activate({ ui, settings, events }) {
      let draggable = await settings.get("drag");
      const tree = ui.sidebar.registerTree({
        id: "tree", label: "测试目录", replaceMemoList: true,
        options: { showIcons: await settings.get("icons") },
        mapNote: note => ({
          id: note.id, noteId: note.id, label: note.title || "Untitled", draggable,
          onClick: () => ui.openNote(note.id),
          actions: [{ label: "打开测试笔记", run: () => ui.openNote(note.id) }],
        }),
      });
      events.on("settings.changed", async () => {
        draggable = await settings.get("drag");
        tree.refresh({ showIcons: await settings.get("icons") });
      });
      ui.sidebar.registerView({
        id: "preview", label: "测试预览", placement: "right",
        mount(root) { root.textContent = ui.getNavigation().noteId || "Empty"; },
      });
    },
  }`);
  await serve("dashboard", "测试面板", { commands: ["manage"], fields: [
    { key: "tracking", type: "boolean", label: "记录最近访问", default: true },
    { key: "limit", type: "number", label: "最近访问保留条数", control: "slider", min: 1, max: 100,
      default: 10, visibleWhen: { key: "tracking", equals: true } },
    { key: "sections", type: "multi", label: "栏目", sortable: true, default: ["a", "b", "c"],
      options: [{ value: "a", label: "第一栏" }, { value: "b", label: "第二栏" }, { value: "c", label: "第三栏" }] },
  ] }, `export default {
    activate({ ui, commands, settings }) {
      const open = action => ui.panels.open("panel", { state: { action } });
      commands.register({ id: "manage", title: "管理栏目", run: () => open("manage") });
      ui.sidebar.registerItem({ id: "panel", label: "测试面板", onClick: () => open("view") });
      ui.panels.register({
        id: "panel", title: "测试面板", purpose: "dashboard", presentation: "workspace",
        async mount(root, context) {
          const output = document.createElement("output");
          output.dataset.testid = "panel-settings";
          output.textContent = (context.state?.action || "startup") + ":" + (await settings.get("sections")).join(",");
          root.append(output);
        },
      });
    },
  }`);
}

async function install(page: Page, path: string, name: string) {
  const toggle = page.getByRole("switch", { name: "启用或停用 " + name });
  await page.getByRole("button", { name: "从链接安装" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").fill("/extensions/" + path + "/manifest.json");
  await dialog.getByRole("button", { name: "安装", exact: true }).click();
  await expect(toggle).toBeVisible();
  if (!(await toggle.isChecked())) {
    await toggle.click();
    if (path !== "dashboard") await page.getByRole("button", { name: "开启社区插件" }).click();
  }
  await expect(toggle).toBeChecked();
}

test.beforeEach(async ({ page }) => {
  page.setDefaultTimeout(12000);
  await page.route("**/api/v1/workspace-extensions", route => route.fulfill({ json: { extensions: [] } }));
  await page.route("**/api/v1/workspace-extensions/*", route => {
    const extensionId = route.request().url().split("/").pop();
    const extension = { ...route.request().postDataJSON(), extensionId, updatedAt: new Date().toISOString() };
    return route.fulfill({ json: { extension } });
  });
});

test("workspace views can be installed, moved, restored and disabled", async ({ page }) => {
  test.setTimeout(90000);
  await page.goto("/plugins");
  await mockWorkspacePlugins(page);
  await install(page, "outline", "测试目录");
  await install(page, "dashboard", "测试面板");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const sidebar = page.locator("#edgeever-notebook-sidebar");
  await sidebar.getByText("功能演示", { exact: true }).click();
  await expect(button("测试目录")).toHaveCount(0);
  await button("个人中心").click();
  await button("自定义").click();
  await page.getByRole("switch", { name: "开启 测试目录" }).click();
  await button("完成").click();
  await button("返回上一页").click();
  const inline = page.locator("[data-notebook-memos] [data-memo-id]").first();
  await expect(inline).toBeVisible();
  await expect(page.locator(".edgeever-workspace-memo-list")).toHaveCount(0);
  await expect(inline).toHaveAttribute("draggable", "true");
  await button("展开 Feature Demos").click();
  await expect(sidebar.locator("[data-notebook-memos] [data-plugin-tree-node]")).toHaveCount(14);
  await button("收起 Feature Demos").click();
  await expect(sidebar.locator("[data-plugin-tree-node]")).toHaveCount(7);
  const search = sidebar.getByRole("searchbox");
  await search.fill("欢迎使用");
  await expect(sidebar.locator("[data-plugin-tree-node]")).toHaveCount(1);
  await search.clear();
  await expect(sidebar.locator("[data-plugin-tree-node]")).toHaveCount(7);
  await inline.getByRole("button").first().click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "打开测试笔记" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await inline.click();
  await button("测试预览").click();
  await expect(page.locator('[data-plugin-dock="right"]')).toContainText("memo_");
  await page.reload();
  await expect(inline).toBeVisible();

  await button("个人中心").click();
  await button("自定义").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "测试预览" }).click();
  await page.getByRole("option", { name: "底部" }).click();
  await dialog.getByPlaceholder("预设名称").fill("测试布局");
  await button("保存预设").click();
  const download = page.waitForEvent("download");
  await button("导出布局").click();
  const layout = await (await download).path();
  await button("恢复默认设置").click();
  const file = dialog.locator('input[type=file]');
  await file.setInputFiles({ name: "broken.json", mimeType: "application/json", buffer: Buffer.from("{}") });
  await expect(dialog.getByRole("alert")).toContainText("布局文件无效");
  await file.setInputFiles(layout);
  await expect(dialog.getByRole("combobox", { name: "测试预览" })).toContainText("底部");
  await button("恢复默认设置").click();
  await button("测试布局").click();
  await button("完成").click();
  await button("返回上一页").click();
  await expect(page.locator('[data-plugin-dock="bottom"]')).toBeVisible();
  await button("关闭 测试预览").click();
  await button("测试面板").click();
  await expect(page.getByTestId("panel-settings")).toHaveText("view:a,b,c");
  await inline.click();
  await expect(page.getByTestId("panel-settings")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(inline).toHaveCount(0);
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(inline).toBeVisible();
  await button("插件").click();
  await page.getByRole("menuitem", { name: "管理插件与主题" }).click();
  await page.getByRole("switch", { name: "启用或停用 测试目录" }).click();
  await expect(button("测试目录")).toHaveCount(0);
  await sidebar.getByText("功能演示", { exact: true }).click();
  await expect(inline).toHaveCount(0);
  await expect(page.locator(".edgeever-workspace-memo-list [data-memo-id]").first()).toBeVisible();
  await button("测试面板").click();
  await expect(page.getByTestId("panel-settings")).toHaveText("view:a,b,c");
});

test("additive notebook children accept native note drops and refresh without replacing the list", async ({ page }) => {
  await page.route("**/extensions/drop-test/manifest.json", route => route.fulfill({ json: {
    id: "org.example.drop-test", name: "Drop Test", version: "1.0.0", type: "plugin",
    apiVersion: "2", entry: "./main.js", settingsUi: "host", platforms: ["web"],
    permissions: ["ui:navigation", "ui:panels", "metadata:read", "notes:read"],
  } }));
  await page.route("**/extensions/drop-test/main.js", route => route.fulfill({
    contentType: "text/javascript",
    body: `export default { activate({ ui }) {
      let label = "Drop here";
      const handle = ui.sidebar.registerTree({
        id: "target", label: "Drop target",
        async getChildren(parent, signal) {
          if (signal.aborted || parent.name !== "功能演示") return [];
          return [{ id: "target", label, icon: "bookmark", onClick() {},
            onDropNotes(ids) { label = ids.join(","); handle.refresh(); } }];
        }
      });
    } };`,
  }));
  await page.goto("/plugins");
  await install(page, "drop-test", "Drop Test");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await page.locator("#edgeever-notebook-sidebar").getByText("功能演示", { exact: true }).click();
  await button("个人中心").click();
  await button("自定义").click();
  await page.getByRole("switch", { name: "开启 Drop target" }).click();
  await button("完成").click();
  await button("返回上一页").click();
  const note = page.locator(".edgeever-workspace-memo-list [data-memo-id]").first();
  await expect(note).toBeVisible();
  const id = await note.getAttribute("data-memo-id");
  await note.dragTo(button("Drop here"));
  await expect(button(id!)).toBeVisible();
  await button("收起 功能演示").click();
  await expect(button(id!)).toHaveCount(0);
  await expect(note).toBeVisible();
});

test("plugin settings change the tree and dashboard, survive reload and restore safely", async ({ page }) => {
  test.setTimeout(100000);
  await page.goto("/plugins");
  await mockWorkspacePlugins(page);
  await install(page, "outline", "测试目录");
  await install(page, "dashboard", "测试面板");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const toggle = (name: string) => page.getByRole("switch", { name, exact: true });
  await page.locator("#edgeever-notebook-sidebar").getByText("功能演示", { exact: true }).click();
  await button("个人中心").click();
  await button("插件设置").click();
  await button("测试目录").click();
  await toggle("开启 测试目录").click();
  await toggle("显示笔记图标").click();
  await toggle("允许拖动笔记").click();
  const node = page.locator("[data-plugin-tree-node]").first();
  await expect(node).toHaveAttribute("draggable", "false");
  await expect(node.locator("button[data-notebook-tree-button] svg")).toHaveCount(0);
  const download = page.waitForEvent("download");
  await button("导出设置").click();
  const path = await (await download).path();
  await button("恢复默认设置").click();
  await page.getByRole("dialog").getByRole("button", { name: "恢复默认设置" }).click();
  await expect(toggle("显示笔记图标")).toBeChecked();
  await page.locator('input[type=file][accept=".json"]').last().setInputFiles(path);
  await expect(toggle("显示笔记图标")).not.toBeChecked();
  await page.reload();
  await button("测试目录").click();
  await expect(toggle("允许拖动笔记")).not.toBeChecked();
  const search = page.getByRole("searchbox", { name: "搜索插件或设置" });
  await search.fill("记录最近访问");
  await expect(toggle("记录最近访问")).toBeVisible();
  await search.clear();
  await page.getByRole("button", { name: "测试面板", exact: true }).last().click();
  await toggle("记录最近访问").click();
  await expect(page.getByRole("slider", { name: "最近访问保留条数" })).toHaveCount(0);
  await button("第二栏 ↑").click();
  await page.getByRole("checkbox", { name: "第三栏" }).click();
  await toggle("启动时打开").click();
  await toggle("替代全部笔记入口").click();
  await expect(page.locator("#edgeever-notebook-sidebar").getByRole("button", { name: "全部笔记" })).toHaveCount(0);
  await button("管理栏目").click();
  const panel = page.getByTestId("panel-settings");
  await expect(panel).toHaveText("manage:b,a");
  await page.goto("/");
  await expect(panel).toHaveText("startup:b,a");
  await page.goto("/notes/memo_demo_overview?notebook=nb_demo_features");
  await expect(page.locator('[data-plugin-tree-node="memo_demo_overview"]')).toBeVisible({ timeout: 25000 });
  await expect(panel).toHaveCount(0);
});
