import type { AnyExtension } from "@tiptap/core";
import { EdgeEverImage as Image, ImageAlignmentAttributes } from "./image-alignment";
import { ImageLinkAttributes } from "./image-link";
import { TaskList } from "@tiptap/extension-list";
import { EdgeEverTableKit as TableKit } from "./markdown-table";
import { Markdown } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { createEdgeEverDetailsExtensions } from "./details";
import { FileAttachment } from "./file-attachment";
import { ImageGallery } from "./image-gallery";
import { MergeDivider } from "./merge-divider";
import { LeeefExcerptTimestamps } from "./leeef-excerpt-timestamps";
import { PdfAttachment } from "./pdf-attachment";
import { PluginEmbed } from "./plugin-embed";
import { VideoEmbed } from "./video-embed";
import { EmbeddedCanvas } from "./embedded-canvas";
import { BookmarkCard } from "./bookmark-card";
import { EmptyExternalLink } from "./empty-external-link";
import { EdgeEverLink } from "./editor-link";
import { EdgeEverInlineMarkdownEdit } from "./inline-markdown-edit";
import { createEdgeEverTaskItem } from "./task-item-input";
import { MathCodeFence } from "./mathematics-markdown";
import { EdgeEverCodeBlockNode } from "./code-block";
import { createEdgeEverMarked } from "./markdown-options";
import { createEdgeEverTextStyleExtensions } from "./editor-text-style";

export type CreateEdgeEverDocumentExtensionsOptions = {
  mathematics: AnyExtension[];
  starterKit?: Parameters<typeof StarterKit.configure>[0];
  codeBlock?: AnyExtension | false;
  image?: AnyExtension | false;
  gallery?: AnyExtension | false;
  pdf?: AnyExtension | false;
  file?: AnyExtension | false;
  pluginEmbed?: AnyExtension | false;
  videoEmbed?: AnyExtension | false;
  embeddedCanvas?: AnyExtension | false;
  bookmarkCard?: AnyExtension | false;
  table?: Parameters<typeof TableKit.configure>[0];
  markdown?: boolean;
};

const withOptional = (value: AnyExtension | false | undefined, fallback: AnyExtension) => {
  if (value === false) return [];
  return [value ?? fallback];
};

/**
 * Document-schema TipTap extensions shared by Markdown codecs and editors.
 * Pass KaTeX math from `@edgeever/shared/mathematics` in browsers; Worker
 * codecs must keep using `createEdgeEverMarkdownMathematics()`.
 */
export const createEdgeEverDocumentExtensions = (
  options: CreateEdgeEverDocumentExtensionsOptions,
): AnyExtension[] => {
  const starterKitConfig = { ...options.starterKit, codeBlock: false as const };
  return [
    options.markdown
      ? StarterKit.configure({ ...starterKitConfig, link: false })
      : StarterKit.configure(starterKitConfig),
    ...createEdgeEverTextStyleExtensions(),
    ...withOptional(options.codeBlock, EdgeEverCodeBlockNode),
    ...(options.markdown ? [EdgeEverLink] : []),
    EmptyExternalLink,
  EdgeEverInlineMarkdownEdit,
  TaskList,
  createEdgeEverTaskItem(),
  options.table === undefined ? TableKit : TableKit.configure(options.table),
  ...withOptional(options.image, Image),
  ImageAlignmentAttributes,
  ImageLinkAttributes,
  ...withOptional(options.gallery, ImageGallery),
  ...withOptional(options.pdf, PdfAttachment),
  ...withOptional(options.file, FileAttachment),
  MergeDivider,
  LeeefExcerptTimestamps,
  ...createEdgeEverDetailsExtensions(),
  ...withOptional(options.pluginEmbed, PluginEmbed),
  ...withOptional(options.videoEmbed, VideoEmbed),
  ...withOptional(options.embeddedCanvas, EmbeddedCanvas),
  ...withOptional(options.bookmarkCard, BookmarkCard),
  ...options.mathematics,
  MathCodeFence,
  ...(options.markdown
    ? [Markdown.configure({ marked: createEdgeEverMarked(), markedOptions: { gfm: true } })]
    : []),
  ];
};
