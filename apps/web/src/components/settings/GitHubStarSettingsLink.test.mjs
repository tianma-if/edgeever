import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";

const starSettingsSource = readFileSync(new URL("./GitHubStarSettingsLink.tsx", import.meta.url), "utf8");
const repoLinkSource = readFileSync(new URL("../GitHubRepositoryLink.tsx", import.meta.url), "utf8");
const settingsPaneSource = readFileSync(new URL("../SettingsPane.tsx", import.meta.url), "utf8");
const milestoneCardSource = readFileSync(new URL("../SidebarStarMilestoneCard.tsx", import.meta.url), "utf8");
const notebookPaneSource = readFileSync(new URL("../NotebookPane.tsx", import.meta.url), "utf8");

describe("GitHub star settings entry and sidebar milestone integration", () => {
  test("routes settings link to the repository, dismisses sidebar prompt on click, and avoids native title", () => {
    expect(starSettingsSource).toContain("GITHUB_REPOSITORY_URL");
    expect(starSettingsSource).toContain('target="_blank"');
    expect(starSettingsSource).toContain('rel="noopener noreferrer"');
    expect(starSettingsSource).toContain("markGitHubStarPromptDismissed()");
    expect(starSettingsSource).not.toMatch(/\btitle=/);
  });

  test("renders in SettingsPane above FeedbackLink for desktop and mobile web layouts", () => {
    expect(settingsPaneSource.match(/<GitHubStarSettingsLink\s*\/>/g)).toHaveLength(2);
    expect(settingsPaneSource).toContain("<GitHubStarSettingsLink />\n                <FeedbackLink />");
  });

  test("updates GitHubRepositoryLink default tooltip to githubStar.tooltip with shadcn Tooltip", () => {
    expect(repoLinkSource).toContain('t("githubStar.tooltip")');
    expect(repoLinkSource).toContain("<TooltipTrigger asChild>");
    expect(repoLinkSource).not.toMatch(/\btitle=/);
  });

  test("wires SidebarStarMilestoneCard into NotebookPane with accessible dismiss controls and theme tokens", () => {
    expect(notebookPaneSource).toContain("<SidebarStarMilestoneCard");
    expect(milestoneCardSource).toContain("shouldShowGitHubStarMilestonePrompt");
    expect(milestoneCardSource).toContain("markGitHubStarPromptDismissed()");
    expect(milestoneCardSource).toContain("<TooltipTrigger asChild>");
    expect(milestoneCardSource).not.toMatch(/\btitle=/);
    expect(milestoneCardSource).not.toContain("dark:bg-slate-");
    expect(milestoneCardSource).not.toContain("dark:text-slate-");
  });

  test("provides githubStar translations across all shipped web locales", () => {
    const requiredKeys = [
      "githubStar:",
      "tooltip:",
      "settingsTitle:",
      "settingsSubtitle:",
      "milestoneTitle:",
      "milestoneDescription:",
      "milestoneAction:",
      "milestoneDismiss:",
    ];

    for (const locale of ["zh-CN", "zh-TW", "en-US", "ja", "de", "es", "fr", "pl", "ru"]) {
      const localeSource = readFileSync(new URL(`../../i18n/resources/${locale}.ts`, import.meta.url), "utf8");
      for (const key of requiredKeys) {
        expect(localeSource).toContain(key);
      }
    }
  });
});
