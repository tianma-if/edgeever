// Matches interactive Web workspace routes that benefit from warming initial queries.
export function isWorkspaceNavigation({ request, url, sameOrigin }: {
  request: Pick<Request, "mode">;
  url: URL;
  sameOrigin: boolean;
}) {
  return sameOrigin && request.mode === "navigate" &&
    /^\/(?:notes\/[^/?]+|settings|plugins(?:\/[^/?]+)?|templates|ai-prompts|execution-center|assets|tags)?$/.test(url.pathname);
}
