export const CLOUD_ENTITLEMENT_HEADER = "X-EdgeEver-Cloud-Entitlement";

const SESSION_AUTH_PATH = "/api/v1/auth/session";

export type MobileEntitlementObservation = {
  shouldRefresh: boolean;
  fingerprint: string | null;
};

export const extractRequestPathname = (input: Parameters<typeof fetch>[0]): string => {
  const raw = typeof input === "string"
    ? input
    : input instanceof URL
      ? input.href
      : input.url;
  try {
    return new URL(raw, "http://edgeever.local").pathname;
  } catch {
    return raw.split("?")[0] ?? "";
  }
};

export const createMobileCloudEntitlementTracker = () => {
  let activeScope: string | null = null;
  let lastFingerprint: string | null = null;

  return {
    syncScope({
      scope,
      persistedFingerprint,
    }: {
      scope: string | null;
      persistedFingerprint: string | null | undefined;
    }) {
      if (!scope) {
        activeScope = null;
        lastFingerprint = null;
        return;
      }
      const normalized = persistedFingerprint?.trim() || null;
      if (scope !== activeScope) {
        activeScope = scope;
        lastFingerprint = normalized;
      } else if (normalized && lastFingerprint === null) {
        lastFingerprint = normalized;
      }
    },

    observe({
      scope,
      pathname,
      headerValue,
      isCloudSession,
    }: {
      scope: string;
      pathname: string;
      headerValue: string | null | undefined;
      isCloudSession: boolean;
    }): MobileEntitlementObservation {
      const fingerprint = headerValue?.trim() || null;
      if (!fingerprint || !scope) {
        return { shouldRefresh: false, fingerprint: null };
      }

      if (scope !== activeScope) {
        activeScope = scope;
        lastFingerprint = fingerprint;
        if (pathname === SESSION_AUTH_PATH) {
          return { shouldRefresh: false, fingerprint };
        }
        return { shouldRefresh: isCloudSession, fingerprint };
      }

      if (pathname === SESSION_AUTH_PATH) {
        lastFingerprint = fingerprint;
        return { shouldRefresh: false, fingerprint };
      }

      if (lastFingerprint === null) {
        lastFingerprint = fingerprint;
        return { shouldRefresh: isCloudSession, fingerprint };
      }

      if (lastFingerprint === fingerprint) {
        return { shouldRefresh: false, fingerprint };
      }

      lastFingerprint = fingerprint;
      return { shouldRefresh: true, fingerprint };
    },

    getLastFingerprint(): string | null {
      return lastFingerprint;
    },

    reset() {
      activeScope = null;
      lastFingerprint = null;
    },
  };
};
