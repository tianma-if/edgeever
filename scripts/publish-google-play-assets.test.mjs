import { describe, expect, test } from "bun:test";
import sharp from "sharp";
import {
  loadLocalPlayAssets,
  mergeAuthHeaders,
  parsePlayAssetArgs,
  syncGooglePlayStoreAssets,
  validatePlayGraphicBuffer,
} from "./publish-google-play-assets.mjs";

const solidPng = ({ alpha = false, height, width }) =>
  sharp({
    create: {
      background: alpha ? { alpha: 0.5, b: 120, g: 200, r: 20 } : { b: 120, g: 200, r: 20 },
      channels: alpha ? 4 : 3,
      height,
      width,
    },
  })
    .png()
    .toBuffer();

describe("publish-google-play-assets", () => {
  test("preserves Authorization when google-auth-library v11 returns a Web Headers instance", () => {
    const authHeaders = new Headers({ Authorization: "Bearer ya29.test-token" });
    const merged = mergeAuthHeaders(authHeaders, { "Content-Type": "application/json" });
    expect(merged.get("authorization")).toBe("Bearer ya29.test-token");
    expect(merged.get("content-type")).toBe("application/json");
  });

  test("parses CLI flags", () => {
    expect(parsePlayAssetArgs(["--dry-run", "--package-name", "org.edgeever.test"])).toMatchObject({
      dryRun: true,
      inspectOnly: false,
      packageName: "org.edgeever.test",
    });
    expect(parsePlayAssetArgs(["--inspect"])).toMatchObject({
      dryRun: true,
      inspectOnly: true,
    });
  });

  test("rejects alpha channels and >2:1 aspect ratio screenshots", async () => {
    const transparentIcon = await solidPng({ alpha: true, height: 512, width: 512 });
    await expect(
      validatePlayGraphicBuffer(transparentIcon, "icon.png", "icon"),
    ).rejects.toThrow("alpha channel");

    const tallShot = await solidPng({ height: 2340, width: 1080 });
    await expect(
      validatePlayGraphicBuffer(tallShot, "tall.png", "phoneScreenshots"),
    ).rejects.toThrow("2:1 max aspect ratio");

    const validShot = await solidPng({ height: 1920, width: 1080 });
    await expect(
      validatePlayGraphicBuffer(validShot, "ok.png", "phoneScreenshots"),
    ).resolves.toMatchObject({
      contentType: "image/png",
      height: 1920,
      width: 1080,
    });
  });

  test("validates current repository Play assets", async () => {
    const assets = await loadLocalPlayAssets();
    expect(assets.icon.width).toBe(512);
    expect(assets.icon.height).toBe(512);
    expect(assets.featureGraphic.width).toBe(1024);
    expect(assets.featureGraphic.height).toBe(500);
    expect(assets.screenshotsForLanguage("zh-CN").length).toBeGreaterThanOrEqual(2);
  });

  test("replaces phone and populated tablet screenshot slots across all active Play locales", async () => {
    const iconBuf = await solidPng({ height: 512, width: 512 });
    const featureBuf = await solidPng({ height: 500, width: 1024 });
    const zhBuf = await solidPng({ height: 1920, width: 1080 });
    const enBuf = await solidPng({ height: 1920, width: 1080 });

    const assets = {
      featureGraphic: { buffer: featureBuf, contentType: "image/png", filePath: "/a/feature-graphic.png" },
      icon: { buffer: iconBuf, contentType: "image/png", filePath: "/a/play-icon-512.png" },
      screenshotsForLanguage: (lang) =>
        lang.startsWith("zh")
          ? [
              { buffer: zhBuf, contentType: "image/png", filePath: "/a/phone-1-zh-1080x1920.png" },
              { buffer: zhBuf, contentType: "image/png", filePath: "/a/phone-2-zh-1080x1920.png" },
            ]
          : [
              { buffer: enBuf, contentType: "image/png", filePath: "/a/phone-1-en-1080x1920.png" },
              { buffer: enBuf, contentType: "image/png", filePath: "/a/phone-2-en-1080x1920.png" },
            ],
    };

    const calls = [];
    const authorizedFetch = async (url, init = {}) => {
      const u = new URL(url);
      const method = init.method ?? "GET";
      calls.push(`${method} ${u.pathname}${u.search}`);

      if (method === "POST" && u.pathname.endsWith("/edits")) {
        return new Response(JSON.stringify({ id: "edit-42" }), { status: 200 });
      }
      if (method === "GET" && u.pathname.endsWith("/listings")) {
        return new Response(
          JSON.stringify({
            listings: [{ language: "en-US" }, { language: "zh-CN" }],
          }),
          { status: 200 },
        );
      }
      if (method === "GET" && u.pathname.includes("/sevenInchScreenshots")) {
        return new Response(JSON.stringify({ images: [{ id: "old-tab-7" }] }), { status: 200 });
      }
      if (method === "GET" && u.pathname.includes("/tenInchScreenshots")) {
        return new Response(JSON.stringify({ images: [] }), { status: 200 });
      }
      if (method === "GET") {
        return new Response(JSON.stringify({ images: [{ id: "old-1" }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ image: { id: "new-1" } }), { status: 200 });
    };

    const result = await syncGooglePlayStoreAssets({
      assets,
      authorizedFetch,
      packageName: "org.edgeever.mobile",
    });

    expect(result.committed).toBe(true);
    expect(result.locales).toEqual([
      {
        createdListing: false,
        existingCounts: {
          featureGraphic: 1,
          icon: 1,
          phoneScreenshots: 1,
          sevenInchScreenshots: 1,
          tenInchScreenshots: 0,
        },
        language: "en-US",
        screenshotFiles: ["phone-1-en-1080x1920.png", "phone-2-en-1080x1920.png"],
        syncedListingCopy: false,
        updatedSlots: ["icon", "featureGraphic", "phoneScreenshots", "sevenInchScreenshots"],
      },
      {
        createdListing: false,
        existingCounts: {
          featureGraphic: 1,
          icon: 1,
          phoneScreenshots: 1,
          sevenInchScreenshots: 1,
          tenInchScreenshots: 0,
        },
        language: "zh-CN",
        screenshotFiles: ["phone-1-zh-1080x1920.png", "phone-2-zh-1080x1920.png"],
        syncedListingCopy: false,
        updatedSlots: ["icon", "featureGraphic", "phoneScreenshots", "sevenInchScreenshots"],
      },
    ]);
    expect(calls.slice(-2)).toEqual([
      "POST /androidpublisher/v3/applications/org.edgeever.mobile/edits/edit-42:validate",
      "POST /androidpublisher/v3/applications/org.edgeever.mobile/edits/edit-42:commit",
    ]);
  });
});
