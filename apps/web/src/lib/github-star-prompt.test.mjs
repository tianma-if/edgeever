import { describe, expect, test } from "bun:test";
import {
  countUserMemos,
  GITHUB_REPOSITORY_URL,
  GITHUB_STAR_MILESTONE_THRESHOLD,
  GITHUB_STAR_PROMPT_DISMISSED_STORAGE_KEY,
  isExampleSeedNotebook,
  markGitHubStarPromptDismissed,
  readGitHubStarPromptDismissed,
  shouldShowGitHubStarMilestonePrompt,
} from "./github-star-prompt.ts";

describe("github star milestone prompt logic", () => {
  test("exports the official repository URL and 30-note milestone threshold", () => {
    expect(GITHUB_REPOSITORY_URL).toBe("https://github.com/tianma-if/edgeever");
    expect(GITHUB_STAR_MILESTONE_THRESHOLD).toBe(30);
  });

  test("counts real user memos while excluding seeded example notebooks", () => {
    const notebooks = [
      { id: "nb_inbox", slug: "inbox", memoCount: 12 },
      { id: "nb_work", slug: "work", memoCount: 18 },
      { id: "nb_demo_features", slug: "demo-features", memoCount: 7 },
      { id: "nb_demo_features_en", slug: "feature-demos", memoCount: 7 },
      { id: "nb_member_demo", slug: "demo-features", memoCount: 7 },
      { id: "nb_renamed_seed", slug: "renamed", memoCount: 5 },
      { id: "nb_negative", slug: "weird", memoCount: -4 },
      { id: "nb_nan", slug: "nan", memoCount: Number.NaN },
    ];

    expect(isExampleSeedNotebook({ id: "nb_demo_features", slug: "custom" })).toBe(true);
    expect(isExampleSeedNotebook({ id: "nb_custom", slug: "feature-demos" })).toBe(true);
    expect(isExampleSeedNotebook({ id: "nb_work", slug: "work" })).toBe(false);
    expect(countUserMemos(notebooks)).toBe(35);
  });

  test("only shows the sidebar prompt at or above 30 user memos outside demo, loading, collapsed, or dismissed states", () => {
    const base = {
      demoMode: false,
      isLoading: false,
      collapsed: false,
      dismissed: false,
      userMemoCount: 30,
    };

    expect(shouldShowGitHubStarMilestonePrompt(base)).toBe(true);
    expect(shouldShowGitHubStarMilestonePrompt({ ...base, userMemoCount: 29 })).toBe(false);
    expect(shouldShowGitHubStarMilestonePrompt({ ...base, demoMode: true })).toBe(false);
    expect(shouldShowGitHubStarMilestonePrompt({ ...base, isLoading: true })).toBe(false);
    expect(shouldShowGitHubStarMilestonePrompt({ ...base, collapsed: true })).toBe(false);
    expect(shouldShowGitHubStarMilestonePrompt({ ...base, dismissed: true })).toBe(false);
  });

  test("persists dismissal in storage and tolerates blocked storage", () => {
    const values = new Map();
    const memoryStorage = {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, value),
    };

    expect(readGitHubStarPromptDismissed(memoryStorage)).toBe(false);
    markGitHubStarPromptDismissed(memoryStorage);
    expect(values.get(GITHUB_STAR_PROMPT_DISMISSED_STORAGE_KEY)).toBe("true");
    expect(readGitHubStarPromptDismissed(memoryStorage)).toBe(true);

    const brokenStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readGitHubStarPromptDismissed(brokenStorage)).toBe(false);
    expect(() => markGitHubStarPromptDismissed(brokenStorage)).not.toThrow();
  });
});
