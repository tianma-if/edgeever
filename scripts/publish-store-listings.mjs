import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_REPOSITORY = "tianma-if/edgeever";
const PLATFORMS = new Set(["android", "ios", "both"]);

const usage = `Usage:
  bun run publish:store-assets -- [options]

Options:
  --platform <target>       android, ios, or both (default: both)
  --ios-version <X.Y.Z>     Optional App Store marketing version (defaults to Version.xcconfig)
  --repository <owner/name> GitHub repository (default: ${DEFAULT_REPOSITORY})
  --ref <git-ref>           Git ref to dispatch on (default: main)
  --local                   Execute API uploads directly in this process instead of dispatching GitHub Actions
  --inspect                 Inspect remote store image slots without modifying anything
  --dry-run                 Validate local assets / print workflow dispatch plan without committing
  --help                    Show this help
`;

export const parseStoreListingsArgs = (argv) => {
  const options = {
    dryRun: false,
    help: false,
    inspect: false,
    iosVersion: "",
    local: false,
    platform: "both",
    ref: "main",
    repository: DEFAULT_REPOSITORY,
  };
  const valueOptions = new Map([
    ["--ios-version", "iosVersion"],
    ["--platform", "platform"],
    ["--ref", "ref"],
    ["--repository", "repository"],
  ]);

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--dry-run") {
      options.dryRun = true;
      continue;
    }
    if (arg === "--inspect") {
      options.inspect = true;
      continue;
    }
    if (arg === "--local") {
      options.local = true;
      continue;
    }
    if (arg === "--help") {
      options.help = true;
      continue;
    }
    const key = valueOptions.get(arg);
    if (!key) {
      throw new Error(`Unknown option: ${arg}`);
    }
    const value = argv[index + 1]?.trim();
    if (!value || value.startsWith("--")) {
      throw new Error(`${arg} requires a value.`);
    }
    options[key] = value;
    index += 1;
  }

  if (options.help) {
    return options;
  }
  if (!PLATFORMS.has(options.platform)) {
    throw new Error("--platform must be android, ios, or both.");
  }
  if (options.iosVersion && !/^\d+\.\d+\.\d+$/.test(options.iosVersion)) {
    throw new Error("--ios-version must use X.Y.Z format (without leading v).");
  }
  if (!/^[^/\s]+\/[^/\s]+$/.test(options.repository)) {
    throw new Error("--repository must use owner/name format.");
  }
  return options;
};

const runChecked = (command, args) => {
  const result = spawnSync(command, args, {
    cwd: resolve("."),
    encoding: "utf8",
    env: process.env,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed with status ${result.status ?? 1}.`);
  }
};

const runLocal = (options) => {
  const modeArgs = options.inspect ? ["--inspect"] : options.dryRun ? ["--dry-run"] : [];
  if (options.platform === "android" || options.platform === "both") {
    runChecked("node", ["scripts/publish-google-play-assets.mjs", ...modeArgs]);
  }
  if (options.platform === "ios" || options.platform === "both") {
    const iosArgs = ["scripts/publish-app-store-screenshots.py", ...modeArgs];
    if (options.iosVersion) {
      iosArgs.push("--version", options.iosVersion);
    }
    runChecked("python3", iosArgs);
  }
};

const dispatchWorkflow = (options) => {
  const mode = options.inspect ? "inspect" : options.dryRun ? "dry-run" : "publish";
  const args = [
    "workflow",
    "run",
    "store-listing.yml",
    "--repo",
    options.repository,
    "--ref",
    options.ref,
    "-f",
    `platform=${options.platform}`,
    "-f",
    `mode=${mode}`,
    "-f",
    `ios_version=${options.iosVersion}`,
  ];
  if (options.dryRun && !options.inspect) {
    console.log(`gh ${args.join(" ")}`);
    return;
  }
  const result = spawnSync("gh", args, {
    cwd: resolve("."),
    encoding: "utf8",
    env: process.env,
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (result.status !== 0) {
    throw new Error(`GitHub workflow dispatch failed with status ${result.status ?? 1}.`);
  }
  const output = String(result.stdout ?? "").trim();
  console.log(output || "Store listing workflow dispatched.");
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = parseStoreListingsArgs(process.argv.slice(2));
    if (options.help) {
      console.log(usage);
    } else if (options.local) {
      runLocal(options);
    } else {
      dispatchWorkflow(options);
    }
  } catch (error) {
    console.error(
      `[publish-store-listings] failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
}
