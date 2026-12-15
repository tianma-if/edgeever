import type { Hono } from "hono";
import { isBilibiliShortVideoUrl, parseExternalVideoUrl } from "@edgeever/shared";
import type { AppEnv } from "./api-context";
import { apiError } from "./http-errors";
import { requireUser } from "./request-auth";

const SHORT_URL_TIMEOUT_MS = 4_000;

export const resolveBilibiliShortUrl = async (
  rawUrl: string,
  fetchImpl: (input: string, init: RequestInit) => Promise<Response>,
) => {
  if (!isBilibiliShortVideoUrl(rawUrl)) return null;
  const parsed = parseExternalVideoUrl(rawUrl);
  if (!parsed) return null;

  const targetUrl = parsed.sourceUrl;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SHORT_URL_TIMEOUT_MS);
  try {
    let response = await fetchImpl(targetUrl, {
      method: "HEAD",
      redirect: "manual",
      signal: controller.signal,
    });
    if (response.status === 405) {
      response = await fetchImpl(targetUrl, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
      });
    }
    const location = response.headers.get("location");
    if (!location) return null;
    const resolvedCandidate = new URL(location, targetUrl).toString();
    const resolved = parseExternalVideoUrl(resolvedCandidate);
    if (!resolved || resolved.isShortLink || resolved.provider !== "bilibili" || !resolved.embedUrl) {
      return null;
    }
    return {
      resolvedUrl: resolved.sourceUrl,
      embedUrl: resolved.embedUrl,
      provider: resolved.provider,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

export const registerVideoResolveRoutes = (app: Hono<AppEnv>) => {
  app.get("/api/v1/video/resolve", async (c) => {
    const authError = requireUser(c);
    if (authError) return authError;

    const rawUrl = c.req.query("url") ?? "";
    if (!isBilibiliShortVideoUrl(rawUrl)) {
      return apiError(c, "invalid_video_short_url", "Only b23.tv video short links can be resolved.", 400);
    }

    const transport = c.env.publicNetworkFetch ?? ((input: string, init: RequestInit) => fetch(input, init));
    const resolved = await resolveBilibiliShortUrl(rawUrl, transport);
    if (!resolved) {
      return apiError(c, "video_short_url_unresolved", "Could not resolve this short video link.", 422);
    }
    return c.json(resolved);
  });
};
