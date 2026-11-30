import { describe, expect, test } from "bun:test";
import { localizeMemoTemplateGalleryItem, MEMO_TEMPLATE_GALLERY } from "@edgeever/shared/memo-template-gallery";
import {
  createMemoSeedHasContent,
  galleryEntryToMobileSelectableTemplate,
  mobileTemplateToCreateSeed,
  toMobileSelectableTemplate,
} from "./mobile-templates";

describe("mobile-templates", () => {
  test("turns a gallery template into a create seed without saving it", () => {
    const entry = localizeMemoTemplateGalleryItem(MEMO_TEMPLATE_GALLERY[0], "pl");
    const selectable = galleryEntryToMobileSelectableTemplate(entry);

    expect(selectable.id).toBe("gallery:daily-journal");
    expect(mobileTemplateToCreateSeed(selectable)).toEqual({
      title: entry.title,
      contentMarkdown: entry.contentMarkdown,
      tagsText: "template, daily-journal",
    });
  });

  test("maps a persisted template to a selectable row", () => {
    const selectableSaved = toMobileSelectableTemplate(
      {
        id: "tpl_1",
        name: "我的周报",
        description: "团队周报",
        title: "【周报】",
        contentJson: { type: "doc", content: [] },
        contentMarkdown: "## 本周",
        tags: ["work", "weekly"],
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
      },
    );
    expect(selectableSaved.title).toBe("【周报】");
    expect(mobileTemplateToCreateSeed(selectableSaved)).toEqual({
      title: "【周报】",
      contentMarkdown: "## 本周",
      tagsText: "work, weekly",
    });
  });

  test("renders title placeholders when converting a template to a create seed", () => {
    const selectableSaved = toMobileSelectableTemplate({
      id: "tpl_vars",
      name: "每日反思",
      description: null,
      title: "{{date:YYYY/MM/DD}} {{weekday}} {{title}} 第 {{周次}} 周 {{unknown}}",
      contentJson: { type: "doc", content: [] },
      contentMarkdown: "",
      tags: [],
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    });

    expect(
      mobileTemplateToCreateSeed(selectableSaved, {
        now: new Date("2026-11-30T02:25:00.000Z"),
        locale: "zh-CN",
        timeZone: "Asia/Shanghai",
      }).title,
    ).toBe("2026/11/30 周一 每日反思 第 49 周 {{unknown}}");
  });

  test("detects whether a seed has user content", () => {
    expect(createMemoSeedHasContent({ title: "", contentMarkdown: "", tagsText: "" })).toBe(false);
    expect(createMemoSeedHasContent({ title: "a", contentMarkdown: "", tagsText: "" })).toBe(true);
    expect(createMemoSeedHasContent({ title: "", contentMarkdown: "x", tagsText: "" })).toBe(true);
    expect(createMemoSeedHasContent({ title: "", contentMarkdown: "", tagsText: "tag" })).toBe(true);
  });
});
