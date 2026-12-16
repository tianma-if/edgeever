export const GITHUB_REPOSITORY_URL = "https://github.com/tianma-if/edgeever";

export const GITHUB_STAR_MILESTONE_THRESHOLD = 30;

export const GITHUB_STAR_PROMPT_DISMISSED_STORAGE_KEY = "edgeever.github-star-prompt-dismissed.v1";

export const GITHUB_STAR_PROMPT_CHANGED_EVENT = "edgeever:github-star-prompt-changed";

const EXAMPLE_NOTEBOOK_SLUGS = new Set(["demo-features", "feature-demos"]);
const EXAMPLE_NOTEBOOK_IDS = new Set(["nb_demo_features", "nb_demo_features_en"]);

let sessionDismissed = false;

export type MemoCountNotebook = {
  id: string;
  slug?: string | null;
  memoCount: number;
};

export const isExampleSeedNotebook = (notebook: Pick<MemoCountNotebook, "id" | "slug">): boolean =>
  EXAMPLE_NOTEBOOK_IDS.has(notebook.id) || (typeof notebook.slug === "string" && EXAMPLE_NOTEBOOK_SLUGS.has(notebook.slug));

export const countUserMemos = (notebooks: ReadonlyArray<MemoCountNotebook>): number =>
  notebooks.reduce((total, notebook) => {
    if (isExampleSeedNotebook(notebook)) return total;
    if (!Number.isFinite(notebook.memoCount) || notebook.memoCount <= 0) return total;
    return total + Math.floor(notebook.memoCount);
  }, 0);

export const resolveStoredGitHubStarPromptDismissed = (stored: string | null): boolean =>
  stored === "true" || stored === "1";

export const readGitHubStarPromptDismissed = (
  storage?: Pick<Storage, "getItem"> | null,
): boolean => {
  if (storage !== undefined) {
    if (!storage) return false;
    try {
      return resolveStoredGitHubStarPromptDismissed(storage.getItem(GITHUB_STAR_PROMPT_DISMISSED_STORAGE_KEY));
    } catch {
      return false;
    }
  }
  if (sessionDismissed) return true;
  if (typeof window === "undefined") return false;
  try {
    return resolveStoredGitHubStarPromptDismissed(
      window.localStorage?.getItem(GITHUB_STAR_PROMPT_DISMISSED_STORAGE_KEY) ?? null,
    );
  } catch {
    return false;
  }
};

export const markGitHubStarPromptDismissed = (
  storage?: Pick<Storage, "setItem"> | null,
): void => {
  if (storage !== undefined) {
    try {
      storage?.setItem(GITHUB_STAR_PROMPT_DISMISSED_STORAGE_KEY, "true");
    } catch {
      // Storage unavailable.
    }
    return;
  }
  sessionDismissed = true;
  if (typeof window === "undefined") return;
  try {
    window.localStorage?.setItem(GITHUB_STAR_PROMPT_DISMISSED_STORAGE_KEY, "true");
  } catch {
    // Private mode / blocked storage — keep dismissed for the current session.
  }
  window.dispatchEvent(new CustomEvent(GITHUB_STAR_PROMPT_CHANGED_EVENT, { detail: true }));
};

export const subscribeGitHubStarPromptDismissed = (listener: () => void): (() => void) => {
  if (typeof window === "undefined") return () => {};
  const onCustomChange = () => listener();
  const onStorageChange = (event: StorageEvent) => {
    if (event.key === GITHUB_STAR_PROMPT_DISMISSED_STORAGE_KEY || event.key === null) {
      listener();
    }
  };
  window.addEventListener(GITHUB_STAR_PROMPT_CHANGED_EVENT, onCustomChange);
  window.addEventListener("storage", onStorageChange);
  return () => {
    window.removeEventListener(GITHUB_STAR_PROMPT_CHANGED_EVENT, onCustomChange);
    window.removeEventListener("storage", onStorageChange);
  };
};

export const shouldShowGitHubStarMilestonePrompt = ({
  demoMode,
  isLoading,
  collapsed,
  dismissed,
  userMemoCount,
}: {
  demoMode: boolean;
  isLoading: boolean;
  collapsed: boolean;
  dismissed: boolean;
  userMemoCount: number;
}): boolean =>
  !demoMode &&
  !isLoading &&
  !collapsed &&
  !dismissed &&
  userMemoCount >= GITHUB_STAR_MILESTONE_THRESHOLD;
