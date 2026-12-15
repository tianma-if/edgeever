import { extractVisualToolOutput } from "@edgeever/shared";

// Only dedicated read/export tools can emit a visual tool result. The API has
// already checked workspace ownership, scopes, and notebook access before reading it.
export function posterToolImage(name: string, output: unknown) {
  return extractVisualToolOutput(name, output);
}
