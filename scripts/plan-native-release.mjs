import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { SHARED_EXTENSION_SOURCE_FILES } from "./publish-web-clipper.mjs";

const MOBILE_NON_RUNTIME_PATTERNS = [
  /^apps\/mobile\/store-assets\//,
];

const EXTENSION_NON_RUNTIME_PATTERNS = [
  /^apps\/extension\/.*\.test\.[cm]?[jt]sx?$/,
  /^apps\/extension\/fixtures\//,
  /^apps\/extension\/store-assets\//,
  /^apps\/extension\/(?:bundle-test-scripts|jike-web-test-state)\.mjs$/,
];

export const planNativeRelease = (platform, changedFiles) => {
  if (!["mobile", "desktop", "ios", "extension"].includes(platform)) {
    throw new Error(`Unsupported native release platform: ${platform}`);
  }

  const runtimeChangedFiles = changedFiles.filter(
    (file) => !file.endsWith(".md"),
  );

  const mobileOnlyDependencyPatches = runtimeChangedFiles.filter((file) =>
    file.startsWith("patches/expo-sharing@")
  );
  const lockfileIsMobileOnly =
    mobileOnlyDependencyPatches.length > 0 &&
    runtimeChangedFiles.every((file) =>
      file === "package.json" ||
      file === "bun.lock" ||
      file.startsWith("apps/mobile/") ||
      file.startsWith("patches/expo-sharing@") ||
      file.startsWith("scripts/plan-native-release")
    );

  const relevantPrefixes =
    platform === "mobile"
      ? ["apps/mobile/", "packages/client/", "packages/shared/"]
      : platform === "ios"
        ? ["apps/ios/", "packages/shared/"]
        : platform === "extension"
          ? ["apps/extension/"]
          : [
              "apps/desktop/",
              "apps/web/",
              "crates/desktop-sidecar/",
              "migrations/",
              "packages/client/",
              "packages/connectors/",
              "packages/image-host/",
              "packages/shared/",
            ];

  const relevantFiles =
    platform === "mobile"
      ? new Set([
          ".github/workflows/mobile-build.yml",
          ".github/workflows/android-play-signature-audit.yml",
          ".github/workflows/store-delivery.yml",
          "assets/brand/edgeever-icon.svg",
          "bun.lock",
          "scripts/build-android-local.sh",
          "scripts/prepare-mobile-icons.mjs",
          "apps/desktop/src/main/wechat-chat-transcript.cjs",
          "scripts/download-play-universal-apk.mjs",
          "scripts/verify-android-apk-signature.mjs",
          ...mobileOnlyDependencyPatches,
        ])
      : platform === "ios"
        ? new Set(["apps/desktop/src/main/wechat-chat-transcript.cjs"])
        : platform === "extension"
          ? new Set(SHARED_EXTENSION_SOURCE_FILES)
          : new Set([
              ".cargo/config.toml",
              ".github/workflows/desktop-build.yml",
              "assets/brand/edgeever-icon.svg",
              "bun.lock",
              "scripts/create-mac-update-metadata.mjs",
              "scripts/create-windows-update-metadata.mjs",
              "scripts/verify-linux-update-release.mjs",
              "scripts/verify-linux-appimage-update.mjs",
              "scripts/desktop-icns.mjs",
              "scripts/prepare-desktop-icons.mjs",
              "scripts/pe-imports.mjs",
              "scripts/run-desktop-builder.mjs",
              "scripts/sign-windows-update-manifest.mjs",
              "scripts/verify-windows-update-release.mjs",
              "scripts/verify-desktop-package.mjs",
              "scripts/desktop-production-files.mjs",
              "scripts/verify-desktop-production-runtime.cjs",
              "scripts/verify-desktop-cross-version-startup.mjs",
              "scripts/verify-packaged-desktop-startup.mjs",
              "scripts/verify-renderer-origin-migration.mjs",
            ]);

  const relevantChanges = runtimeChangedFiles.filter(
    (file) =>
      relevantPrefixes.some((prefix) => file.startsWith(prefix)) ||
      relevantFiles.has(file),
  ).filter((file) =>
    !(platform === "desktop" && file === "bun.lock" && lockfileIsMobileOnly),
  ).filter((file) =>
    !(platform === "mobile" && MOBILE_NON_RUNTIME_PATTERNS.some((pattern) => pattern.test(file))),
  ).filter((file) =>
    !(platform === "extension" && EXTENSION_NON_RUNTIME_PATTERNS.some((pattern) => pattern.test(file))),
  );

  return {
    rebuild: relevantChanges.length > 0,
    relevantChanges,
  };
};

const run = () => {
  const [platform, baseRef, headRef] = process.argv.slice(2);

  if (!["mobile", "desktop", "ios", "extension"].includes(platform) || !baseRef || !headRef) {
    console.error(
      "Usage: node scripts/plan-native-release.mjs <mobile|desktop|ios|extension> <base-ref> <head-ref>",
    );
    process.exit(1);
  }

  const git = (...args) =>
    execFileSync("git", args, {
      encoding: "utf8",
    }).trim();

  const changedFiles = git("diff", "--name-only", `${baseRef}...${headRef}`)
    .split("\n")
    .filter(Boolean);
  const { rebuild, relevantChanges } = planNativeRelease(
    platform,
    changedFiles,
  );

  process.stdout.write(`rebuild=${rebuild}\n`);
  process.stderr.write(
    `${platform} release plan: ${rebuild ? "rebuild" : "reuse"}${
      relevantChanges.length > 0 ? ` (${relevantChanges.join(", ")})` : ""
    }\n`,
  );
};

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  run();
}
