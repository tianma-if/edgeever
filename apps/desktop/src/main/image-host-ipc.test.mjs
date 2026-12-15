import { expect, test } from "bun:test";
import { registerImageHostIpc } from "./image-host-ipc.mjs";

test("image host IPC guards sender, narrows imgbed channel fields, and routes providers", async () => {
  const handles = new Map();
  const calls = [];
  const mainContents = { isDestroyed: () => false };
  const noteContents = { isDestroyed: () => false };
  const mainWindow = { webContents: mainContents };

  registerImageHostIpc(
    { handle: (channel, fn) => handles.set(channel, fn) },
    {
      isAppRendererSender: (event) => event.sender === mainContents || event.sender === noteContents,
      getMainWindow: () => mainWindow,
      isNoteWindowContents: (sender) => sender === noteContents,
      showMessageBox: async () => ({ response: 2 }),
      testPicGoConnectionImpl: (endpoint, opts) => ({ endpoint, ...opts }),
      testImgBedConnectionImpl: (input) => ({ tested: input }),
      listImgBedChannelsImpl: (input) => {
        calls.push(["channels", input]);
        return ["telegram"];
      },
      uploadPicGoImageImpl: async (input) => ({ ok: true, provider: "picgo", name: input.filename }),
      uploadImgBedImageImpl: async (input) => ({ ok: true, provider: "imgbed", name: input.filename }),
    },
  );

  const mainEvent = { sender: mainContents };
  const noteEvent = { sender: noteContents };
  const badEvent = { sender: { isDestroyed: () => false } };

  expect(() => handles.get("desktop:picgo-test")(badEvent, "http://127.0.0.1:36677"))
    .toThrow("PicGo requests must come from the main window");
  expect(() => handles.get("desktop:imgbed-test")(badEvent, {}))
    .toThrow("ImgBed requests must come from the main window");
  expect(() => handles.get("desktop:imgbed-channels")(badEvent, {}))
    .toThrow("ImgBed requests must come from the main window");

  expect(handles.get("desktop:picgo-test")(mainEvent, "http://127.0.0.1:36677"))
    .toEqual({ endpoint: "http://127.0.0.1:36677", serverKey: "" });
  expect(handles.get("desktop:imgbed-channels")(mainEvent, {
    endpoint: "https://img.example.com",
    token: "secret",
    extraField: "must-not-forward",
  })).toEqual(["telegram"]);
  expect(calls).toEqual([["channels", { endpoint: "https://img.example.com", token: "secret" }]]);

  expect(await handles.get("desktop:picgo-upload")(mainEvent, { filename: "a.png" }))
    .toEqual({ ok: true, provider: "picgo", name: "a.png" });
  expect(await handles.get("desktop:imgbed-upload")(noteEvent, { filename: "b.png" }))
    .toEqual({ ok: true, provider: "imgbed", name: "b.png" });
});
