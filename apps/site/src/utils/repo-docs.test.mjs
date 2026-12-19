import { describe, expect, test } from "bun:test";
import {
  buildAiPluginPrompt,
  postProcessDocHtml,
  prepareRepoDocForRaw,
  prepareRepoDocForSite,
  readRepoDocSource,
  REPO_DOCS,
  resolveRepoDocLink,
  rewriteMarkdownLinks,
} from "./repo-docs.ts";

describe("repo-docs single-source pipeline", () => {
  test("rewrites repo code links to GitHub blobs and internal doc links to site or raw paths", () => {
    expect(
      resolveRepoDocLink("../packages/plugin-api/src/index.ts", {
        repoFile: "docs/plugin-development.zh-CN.md",
        mode: "site",
      }),
    ).toBe("https://github.com/tianma-if/edgeever/blob/main/packages/plugin-api/src/index.ts");

    expect(
      resolveRepoDocLink("plugin-marketplace-policy.zh-CN.md", {
        repoFile: "docs/plugin-development.zh-CN.md",
        mode: "site",
      }),
    ).toBe("/docs/plugin-marketplace-policy/");

    expect(
      resolveRepoDocLink("plugin-marketplace-policy.md#open-source-requirements", {
        repoFile: "docs/plugin-development.md",
        mode: "raw",
      }),
    ).toBe("https://edgeever.org/en/docs/plugin-marketplace-policy.md#open-source-requirements");

    expect(
      resolveRepoDocLink("#anchor-only", {
        repoFile: "docs/plugin-development.md",
        mode: "site",
      }),
    ).toBe("#anchor-only");
  });

  test("preserves links inside fenced code blocks and inline code", () => {
    const sample = [
      "See [API](../packages/plugin-api/src/index.ts) and `[Keep](../ignored.ts)`.",
      "```md",
      "[CodeLink](../packages/plugin-api/src/index.ts)",
      "```",
    ].join("\n");

    const rewritten = rewriteMarkdownLinks(sample, {
      repoFile: "docs/plugin-development.md",
      mode: "site",
    });

    expect(rewritten).toContain(
      "See [API](https://github.com/tianma-if/edgeever/blob/main/packages/plugin-api/src/index.ts)",
    );
    expect(rewritten).toContain("`[Keep](../ignored.ts)`");
    expect(rewritten).toContain("[CodeLink](../packages/plugin-api/src/index.ts)");
  });

  test("loads all 4 repo docs, strips repo-only chrome for site pages, and rewrites links", () => {
    for (const [id, def] of Object.entries(REPO_DOCS)) {
      const rawSource = readRepoDocSource(id);
      const prepared = prepareRepoDocForSite(rawSource, { repoFile: def.repoFile });

      expect(prepared.title.length).toBeGreaterThan(4);
      expect(prepared.markdown.startsWith("# ")).toBe(false);
      expect(prepared.markdown).not.toMatch(/^\[(English|简体中文)\]\([^)]+\.md\)$/m);
      expect(prepared.markdown).not.toMatch(/^##\s+(目录|Table of Contents)$/m);
      expect(prepared.markdown).not.toContain("](../packages/");

      const rawOutput = prepareRepoDocForRaw(rawSource, { repoFile: def.repoFile });
      expect(rawOutput.startsWith("# ")).toBe(true);
      expect(rawOutput).not.toContain("](../packages/");
    }

    const zhPlugins = prepareRepoDocForSite(readRepoDocSource("plugins-zh"), {
      repoFile: REPO_DOCS["plugins-zh"].repoFile,
    });
    expect(zhPlugins.markdown).toContain("](/docs/plugin-marketplace-policy/)");
    expect(zhPlugins.markdown).toContain(
      "](https://github.com/tianma-if/edgeever/blob/main/packages/plugin-api/src/index.ts)",
    );

    const enPluginsRaw = prepareRepoDocForRaw(readRepoDocSource("plugins-en"), {
      repoFile: REPO_DOCS["plugins-en"].repoFile,
    });
    expect(enPluginsRaw).toContain("](https://edgeever.org/en/docs/plugin-marketplace-policy.md)");
  });

  test("converts GitHub alerts and wraps tables for horizontal scroll", () => {
    const html =
      '<blockquote>\n<p>[!NOTE]<br>\n<strong>Security model</strong>: trusted JS.</p>\n</blockquote>\n<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>';
    const processed = postProcessDocHtml(html, "en-US");

    expect(processed).toContain('class="doc-callout doc-callout-note"');
    expect(processed).toContain('<p class="doc-callout-title">Note</p>');
    expect(processed).toContain("<strong>Security model</strong>: trusted JS.");
    expect(processed).toContain('<div class="doc-table-wrap"><table>');
  });

  test("builds localized AI plugin prompts referencing raw markdown endpoints", () => {
    expect(buildAiPluginPrompt("zh-CN")).toContain("https://edgeever.org/docs/plugins.md");
    expect(buildAiPluginPrompt("en-US")).toContain("https://edgeever.org/en/docs/plugins.md");
  });
});
