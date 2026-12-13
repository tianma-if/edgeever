import { describe, expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { registerDesktopNotificationIpc } from "./desktop-notification-ipc.mjs";

describe("desktop notification IPC", () => {
  test("rejects unauthorized senders and invalid payloads", async () => {
    const handlers = new Map();
    const sender = { id: "main" };
    registerDesktopNotificationIpc(
      { handle: (name, handler) => handlers.set(name, handler) },
      {
        isAllowedSender: (event) => event.sender === sender,
        isValidMemoId: (value) => typeof value === "string" && /^[a-z0-9_-]+$/i.test(value),
        isSupported: () => true,
        createNotification: () => { throw new Error("should not run"); },
      },
    );

    const handle = handlers.get("desktop:show-notification");
    await expect(handle({ sender: { id: "other" } }, { title: "t", body: "b" })).rejects.toThrow(/main window/);
    await expect(handle({ sender }, null)).rejects.toThrow(/Invalid/);
    await expect(handle({ sender }, { title: " ", body: "b" })).rejects.toThrow(/requires title and body/);
  });

  test("shows native notification and opens target memo on click", async () => {
    const handlers = new Map();
    const sender = { id: "main" };
    const events = [];
    let activeNotification = null;

    registerDesktopNotificationIpc(
      { handle: (name, handler) => handlers.set(name, handler) },
      {
        isAllowedSender: (event) => event.sender === sender,
        isValidMemoId: (value) => typeof value === "string" && /^[a-z0-9_-]+$/i.test(value),
        isSupported: () => true,
        createNotification: (opts) => {
          const instance = new EventEmitter();
          instance.options = opts;
          instance.show = () => events.push(["show", opts]);
          activeNotification = instance;
          return instance;
        },
        showMainWindow: () => events.push(["showMainWindow"]),
        sendCommand: (command) => events.push(["sendCommand", command]),
      },
    );

    const handle = handlers.get("desktop:show-notification");
    const result = await handle({ sender }, {
      title: "  EdgeEver  Reminder ",
      body: "Submit report",
      memoId: "memo_123",
    });

    expect(result).toEqual({ shown: true });
    expect(events[0]).toEqual(["show", { title: "EdgeEver Reminder", body: "Submit report" }]);

    activeNotification.emit("click");
    expect(events.slice(1)).toEqual([
      ["showMainWindow"],
      ["sendCommand", "open-memo:memo_123"],
    ]);
  });

  test("ignores unsafe memoId values when opening on click", async () => {
    const handlers = new Map();
    const sender = { id: "main" };
    const commands = [];
    let activeNotification = null;

    registerDesktopNotificationIpc(
      { handle: (name, handler) => handlers.set(name, handler) },
      {
        isAllowedSender: (event) => event.sender === sender,
        isValidMemoId: (value) => typeof value === "string" && /^[a-z0-9_-]+$/i.test(value),
        isSupported: () => true,
        createNotification: () => {
          const instance = new EventEmitter();
          instance.show = () => {};
          activeNotification = instance;
          return instance;
        },
        showMainWindow: () => {},
        sendCommand: (command) => commands.push(command),
      },
    );

    await handlers.get("desktop:show-notification")({ sender }, {
      title: "Reminder",
      body: "Check task",
      memoId: "../bad",
    });

    activeNotification.emit("click");
    expect(commands).toEqual([]);
  });
});
