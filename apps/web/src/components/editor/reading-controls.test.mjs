import { test } from "bun:test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("title navigation respects IME and mobile reading zoom stays available without write access", () => {
  execFileSync(process.execPath, [fileURLToPath(new URL("./reading-controls.fixture.mjs", import.meta.url))]);
});
