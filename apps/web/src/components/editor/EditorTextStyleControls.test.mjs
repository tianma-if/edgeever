import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { enUS } from "../../../../../packages/shared/src/i18n/en-US.ts";
import { TooltipProvider } from "../ui/tooltip.tsx";
import { EditorTextStyleControls, toBackgroundTint, toHexColor } from "./EditorTextStyleControls.tsx";

const source = readFileSync(new URL("./EditorTextStyleControls.tsx", import.meta.url), "utf8");

const render = async (props) => {
  const i18n = createInstance();
  await i18n.init({ lng: "en-US", resources: { "en-US": { translation: enUS } } });
  return renderToStaticMarkup(createElement(I18nextProvider, { i18n }, createElement(TooltipProvider, null,
    createElement(EditorTextStyleControls, { editor: null, disabled: false, ...props }))));
};

describe("editor text style entry", () => {
  test("is a single labeled toolbar button; the panel only opens on demand", async () => {
    const html = await render();
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain(`aria-label="${enUS.editorToolbar.textStyle}"`);
    expect(html).not.toContain("undefined");
  });

  test("stays disabled without an editor or while the note is read-only", async () => {
    expect((await render()).match(/ disabled=""/g)).toHaveLength(1);
    expect((await render({ disabled: true })).match(/ disabled=""/g)).toHaveLength(1);
  });

  test("is mounted once in the inline formatting group of the editor toolbar", () => {
    const toolbar = readFileSync(new URL("../EditorToolbar.tsx", import.meta.url), "utf8");
    expect(toolbar.match(/<EditorTextStyleControls editor=\{editor\} disabled=\{disabled\} \/>/g)).toHaveLength(1);
    expect(toolbar.indexOf("<EditorTextStyleControls")).toBeLessThan(toolbar.indexOf('t("editorToolbar.bulletList")'));
  });

  test("keeps the tool neutral charcoal with no green accents", () => {
    expect(source).not.toMatch(/(?:emerald|green)-\d|--brand-green|#16a06e|#10b981|#059669|#15803d/i);
    // Colors are user data applied inline, never as palette classes.
    expect(source).toContain("backgroundColor: snapshot.backgroundColor ?? snapshot.color ?? NEUTRAL_INDICATOR");
  });
});

describe("text style colors", () => {
  test("matches swatches for colors the browser rewrote to rgb()", () => {
    expect(toHexColor("#DC2626")).toBe("#dc2626");
    expect(toHexColor("rgb(220, 38, 38)")).toBe("#dc2626");
    expect(toHexColor("rgba(220, 38, 38, 0.25)")).toBe("#dc2626");
    expect(toHexColor("hsl(0 0 0)")).toBeNull();
    expect(toHexColor(null)).toBeNull();
  });

  test("stores backgrounds as translucent tints and text colors as picked", () => {
    expect(toBackgroundTint("#dc2626")).toBe("rgba(220, 38, 38, 0.25)");
    expect(toBackgroundTint("#6b7280")).toBe("rgba(107, 114, 128, 0.25)");
    expect(source).toContain("toValue={toBackgroundTint}");
  });
});

describe("external paste keeps its pre-text-style behavior", () => {
  test("both rich editors strip external inline text styles before parsing", () => {
    const call = "transformPastedHTML: (html) => wrapDetailsContentHtml(stripExternalTextStyleHtml(html)),";
    expect(readFileSync(new URL("./useEditorTiptapInstance.ts", import.meta.url), "utf8")).toContain(call);
    expect(readFileSync(new URL("../MobileStandaloneTiptapEditor.tsx", import.meta.url), "utf8")).toContain(call);
  });
});
