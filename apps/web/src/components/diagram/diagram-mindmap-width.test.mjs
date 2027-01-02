import { test } from "bun:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("a pasted nested topic uses the same lines on the canvas, in exports and after reopening", () => {
  // X6 probes for a browser at import time. Other suites install partial DOM globals.
  const fixture = fileURLToPath(new URL("./diagram-mindmap-width.fixture.mjs", import.meta.url));
  execFileSync(process.execPath, [fixture], { timeout: 10_000 });
}, 15_000);
