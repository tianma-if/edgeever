import { listImgBedChannels, testImgBedConnection, uploadImgBedImage } from "./imgbed.mjs";
import { createPicGoUploadQueue, testPicGoConnection, uploadPicGoImage } from "./picgo.mjs";

export const registerImageHostIpc = (
  ipcMain,
  {
    isAppRendererSender,
    getMainWindow,
    isNoteWindowContents,
    showMessageBox,
    testPicGoConnectionImpl = testPicGoConnection,
    testImgBedConnectionImpl = testImgBedConnection,
    listImgBedChannelsImpl = listImgBedChannels,
    uploadPicGoImageImpl = uploadPicGoImage,
    uploadImgBedImageImpl = uploadImgBedImage,
    createUploadQueue = createPicGoUploadQueue,
  },
) => {
  ipcMain.handle("desktop:picgo-test", (event, input) => {
    if (!isAppRendererSender(event)) throw new Error("PicGo requests must come from the main window");
    const target = input && typeof input === "object" ? input : { endpoint: input, serverKey: "" };
    return testPicGoConnectionImpl(target.endpoint, { serverKey: target.serverKey });
  });

  ipcMain.handle("desktop:imgbed-test", (event, input) => {
    if (!isAppRendererSender(event)) throw new Error("ImgBed requests must come from the main window");
    return testImgBedConnectionImpl(input && typeof input === "object" ? input : {});
  });

  ipcMain.handle("desktop:imgbed-channels", (event, input) => {
    if (!isAppRendererSender(event)) throw new Error("ImgBed requests must come from the main window");
    const target = input && typeof input === "object" ? input : {};
    // Only the address and token are needed; never forward other renderer fields.
    return listImgBedChannelsImpl({ endpoint: target.endpoint, token: target.token });
  });

  // Serialize uploads and error dialogs across rapid pastes and multi-image batches,
  // shared by PicGo and ImgBed so one failure dialog is shown at a time.
  const queueImageHostUpload = createUploadQueue({
    upload: (input) => (input.provider === "imgbed" ? uploadImgBedImageImpl(input) : uploadPicGoImageImpl(input)),
    isActive: () => {
      const mainWindow = getMainWindow();
      return Boolean(mainWindow && !mainWindow.webContents.isDestroyed());
    },
    chooseFailure: async (input) => {
      const copy = input.copy;
      const { response } = await showMessageBox(getMainWindow(), {
        type: "warning",
        title: copy.title,
        message: copy.message,
        detail: String(input.filename),
        buttons: [copy.retry, copy.fallback, copy.cancel],
        defaultId: 2,
        cancelId: 2,
        noLink: true,
      });
      return response;
    },
  });

  const isUploadSenderActive = (sender) => {
    if (sender.isDestroyed()) return false;
    return sender === getMainWindow()?.webContents || isNoteWindowContents(sender);
  };

  ipcMain.handle("desktop:picgo-upload", (event, input) => {
    if (!isAppRendererSender(event)) throw new Error("PicGo requests must come from the main window");
    const sender = event.sender;
    return queueImageHostUpload({ ...input, provider: "picgo" }, () => isUploadSenderActive(sender));
  });

  ipcMain.handle("desktop:imgbed-upload", (event, input) => {
    if (!isAppRendererSender(event)) throw new Error("ImgBed requests must come from the main window");
    const sender = event.sender;
    return queueImageHostUpload({ ...input, provider: "imgbed" }, () => isUploadSenderActive(sender));
  });
};
