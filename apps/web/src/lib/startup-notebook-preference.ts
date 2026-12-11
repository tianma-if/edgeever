import { parseStartupNotebookPreference, startupNotebookStorageKeys, type StartupNotebookPreference } from "@edgeever/shared";

export const readStartupNotebookState = (scope: string) => {
  const keys = startupNotebookStorageKeys(scope);
  try {
    return {
      preference: parseStartupNotebookPreference(window.localStorage.getItem(keys.preference)),
      recent: window.localStorage.getItem(keys.recent) || null,
    };
  } catch {
    return { preference: parseStartupNotebookPreference(null), recent: null };
  }
};

export const saveStartupNotebookPreference = (scope: string, preference: StartupNotebookPreference) => {
  try {
    window.localStorage.setItem(startupNotebookStorageKeys(scope).preference, JSON.stringify(preference));
    return true;
  } catch {
    return false;
  }
};

export const rememberWorkspaceNotebook = (scope: string, notebookId: string | null) => {
  try {
    window.localStorage.setItem(startupNotebookStorageKeys(scope).recent, notebookId ?? "");
  } catch {
    // The current selection remains usable without local storage.
  }
};
