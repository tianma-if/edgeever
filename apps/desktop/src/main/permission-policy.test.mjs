import { describe, expect, test } from "bun:test";
import { createPermissionRequestHandler } from "./permission-policy.mjs";

describe("desktop session permission policy", () => {
  const createContents = (url, destroyed = false) => ({
    getURL: () => url,
    isDestroyed: () => destroyed,
  });

  const check = ({
    permission = "fullscreen",
    rendererUrl = "edgeever-app://app/index.html",
    requestingUrl,
    isMainFrame = true,
    isApp = true,
    destroyed = false,
    contentsUrl = rendererUrl,
    mediaTypes,
    requestAudioAccess,
  }) => {
    const contents = createContents(contentsUrl, destroyed);
    const handler = createPermissionRequestHandler({
      isAppWebContents: (candidate) => isApp && candidate === contents,
      getRendererUrl: () => rendererUrl,
      requestAudioAccess,
    });
    let allowed;
    const details = {
      isMainFrame,
      ...(requestingUrl === undefined ? {} : { requestingUrl }),
      ...(mediaTypes === undefined ? {} : { mediaTypes }),
    };
    handler(contents, permission, (value) => { allowed = value; }, details);
    return allowed;
  };

  test("allows fullscreen for trusted main and note app renderer frames", () => {
    for (const rendererUrl of ["edgeever-app://app/index.html", "http://127.0.0.1:5173/", "file:///app/web/index.html"]) {
      expect(check({ rendererUrl, requestingUrl: `${rendererUrl}#/memo/note-1` })).toBe(true);
      expect(check({ rendererUrl, contentsUrl: `${rendererUrl}#/memo/note-1` })).toBe(true);
    }
  });

  test("allows audio-only media permission for trusted app main frames and rejects video or untrusted frames", async () => {
    expect(check({
      permission: "media",
      mediaTypes: ["audio"],
      requestingUrl: "edgeever-app://app/index.html",
    })).toBe(true);

    expect(check({ permission: "media", mediaTypes: ["video"], requestingUrl: "edgeever-app://app/index.html" })).toBe(false);
    expect(check({ permission: "media", mediaTypes: ["audio", "video"], requestingUrl: "edgeever-app://app/index.html" })).toBe(false);
    expect(check({ permission: "media", mediaTypes: [], requestingUrl: "edgeever-app://app/index.html" })).toBe(false);
    expect(check({ permission: "media", mediaTypes: ["audio"], isMainFrame: false, requestingUrl: "edgeever-app://app/index.html" })).toBe(false);
    expect(check({ permission: "media", mediaTypes: ["audio"], requestingUrl: "https://example.org/" })).toBe(false);

    const contents = createContents("edgeever-app://app/index.html");
    const runAsyncMedia = async (requestAudioAccess) => new Promise((resolve) => {
      const handler = createPermissionRequestHandler({
        isAppWebContents: (candidate) => candidate === contents,
        getRendererUrl: () => "edgeever-app://app/index.html",
        requestAudioAccess,
      });
      handler(contents, "media", resolve, { isMainFrame: true, requestingUrl: "edgeever-app://app/index.html", mediaTypes: ["audio"] });
    });
    expect(await runAsyncMedia(async () => true)).toBe(true);
    expect(await runAsyncMedia(async () => false)).toBe(false);
    expect(await runAsyncMedia(async () => { throw new Error("tcc failed"); })).toBe(false);
  });

  test("denies fullscreen for untrusted windows, subframes, destroyed contents, and foreign origins", () => {
    expect(check({ isApp: false, requestingUrl: "edgeever-app://app/index.html" })).toBe(false);
    expect(check({ destroyed: true, requestingUrl: "edgeever-app://app/index.html" })).toBe(false);
    expect(check({ isMainFrame: false, requestingUrl: "edgeever-app://app/index.html" })).toBe(false);
    for (const badUrl of [
      "https://example.org/",
      "edgeever-app://evil/index.html",
      "edgeever-resource://resource/html",
      "http://127.0.0.1:5173@evil.example/",
      "file:///etc/passwd",
      "about:blank",
      "data:text/html,<video></video>",
    ]) {
      expect(check({ requestingUrl: badUrl })).toBe(false);
      expect(check({ contentsUrl: badUrl })).toBe(false);
    }
  });

  test("keeps all non-fullscreen non-audio permissions denied even for trusted app main frames", () => {
    for (const permission of [
      "clipboard-read",
      "clipboard-sanitized-write",
      "media",
      "automatic-fullscreen",
      "notifications",
      "geolocation",
      "window-management",
    ]) {
      expect(check({ permission, requestingUrl: "edgeever-app://app/index.html" })).toBe(false);
    }
  });
});
