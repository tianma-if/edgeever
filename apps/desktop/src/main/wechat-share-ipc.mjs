import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  claimMacShareExtensionSetup,
  hasMacShareExtension,
  macShareExtensionSettingsUrl,
  macShareExtensionStatus,
} from "./share-extension-registration.mjs";

export const registerWeChatShareIpc = (
  ipcMain,
  {
    wechatShare,
    macShareExtension,
    getMacShareExtensionRegistration,
    isAppRendererSender,
    getMainWindow,
    getUserDataPath,
    openExternal,
    getSystemVersion,
    writeFileImpl = writeFile,
    macShareExtensionStatusImpl = macShareExtensionStatus,
    claimMacShareExtensionSetupImpl = claimMacShareExtensionSetup,
    hasMacShareExtensionImpl = hasMacShareExtension,
    macShareExtensionSettingsUrlImpl = macShareExtensionSettingsUrl,
  },
) => {
  ipcMain.handle("desktop:read-wechat-import-media", async (_event, importId, mediaId) => (
    wechatShare().readMedia(importId, mediaId)
  ));

  ipcMain.handle("desktop:finish-wechat-import", async (_event, importId, success) => {
    await wechatShare().finish(importId, success === true);
  });

  ipcMain.handle("desktop:retry-wechat-import", (_event, importId) => wechatShare().retry(importId));

  ipcMain.handle("desktop:wechat-share-extension-status", (event) => {
    if (!isAppRendererSender(event)) return "unavailable";
    return macShareExtensionStatusImpl(macShareExtension);
  });

  ipcMain.handle("desktop:claim-wechat-share-setup", async (event) => {
    const window = getMainWindow();
    if (event.sender !== window?.webContents || event.senderFrame !== event.sender.mainFrame) return false;
    if (!window.isFocused()) return false;
    await getMacShareExtensionRegistration?.();
    return claimMacShareExtensionSetupImpl(macShareExtension, {
      markerPath: join(getUserDataPath(), "wechat-share-setup-shown"),
      writeFile: writeFileImpl,
      canShow: () => !window.isDestroyed() && window.isFocused(),
    });
  });

  ipcMain.handle("desktop:open-wechat-share-settings", async (event) => {
    if (!isAppRendererSender(event) || !hasMacShareExtensionImpl(macShareExtension)) return false;
    await openExternal(macShareExtensionSettingsUrlImpl(getSystemVersion()));
    return true;
  });
};
