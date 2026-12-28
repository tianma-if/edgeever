export const GITHUB_REPO_BLOB_BASE: string;
export const SITE_ORIGIN: string;

export interface DocRouteMapping {
  sitePath: string;
  rawPath?: string;
}

export const DOC_ROUTE_BY_FILENAME: Record<string, DocRouteMapping>;
export const REPO_ROOT: string;

export function findRepoRoot(): string;

export function resolveRepoDocLink(
  href: string,
  options: {
    repoFile: string;
    mode: "site" | "raw";
    siteOrigin?: string;
    githubBlobBase?: string;
  },
): string;

export function rewriteMarkdownLinks(
  markdown: string,
  options: {
    repoFile: string;
    mode: "site" | "raw";
    siteOrigin?: string;
    githubBlobBase?: string;
  },
): string;

export function getRepoDocsRelativePath(
  filePathOrUrl: string | URL | undefined,
  repoRoot?: string,
): string | null;

export function wrapMarkdownProcessorForRepoDocs<T>(
  processor: T,
  options?: {
    repoRoot?: string;
    siteOrigin?: string;
    githubBlobBase?: string;
  },
): T;

export function repoDocLinksIntegration(options?: {
  repoRoot?: string;
  siteOrigin?: string;
  githubBlobBase?: string;
}): {
  name: string;
  hooks: Record<string, unknown>;
};
