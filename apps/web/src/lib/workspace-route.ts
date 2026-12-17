// Only routes that mount the standard workspace may use its cached app shell.
export const workspaceRoute = /^\/(?:notes\/[^/?]+|settings|plugins(?:\/[^/?]+)?|templates|ai-prompts|execution-center|assets|tags)?(?:\?.*)?$/;
