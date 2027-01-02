import { getMemoDisplayTitle } from "@edgeever/shared/memo-title";
import { publicShareMarkdown, publicSharePlainText } from "@edgeever/shared/public-share-markdown";
import {
  isLegacyShareToken,
  isResolvableMemoShareSegment,
  publicNoteRawSharePath,
  publicNoteSharePath,
} from "@edgeever/shared/share-address";
import { PUBLIC_PAGE_HEADERS, PUBLIC_PAGE_ROBOTS } from "@edgeever/shared/public-page-headers";
import { isMemoShareExpired, recordMemoShareView } from "./memo-share-access";
import { buildPublicShareReportHref, normalizeHttpOrigin } from "./instance-policy";
import type { DatabaseAdapter } from "./storage-contract";

const SHARE_PAGE_PATH = /^\/share\/(?:(note)\/)?([^/]+?)(\/raw|\.md)?\/?$/;

type SharePageRow = {
  title: string | null;
  content_markdown: string | null;
  workspace_id: string;
  memo_id: string;
  shared_table_revision?: number | null;
  password_hash: string | null;
  expires_at: string | null;
  updated_at: string;
  show_updated_at: number;
  show_branding: number;
};

export type PublicMemoSharePageTarget = {
  /** The random token, or a custom address already lowercased. */
  segment: string;
  /** True for `/raw` and the legacy `.md` content alias. */
  markdown: boolean;
};

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => ({
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  "\"": "&quot;",
  "'": "&#39;",
})[char]!);

/**
 * A public link segment is either the case-sensitive random token or a custom
 * address. Only the custom address is lowercased, so `/share/Meeting-Notes`
 * opens the saved `meeting-notes`.
 */
export const normalizeMemoSharePathSegment = (value: string) => {
  const segment = value.trim();
  if (isLegacyShareToken(segment)) return segment;
  const slug = segment.toLowerCase();
  return isResolvableMemoShareSegment(slug) ? slug : null;
};

/** Resolves a public link segment to the share token, or null when nothing matches. */
export const resolveMemoShareToken = async (db: DatabaseAdapter, value: string) => {
  const segment = normalizeMemoSharePathSegment(value);
  if (!segment || isLegacyShareToken(segment)) return segment;
  const row = await db.prepare(
    `SELECT token FROM memo_shares WHERE slug = ? LIMIT 1`,
  ).bind(segment).first<{ token: string }>();
  return row?.token ?? null;
};

/** Canonical `/share/note/...` links, `/raw` content links, and legacy note aliases. */
export const parsePublicMemoSharePagePath = (pathname: string): PublicMemoSharePageTarget | null => {
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const match = SHARE_PAGE_PATH.exec(path);
  const segment = match?.[2] ? normalizeMemoSharePathSegment(match[2]) : null;
  if (!segment) return null;
  return { segment, markdown: Boolean(match?.[3]) };
};

export const isPublicMemoSharePagePath = (pathname: string) => parsePublicMemoSharePagePath(pathname) !== null;

const acceptsHtml = (accept: string | null) => Boolean(accept && /\btext\/html\b/i.test(accept));

const prefersMarkdown = (accept: string | null, markdownPath: boolean, locked: boolean) => {
  if (markdownPath) return !(locked && acceptsHtml(accept));
  if (!accept || !/text\/markdown/i.test(accept)) return false;
  return !acceptsHtml(accept);
};

const describeNote = (markdown: string) => {
  const normalized = markdown.replace(/\s+/g, " ").trim();
  if (!normalized) return "Read a shared note on EdgeEver.";
  return normalized.length > 160 ? `${normalized.slice(0, 160)}…` : normalized;
};

export const PUBLIC_SHARE_MARKDOWN_NOT_FOUND = "Shared note not found\n";
export const PUBLIC_SHARE_MARKDOWN_PASSWORD = "This shared note requires a password.\n";
export const PUBLIC_SHARE_MARKDOWN_EXPIRED = "This shared link has expired.\n";

const loadShare = (db: DatabaseAdapter, token: string) => db.prepare(
  `SELECT m.title, m.id AS memo_id, ms.workspace_id, mc.content_markdown,
          mc.shared_table_revision, ms.password_hash, ms.expires_at, m.updated_at, ms.show_updated_at, ms.show_branding
   FROM memo_shares ms
   INNER JOIN memos m ON m.id = ms.memo_id AND m.workspace_id = ms.workspace_id
   INNER JOIN memo_contents_for_read mc ON mc.memo_id = m.id
   WHERE ms.token = ? AND m.is_deleted = 0
   LIMIT 1`,
).bind(token).first<SharePageRow>();

const pageHeaders = (contentType: string) => {
  const headers = new Headers();
  for (const [key, value] of Object.entries(PUBLIC_PAGE_HEADERS)) headers.set(key, value);
  headers.set("Content-Type", contentType);
  headers.set("Vary", "Accept");
  headers.set("X-Content-Type-Options", "nosniff");
  return headers;
};

// `#root` may hold a boot loader with nested elements, so only its opening tag is matched.
// The note goes first inside `#root`; React replaces it together with the loader on mount.
const injectArticle = (html: string, article: string) => {
  if (!article) return html;
  let injected = false;
  const withRoot = html.replace(/<div\b[^>]*\bid=["']root["'][^>]*>/i, (openTag: string) => {
    injected = true;
    return `${openTag}${article}`;
  });
  if (injected) return withRoot;
  if (/<\/body>/i.test(html)) return html.replace(/<\/body>/i, () => `${article}</body>`);
  return `${html}${article}`;
};

/**
 * The share URL is what people paste to an assistant. Browsers still receive
 * the app shell and replace `#root`. A fetch that does not run JavaScript
 * reads the note from this first response, or from the `/raw` or `.md` alternate.
 * A browser opening a locked raw-content link receives the shell so it can unlock it in place.
 */
export const renderPublicMemoSharePage = async (
  request: Request,
  db: DatabaseAdapter,
  loadTemplate: () => Promise<Response>,
  readSharedMarkdown?: (db: DatabaseAdapter, workspaceId: string, memoId: string, revision: number) => Promise<string>,
  options?: {
    demoMode?: boolean;
    publicShareOrigin?: string | null;
    publicSharingEnabled?: boolean;
    reportAbuseUrl?: string | null;
  },
): Promise<Response | null> => {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const url = new URL(request.url);
  const target = parsePublicMemoSharePagePath(url.pathname);
  if (!target) return null;
  if (options?.publicSharingEnabled === false) {
    const headers = pageHeaders("application/json; charset=utf-8");
    return new Response(
      request.method === "HEAD" ? null : JSON.stringify({ error: { code: "public_sharing_disabled", message: "Public sharing is disabled on this instance." } }),
      { status: 403, headers },
    );
  }

  const token = options?.demoMode ? null : await resolveMemoShareToken(db, target.segment);
  const row = token ? await loadShare(db, token) : null;
  const expired = Boolean(row) && isMemoShareExpired(row?.expires_at);
  const locked = !expired && Boolean(row?.password_hash);
  const readable = Boolean(row) && !expired && !locked;
  let body = readable ? row?.content_markdown ?? "" : "";
  if (row && readable && row.shared_table_revision != null && readSharedMarkdown) {
    body = await readSharedMarkdown(db, row.workspace_id, row.memo_id, row.shared_table_revision);
  }
  const shareOrigin = normalizeHttpOrigin(options?.publicShareOrigin) ?? url.origin;
  const rawUrl = `${shareOrigin}${publicNoteRawSharePath(target.segment)}`;
  const canonical = `${shareOrigin}${publicNoteSharePath(target.segment)}`;

  const plainText = target.markdown && url.searchParams.get("format") === "text";
  if (plainText || prefersMarkdown(request.headers.get("accept"), target.markdown, locked)) {
    const headers = pageHeaders(plainText ? "text/plain; charset=utf-8" : "text/markdown; charset=utf-8");
    if (!row) {
      return new Response(request.method === "HEAD" ? null : PUBLIC_SHARE_MARKDOWN_NOT_FOUND, { status: 404, headers });
    }
    if (expired) {
      return new Response(request.method === "HEAD" ? null : PUBLIC_SHARE_MARKDOWN_EXPIRED, { status: 410, headers });
    }
    if (locked) {
      return new Response(request.method === "HEAD" ? null : PUBLIC_SHARE_MARKDOWN_PASSWORD, { status: 403, headers });
    }
    const content = plainText ? publicSharePlainText(body) : publicShareMarkdown(row.title, body);
    if (content === null) {
      return new Response(request.method === "HEAD" ? null : "Expected a single plain text block.", { status: 422, headers });
    }
    // The HTML shell below is not counted: a browser opening it counts once through the share API.
    if (request.method === "GET" && token) await recordMemoShareView(db, token);
    headers.set("Content-Disposition", "inline");
    return new Response(request.method === "HEAD" ? null : content, { status: 200, headers });
  }

  const noteTitle = readable ? getMemoDisplayTitle(row?.title, "").replace(/[\r\n]+/g, " ").trim() : "";
  const title = noteTitle || "Shared note";
  const description = readable
    ? describeNote(body)
    : expired
      ? "This shared link has expired."
      : locked
        ? "This shared note requires a password."
        : "Read a shared note on EdgeEver.";
  const updatedTime = readable && row && row.show_updated_at !== 0
    ? `<p lang="en" style="font-size:.75rem;color:#64748b">Updated <time datetime="${escapeHtml(row.updated_at)}">${escapeHtml(new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(row.updated_at)))} UTC</time></p>`
    : "";
  const reportHref = buildPublicShareReportHref(options?.reportAbuseUrl, canonical);
  const footerParts: string[] = [];
  if (readable && row) {
    if (row.show_branding !== 0) {
      footerParts.push(`<a href="https://edgeever.org/" style="color:inherit">Powered by EdgeEver</a>`);
    }
    if (reportHref) {
      footerParts.push("User-published content, not endorsed by EdgeEver");
      footerParts.push(
        `<a href="${escapeHtml(reportHref)}" rel="nofollow noopener noreferrer" style="color:inherit">Report abuse</a>`,
      );
    } else if (row.show_branding !== 0) {
      footerParts.push("Content is hosted independently by this site");
    }
  }
  const branding = footerParts.length > 0
    ? `<footer lang="en" style="margin-top:2rem;font-size:.75rem;text-align:center;color:#64748b">${footerParts.join(" · ")}</footer>`
    : "";
  // The page inherits the app shell's language, which says nothing about the note.
  // The note's own title and body are marked as unknown; text generated here is English.
  const article = readable
    ? `<article id="edgeever-shared-note" style="max-width:44rem;margin:1.5rem auto;padding:0 1rem"><h1 lang="${noteTitle ? "" : "en"}">${escapeHtml(title)}</h1>${updatedTime}<pre lang="" style="white-space:pre-wrap;font:inherit">${escapeHtml(body)}</pre>${branding}</article>`
    : "";
  const metadata = `<title>${escapeHtml(`${title} · EdgeEver`)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta name="robots" content="${PUBLIC_PAGE_ROBOTS}">
<link rel="canonical" href="${escapeHtml(canonical)}">
${readable ? `<link rel="alternate" type="text/markdown" href="${escapeHtml(rawUrl)}">` : ""}
<meta property="og:type" content="article">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${escapeHtml(canonical)}">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">`;

  const template = await loadTemplate();
  if (!template.ok) return template;
  const html = injectArticle(
    (await template.text())
      .replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, "")
      .replace(/<meta\b[^>]*(?:name|property)=["'](?:description|robots|og:[^"']+|twitter:[^"']+)["'][^>]*>/gi, "")
      .replace(/<link\b[^>]*rel=["'](?:canonical|alternate)["'][^>]*>/gi, "")
      .replace(/<\/head>/i, () => `${metadata}</head>`),
    article,
  );
  const headers = new Headers(template.headers);
  headers.delete("Content-Length");
  headers.delete("ETag");
  headers.delete("Content-Encoding");
  headers.delete("Last-Modified");
  headers.delete("Age");
  headers.delete("CF-Cache-Status");
  for (const [key, value] of Object.entries(PUBLIC_PAGE_HEADERS)) headers.set(key, value);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Vary", "Accept");
  headers.set("X-Content-Type-Options", "nosniff");
  if (readable) headers.set("Link", `<${rawUrl}>; rel="alternate"; type="text/markdown"`);
  return new Response(request.method === "HEAD" ? null : html, { status: 200, headers });
};
