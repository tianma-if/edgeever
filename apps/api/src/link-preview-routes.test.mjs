import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { registerLinkPreviewRoutes } from "./link-preview-routes.ts";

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
  registerLinkPreviewRoutes(app);
  return app;
};

describe("link preview route", () => {
  test("extracts OpenGraph, description, favicon, and cover image from HTML", async () => {
    const seen = [];
    const html = `<!doctype html><html><head>
      <title>Fallback Title</title>
      <meta property="og:title" content="EdgeEver &amp; Docs">
      <meta name="description" content="Local-first notes &amp; diagrams">
      <meta property="og:image" content="/assets/cover.png">
      <link rel="icon" href="/favicon.svg">
    </head><body></body></html>`;
    const app = createTestApp(async (url, init) => {
      seen.push({ url, redirect: init.redirect, credentials: init.credentials });
      return new Response(html, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    });

    const response = await app.request("http://localhost/api/v1/links/preview?url=https%3A%2F%2Fdocs.example.org%2Fguide");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      url: "https://docs.example.org/guide",
      title: "EdgeEver & Docs",
      description: "Local-first notes & diagrams",
      faviconUrl: "https://docs.example.org/favicon.svg",
      imageUrl: "https://docs.example.org/assets/cover.png",
      fallback: false,
    });
    expect(seen).toEqual([
      { url: "https://docs.example.org/guide", redirect: "manual", credentials: "omit" },
    ]);
  });

  test("blocks redirects targeting loopback or metadata IP addresses and degrades safely", async () => {
    const seen = [];
    const app = createTestApp(async (url) => {
      seen.push(url);
      return new Response(null, {
        status: 302,
        headers: { location: "https://127.0.0.1/internal" },
      });
    });

    const response = await app.request("http://localhost/api/v1/links/preview?url=https%3A%2F%2Fpublic.example.org%2Fgo");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      url: "https://public.example.org/go",
      title: "public.example.org",
      description: "",
      faviconUrl: "",
      imageUrl: "",
      fallback: true,
    });
    expect(seen).toEqual(["https://public.example.org/go"]);
  });

  test("degrades to domain-only fallback when upstream returns non-HTML or fails", async () => {
    const app = createTestApp(async () => new Response("%PDF-1.7", {
      status: 200,
      headers: { "content-type": "application/pdf" },
    }));

    const response = await app.request("http://localhost/api/v1/links/preview?url=https%3A%2F%2Fwww.example.org%2Fdoc.pdf");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      url: "https://www.example.org/doc.pdf",
      title: "example.org",
      description: "",
      faviconUrl: "",
      imageUrl: "",
      fallback: true,
    });
  });

  test("rejects invalid URLs and non-user tokens without outbound requests", async () => {
    let called = false;
    const app = createTestApp(async () => {
      called = true;
      return new Response("ok");
    });

    const badResp = await app.request("http://localhost/api/v1/links/preview?url=javascript%3Aalert(1)");
    expect(badResp.status).toBe(400);
    expect(called).toBe(false);

    const tokenApp = createTestApp(async () => new Response("ok"), "api_token");
    const forbiddenResp = await tokenApp.request("http://localhost/api/v1/links/preview?url=https%3A%2F%2Fdocs.example.org%2Fguide");
    expect(forbiddenResp.status).toBe(403);
  });
});
