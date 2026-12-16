import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { registerVideoResolveRoutes } from "./video-resolve-routes.ts";

const createTestApp = (publicNetworkFetch, authKind = "user") => {
  const app = new Hono();
  app.use("/api/v1/*", async (c, next) => {
    c.set("auth", {
      kind: authKind,
      actorType: authKind === "user" ? "user" : "api_token",
      actorId: "usr_1",
      username: "owner",
      displayName: "Owner",
      scopes: [],
      workspaceId: "ws_1",
      role: "owner",
    });
    c.env = { publicNetworkFetch };
    await next();
  });
  registerVideoResolveRoutes(app);
  return app;
};

describe("video short-link resolution route", () => {
  test("resolves a b23.tv redirect to a canonical Bilibili BV embed without following arbitrary hosts", async () => {
    const seen = [];
    const app = createTestApp(async (url, init) => {
      seen.push({ url, method: init.method, redirect: init.redirect });
      return new Response(null, {
        status: 302,
        headers: { location: "https://www.bilibili.com/video/BV1xx411c7xx?p=2&spm_id_from=333" },
      });
    });

    const response = await app.request("http://localhost/api/v1/video/resolve?url=https%3A%2F%2Fb23.tv%2Fabc123");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      resolvedUrl: "https://www.bilibili.com/video/BV1xx411c7xx?p=2&spm_id_from=333",
      embedUrl: "https://player.bilibili.com/player.html?bvid=BV1xx411c7xx&page=2&autoplay=0",
      provider: "bilibili",
    });
    expect(seen).toEqual([
      { url: "https://b23.tv/abc123", method: "HEAD", redirect: "manual" },
    ]);
  });

  test("rejects non-b23.tv URLs and non-user tokens", async () => {
    let called = false;
    const app = createTestApp(async () => {
      called = true;
      return new Response(null, { status: 404 });
    });

    const badHost = await app.request("http://localhost/api/v1/video/resolve?url=http%3A%2F%2F127.0.0.1%3A8080%2Fsecret");
    expect(badHost.status).toBe(400);
    expect(called).toBe(false);

    const tokenApp = createTestApp(async () => new Response(null, { status: 404 }), "api_token");
    const forbiddenResp = await tokenApp.request("http://localhost/api/v1/video/resolve?url=https%3A%2F%2Fb23.tv%2Fabc123");
    expect(forbiddenResp.status).toBe(403);
  });

  test("returns 422 when redirect does not target a valid Bilibili BV video", async () => {
    const app = createTestApp(async () => new Response(null, {
      status: 302,
      headers: { location: "https://evil.example.com/phishing" },
    }));
    const response = await app.request("http://localhost/api/v1/video/resolve?url=https%3A%2F%2Fb23.tv%2Fabc123");
    expect(response.status).toBe(422);
  });
});
