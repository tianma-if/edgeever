import { extractMcpAudioToolOutput, extractVisualToolOutput } from "@edgeever/shared";

// Only dedicated read/export tools can emit a visual or audio tool result. The API has
// already checked workspace ownership, scopes, and notebook access before reading it.
export function posterToolImage(name: string, output: unknown) {
  return extractVisualToolOutput(name, output);
}

export function mcpToolAudio(name: string, output: unknown) {
  return extractMcpAudioToolOutput(name, output);
}
