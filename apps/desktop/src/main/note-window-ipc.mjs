import { isValidNoteWindowMemoId } from "./note-windows.mjs";

export const registerNoteWindowIpc = (
  ipcMain,
  {
    getMainWindow,
    noteWindows,
    isAppRendererSender,
    showMainWindow,
    sendDesktopCommand,
  },
) => {
  const isMainWindowSender = (event) => event.sender === getMainWindow()?.webContents;
  const isMainWindowMainFrame = (event) => isMainWindowSender(event) && event.senderFrame === event.sender.mainFrame;

  ipcMain.handle("desktop:note-windows", (event) => (
    isMainWindowSender(event) ? noteWindows.list() : []
  ));

  ipcMain.handle("desktop:open-note-window", async (event, memoId) => {
    if (!isMainWindowMainFrame(event)) throw new Error("Note windows must be opened from the main window");
    if (!isValidNoteWindowMemoId(memoId)) throw new Error("Invalid note id");
    const result = noteWindows.open(memoId);
    // The handoff succeeds only once the new window shows the note.
    if (!await noteWindows.waitUntilReady(memoId)) {
      // The renderer tells "this note cannot be shown" apart from other failures.
      throw new Error(`note-window-failed:${noteWindows.failureReason(memoId) ?? "closed"}`);
    }
    return result;
  });

  ipcMain.handle("desktop:focus-note-window", (event, memoId) => (
    isMainWindowSender(event) && isValidNoteWindowMemoId(memoId) ? noteWindows.focus(memoId) : false
  ));

  ipcMain.on("desktop:note-window-ready", (event) => {
    if (isAppRendererSender(event)) noteWindows.markReady(event.sender);
  });

  ipcMain.on("desktop:note-window-load-failed", (event) => {
    if (isAppRendererSender(event)) noteWindows.fail(event.sender, "note-unavailable");
  });

  // The main window owns sync; it forwards results for a note to that note's window.
  ipcMain.on("desktop:note-window-sync", (event, memoId, update) => {
    if (!isMainWindowMainFrame(event)) return;
    if (isValidNoteWindowMemoId(memoId) && update && typeof update === "object") {
      noteWindows.sendTo(memoId, "desktop:note-window-sync", update);
    }
  });

  ipcMain.on("desktop:note-window-listening", (event) => {
    if (isAppRendererSender(event)) noteWindows.markListening(event.sender);
  });

  ipcMain.on("desktop:note-window-close-result", (event, allowed) => {
    if (isAppRendererSender(event)) noteWindows.resolveClose(event.sender, allowed === true);
  });

  ipcMain.on("desktop:note-window-saved", (event) => {
    const memoId = isAppRendererSender(event) ? noteWindows.memoIdForContents(event.sender) : null;
    if (memoId) sendDesktopCommand(`note-window-saved:${memoId}`);
  });

  ipcMain.handle("desktop:open-memo-in-main-window", (event, memoId, heading) => {
    if (!isAppRendererSender(event) || !noteWindows.isNoteWindowContents(event.sender) || !isValidNoteWindowMemoId(memoId)) return false;
    showMainWindow();
    const trimmedHeading = typeof heading === "string" ? heading.trim() : "";
    const command = trimmedHeading && trimmedHeading.length <= 512
      ? `open-memo:${memoId}#${encodeURIComponent(trimmedHeading)}`
      : `open-memo:${memoId}`;
    sendDesktopCommand(command);
    return true;
  });
};
