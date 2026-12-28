import { expect, test } from "@playwright/test";

for (const rawPathSuffix of [".md", "/raw"]) {
  test(`unlocks a password-protected note ${rawPathSuffix} link and shows its raw body`, async ({ page }) => {
    const segment = `rawnote${rawPathSuffix === "/raw" ? "raw" : "md"}${Date.now()}`;
    const password = "rawshare123";
    const title = "Raw note title";
    const body = "Raw note body";
    const rawPath = `/share/note/${segment}${rawPathSuffix}`;
    let unlocked = false;
    const shellResponse = await page.request.get("/");
    expect(shellResponse.ok(), await shellResponse.text()).toBe(true);
    const appShell = await shellResponse.text();

    await page.route("**/*", async (route) => {
      const request = route.request();
      const pathname = new URL(request.url()).pathname;
      if (pathname === rawPath) {
        await route.fulfill({ status: 200, contentType: "text/html; charset=utf-8", body: appShell });
        return;
      }
      if (pathname === `/api/public/shares/${segment}`) {
        await route.fulfill(unlocked
          ? {
              status: 200,
              contentType: "application/json",
              body: JSON.stringify({
                share: {
                  title,
                  contentMarkdown: body,
                  contentJson: { type: "doc", content: [] },
                  tags: [],
                  updatedAt: "2026-12-19T00:00:00.000Z",
                  memoShareTokens: {},
                  bodyFont: null,
                  prose: {},
                  showUpdatedAt: false,
                  showBranding: false,
                  trackViews: false,
                },
              }),
            }
          : { status: 403, contentType: "application/json", body: JSON.stringify({ error: { code: "share_password_required" } }) });
        return;
      }
      if (pathname === `/api/public/shares/${segment}/unlock`) {
        unlocked = true;
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
        return;
      }
      await route.continue();
    });

    await page.goto(rawPath);
    await expect(page.locator('input[type="password"]')).toBeVisible();
    await page.locator('input[type="password"]').fill(password);
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(new URL(rawPath, page.url()).toString());
    await expect(page.locator("body")).toContainText(`# ${title}`);
    await expect(page.locator("body")).toContainText(body);
  });
}
