const TRANSIENT_DEV_ERROR_CODES = new Set([
  -100, // ERR_CONNECTION_CLOSED
  -101, // ERR_CONNECTION_RESET
  -102, // ERR_CONNECTION_REFUSED
  -104, // ERR_CONNECTION_FAILED
  -324, // ERR_EMPTY_RESPONSE
]);

export const DEFAULT_DEV_LOAD_RETRY_DELAYS_MS = [500, 1000, 1500, 2000];

const isLocalHttpUrl = (value) => {
  if (typeof value !== "string" || !value) return false;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "http:") return false;
    return parsed.hostname === "127.0.0.1"
      || parsed.hostname === "localhost"
      || parsed.hostname === "[::1]";
  } catch {
    return false;
  }
};

export const isTransientDevLoadError = ({ errorCode, validatedURL, entryUrl, isDevServer = false }) => {
  if (!isDevServer) return false;
  if (!TRANSIENT_DEV_ERROR_CODES.has(errorCode)) return false;
  return isLocalHttpUrl(validatedURL) || isLocalHttpUrl(entryUrl);
};

export const resolveReloadTargetUrl = ({ validatedURL, entryUrl, isAllowedAppNavigation }) => {
  if (
    typeof validatedURL === "string"
    && validatedURL.length > 0
    && typeof isAllowedAppNavigation === "function"
    && isAllowedAppNavigation(validatedURL, entryUrl)
  ) {
    return validatedURL;
  }
  return entryUrl;
};

export const createRendererLoadRecovery = ({
  isDevServer = () => false,
  getEntryUrl,
  isAllowedAppNavigation,
  isQuitting = () => false,
  reloadTarget,
  onRetryScheduled,
  onTerminalFailure,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  retryDelaysMs = DEFAULT_DEV_LOAD_RETRY_DELAYS_MS,
}) => {
  let retryTimer = null;
  let retryAttempt = 0;
  let currentLoadFailed = false;

  const clearRetryTimer = () => {
    if (retryTimer === null) return;
    clearTimer(retryTimer);
    retryTimer = null;
  };

  const cancel = () => {
    clearRetryTimer();
    retryAttempt = 0;
    currentLoadFailed = false;
  };

  return {
    cancel,
    noteLoadStart() {
      currentLoadFailed = false;
      clearRetryTimer();
    },
    noteLoadFinished() {
      // Chromium fires did-finish-load for its blank internal error page right
      // after did-fail-load; keep the retry state intact until a real load wins.
      if (currentLoadFailed) return;
      clearRetryTimer();
      retryAttempt = 0;
    },
    noteRendererReady() {
      cancel();
    },
    handleLoadFailure({ errorCode, errorDescription, validatedURL, isMainFrame }) {
      if (!isMainFrame || errorCode === -3 || isQuitting()) {
        return { action: "ignored" };
      }

      currentLoadFailed = true;
      const entryUrl = getEntryUrl();
      const targetUrl = resolveReloadTargetUrl({
        validatedURL,
        entryUrl,
        isAllowedAppNavigation,
      });

      if (
        isTransientDevLoadError({
          errorCode,
          validatedURL: targetUrl,
          entryUrl,
          isDevServer: Boolean(isDevServer()),
        })
        && retryAttempt < retryDelaysMs.length
      ) {
        const delayMs = retryDelaysMs[retryAttempt];
        retryAttempt += 1;
        clearRetryTimer();
        onRetryScheduled?.({
          attempt: retryAttempt,
          maxAttempts: retryDelaysMs.length,
          delayMs,
          targetUrl,
          errorCode,
          errorDescription,
        });
        retryTimer = setTimer(() => {
          retryTimer = null;
          if (isQuitting()) return;
          reloadTarget?.(targetUrl);
        }, delayMs);
        return { action: "retry", attempt: retryAttempt, delayMs, targetUrl };
      }

      clearRetryTimer();
      retryAttempt = 0;
      const failureDetails = {
        kind: "load-failed",
        errorCode,
        errorDescription,
        validatedURL: targetUrl,
      };
      onTerminalFailure?.(failureDetails);
      return { action: "terminal-failure", targetUrl };
    },
  };
};
