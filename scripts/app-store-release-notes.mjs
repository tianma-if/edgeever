import { appendFileSync, readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const APP_STORE_WHATS_NEW_MAX_LENGTH = 4000;

const FORBIDDEN_PATTERNS = [
  /\b(?:android|google\s+play|play\s+store|apk|aab|appimage|linux|(?:open)?harmony\s*os|chrome\s*os|chrome\s+web\s+store|f-droid)\b|安卓|アンドロイド|Play\s*商店|谷歌商店|鸿蒙/gi,
  /\bWindows\b/g,
];

const joinItems = (items) =>
  (Array.isArray(items) ? items : [])
    .map((item) => String(item).trim())
    .filter(Boolean)
    .join("\n");

export const findForbiddenAppStoreTerms = (text) => {
  const input = String(text ?? "");
  const matches = new Set();
  for (const pattern of FORBIDDEN_PATTERNS) {
    for (const match of input.matchAll(pattern)) {
      matches.add(match[0]);
    }
  }
  return [...matches];
};

export const validateAppStoreReleaseNotes = (notesByLocale) => {
  const notes = {
    "en-US": String(notesByLocale?.["en-US"] ?? "").trim(),
    "zh-Hans": String(notesByLocale?.["zh-Hans"] ?? notesByLocale?.["zh-CN"] ?? "").trim(),
    ja: String(notesByLocale?.ja ?? notesByLocale?.["ja-JP"] ?? "").trim(),
  };

  if (!notes["en-US"]) throw new Error("App Store What's New is missing en-US release notes.");
  if (!notes["zh-Hans"]) throw new Error("App Store What's New is missing zh-Hans release notes.");
  if (!notes.ja) {
    throw new Error(
      "release-summary.json is missing Japanese What's New (ja or ja-JP). Pass --change-locale ja:...",
    );
  }

  const violations = [];
  for (const [locale, text] of Object.entries(notes)) {
    if (text.length > APP_STORE_WHATS_NEW_MAX_LENGTH) {
      violations.push(`${locale}: exceeds ${APP_STORE_WHATS_NEW_MAX_LENGTH} chars (${text.length})`);
    }
    const forbidden = findForbiddenAppStoreTerms(text);
    if (forbidden.length > 0) {
      violations.push(`${locale}: ${forbidden.map((term) => `"${term}"`).join(", ")}`);
    }
  }

  if (violations.length > 0) {
    throw new Error(
      `App Store Guideline 2.3.10 check failed for What's New (${violations.join("; ")}). ` +
        "Remove third-party platform/store references or pass --ios-change-en / --ios-change-zh / --ios-change-locale ja:...",
    );
  }

  return notes;
};

export const resolveAppStoreReleaseNotes = (summary) => {
  const hasOverride =
    summary?.appStoreChanges &&
    typeof summary.appStoreChanges === "object" &&
    !Array.isArray(summary.appStoreChanges) &&
    Object.keys(summary.appStoreChanges).length > 0;
  const source = hasOverride ? "appStoreChanges" : "changes";
  const bucket = hasOverride ? summary.appStoreChanges : summary?.changes;

  return {
    ...validateAppStoreReleaseNotes({
      "en-US": joinItems(bucket?.["en-US"]),
      "zh-Hans": joinItems(bucket?.["zh-Hans"] ?? bucket?.["zh-CN"]),
      ja: joinItems(bucket?.ja ?? bucket?.["ja-JP"]),
    }),
    source,
  };
};

const run = () => {
  const [summaryPath = "release-summary.json", flag, outputPath] = process.argv.slice(2);
  if (flag && (flag !== "--github-output" || !outputPath)) {
    throw new Error("Usage: node scripts/app-store-release-notes.mjs [summary.json] [--github-output <path>]");
  }
  const notes = resolveAppStoreReleaseNotes(JSON.parse(readFileSync(summaryPath, "utf8")));
  if (!outputPath) {
    process.stdout.write(`${JSON.stringify(notes, null, 2)}\n`);
    return;
  }
  for (const [key, value] of [
    ["notes_en", notes["en-US"]],
    ["notes_zh", notes["zh-Hans"]],
    ["notes_ja", notes.ja],
  ]) {
    let delimiter = `EOF_${randomBytes(6).toString("hex")}`;
    while (value.includes(delimiter)) delimiter = `EOF_${randomBytes(6).toString("hex")}`;
    appendFileSync(outputPath, `${key}<<${delimiter}\n${value}\n${delimiter}\n`);
  }
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    run();
  } catch (error) {
    console.error(`[app-store-release-notes] ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
