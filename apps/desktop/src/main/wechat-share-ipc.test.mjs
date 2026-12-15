import { expect, test } from "bun:test";
import { registerWeChatShareIpc } from "./wechat-share-ipc.mjs";

test("wechat share IPC enforces sender checks and delegates import and setup actions", async () => {
  const handles = new Map();
  const calls = [];
  const mainFrame = { id: "main" };
  const mainContents = { mainFrame };
  let focused = true;
  const mainWindow = {
    webContents: mainContents,
    isFocused: () => focused,
    isDestroyed: () => false,
  };

  registerWeChatShareIpc(
    { handle: (channel, fn) => handles.set(channel, fn) },
    {
      wechatShare: () => ({
        readMedia: async (importId, mediaId) => ({ importId, mediaId }),
        finish: async (importId, success) => calls.push(["finish", importId, success]),
        retry: (importId) => ({ retried: importId }),
      }),
      macShareExtension: { platform: "darwin" },
      getMacShareExtensionRegistration: async () => { calls.push(["awaited-registration"]); },
      isAppRendererSender: (event) => event.sender === mainContents,
      getMainWindow: () => mainWindow,
      getUserDataPath: () => "/tmp/edgeever-user",
      openExternal: async (url) => calls.push(["openExternal", url]),
      getSystemVersion: () => "15.0",
      macShareExtensionStatusImpl: () => "ready",
      claimMacShareExtensionSetupImpl: (_ext, opts) => {
        calls.push(["claim", opts.markerPath, opts.canShow()]);
        return true;
      },
      hasMacShareExtensionImpl: () => true,
      macShareExtensionSettingsUrlImpl: (version) => `x-apple.systempreferences:extensions?v=${version}`,
    },
  );

  const mainEvent = { sender: mainContents, senderFrame: mainFrame };
  const otherEvent = { sender: { mainFrame: {} }, senderFrame: {} };

  expect(await handles.get("desktop:read-wechat-import-media")(mainEvent, "imp_1", "med_2"))
    .toEqual({ importId: "imp_1", mediaId: "med_2" });
  await handles.get("desktop:finish-wechat-import")(mainEvent, "imp_1", true);
  expect(handles.get("desktop:retry-wechat-import")(mainEvent, "imp_1")).toEqual({ retried: "imp_1" });

  expect(handles.get("desktop:wechat-share-extension-status")(otherEvent)).toBe("unavailable");
  expect(handles.get("desktop:wechat-share-extension-status")(mainEvent)).toBe("ready");

  expect(await handles.get("desktop:claim-wechat-share-setup")(otherEvent)).toBe(false);
  focused = false;
  expect(await handles.get("desktop:claim-wechat-share-setup")(mainEvent)).toBe(false);
  focused = true;
  expect(await handles.get("desktop:claim-wechat-share-setup")(mainEvent)).toBe(true);

  expect(await handles.get("desktop:open-wechat-share-settings")(otherEvent)).toBe(false);
  expect(await handles.get("desktop:open-wechat-share-settings")(mainEvent)).toBe(true);

  expect(calls).toEqual([
    ["finish", "imp_1", true],
    ["awaited-registration"],
    ["claim", "/tmp/edgeever-user/wechat-share-setup-shown", true],
    ["openExternal", "x-apple.systempreferences:extensions?v=15.0"],
  ]);
});
