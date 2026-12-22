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

export const resolveDemoStartupNotebookId = ({
  demoMode,
  prefersChinese,
  notebooks,
}: {
  demoMode: boolean;
  prefersChinese: boolean;
  notebooks: ReadonlyArray<{ id: string; slug: string | null }>;
}): string | null => {
  if (!demoMode) return null;
  // Seeded demo notebooks exist only in Chinese and English (stored slugs/ids).
  const demoNotebook = prefersChinese
    ? { slug: "demo-features", id: "nb_demo_features" }
    : { slug: "feature-demos", id: "nb_demo_features_en" };
  const preferredNotebookId = notebooks.find((notebook) => notebook.slug === demoNotebook.slug)?.id
    ?? demoNotebook.id;
  return notebooks.some((notebook) => notebook.id === preferredNotebookId)
    ? preferredNotebookId
    : null;
};
