import { describe, expect, test } from "bun:test";
import { createDesktopConnectorExecutor, registerConnectorIpc } from "./connector-executor.mjs";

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
      fetchImpl: async (url) => {
        if (new URL(url).pathname === "/v1/users/me") {
          return jsonResponse({ name: "Desktop Bot", bot: { workspace_name: "Home" } });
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
      handlers.get("desktop:connector-test")({ sender: { id: "foreign" } }, { providerId: "notion" }),
    ).rejects.toThrow(/main window/);

    const testResult = await handlers.get("desktop:connector-test")(
      { sender: allowedSender },
      { providerId: "notion", config: {}, secrets: { integrationToken: "ntn_desktop" } },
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
