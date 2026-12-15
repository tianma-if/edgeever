import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { zhCN } from "../../../../packages/shared/src/i18n/zh-CN.ts";
import { enUS } from "../../../../packages/shared/src/i18n/en-US.ts";
import { EditorTagPicker, EditorTagPickerAnchoredPanel } from "./EditorTagPicker.tsx";

const pickerSource = readFileSync(new URL("./EditorTagPicker.tsx", import.meta.url), "utf8");
const metadataRowSource = readFileSync(new URL("./MemoEditorMetadataRow.tsx", import.meta.url), "utf8");
const mobileEditorSource = readFileSync(new URL("./MobileStandaloneTiptapEditor.tsx", import.meta.url), "utf8");

async function createI18n(lng = "zh-CN") {
  const i18n = createInstance();
  await i18n.init({ lng, resources: { "zh-CN": { translation: zhCN }, "en-US": { translation: enUS } } });
  return i18n;
}

describe("EditorTagPicker anchored desktop/web popover", () => {
  test("renders the anchored tag input panel directly below the trigger without open/close animation classes", async () => {
    const i18n = await createI18n("zh-CN");
    const html = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(EditorTagPickerAnchoredPanel, {
          layout: { left: 320, top: 90, maxHeight: 440, placement: "below", width: 360 },
          query: "",
          normalizedQuery: "",
          exactMatch: false,
          selectedTags: ["工作"],
          visibleTags: [{ name: "工作", memoCount: 3 }, { name: "灵感", memoCount: 1 }],
          isLoading: false,
          onQueryChange: () => {},
          onCreateTag: () => {},
          onToggleTag: () => {},
          onClose: () => {},
        }),
      ),
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('data-editor-tag-picker-panel="anchored"');
    expect(html).toContain("left:320px");
    expect(html).toContain("top:90px");
    expect(html).toContain("width:360px");
    expect(html).toContain('type="submit"');
    expect(html).toContain("#工作");
    expect(html).toContain("#灵感");
    expect(html).not.toContain("animate-in");
    expect(html).not.toContain("animate-out");
    expect(html).not.toContain("zoom-in");
    expect(html).not.toContain("slide-in");
    expect(html).not.toContain("fade-in");
    expect(html).not.toContain("duration-200");
  });

  test("renders the trigger button with dialog popup semantics and aria-expanded", async () => {
    const i18n = await createI18n("zh-CN");
    const queryClient = new QueryClient();
    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          I18nextProvider,
          { i18n },
          createElement(EditorTagPicker, {
            contentMarkdown: "正文",
            disabled: false,
            loadTags: async () => ({ tags: [] }),
            title: "测试笔记",
            value: "",
            onChange: () => {},
          }),
        ),
      ),
    );

    expect(html).toContain("edgeever-editor-tag-trigger");
    expect(html).toContain('aria-label="选择笔记标签"');
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('aria-expanded="false"');
  });

  test("uses anchored presentation for desktop/web metadata row and preserves dialog presentation on standalone mobile editor", () => {
    expect(pickerSource).toContain("createPortal");
    expect(pickerSource).toContain("resolveEditorTagPickerPopoverLayout");
    expect(pickerSource).toContain("readAiSidebarSource() === \"local\"");
    expect(pickerSource).toContain("suggestTagsWithLocalAgent");
    expect(pickerSource).toContain('presentation = "anchored"');
    expect(pickerSource).not.toMatch(/<[a-z][^>]*\btitle=/);
    expect(metadataRowSource).toContain("<EditorTagPicker");
    expect(metadataRowSource).not.toContain('presentation="dialog"');
    expect(mobileEditorSource).toContain('presentation="dialog"');
  });
});
