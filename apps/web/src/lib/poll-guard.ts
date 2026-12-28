import { ApiRequestError } from "@/lib/api";

const POLL_STOP_STATUSES = new Set([401, 402, 403, 410, 429]);

/**
 * Pause TanStack Query polling while the tab/window is hidden or once the server
 * has returned an auth, suspension, read-only, or rate-limit status.
 */
export const guardedPollInterval = (
  intervalMs: number,
  error?: unknown,
  options?: { hidden?: boolean },
): number | false => {
  const isHidden = options?.hidden ?? (typeof document !== "undefined" && document.hidden);
  if (isHidden) {
    return false;
  }
  if (error instanceof ApiRequestError && POLL_STOP_STATUSES.has(error.status)) {
    return false;
  }
  return intervalMs;
};
