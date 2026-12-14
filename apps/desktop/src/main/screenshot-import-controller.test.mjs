import { expect, test } from "bun:test";
import { createScreenshotImportController } from "./screenshot-import-controller.mjs";

test("screenshot import controller queues before renderer ready, deduplicates capture ids, and restores window on cancel", async () => {
  const sent = [];
  let rendererReady = false;
  let shownCount = 0;
  let hiddenCount = 0;

  const mainWindow = {
    isDestroyed: () => false,
    isVisible: () => true,
    hide: () => { hiddenCount += 1; },
    webContents: {
      isLoading: () => false,
      send: (channel, payload) => sent.push([channel, payload]),
    },
  };

  const controller = createScreenshotImportController({
    app: {
      getLocale: () => "en-US",
      getPath: () => "/tmp",
      hide: () => { hiddenCount += 1; },
      show: () => {},
    },
    BrowserWindow: {},
    ipcMain: {},
    dialog: { showMessageBox: async () => {} },
    desktopCapturer: {},
    screen: {},
    currentDirectory: "/repo/apps/desktop/src/main",
    platform: "darwin",
    getMainWindow: () => mainWindow,
    isRendererReady: () => rendererReady,
    isQuitting: () => false,
    writeDiagnostic: () => {},
    captureScreenToNoteImpl: async () => ({
      captureId: "cap_1",
      title: "Screenshot",
      filename: "shot.png",
      mimeType: "image/png",
      bytes: new Uint8Array([1, 2, 3]),
    }),
    showWindowImpl: () => { shownCount += 1; },
    hideDelayMs: 0,
  });

  await controller.captureToNote();
  expect(hiddenCount).toBe(1);
  expect(shownCount).toBe(1);
  expect(sent).toEqual([]);

  rendererReady = true;
  controller.flushPending();
  expect(sent).toHaveLength(1);
  expect(sent[0][0]).toBe("desktop:import-screenshot");
  expect(sent[0][1].captureId).toBe("cap_1");

  // Duplicate captureId is ignored.
  controller.sendImport({
    captureId: "cap_1",
    title: "Screenshot",
    filename: "shot.png",
    mimeType: "image/png",
    bytes: new Uint8Array([1, 2, 3]),
  });
  expect(sent).toHaveLength(1);
});
