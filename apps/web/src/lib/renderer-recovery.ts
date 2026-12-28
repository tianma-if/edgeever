import { isChunkLoadError } from "./lazy-with-retry";

export const RENDERER_RECOVERY_STORAGE_KEY = "edgeever.renderer-recovery-required";

const NON_EDITOR_ROUTE_PREFIXES = [
  "/settings",
  "/plugins",
  "/templates",
  "/ai-prompts",
  "/execution-center",
  "/assets",
  "/tags",
  "/share",
  "/s",
  "/form",
  "/oauth",
  "/evernote-migration",
] as const;

const NOTEBOOK_SITE_ROUTE_PATTERN = /^\/notebooks\/[^/]+\/site(?:\/|$)/;

type RecoveryStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type RecoveryLocation = Pick<Location, "pathname" | "hash">;

const getBrowserStorage = (): RecoveryStorage | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

export const getCurrentRecoveryRoutePath = (
  location: RecoveryLocation | null = typeof window === "undefined" ? null : window.location,
): string => {
  if (!location) return "/";
  const hash = location.hash ?? "";
  if (hash.startsWith("#/")) {
    return hash.slice(1).split("?")[0] || "/";
  }
  return location.pathname || "/";
};

export const isNonEditorRoutePath = (pathname: string): boolean => {
  const normalized = pathname.trim() || "/";
  if (NOTEBOOK_SITE_ROUTE_PATTERN.test(normalized)) return true;
  return NON_EDITOR_ROUTE_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
};

export const shouldMarkRendererRecoveryForError = (
  error: unknown,
  pathname: string = getCurrentRecoveryRoutePath(),
): boolean => {
  if (isChunkLoadError(error)) return false;
  if (isNonEditorRoutePath(pathname)) return false;
  return true;
};

export const isRendererRecoveryRequired = (storage: RecoveryStorage | null = getBrowserStorage()) => {
  try {
    return storage?.getItem(RENDERER_RECOVERY_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
};

export const markRendererRecoveryRequired = (storage: RecoveryStorage | null = getBrowserStorage()) => {
  try {
    storage?.setItem(RENDERER_RECOVERY_STORAGE_KEY, "1");
  } catch {
    // Recovery must never turn a renderer failure into another failure.
  }
};

export const clearRendererRecoveryRequired = (storage: RecoveryStorage | null = getBrowserStorage()) => {
  try {
    storage?.removeItem(RENDERER_RECOVERY_STORAGE_KEY);
  } catch {
    // Restricted storage should not prevent the user from opening another note.
  }
};
