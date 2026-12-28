import type { AuthSession } from "@edgeever/shared";

export const CLOUD_ENTITLEMENT_HEADER = "X-EdgeEver-Cloud-Entitlement";
export const CLOUD_ENTITLEMENT_CHANGED_EVENT = "edgeever:cloud-entitlement-changed";

export const BILLING_RETURN_WINDOW_MS = 15 * 60_000;
export const BILLING_RETURN_FOLLOWUP_DELAYS_MS = [3_000, 8_000] as const;
export const BILLING_RETURN_FOCUS_COALESCE_MS = 1_000;

const SESSION_AUTH_PATH = "/api/v1/auth/session";
const BILLING_RETURN_STORAGE_KEY = "edgeever.cloud-billing-return";

type PendingBillingReturn = {
  openedAt: number;
  baselineSignature: string | null;
};

export type CloudEntitlementObservation = {
  changed: boolean;
  fingerprint: string | null;
};

export const buildSessionEntitlementSignature = (
  session:
    | Pick<
        AuthSession,
        | "authenticated"
        | "cloud"
        | "storageQuotaBytes"
        | "readOnly"
        | "allowExternalObjectStorage"
        | "publicSharingEnabled"
      >
    | null
    | undefined,
): string | null => {
  if (!session?.authenticated || !session.cloud) return null;
  return [
    session.cloud.planCode?.trim().toLowerCase() ?? "",
    session.cloud.isTrial ? "1" : "0",
    session.cloud.isTrial && session.cloud.trialEndsAt ? session.cloud.trialEndsAt.trim() : "",
    session.storageQuotaBytes == null ? "" : String(session.storageQuotaBytes),
    session.readOnly ? "1" : "0",
    session.allowExternalObjectStorage === false ? "0" : "1",
    session.publicSharingEnabled === false ? "0" : "1",
  ].join("|");
};

const extractPathname = (url: string): string => {
  try {
    return new URL(url, "http://edgeever.local").pathname;
  } catch {
    return url.split("?")[0] ?? "";
  }
};

export const createCloudEntitlementTracker = () => {
  let lastScope: string | null = null;
  let lastFingerprint: string | null = null;

  return {
    observe({
      scope,
      pathname,
      headerValue,
    }: {
      scope: string;
      pathname: string;
      headerValue: string | null | undefined;
    }): CloudEntitlementObservation {
      const fingerprint = headerValue?.trim() || null;
      if (!fingerprint) return { changed: false, fingerprint: null };

      if (scope !== lastScope || lastFingerprint === null) {
        lastScope = scope;
        lastFingerprint = fingerprint;
        return { changed: false, fingerprint };
      }

      if (lastFingerprint === fingerprint) {
        return { changed: false, fingerprint };
      }

      lastFingerprint = fingerprint;
      if (pathname === SESSION_AUTH_PATH) {
        return { changed: false, fingerprint };
      }

      return { changed: true, fingerprint };
    },
    reset() {
      lastScope = null;
      lastFingerprint = null;
    },
  };
};

const defaultTracker = createCloudEntitlementTracker();

export const resetCloudEntitlementTracker = () => {
  defaultTracker.reset();
};

export const observeCloudEntitlementResponse = ({
  scope,
  url,
  response,
}: {
  scope: string;
  url: string;
  response: Pick<Response, "headers">;
}): CloudEntitlementObservation => {
  const headerValue = response.headers?.get?.(CLOUD_ENTITLEMENT_HEADER);
  const result = defaultTracker.observe({
    scope,
    pathname: extractPathname(url),
    headerValue,
  });
  if (result.changed && typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(CLOUD_ENTITLEMENT_CHANGED_EVENT, {
        detail: { fingerprint: result.fingerprint },
      }),
    );
  }
  return result;
};

let currentSessionSignature: string | null = null;
let pendingBillingReturnMemory: PendingBillingReturn | null = null;

const readStoredBillingReturn = (): PendingBillingReturn | null => {
  if (typeof window === "undefined") return pendingBillingReturnMemory;
  try {
    const raw = window.sessionStorage.getItem(BILLING_RETURN_STORAGE_KEY);
    if (!raw) return pendingBillingReturnMemory;
    const parsed = JSON.parse(raw) as Partial<PendingBillingReturn>;
    if (typeof parsed.openedAt === "number" && Number.isFinite(parsed.openedAt)) {
      return {
        openedAt: parsed.openedAt,
        baselineSignature: typeof parsed.baselineSignature === "string" ? parsed.baselineSignature : null,
      };
    }
  } catch {
    // Fall back to in-memory marker when sessionStorage is unavailable.
  }
  return pendingBillingReturnMemory;
};

const writeStoredBillingReturn = (value: PendingBillingReturn | null) => {
  pendingBillingReturnMemory = value;
  if (typeof window === "undefined") return;
  try {
    if (value) {
      window.sessionStorage.setItem(BILLING_RETURN_STORAGE_KEY, JSON.stringify(value));
    } else {
      window.sessionStorage.removeItem(BILLING_RETURN_STORAGE_KEY);
    }
  } catch {
    // In-memory marker still covers the current window.
  }
};

export const markCloudBillingReturnPending = (
  baselineSignature: string | null = currentSessionSignature,
  now: number = Date.now(),
) => {
  writeStoredBillingReturn({
    openedAt: now,
    baselineSignature,
  });
};

export const clearPendingCloudBillingReturn = () => {
  writeStoredBillingReturn(null);
};

export const getPendingCloudBillingReturn = (now: number = Date.now()): PendingBillingReturn | null => {
  const pending = readStoredBillingReturn();
  if (!pending) return null;
  if (now - pending.openedAt > BILLING_RETURN_WINDOW_MS || pending.openedAt > now + 60_000) {
    clearPendingCloudBillingReturn();
    return null;
  }
  return pending;
};

export const syncCloudEntitlementSessionSignature = (signature: string | null): boolean => {
  const previous = currentSessionSignature;
  currentSessionSignature = signature;

  const pending = readStoredBillingReturn();
  if (pending && signature !== null && pending.baselineSignature !== null && signature !== pending.baselineSignature) {
    clearPendingCloudBillingReturn();
  }

  return previous !== null && signature !== null && previous !== signature;
};

export const startCloudBillingReturnListener = ({
  onRefresh,
  isOffline = () => typeof navigator !== "undefined" && navigator.onLine === false,
  getVisibilityState = () => (typeof document === "undefined" ? "visible" : document.visibilityState),
  now = Date.now,
  followupDelaysMs = BILLING_RETURN_FOLLOWUP_DELAYS_MS,
  coalesceMs = BILLING_RETURN_FOCUS_COALESCE_MS,
  targetWindow = typeof window === "undefined" ? null : window,
  targetDocument = typeof document === "undefined" ? null : document,
  scheduleTimeout = (fn: () => void, ms: number) => window.setTimeout(fn, ms),
  cancelTimeout = (id: number) => window.clearTimeout(id),
}: {
  onRefresh: () => void;
  isOffline?: () => boolean;
  getVisibilityState?: () => DocumentVisibilityState;
  now?: () => number;
  followupDelaysMs?: readonly number[];
  coalesceMs?: number;
  targetWindow?: Pick<Window, "addEventListener" | "removeEventListener"> | null;
  targetDocument?: Pick<Document, "addEventListener" | "removeEventListener"> | null;
  scheduleTimeout?: (fn: () => void, ms: number) => number;
  cancelTimeout?: (id: number) => void;
}): (() => void) => {
  if (!targetWindow || !targetDocument) return () => undefined;

  let activeTimers: number[] = [];
  let lastTriggerAt = Number.NEGATIVE_INFINITY;

  const clearTimers = () => {
    for (const id of activeTimers) cancelTimeout(id);
    activeTimers = [];
  };

  const triggerReturnRefresh = () => {
    if (getVisibilityState() === "hidden" || isOffline()) return;
    const currentNow = now();
    const pending = getPendingCloudBillingReturn(currentNow);
    if (!pending) {
      clearTimers();
      return;
    }
    if (currentNow - lastTriggerAt < coalesceMs) return;
    lastTriggerAt = currentNow;

    clearTimers();
    onRefresh();

    for (const delay of followupDelaysMs) {
      const timerId = scheduleTimeout(() => {
        activeTimers = activeTimers.filter((id) => id !== timerId);
        if (getVisibilityState() === "hidden" || isOffline()) return;
        if (!getPendingCloudBillingReturn(now())) return;
        onRefresh();
      }, delay);
      activeTimers.push(timerId);
    }
  };

  const handleVisibilityChange = () => {
    if (getVisibilityState() === "hidden") {
      clearTimers();
      return;
    }
    triggerReturnRefresh();
  };

  targetWindow.addEventListener("focus", triggerReturnRefresh);
  targetWindow.addEventListener("pageshow", triggerReturnRefresh);
  targetDocument.addEventListener("visibilitychange", handleVisibilityChange);

  return () => {
    clearTimers();
    targetWindow.removeEventListener("focus", triggerReturnRefresh);
    targetWindow.removeEventListener("pageshow", triggerReturnRefresh);
    targetDocument.removeEventListener("visibilitychange", handleVisibilityChange);
  };
};
