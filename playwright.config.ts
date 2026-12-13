import { defineConfig, devices } from "@playwright/test";
import { E2E_STORAGE_STATE_PATH } from "./tests/e2e/global-setup";

const parsedWorkers = Number.parseInt(process.env.PLAYWRIGHT_WORKERS ?? "", 10);
// CI runs shared-preference specs together on one account, so stay serial there;
// locally run independent spec files across a few workers (override via --workers / PLAYWRIGHT_WORKERS).
const workers = Number.isInteger(parsedWorkers) && parsedWorkers > 0
  ? parsedWorkers
  : process.env.CI
    ? 1
    : 3;
const chromiumExecutablePath = process.env.EDGE_EVER_E2E_CHROMIUM_EXECUTABLE?.trim();

export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers,
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL: "http://127.0.0.1:5173",
    locale: "zh-CN",
    storageState: E2E_STORAGE_STATE_PATH,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(chromiumExecutablePath ? { launchOptions: { executablePath: chromiumExecutablePath } } : {}),
      },
    },
    {
      name: "webkit",
      // Focus Safari coverage on appearance and read-only share interactions.
      testMatch: ["notebook-appearance.spec.ts", "public-share-outline.spec.ts"],
      use: { ...devices["Desktop Safari"] },
    },
  ],
  webServer: {
    command: "bun run dev",
    url: "http://127.0.0.1:5173/api/health",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    stdout: "pipe",
    stderr: "pipe",
  },
});
