import { copyFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const directory = join(root, "apps/desktop/build");
await mkdir(directory, { recursive: true });
const result = await Bun.build({ entrypoints: [join(root, "apps/desktop/src/backup/worker.ts")], target: "node", format: "esm", external: ["electron", "zod"], minify: true, outdir: directory, naming: "backup-worker.mjs" });
if (!result.success) throw new AggregateError(result.logs, "Could not build the desktop backup worker");
const connectorResult = await Bun.build({ entrypoints: [join(root, "packages/connectors/src/node.ts")], target: "node", format: "esm", external: ["electron"], minify: true, outdir: directory, naming: "connector-runtime.mjs" });
if (!connectorResult.success) throw new AggregateError(connectorResult.logs, "Could not build the desktop connector runtime");
await copyFile(join(root, "node_modules/@zip.js/zip.js/LICENSE"), join(directory, "zip.js.LICENSE"));
