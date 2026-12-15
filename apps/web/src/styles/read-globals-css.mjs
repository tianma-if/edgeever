import { readFileSync } from "node:fs";

const GLOBALS_URL = new URL("./globals.css", import.meta.url);
const PARTIAL_IMPORT_PATTERN = /^@import\s+["'](\.\/globals\/[^"']+)["']\s*;\s*$/gm;

/**
 * Reads `globals.css` with its `./globals/*.css` partials expanded in cascade
 * order, matching the stylesheet built by Vite without inlining separate theme
 * or highlight bundles.
 */
export const readGlobalsCss = () => {
  const entry = readFileSync(GLOBALS_URL, "utf8");
  return entry.replace(PARTIAL_IMPORT_PATTERN, (_match, specifier) =>
    readFileSync(new URL(specifier, GLOBALS_URL), "utf8").trimEnd(),
  );
};
