import { readFileSync } from "node:fs";
import { expect, test } from "bun:test";
import { isWorkspaceNavigation } from "./workspace-route";
import {
  WORKSPACE_AI_PROMPTS_PATH,
  WORKSPACE_ASSETS_PATH,
  WORKSPACE_EXECUTION_CENTER_PATH,
  WORKSPACE_PLUGINS_PATH,
  WORKSPACE_SETTINGS_PATH,
  WORKSPACE_TAGS_PATH,
  WORKSPACE_TEMPLATES_PATH,
  WORKSPACE_WORKBENCH_PATH,
} from "./workspace-url";

test("workspace startup and cached navigation share a narrow route allowlist", () => {
  const toolPaths = [
    WORKSPACE_WORKBENCH_PATH,
    WORKSPACE_SETTINGS_PATH,
    WORKSPACE_PLUGINS_PATH,
    WORKSPACE_TEMPLATES_PATH,
    WORKSPACE_AI_PROMPTS_PATH,
    WORKSPACE_EXECUTION_CENTER_PATH,
    WORKSPACE_ASSETS_PATH,
    WORKSPACE_TAGS_PATH,
  ];
  for (const path of ["/", "/?from=home", "/notes/memo_123?tab=2", "/plugins/my-plugin", ...toolPaths]) {
    expect(isWorkspaceNavigation({ request: { mode: "navigate" }, url: new URL(path, "https://example.org"), sameOrigin: true })).toBe(true);
  }
  const appSource = readFileSync(new URL("../app/App.tsx", import.meta.url), "utf8");
  for (const path of toolPaths) {
    expect(appSource).toContain(`<Route path="${path}"`);
  }
  for (const path of ["/share/token", "/s/slug", "/form/token", "/notebooks/id/site", "/api/v1/auth/session",
    "/assets/app.js", "/mobile-edit.html", "/note-print.html", "/notes/id/extra"]) {
    expect(isWorkspaceNavigation({ request: { mode: "navigate" }, url: new URL(path, "https://example.org"), sameOrigin: true })).toBe(false);
  }
});
