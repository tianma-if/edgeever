// Workbox serializes the callback into sw.js, so keep the matcher self-contained.
export function isWorkspaceNavigation({ request, url, sameOrigin }: {
  request: Pick<Request, "mode">;
  url: URL;
  sameOrigin: boolean;
}) {
  return sameOrigin && request.mode === "navigate" &&
    /^\/(?:notes\/[^/?]+|workbench|settings|plugins(?:\/[^/?]+)?|templates|ai-prompts|execution-center|assets|tags)?$/.test(url.pathname);
}
