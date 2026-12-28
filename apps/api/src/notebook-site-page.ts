import { getMemoDisplayTitle } from "@edgeever/shared/memo-title";
import { PUBLIC_PAGE_HEADERS, PUBLIC_PAGE_ROBOTS } from "@edgeever/shared/public-page-headers";
import type { DatabaseAdapter } from "./storage-contract";
import { buildPublicShareReportHref, normalizeHttpOrigin } from "./instance-policy";
import { getNotebookSite, publicTreeSql, resolveNotebookSiteToken } from "./notebook-site-service";

export const isNotebookSitePagePath = (path: string) => /^\/(?:share\/notebook|s)\/[^/]+(?:\/[^/]+)?\/?$/.test(path);
const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

/** Shared business logic; runtime adapters supply only their app-shell loader. */
export const renderNotebookSitePage = async (
  request: Request,
  db: DatabaseAdapter,
  loadTemplate: () => Promise<Response>,
  options?: {
    demoMode?: boolean;
    publicShareOrigin?: string | null;
    publicSharingEnabled?: boolean;
    reportAbuseUrl?: string | null;
  },
): Promise<Response | null> => {
  const url = new URL(request.url);
  if (!isNotebookSitePagePath(url.pathname)) return null;
  if (options?.publicSharingEnabled === false) {
    const headers = new Headers(PUBLIC_PAGE_HEADERS);
    headers.set("Content-Type", "application/json; charset=utf-8");
    return new Response(
      request.method === "HEAD" ? null : JSON.stringify({ error: { code: "public_sharing_disabled", message: "Public sharing is disabled on this instance." } }),
      { status: 403, headers },
    );
  }
  const shareOrigin = normalizeHttpOrigin(options?.publicShareOrigin) ?? url.origin;
  const alias = url.pathname.startsWith("/s/");
  const parts = url.pathname.split("/");
  const identity = parts[alias ? 2 : 3];
  const memoId = parts[alias ? 3 : 4];
  const resolved = options?.demoMode ? null : (alias ? await resolveNotebookSiteToken(db, identity) : { token: identity });
  const site = resolved ? await getNotebookSite(db, resolved.token) : null;
  let status = site ? 200 : 404;
  let title = "Shared notebook · EdgeEver";
  let description = "Read a shared notebook on EdgeEver.";
  let indexable = false;
  let canonical = `${shareOrigin}${url.pathname}`;
  let image = new URL("/apple-touch-icon.png", shareOrigin).href;
  if (site && !site.password_hash) {
    const selected = memoId || site.settings.homeMemoId;
    const note = selected ? await db.prepare(`${publicTreeSql} SELECT title, excerpt FROM visible_memos WHERE id = ?`)
      .bind(site.token, selected).first<{ title: string | null; excerpt: string }>() : null;
    if (memoId && !note) status = 404;
    if (status === 200) {
      title = `${getMemoDisplayTitle(note?.title, site.name)} · EdgeEver`;
      description = note?.excerpt || site.name;
      indexable = alias && site.settings.allowIndexing;
      const base = site.site_slug ? `/s/${encodeURIComponent(site.site_slug)}` : `/share/notebook/${encodeURIComponent(site.token)}`;
      canonical = `${shareOrigin}${base}${memoId ? `/${encodeURIComponent(memoId)}` : ""}`;
      image = site.settings.logoUrl || image;
    }
  }
  const reportHref = buildPublicShareReportHref(options?.reportAbuseUrl, canonical);
  const robots = indexable ? "index, follow" : PUBLIC_PAGE_ROBOTS;
  const metadata = `<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<meta name="robots" content="${robots}">
<link rel="canonical" href="${escapeHtml(canonical)}">
<meta property="og:type" content="${memoId ? "article" : "website"}">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${escapeHtml(canonical)}">
<meta property="og:image" content="${escapeHtml(image)}">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
<meta name="twitter:image" content="${escapeHtml(image)}">`;
  const template = await loadTemplate();
  if (!template.ok) return template;
  let html = (await template.text())
    .replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, "")
    .replace(/<meta\b[^>]*(?:name|property)=["'](?:description|robots|og:[^"']+|twitter:[^"']+)["'][^>]*>/gi, "")
    .replace(/<link\b[^>]*rel=["']canonical["'][^>]*>/gi, "")
    .replace(/<\/head>/i, () => `${metadata}</head>`);
  if (reportHref) {
    const reportBar = `<footer id="edgeever-report-abuse" lang="en" style="text-align:center;font-size:.75rem;color:#64748b;padding:0.75rem 1rem">User-published content, not endorsed by EdgeEver · <a href="${escapeHtml(reportHref)}" rel="nofollow noopener noreferrer" style="color:inherit">Report abuse</a></footer>`;
    if (/<div\b[^>]*\bid=["']root["'][^>]*>\s*<\/div>/i.test(html)) {
      html = html.replace(
        /<div\b([^>]*\bid=["']root["'][^>]*)>\s*<\/div>/i,
        (_match, attrs: string) => `<div${attrs}>${reportBar}</div>`,
      );
    } else if (/<\/body>/i.test(html)) {
      html = html.replace(/<\/body>/i, () => `${reportBar}</body>`);
    }
  }
  const headers = new Headers(template.headers);
  headers.delete("Content-Length");
  headers.delete("ETag");
  headers.delete("Content-Encoding");
  headers.delete("Last-Modified");
  headers.delete("Age");
  headers.delete("CF-Cache-Status");
  for (const [key, value] of Object.entries(PUBLIC_PAGE_HEADERS)) headers.set(key, value);
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("X-Robots-Tag", robots);
  return new Response(request.method === "HEAD" ? null : html, { status, headers });
};
