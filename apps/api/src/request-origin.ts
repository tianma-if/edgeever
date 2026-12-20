import type { AppContext } from "./api-context";

const firstForwardedProto = (headerValue: string | undefined): string | null => {
  const firstHop = headerValue?.split(",", 1)[0]?.trim().toLowerCase();
  return firstHop || null;
};

const firstRfc7239Proto = (headerValue: string | undefined): string | null => {
  const firstEntry = headerValue?.split(",", 1)[0];
  if (!firstEntry) return null;
  for (const part of firstEntry.split(";")) {
    const separatorIndex = part.indexOf("=");
    if (separatorIndex === -1) continue;
    const key = part.slice(0, separatorIndex).trim().toLowerCase();
    if (key !== "proto") continue;
    const value = part.slice(separatorIndex + 1).trim().replace(/^"(.*)"$/, "$1").toLowerCase();
    return value || null;
  }
  return null;
};

/**
 * Resolves the client-facing origin for generated resource transfer URLs.
 * Behind a TLS-terminating reverse proxy, upgrades http: to https: on the
 * same Host when X-Forwarded-Proto or Forwarded indicates https, without
 * downgrading https: or trusting unvalidated forwarded host headers.
 */
export const resolvePublicRequestOrigin = (context: AppContext): string => {
  const url = new URL(context.req.url);
  if (url.protocol === "http:") {
    const forwardedProto =
      firstForwardedProto(context.req.header("X-Forwarded-Proto"))
      ?? firstRfc7239Proto(context.req.header("Forwarded"));
    if (forwardedProto === "https") {
      url.protocol = "https:";
    }
  }
  return url.origin;
};
