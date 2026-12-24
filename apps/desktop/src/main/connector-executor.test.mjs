import { describe, expect, test } from "bun:test";
import { createNodeConnectorRegistry } from "@edgeever/connectors/node";
import { createDesktopConnectorExecutor, registerConnectorIpc } from "./connector-executor.mjs";

const mockDesktopProvider = {
  manifest: {
    id: "mock-docs",
    category: "docs",
    name: "Mock Docs",
    description: "Mock desktop provider",
    runtimes: ["cloudflare", "docker", "desktop"],
    capabilities: ["browse", "pull", "push"],
    credentialFields: [{ key: "apiToken", type: "secret", label: "API Token", requiredForCreate: true }],
    bindingFields: [],
  },
  async testConnection(ctx) {
    const res = await ctx.fetch("https://mock.example.com/v1/users/me");
    const data = await res.json();
    return { ok: res.ok, accountLabel: `${data.name} (${data.workspace})` };
  },
  async pull() {
    return { documents: [], nextCursor: null };
  },
};

const jsonResponse = (payload, status = 200) =>
  new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });

describe("desktop connector executor and IPC boundaries", () => {
  test("rejects IPC callers outside the main window and dispatches valid calls", async () => {
    const handlers = new Map();
    const allowedSender = { id: "main" };
    let syncedSchedules = [];
    const executor = createDesktopConnectorExecutor({
      loadRegistry: async () => createNodeConnectorRegistry({ providers: [mockDesktopProvider] }),
      fetchImpl: async (url) => {
        if (new URL(url).pathname === "/v1/users/me") {
          return jsonResponse({ name: "Desktop Bot", workspace: "Home" });
        }
        return jsonResponse({ message: "Not found" }, 404);
      },
    });

    registerConnectorIpc(
      { handle: (channel, fn) => handlers.set(channel, fn) },
      executor,
      {
        isAllowedSender: (event) => event.sender === allowedSender,
        onSyncSchedules: async (tasks) => {
          syncedSchedules = tasks;
          return { scheduled: tasks.length };
        },
      },
    );

    await expect(
      handlers.get("desktop:connector-test")({ sender: { id: "foreign" } }, { providerId: "mock-docs" }),
    ).rejects.toThrow(/main window/);

    const testResult = await handlers.get("desktop:connector-test")(
      { sender: allowedSender },
      { providerId: "mock-docs", config: {}, secrets: { apiToken: "tok_desktop" } },
    );
    expect(testResult).toEqual({ ok: true, accountLabel: "Desktop Bot (Home)" });

    const scheduleResult = await handlers.get("desktop:sync-connector-schedules")(
      { sender: allowedSender },
      [{ id: "cbind_1", connectorId: "conn_1", bindingId: "cbind_1" }],
    );
    expect(scheduleResult).toEqual({ scheduled: 1 });
    expect(syncedSchedules).toHaveLength(1);
  });
});
