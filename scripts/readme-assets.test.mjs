import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";

const repositoryRoot = resolve(import.meta.dir, "..");
const readmes = [
  "README.md",
  "README.zh-CN.md",
  "docs/readme/README.zh-TW.md",
  "docs/readme/README.es.md",
  "docs/readme/README.de.md",
  "docs/readme/README.fr.md",
  "docs/readme/README.ja.md",
  "docs/readme/README.pl-PL.md",
  "docs/readme/README.ru.md",
  "docs/readme/README.vi.md",
  "docs/readme/README.ar.md",
];
const remoteSource = /^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i;

const localHtmlImageSources = (markdown) =>
  [...markdown.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)]
    .map((match) => match[1])
    .filter((source) => !remoteSource.test(source));

const localRelativeLinks = (markdown) => {
  const links = [];
  for (const match of markdown.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["'][^>]*>/gi)) {
    if (!remoteSource.test(match[1])) links.push(match[1]);
  }
  for (const match of markdown.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g)) {
    if (!remoteSource.test(match[1])) links.push(match[1]);
  }
  return links;
};

describe("README image assets and local links", () => {
  for (const readme of readmes) {
    test(`${readme} only references existing local image files`, () => {
      const readmePath = resolve(repositoryRoot, readme);
      const readmeDir = dirname(readmePath);
      const markdown = readFileSync(readmePath, "utf8");
      const sources = localHtmlImageSources(markdown);

      expect(sources.length).toBeGreaterThan(0);
      for (const source of sources) {
        const assetPath = resolve(readmeDir, decodeURIComponent(source));
        expect(existsSync(assetPath), `${readme}: missing ${source}`).toBe(true);
        expect(statSync(assetPath).isFile(), `${readme}: not a file ${source}`).toBe(true);
      }
    });

    test(`${readme} only references existing local linked files`, () => {
      const readmePath = resolve(repositoryRoot, readme);
      const readmeDir = dirname(readmePath);
      const markdown = readFileSync(readmePath, "utf8");
      const links = localRelativeLinks(markdown);

      expect(links.length).toBeGreaterThan(0);
      for (const link of links) {
        const target = link.split("#")[0];
        if (!target) continue;
        const targetPath = resolve(readmeDir, decodeURIComponent(target));
        expect(existsSync(targetPath), `${readme}: missing ${link}`).toBe(true);
        expect(statSync(targetPath).isFile(), `${readme}: not a file ${link}`).toBe(true);
      }
    });
  }
});
