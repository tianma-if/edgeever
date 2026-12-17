import { expect, test } from "bun:test";
import { workspaceRoute } from "./workspace-route";

test("workspace startup and cached navigation share a narrow route allowlist", () => {
  for (const path of ["/", "/?from=home", "/notes/memo_123?tab=2", "/settings", "/plugins/my-plugin", "/assets"]) {
    expect(workspaceRoute.test(path)).toBe(true);
  }
  for (const path of ["/share/token", "/s/slug", "/form/token", "/notebooks/id/site", "/api/v1/auth/session",
    "/assets/app.js", "/mobile-edit.html", "/note-print.html", "/notes/id/extra"]) {
    expect(workspaceRoute.test(path)).toBe(false);
  }
});
