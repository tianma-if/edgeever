import type { Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

export const serveBuiltWeb = async (page: Page) => {
  if (process.env.EDGE_EVER_E2E_BUILT_WEB !== "1") return;

  // Serve the built UI while keeping the same origin, real API and local
  // authentication. Chromium otherwise transforms hundreds of Vite modules
  // per navigation when Playwright request routing disables the HTTP cache.
  await page.route((url) => url.pathname === "/" || /^\/assets\/[\w.~\-]+$/.test(url.pathname), (route) => {
    const path = new URL(route.request().url()).pathname;
    const file = path === "/" ? "index.html" : path.slice(1);
    return route.fulfill({ path: fileURLToPath(new URL(`../../../apps/web/dist/${file}`, import.meta.url)) });
  });
};
