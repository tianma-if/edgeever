import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { getPublicRawShareUrl, getPublicShareUrl } from "./ShareMemoDialog.tsx";

const source = readFileSync(new URL("./ShareMemoDialog.tsx", import.meta.url), "utf8").replace(/\r\n?/g, "\n");
const slugControlsSource = readFileSync(new URL("./ShareSlugControls.tsx", import.meta.url), "utf8");

describe("ShareMemoDialog raw markdown link support", () => {
  test("generates public share URLs, canonical /raw links, and .md compatibility", () => {
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
    try {
      delete globalThis.window;
      const url = getPublicShareUrl("my-custom-note");
      expect(url).toBe("/share/note/my-custom-note");
      expect(`${url}.md`).toBe("/share/note/my-custom-note.md");
      expect(getPublicRawShareUrl("my-custom-note")).toBe("/share/note/my-custom-note/raw");

      globalThis.window = { location: { origin: "https://notes.example.com" } };
      expect(getPublicShareUrl("我的笔记")).toBe(`https://notes.example.com/share/note/${encodeURIComponent("我的笔记")}`);
      expect(getPublicRawShareUrl("我的笔记")).toBe(`https://notes.example.com/share/note/${encodeURIComponent("我的笔记")}/raw`);
    } finally {
      if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
      else delete globalThis.window;
    }
  });

  test("renders compact raw markdown strip with copy button and i18n labels", () => {
    expect(source).toContain('t("sharing.markdownRawLabel")');
    expect(source).toContain('"sharing.copyMarkdownLink"');
    expect(source).toContain('disabled={Boolean(share.passwordProtected)}');
    expect(source).toContain('onClick={() => void copyValue("markdown", rawUrl)}');
  });

  test("renders open markdown button in actions footer when not password protected", () => {
    expect(source).toContain('t("sharing.openMarkdown")');
    expect(source).toContain('window.open(rawUrl, "_blank", "noopener,noreferrer")');
    expect(source).toContain('!share.passwordProtected');
  });

  test("shows the canonical note prefix for custom addresses", () => {
    expect(slugControlsSource).toContain('>/share/note/<');
    expect(slugControlsSource).not.toMatch(/>\/share\/<\/span>/);
  });

  test("switches compact hint text when password protection is active", () => {
    expect(source).toContain('share.passwordProtected\n                    ? t("sharing.markdownPasswordProtectedHint")\n                    : t("sharing.markdownHint")');
  });
});
