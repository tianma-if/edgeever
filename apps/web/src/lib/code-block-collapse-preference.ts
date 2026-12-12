import { useSyncExternalStore } from "react";

export const CODE_BLOCK_COLLAPSE_STORAGE_KEY = "edgeever.editor.codeBlocksCollapsedByDefault";

export const CODE_BLOCK_COLLAPSE_CHANGED_EVENT = "edgeever:code-block-collapse-changed";

// Long code blocks start collapsed unless the reader turned this off.
export const resolveStoredCodeBlockCollapsePreference = (stored: string | null): boolean =>
  stored !== "false";

// Holds the choice while localStorage rejects writes, so the toggle still works
// for the rest of this page session.
let unsavedPreference: boolean | null = null;

export const readCodeBlockCollapsePreference = (): boolean => {
  if (unsavedPreference !== null) return unsavedPreference;
  if (typeof window === "undefined") return true;
  try {
    return resolveStoredCodeBlockCollapsePreference(
      window.localStorage?.getItem(CODE_BLOCK_COLLAPSE_STORAGE_KEY) ?? null,
    );
  } catch {
    return true;
  }
};

export const writeCodeBlockCollapsePreference = (enabled: boolean) => {
  if (typeof window === "undefined") return;
  try {
    window.localStorage?.setItem(CODE_BLOCK_COLLAPSE_STORAGE_KEY, enabled ? "true" : "false");
    unsavedPreference = null;
  } catch {
    // Private mode / blocked storage — keep the choice in memory for this session.
    unsavedPreference = enabled;
  }
  window.dispatchEvent(
    new CustomEvent(CODE_BLOCK_COLLAPSE_CHANGED_EVENT, { detail: enabled }),
  );
};

const subscribe = (onChange: () => void) => {
  const handleStorage = (event: StorageEvent) => {
    if (event.key === CODE_BLOCK_COLLAPSE_STORAGE_KEY) onChange();
  };
  window.addEventListener(CODE_BLOCK_COLLAPSE_CHANGED_EVENT, onChange);
  window.addEventListener("storage", handleStorage);
  return () => {
    window.removeEventListener(CODE_BLOCK_COLLAPSE_CHANGED_EVENT, onChange);
    window.removeEventListener("storage", handleStorage);
  };
};

export const useCodeBlockCollapsePreference = () =>
  useSyncExternalStore(subscribe, readCodeBlockCollapsePreference, () => true);
