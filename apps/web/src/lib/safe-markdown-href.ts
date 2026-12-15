/** Attachment previews may leave the modal only for explicit external schemes. */
export const isSafeAssetMarkdownHref = (href: string | null | undefined) =>
  /^(?:https?:|mailto:)/i.test(href?.trim() ?? "");
