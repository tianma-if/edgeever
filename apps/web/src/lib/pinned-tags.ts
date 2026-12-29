import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { subscribeRepositoryMutations, type RepositoryMutationEvent } from "@/lib/repository-events";

const PINNED_TAGS_CHANGED_EVENT = "edgeever:pinned-tags-changed";

export const pinnedTagsStorageKey = (scope: string) => `edgeever.pinnedTags.${scope}`;

export const parsePinnedTags = (stored: string | null): string[] => {
  if (!stored) return [];
  try {
    const value: unknown = JSON.parse(stored);
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((tag): tag is string => typeof tag === "string" && tag.length > 0))];
  } catch {
    return [];
  }
};

export const togglePinnedTag = (pinned: string[], tag: string): string[] =>
  pinned.includes(tag) ? pinned.filter((name) => name !== tag) : [...pinned, tag];

export const movePinnedTag = (
  pinned: string[],
  tag: string,
  targetTag: string,
  position: "before" | "after",
): string[] => {
  if (tag === targetTag || !pinned.includes(tag) || !pinned.includes(targetTag)) return pinned;
  const next = pinned.filter((name) => name !== tag);
  next.splice(next.indexOf(targetTag) + (position === "after" ? 1 : 0), 0, tag);
  return next;
};

export const applyTagChangeToPins = (
  pinned: string[],
  { previousName, name, deleted }: { previousName?: string; name?: string; deleted?: boolean },
): string[] => {
  if (!previousName || !pinned.includes(previousName)) return pinned;
  if (deleted) return pinned.filter((tag) => tag !== previousName);
  if (!name) return pinned;
  return [...new Set(pinned.map((tag) => (tag === previousName ? name : tag)))];
};

// Counting tags reads every local note, so an autosave that keeps its tags must not trigger a recount.
export const changesTagCounts = (event: RepositoryMutationEvent): boolean =>
  event.type === "note.created"
  || event.type === "note.deleted"
  || event.type === "note.adopted"
  || (event.type === "note.updated" && !event.tagsUnchanged);

// Holds pins while localStorage rejects writes, so pinning still works for this page session.
const unsavedPins = new Map<string, string>();

const readStoredPins = (scope: string): string | null => {
  const unsaved = unsavedPins.get(scope);
  if (unsaved !== undefined) return unsaved;
  try {
    return window.localStorage.getItem(pinnedTagsStorageKey(scope));
  } catch {
    return null;
  }
};

export const readPinnedTags = (scope: string): string[] => parsePinnedTags(readStoredPins(scope));

export const writePinnedTags = (scope: string, pinned: string[]) => {
  const serialized = JSON.stringify(pinned);
  try {
    window.localStorage.setItem(pinnedTagsStorageKey(scope), serialized);
    unsavedPins.delete(scope);
  } catch {
    unsavedPins.set(scope, serialized);
  }
  window.dispatchEvent(new CustomEvent(PINNED_TAGS_CHANGED_EVENT));
};

const subscribe = (onChange: () => void) => {
  window.addEventListener(PINNED_TAGS_CHANGED_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(PINNED_TAGS_CHANGED_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
};

const SECTION_COLLAPSED_STORAGE_KEY = "edgeever.pinnedTagsSection.collapsed";
const SECTION_BELOW_NOTEBOOKS_STORAGE_KEY = "edgeever.pinnedTagsSection.belowNotebooks";

const readFlag = (key: string) => {
  try {
    return window.localStorage.getItem(key) === "true";
  } catch {
    return false;
  }
};

const useStoredFlag = (key: string) => {
  const [enabled, setEnabled] = useState(() => readFlag(key));
  const toggle = () => {
    setEnabled(!enabled);
    try {
      window.localStorage.setItem(key, enabled ? "false" : "true");
    } catch {
      // Private mode / blocked storage: the choice lasts for this page session.
    }
  };
  return [enabled, toggle] as const;
};

export const usePinnedTagsSection = () => {
  const [collapsed, toggleCollapsed] = useStoredFlag(SECTION_COLLAPSED_STORAGE_KEY);
  const [belowNotebooks, togglePlacement] = useStoredFlag(SECTION_BELOW_NOTEBOOKS_STORAGE_KEY);
  return { collapsed, toggleCollapsed, belowNotebooks, togglePlacement };
};

export type PinnedTagsSection = ReturnType<typeof usePinnedTagsSection>;

export const usePinnedTags = (preferenceScope: string, localDataScope: string) => {
  const queryClient = useQueryClient();
  const stored = useSyncExternalStore(subscribe, () => readStoredPins(preferenceScope), () => null);
  const pinnedTags = useMemo(() => parsePinnedTags(stored), [stored]);

  const onTogglePinnedTag = useCallback((tag: string) => {
    writePinnedTags(preferenceScope, togglePinnedTag(readPinnedTags(preferenceScope), tag));
  }, [preferenceScope]);

  const onMovePinnedTag = useCallback((tag: string, targetTag: string, position: "before" | "after") => {
    const current = readPinnedTags(preferenceScope);
    const next = movePinnedTag(current, tag, targetTag, position);
    if (next !== current) writePinnedTags(preferenceScope, next);
  }, [preferenceScope]);

  useEffect(() => subscribeRepositoryMutations(localDataScope, (event) => {
    if (changesTagCounts(event)) void queryClient.invalidateQueries({ queryKey: ["tags"] });
    if (event.type !== "tag.changed") return;
    const current = readPinnedTags(preferenceScope);
    const next = applyTagChangeToPins(current, event);
    if (next !== current) writePinnedTags(preferenceScope, next);
  }), [localDataScope, preferenceScope, queryClient]);

  return { pinnedTags, onTogglePinnedTag, onMovePinnedTag };
};
