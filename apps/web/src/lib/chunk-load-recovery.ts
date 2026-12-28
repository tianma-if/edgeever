export const CHUNK_LOAD_RECOVERY_STORAGE_KEY = "edgeever.chunk-load-recovery:v1";

const MAX_RECORDED_FAILURES = 20;

type RecoveryStorage = Pick<Storage, "getItem" | "setItem">;
type RecoveryTarget = Pick<Window, "addEventListener" | "removeEventListener">;

export type ChunkLoadRecoveryOptions = {
  target?: RecoveryTarget | null;
  storage?: RecoveryStorage | null;
  reload?: (() => void) | null;
  desktop?: boolean;
  isOnline?: () => boolean;
};

const readErrorMessage = (error: unknown) => {
  if (typeof error === "string") return error;
  if (!error || typeof error !== "object") return "";
  const message = (error as { message?: unknown }).message;
  return typeof message === "string" ? message : "";
};

export const extractFailedChunkUrl = (error: unknown) => {
  const message = readErrorMessage(error);
  const absolute = message.match(/https?:\/\/[^\s"'<>]+/i)?.[0];
  if (absolute) return absolute.replace(/[),.;]+$/, "");

  const relative = message.match(/(?:^|[\s:("'])((?:\/|\.{1,2}\/)?assets\/[^\s"'<>]+)/i)?.[1];
  return relative ?? null;
};

const recoveryKeyFor = (error: unknown) => {
  const url = extractFailedChunkUrl(error);
  if (url) return `url:${url}`;
  const message = readErrorMessage(error).trim();
  return message ? `error:${message}` : "error:unknown";
};

const getSessionStorage = (): RecoveryStorage | null => {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
};

const getWindowTarget = (): RecoveryTarget | null => {
  try {
    return typeof window === "undefined" ? null : window;
  } catch {
    return null;
  }
};

const reloadWindow = () => {
  try {
    window.location.reload();
  } catch {
    // The error boundary remains available if the browser blocks reloads.
  }
};

const isNavigatorOnline = () => {
  try {
    return typeof navigator === "undefined" || navigator.onLine !== false;
  } catch {
    return true;
  }
};

const readRecordedFailures = (storage: RecoveryStorage | null): string[] | null => {
  if (!storage) return null;

  let raw: string | null;
  try {
    raw = storage.getItem(CHUNK_LOAD_RECOVERY_STORAGE_KEY);
  } catch {
    return null;
  }

  if (!raw) return [];

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((value): value is string => typeof value === "string");
  } catch {
    return [];
  }
};

const recordFailure = (storage: RecoveryStorage | null, key: string) => {
  const failures = readRecordedFailures(storage);
  if (!storage || !failures || failures.includes(key)) return false;

  const next = [...failures, key];
  if (next.length > MAX_RECORDED_FAILURES) {
    next.splice(0, next.length - MAX_RECORDED_FAILURES);
  }

  try {
    storage.setItem(CHUNK_LOAD_RECOVERY_STORAGE_KEY, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
};

export const installChunkLoadRecovery = ({
  target = getWindowTarget(),
  storage = getSessionStorage(),
  reload = reloadWindow,
  desktop = false,
  isOnline = isNavigatorOnline,
}: ChunkLoadRecoveryOptions = {}) => {
  if (!target || !reload) return () => {};

  const locallyAttempted = new Set<string>();

  const handlePreloadError = (event: VitePreloadErrorEvent) => {
    if (desktop) return;

    try {
      if (!isOnline()) return;
    } catch {
      return;
    }

    const key = recoveryKeyFor(event.payload);
    if (locallyAttempted.has(key)) return;
    if (!recordFailure(storage, key)) return;

    locallyAttempted.add(key);
    event.preventDefault();
    reload();
  };

  target.addEventListener("vite:preloadError", handlePreloadError);
  return () => target.removeEventListener("vite:preloadError", handlePreloadError);
};
