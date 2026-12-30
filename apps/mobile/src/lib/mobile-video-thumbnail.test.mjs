import { describe, expect, test } from "bun:test";
import { loadMobileVideoThumbnailDataUrl } from "./mobile-video-thumbnail.ts";

describe("loadMobileVideoThumbnailDataUrl", () => {
  test("ignores non-video or invalid targets", async () => {
    const nonVideo = JSON.stringify({
      filename: "notes.pdf",
      href: "/api/v1/resources/res_pdf/blob",
      kind: "attachment",
      resourceId: "res_pdf",
    });
    expect(await loadMobileVideoThumbnailDataUrl(null, nonVideo, { baseUrl: "https://notes.example.com" })).toBeNull();
    expect(await loadMobileVideoThumbnailDataUrl(null, "{bad json", { baseUrl: "https://notes.example.com" })).toBeNull();
  });

  test("returns cached JPEG data URL without invoking video extractor", async () => {
    let extractCalls = 0;
    const targetJson = JSON.stringify({
      filename: "clip.mp4",
      href: "/api/v1/resources/res_vid_cached/blob",
      kind: "attachment",
      mimeType: "video/mp4",
      resourceId: "res_vid_cached",
    });

    const result = await loadMobileVideoThumbnailDataUrl(
      null,
      targetJson,
      { baseUrl: "https://notes.example.com", token: "tok" },
      {
        inFlight: new Map(),
        diskCache: {
          readBase64: async (key) => (key === "res_vid_cached" ? "QUJD" : null),
          writeBase64: async () => undefined,
        },
        extractBase64: async () => {
          extractCalls += 1;
          return "WFlZ";
        },
      },
    );

    expect(result).toBe("data:image/jpeg;base64,QUJD");
    expect(extractCalls).toBe(0);
  });

  test("does not open remote videos to prefetch posters for sibling attachments", async () => {
    const opened = [];
    const deps = {
      diskCache: {
        readBase64: async () => null,
        writeBase64: async () => { throw new Error("unexpected write"); },
      },
      resolveSource: async (_, target) => ({
        uri: "https://notes.example.com" + target.href,
        fromCache: false,
      }),
      extractBase64: async (source) => {
        opened.push(source.uri);
        return null;
      },
    };
    const posters = await Promise.all(["res_a", "res_b"].map((resourceId) =>
      loadMobileVideoThumbnailDataUrl(null, {
        resourceId,
        kind: "attachment",
        filename: "demo.mp4",
        href: "/api/v1/resources/" + resourceId + "/blob",
      }, { baseUrl: "https://notes.example.com" }, deps)
    ));
    expect(posters).toEqual([null, null]);
    expect(opened).toEqual([]);
  });

  test("extracts, caches to disk, and deduplicates concurrent requests for the same resource", async () => {
    const written = new Map();
    let extractCalls = 0;
    let releaseExtract;
    const gate = new Promise((resolve) => {
      releaseExtract = resolve;
    });
    const inFlight = new Map();
    const targetJson = JSON.stringify({
      filename: "demo.mp4",
      href: "/api/v1/resources/res_vid_1/blob",
      kind: "attachment",
      mimeType: "video/mp4",
      resourceId: "res_vid_1",
    });
    const deps = {
      inFlight,
      diskCache: {
        readBase64: async (key) => written.get(key) ?? null,
        writeBase64: async (key, value) => {
          written.set(key, value);
        },
      },
      resolveSource: async () => ({
        uri: "file:///cache/res_vid_1.mp4",
        fromCache: true,
      }),
      extractBase64: async () => {
        extractCalls += 1;
        await gate;
        return "VEVTVA==";
      },
    };

    const p1 = loadMobileVideoThumbnailDataUrl(null, targetJson, { baseUrl: "https://notes.example.com", token: "tok" }, deps);
    const p2 = loadMobileVideoThumbnailDataUrl(null, targetJson, { baseUrl: "https://notes.example.com", token: "tok" }, deps);
    releaseExtract();

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe("data:image/jpeg;base64,VEVTVA==");
    expect(r2).toBe("data:image/jpeg;base64,VEVTVA==");
    expect(extractCalls).toBe(1);
    expect(written.get("res_vid_1")).toBe("VEVTVA==");
  });

  test("returns null gracefully when extraction fails", async () => {
    const targetJson = JSON.stringify({
      filename: "broken.mkv",
      href: "/api/v1/resources/res_vid_err/blob",
      kind: "attachment",
      resourceId: "res_vid_err",
    });
    const result = await loadMobileVideoThumbnailDataUrl(
      null,
      targetJson,
      { baseUrl: "https://notes.example.com" },
      {
        inFlight: new Map(),
        diskCache: {
          readBase64: async () => null,
          writeBase64: async () => undefined,
        },
        resolveSource: async () => ({
          uri: "file:///cache/res_vid_err.mp4",
          fromCache: true,
        }),
        extractBase64: async () => {
          throw new Error("Unsupported codec");
        },
      },
    );
    expect(result).toBeNull();
  });
});
