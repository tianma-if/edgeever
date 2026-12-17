import type { Hono } from "hono";
import { parseExternalBookmarkUrl } from "@edgeever/shared";
import { fetchPublicLinkPreview } from "@edgeever/public-network/link-preview";
import type { AppEnv } from "./api-context";
import { apiError } from "./http-errors";
import { requireUser } from "./request-auth";

export const registerLinkPreviewRoutes = (app: Hono<AppEnv>) => {
  app.get("/api/v1/links/preview", async (c) => {
    const authError = requireUser(c);
    if (authError) return authError;

    const rawUrl = c.req.query("url") ?? "";
    const parsed = parseExternalBookmarkUrl(rawUrl);
    if (!parsed) {
      return apiError(c, "invalid_link_url", "Only public HTTP(S) URLs without credentials are supported.", 400);
    }

    const transport = c.env.publicNetworkFetch ?? ((input: string, init: RequestInit) => fetch(input, init));
    const preview = await fetchPublicLinkPreview(parsed.url, transport);
    return c.json(preview);
  });
};
