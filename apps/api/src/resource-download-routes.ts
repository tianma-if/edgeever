import type { Hono } from "hono";
import type { AppEnv } from "./api-context";
import { AppError } from "./app-error";
import { apiError } from "./http-errors";
import { consumeResourceDownload, RESOURCE_DOWNLOAD_PATH } from "./resource-download-service";

/**
 * Anonymous by design: the short-lived download token issued by
 * create_resource_download_url is the only credential, so MCP agents never put
 * their primary API token in a shell command. Mounted under /api/public,
 * outside the /api/v1 session middleware.
 */
export const registerPublicResourceDownloadRoutes = (app: Hono<AppEnv>) => {
  app.get(RESOURCE_DOWNLOAD_PATH, async (context) => {
    context.header("Cache-Control", "no-store");
    try {
      return await consumeResourceDownload(context, {
        authorization: context.req.header("Authorization"),
        rangeHeader: context.req.header("Range"),
      });
    } catch (error) {
      if (error instanceof AppError) {
        if (error.status === 401) context.header("WWW-Authenticate", 'Bearer error="invalid_token"');
        return apiError(context, error.code, error.message, error.status);
      }
      throw error;
    }
  });
};
