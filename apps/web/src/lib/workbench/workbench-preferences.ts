import { useCallback, useEffect, useState } from "react";
import {
  createDefaultWorkbenchPreferences,
  parseWorkbenchPreferences,
  workbenchPreferencesStorageKey,
  type WorkbenchPreferences,
} from "@edgeever/shared";

export const readWorkbenchPreferences = (scope: string): WorkbenchPreferences => {
  if (typeof window === "undefined") return createDefaultWorkbenchPreferences();
  try {
    return parseWorkbenchPreferences(window.localStorage.getItem(workbenchPreferencesStorageKey(scope)));
  } catch {
    return createDefaultWorkbenchPreferences();
  }
};

export const saveWorkbenchPreferences = (scope: string, preferences: WorkbenchPreferences): boolean => {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(workbenchPreferencesStorageKey(scope), JSON.stringify(preferences));
    return true;
  } catch {
    return false;
  }
};

export const useWorkbenchPreferences = (scope: string) => {
  const [preferences, setPreferences] = useState<WorkbenchPreferences>(() => readWorkbenchPreferences(scope));

  useEffect(() => {
    setPreferences(readWorkbenchPreferences(scope));
  }, [scope]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const storageKey = workbenchPreferencesStorageKey(scope);
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== storageKey) return;
      setPreferences(parseWorkbenchPreferences(event.newValue));
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [scope]);

  const updatePreferences = useCallback((updater: WorkbenchPreferences | ((current: WorkbenchPreferences) => WorkbenchPreferences)) => {
    setPreferences((current) => {
      const next = typeof updater === "function" ? updater(current) : updater;
      saveWorkbenchPreferences(scope, next);
      return next;
    });
  }, [scope]);

  const resetPreferences = useCallback(() => {
    const defaults = createDefaultWorkbenchPreferences();
    saveWorkbenchPreferences(scope, defaults);
    setPreferences(defaults);
  }, [scope]);

  return {
    preferences,
    updatePreferences,
    resetPreferences,
  };
};
