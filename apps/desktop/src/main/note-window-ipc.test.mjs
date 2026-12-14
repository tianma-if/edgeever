import { expect, test } from "bun:test";
import { registerNoteWindowIpc } from "./note-window-ipc.mjs";

const createHarness = () => {
  const handles = new Map();
  const listeners = new Map();
  const mainFrame = { id: "main-frame" };
  const mainContents = { mainFrame };
  const noteContents = { mainFrame: { id: "note-frame" } };
  const calls = [];
  let readyResult = true;
  let failureReason = "note-unavailable";

  const noteWindows = {
    list: () => ["memo_1"],
    open: (memoId) => { calls.push(["open", memoId]); return { memoId, opened: true }; },
    waitUntilReady: async () => readyResult,
    failureReason: () => failureReason,
    focus: (memoId) => { calls.push(["focus", memoId]); return true; },
    markReady: (sender) => calls.push(["markReady", sender]),
    fail: (sender, reason) => calls.push(["fail", sender, reason]),
    sendTo: (memoId, channel, update) => calls.push(["sendTo", memoId, channel, update]),
    markListening: (sender) => calls.push(["markListening", sender]),
    resolveClose: (sender, allowed) => calls.push(["resolveClose", sender, allowed]),
    memoIdForContents: (sender) => (sender === noteContents ? "memo_1" : null),
    isNoteWindowContents: (sender) => sender === noteContents,
  };

  registerNoteWindowIpc(
    {
      handle: (channel, fn) => handles.set(channel, fn),
      on: (channel, fn) => listeners.set(channel, fn),
    },
    {
      getMainWindow: () => ({ webContents: mainContents }),
      noteWindows,
      isAppRendererSender: (event) => event.sender === mainContents || event.sender === noteContents,
      showMainWindow: () => calls.push(["showMainWindow"]),
      sendDesktopCommand: (cmd) => calls.push(["command", cmd]),
    },
  );

  return {
    handles,
    listeners,
    mainEvent: { sender: mainContents, senderFrame: mainFrame },
    noteEvent: { sender: noteContents, senderFrame: noteContents.mainFrame },
    otherEvent: { sender: { mainFrame: {} }, senderFrame: {} },
    calls,
    setReadyResult: (value, reason = "note-unavailable") => { readyResult = value; failureReason = reason; },
  };
};

test("note window IPC enforces sender boundaries and forwards sync/open commands", async () => {
  const h = createHarness();

  expect(h.handles.get("desktop:note-windows")(h.otherEvent)).toEqual([]);
  expect(h.handles.get("desktop:note-windows")(h.mainEvent)).toEqual(["memo_1"]);

  await expect(h.handles.get("desktop:open-note-window")(h.otherEvent, "memo_1"))
    .rejects.toThrow("Note windows must be opened from the main window");
  await expect(h.handles.get("desktop:open-note-window")(h.mainEvent, "../bad"))
    .rejects.toThrow("Invalid note id");

  expect(await h.handles.get("desktop:open-note-window")(h.mainEvent, "memo_1"))
    .toEqual({ memoId: "memo_1", opened: true });

  h.setReadyResult(false, "note-unavailable");
  await expect(h.handles.get("desktop:open-note-window")(h.mainEvent, "memo_1"))
    .rejects.toThrow("note-window-failed:note-unavailable");

  h.listeners.get("desktop:note-window-sync")(h.mainEvent, "memo_1", { version: 2 });
  h.listeners.get("desktop:note-window-sync")(h.noteEvent, "memo_1", { version: 3 });
  h.listeners.get("desktop:note-window-saved")(h.noteEvent);

  expect(h.handles.get("desktop:open-memo-in-main-window")(h.mainEvent, "memo_2", "Intro")).toBe(false);
  expect(h.handles.get("desktop:open-memo-in-main-window")(h.noteEvent, "memo_2", "Section A / B")).toBe(true);

  expect(h.calls).toContainEqual(["sendTo", "memo_1", "desktop:note-window-sync", { version: 2 }]);
  expect(h.calls).not.toContainEqual(["sendTo", "memo_1", "desktop:note-window-sync", { version: 3 }]);
  expect(h.calls).toContainEqual(["command", "note-window-saved:memo_1"]);
  expect(h.calls).toContainEqual(["showMainWindow"]);
  expect(h.calls).toContainEqual(["command", "open-memo:memo_2#Section%20A%20%2F%20B"]);
});
