export const STARTUP_NOTEBOOK_MODES = ["all", "last", "specific"] as const;
export type StartupNotebookMode = typeof STARTUP_NOTEBOOK_MODES[number];

export type StartupNotebookPreference = {
  mode: StartupNotebookMode;
  notebookId: string | null;
};

export const startupNotebookStorageKeys = (scope: string) => {
  const prefix = `edgeever.startupNotebook:${scope}`;
  return { preference: `${prefix}:preference`, recent: `${prefix}:recent` };
};

export const parseStartupNotebookPreference = (raw: string | null): StartupNotebookPreference => {
  try {
    const value = raw ? JSON.parse(raw) : null;
    return {
      mode: value?.mode === "last" || value?.mode === "specific" ? value.mode : "all",
      notebookId: typeof value?.notebookId === "string" ? value.notebookId : null,
    };
  } catch {
    return { mode: "all", notebookId: null };
  }
};

export const getStartupNotebookTarget = (preference: StartupNotebookPreference, recent: string | null) =>
  preference.mode === "last" ? recent : preference.mode === "specific" ? preference.notebookId : null;

// undefined means a target is still awaiting catalog validation.
export const resolveStartupNotebook = (target: string | null, notebooks: ReadonlyArray<{ id: string }> | undefined) => {
  if (!target) return null;
  if (!notebooks) return undefined;
  return notebooks.some(({ id }) => id === target) ? target : null;
};

export const getRecentNotebookUpdate = (
  view: string,
  tag: string | null,
  selectedNotebook: { id: string } | null | undefined,
) => view === "notebook" && !tag ? selectedNotebook?.id : undefined;
