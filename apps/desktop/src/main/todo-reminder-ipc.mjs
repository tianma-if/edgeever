const MAX_TITLE_LENGTH = 120;
const MAX_BODY_LENGTH = 240;

const normalizeNotificationText = (value, maxLength) => {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxLength);
};

export const registerTodoReminderIpc = (
  ipcMain,
  {
    isAllowedSender,
    isValidMemoId,
    isSupported = () => false,
    createNotification,
    showMainWindow,
    sendCommand,
  },
) => {
  ipcMain.handle("desktop:show-todo-reminder", async (event, payload) => {
    if (!isAllowedSender(event)) {
      throw new Error("Todo reminders must come from the main window");
    }
    if (!payload || typeof payload !== "object") {
      throw new Error("Invalid todo reminder payload");
    }
    const title = normalizeNotificationText(payload.title, MAX_TITLE_LENGTH);
    const body = normalizeNotificationText(payload.body, MAX_BODY_LENGTH);
    if (!title || !body) {
      throw new Error("Todo reminder requires title and body");
    }
    const memoId = typeof payload.memoId === "string" && isValidMemoId(payload.memoId)
      ? payload.memoId
      : null;
    if (!isSupported()) return { shown: false };

    const notification = createNotification({ title, body });
    notification.on?.("click", () => {
      showMainWindow?.();
      if (memoId) sendCommand?.(`open-memo:${memoId}`);
    });
    notification.show();
    return { shown: true };
  });
};
