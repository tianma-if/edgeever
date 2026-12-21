import { expect, test, type Page } from "@playwright/test";

async function openWorkspace(page: Page) {
  // Keep shared-account community plugins and their trust prompts out of native sidebar tests.
  await page.route("**/api/v1/workspace-extensions", route => route.fulfill({ json: { extensions: [] } }));
  await page.goto("/");
  const sidebar = page.locator("#edgeever-notebook-sidebar");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const customize = async () => {
    await button("个人中心").click();
    await button("自定义").click();
  };
  const finish = async () => {
    await button("完成").click();
    await button("返回上一页").click();
  };
  const dialog = page.getByRole("dialog");
  const toggle = (name: string) => dialog.getByRole("switch", { name, exact: true });
  const tools = sidebar.getByRole("navigation", { name: "辅助入口" });
  await expect(page.locator('[data-memo-id="memo_demo_overview"]')).toBeVisible();
  return { button, sidebar, customize, finish, toggle, tools };
}

test("sidebar order and visibility survive reload and apply to the collapsed rail", async ({ page }) => {
  const { button, sidebar, customize, finish, toggle, tools } = await openWorkspace(page);
  await customize();
  await button("移动附件").dragTo(button("移动标签"));
  await toggle("全部笔记").click();
  await toggle("模板").click();
  await finish();
  await expect(tools.getByRole("button").first()).toHaveAccessibleName("附件");
  await page.reload();
  await expect(tools.getByRole("button").first()).toHaveAccessibleName("附件");
  await expect(sidebar.getByRole("button", { name: "全部笔记" })).toHaveCount(0);
  await button("收起笔记本栏").click();
  const rail = sidebar.locator("[data-notebook-sidebar-rail]");
  await expect(rail.getByRole("button", { name: "附件" })).toBeVisible();
  await expect(rail.getByRole("button", { name: "模板" })).toHaveCount(0);
  await expect(rail.getByRole("button", { name: "全部笔记" })).toHaveCount(0);
  await button("展开笔记本栏").click();
});

test("hiding every shortcut removes the toolbar and profile settings can restore it", async ({ page }) => {
  const { button, sidebar, customize, finish, toggle, tools } = await openWorkspace(page);
  await customize();
  for (const name of ["标签", "附件", "模板", "插件", "回收站"]) await toggle(name).click();
  await finish();
  await expect(tools).toHaveCount(0);
  await customize();
  await button("恢复默认设置").click();
  await finish();
  await expect(tools.getByRole("button").first()).toHaveAccessibleName("标签");
  await expect(sidebar.getByRole("button", { name: "全部笔记", exact: true })).toBeVisible();
});
