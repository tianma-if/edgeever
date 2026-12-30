import { FONT_IDS } from "./font-catalog";
import type { TiptapDoc, TiptapNode, TiptapTextNode } from "./content";
import type { PublicNoteProse } from "./note-prose";
import { parseMemoLinkHref, parseMemoLinkTarget } from "./note-links";
import type { NotebookSiteSettings } from "./notebook-site";
import { getImageLink } from "./image-link";
import { EMBEDDED_CANVAS_NODE_TYPE } from "./embedded-canvas";

export type MemoShare = {
  memoId: string;
  token: string;
  /** Owner-chosen public address. The token link keeps working alongside it. */
  slug: string | null;
  createdAt: string;
  updatedAt: string;
  passwordProtected: boolean;
  /** Independent standalone-page controls; both default to visible. */
  showUpdatedAt: boolean;
  showBranding: boolean;
  /** Plaintext is returned only immediately after the owner enables or regenerates a password. */
  password?: string;
  /** UTC instant after which the public link stops working; null never expires. Older servers omit it. */
  expiresAt?: string | null;
  /** Decided by the server when it answered; clients never compare expiry themselves. */
  expired?: boolean;
  /** Times the note content was served to a visitor, and when that last happened. */
  viewCount?: number;
  lastViewedAt?: string | null;
};

export { isValidMemoShareSlug, MEMO_SHARE_SLUG_MAX_LENGTH, MEMO_SHARE_SLUG_PATTERN, RESERVED_MEMO_SHARE_SLUGS } from "./share-slug";
export {
  isLegacyShareToken,
  isResolvableMemoShareSegment,
  publicNoteRawSharePath,
  publicNoteSharePath,
} from "./share-address";

/** Path segment for the public link: the custom address when set, otherwise the token. */
export const memoSharePathSegment = (share: Pick<MemoShare, "slug" | "token">) => share.slug ?? share.token;

export type ManagedMemoShare = MemoShare & {
  memoTitle: string | null;
  notebookId: string;
  notebookName: string | null;
};

export type NotebookShare = {
  siteSlug?: string | null;
  siteSettings?: NotebookSiteSettings;
  notebookId: string;
  notebookName: string;
  token: string;
  createdAt: string;
  updatedAt: string;
  passwordProtected: boolean;
  /** Returned only when enabling or regenerating the password. */
  password?: string;
};

export type PublicNotebookShare = {
  siteSlug?: string | null;
  settings?: NotebookSiteSettings;
  notebookId: string;
  name: string;
  notebooks: Array<{ id: string; parentId: string | null; name: string }>;
  memos: Array<{ id: string; notebookId: string; title: string | null }>;
  /** Optional abuse-report endpoint configured by the hosting operator (e.g. EdgeEver Cloud). */
  reportAbuseUrl?: string | null;
};

export type ShareBodyAccess = {
  resourceBasePath: string;
  memoUrls: Readonly<Record<string, string>>;
};

export const PUBLISHED_NOTE_BODY_FONTS = [
  "wenkai-screen", "neo-zhi-song", "source-serif", ...FONT_IDS,
] as const;

export type PublishedNoteBodyFont = (typeof PUBLISHED_NOTE_BODY_FONTS)[number];

export const parsePublishedNoteBodyFont = (
  value: unknown,
): PublishedNoteBodyFont | null =>
  typeof value === "string" &&
  (PUBLISHED_NOTE_BODY_FONTS as readonly string[]).includes(value)
    ? (value as PublishedNoteBodyFont)
    : null;

export type PublicMemoShare = {
  title: string | null;
  contentJson: TiptapDoc;
  contentMarkdown: string;
  tags: string[];
  updatedAt: string;
  memoShareTokens: Record<string, string>;
  /** Built-in face chosen by the author. Null keeps the system font and downloads nothing. */
  bodyFont: PublishedNoteBodyFont | null;
  /** Account reading settings for the article body. Column width stays on the author's editor. */
  prose: PublicNoteProse;
  /** Older servers and notebook shares may omit these; omission means visible. */
  showUpdatedAt?: boolean;
  showBranding?: boolean;
  /** Optional abuse-report endpoint configured by the hosting operator (e.g. EdgeEver Cloud). */
  reportAbuseUrl?: string | null;
  /** Total row count / truncation marker for large shared tables backed by paged query routes. */
  sharedTableRevision?: number | null;
  tableRecordCount?: number;
  tableTruncated?: boolean;
};

/** Builds a safe HTTPS/HTTP abuse-report link pre-filled with the current public page URL. */
export const buildPublicShareReportLink = (
  reportBaseUrl: string | null | undefined,
  pageUrl?: string | null,
): string | null => {
  const trimmed = reportBaseUrl?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    if (pageUrl?.trim()) {
      parsed.searchParams.set("url", pageUrl.trim());
    }
    return parsed.toString();
  } catch {
    return null;
  }
};

const RESOURCE_URL_PATTERN =
  /^\/api\/v1\/resources\/([^/?#]+)\/blob([?#].*)?$/;

const rewriteAttributeValue = (
  value: unknown,
  token: string,
  memoShareTokens: Readonly<Record<string, string>>,
  access?: ShareBodyAccess,
) => {
  if (typeof value !== "string") return value;
  const match = value.match(RESOURCE_URL_PATTERN);
  if (match) {
    return `${access?.resourceBasePath ?? `/api/public/shares/${encodeURIComponent(token)}/resources`}/${encodeURIComponent(match[1])}/blob${match[2] ?? ""}`;
  }

  const target = parseMemoLinkTarget(value);
  if (target && access) {
    const base = access.memoUrls[target.memoId];
    if (!base) return "#";
    return target.heading ? `${base}#${encodeURIComponent(target.heading)}` : base;
  }
  const shareToken = target ? memoShareTokens[target.memoId] : null;
  if (!shareToken) return value;
  const suffix = target?.heading ? `#${encodeURIComponent(target.heading)}` : "";
  return `/share/${encodeURIComponent(shareToken)}${suffix}`;
};

/** Rewrites EdgeEver-owned resources and publicly shared memo links for anonymous viewers. */
export const rewriteMemoResourcesForShare = (
  doc: TiptapDoc,
  token: string,
  memoShareTokens: Readonly<Record<string, string>> = {},
  access?: ShareBodyAccess,
): TiptapDoc => {
  const visit = (
    node: TiptapNode | TiptapTextNode,
  ): TiptapNode | TiptapTextNode => {
    const attrs =
      "attrs" in node && node.attrs
        ? Object.fromEntries(
            Object.entries(node.attrs).map(([key, value]) => {
              const link = node.type === "image" && key === "link" ? getImageLink(value) : null;
              return [key, link
                ? { ...link, href: rewriteAttributeValue(link.href, token, memoShareTokens, access) }
                : rewriteAttributeValue(value, token, memoShareTokens, access)];
            }),
          )
        : undefined;
    if (
      attrs
      && node.type === EMBEDDED_CANVAS_NODE_TYPE
      && typeof attrs.previewResourceId === "string"
      && attrs.previewResourceId.trim()
      && (!attrs.previewUrl || typeof attrs.previewUrl !== "string")
    ) {
      attrs.previewUrl = rewriteAttributeValue(
        `/api/v1/resources/${encodeURIComponent(attrs.previewResourceId.trim())}/blob`,
        token,
        memoShareTokens,
        access,
      );
    }
    const marks =
      "marks" in node && node.marks
        ? node.marks
            .filter((mark) => {
              const memoId = parseMemoLinkHref(mark.attrs?.href);
              return !access || !memoId || Boolean(access.memoUrls[memoId]);
            })
            .map((mark) => ({
              ...mark,
              attrs: mark.attrs
                ? Object.fromEntries(
                    Object.entries(mark.attrs).map(([key, value]) => [
                      key,
                      rewriteAttributeValue(
                        value,
                        token,
                        memoShareTokens,
                        access,
                      ),
                    ]),
                  )
                : undefined,
            }))
        : undefined;

    return {
      ...node,
      ...(attrs ? { attrs } : {}),
      ...(marks ? { marks } : {}),
      ...("content" in node && node.content
        ? { content: node.content.map(visit) }
        : {}),
    } as TiptapNode | TiptapTextNode;
  };

  return visit(doc) as TiptapDoc;
};
