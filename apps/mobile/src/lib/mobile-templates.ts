import { renderTemplateTitle, type MemoTemplate, type RenderTemplateTitleOptions } from "@edgeever/shared/mobile-native";
import type { MemoTemplateGalleryEntry } from "@edgeever/shared/memo-template-gallery";

export type MobileCreateMemoSeed = {
  title: string;
  contentMarkdown: string;
  tagsText: string;
};

export type MobileSelectableTemplate = {
  id: string;
  name: string;
  description: string;
  title: string;
  contentMarkdown: string;
  tags: string[];
};

export const toMobileSelectableTemplate = (
  template: MemoTemplate,
): MobileSelectableTemplate => {
  return {
    id: template.id,
    name: template.name,
    description: template.description ?? "",
    title: template.title ?? template.name,
    contentMarkdown: template.contentMarkdown,
    tags: template.tags,
  };
};

export const galleryEntryToMobileSelectableTemplate = (
  entry: MemoTemplateGalleryEntry,
): MobileSelectableTemplate => ({
  id: `gallery:${entry.key}`,
  name: entry.name,
  description: entry.description,
  title: entry.title,
  contentMarkdown: entry.contentMarkdown,
  tags: entry.tags,
});

export const mobileTemplateToCreateSeed = (
  template: MobileSelectableTemplate,
  options: Omit<RenderTemplateTitleOptions, "templateName"> = {},
): MobileCreateMemoSeed => ({
  title: renderTemplateTitle(template.title, {
    ...options,
    templateName: template.name,
  }),
  contentMarkdown: template.contentMarkdown,
  tagsText: template.tags.join(", "),
});

export const createMemoSeedHasContent = (seed: Pick<MobileCreateMemoSeed, "title" | "contentMarkdown" | "tagsText">) =>
  Boolean(seed.title.trim() || seed.contentMarkdown.trim() || seed.tagsText.trim());
