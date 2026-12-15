// Run with Bun to sync apps/ios/EdgeEver/Resources/iOSLocaleCatalog.json from
// packages/shared/src/i18n/* + apps/ios/Scripts/ios-locale-overrides.json.
import fs from "node:fs";
import path from "node:path";
import { zhCN, zhTW, enUS, ja, pl, ru, es, de, fr } from "../packages/shared/src/i18n/index.ts";

const TARGET_LOCALES = ["zh-TW", "ja", "pl", "ru", "es", "de", "fr"];
const ROOT = path.resolve(import.meta.dirname, "..");
const IOS_SRC_DIR = path.join(ROOT, "apps/ios/EdgeEver");
const OVERRIDES_PATH = path.join(ROOT, "apps/ios/Scripts/ios-locale-overrides.json");
const OUTPUT_PATH = path.join(ROOT, "apps/ios/EdgeEver/Resources/iOSLocaleCatalog.json");

function flattenStrings(value, prefix = "", output = new Map()) {
  if (typeof value === "string") {
    output.set(prefix, value);
    return output;
  }
  if (!value || typeof value !== "object") {
    return output;
  }
  for (const [key, child] of Object.entries(value)) {
    flattenStrings(child, prefix ? `${prefix}.${key}` : key, output);
  }
  return output;
}

function walkSwiftFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "EditorBundle") walkSwiftFiles(full, out);
    } else if (entry.name.endsWith(".swift")) {
      out.push(full);
    }
  }
  return out;
}

function parseSwiftStringLiteral(src, idx) {
  let i = idx + 1;
  let out = "";
  let hasInterp = false;
  while (i < src.length) {
    if (src[i] === "\\" && i + 1 < src.length) {
      if (src[i + 1] === "(") {
        hasInterp = true;
        let depth = 1;
        let j = i + 2;
        while (j < src.length && depth > 0) {
          if (src[j] === "(") depth++;
          else if (src[j] === ")") depth--;
          j++;
        }
        out += "${EXPR}";
        i = j;
        continue;
      }
      const next = src[i + 1];
      out += next === "n" ? "\n" : next === "t" ? "\t" : next;
      i += 2;
      continue;
    }
    if (src[i] === '"') return { value: out, end: i + 1, hasInterp };
    out += src[i];
    i++;
  }
  return null;
}

function extractIosTranslationSources() {
  const staticSources = new Set();
  const interpolatedSources = new Set();
  for (const file of walkSwiftFiles(IOS_SRC_DIR)) {
    const src = fs.readFileSync(file, "utf8");
    const re = /\b(?:preferences|env\.preferences)\.t\s*\(/g;
    let match;
    while ((match = re.exec(src)) !== null) {
      let i = match.index + match[0].length;
      while (i < src.length && /\s/.test(src[i])) i++;
      if (src[i] !== '"') continue;
      const parsed = parseSwiftStringLiteral(src, i);
      if (!parsed) continue;
      if (parsed.hasInterp) {
        interpolatedSources.add(parsed.value);
      } else {
        staticSources.add(parsed.value);
      }
    }
  }
  return { staticSources, interpolatedSources };
}

const zhMap = flattenStrings(zhCN);
const sharedCatalogs = {
  "zh-TW": flattenStrings(zhTW),
  "en-US": flattenStrings(enUS),
  ja: flattenStrings(ja),
  pl: flattenStrings(pl),
  ru: flattenStrings(ru),
  es: flattenStrings(es),
  de: flattenStrings(de),
  fr: flattenStrings(fr),
};

const sharedExact = new Map();
for (const [key, source] of zhMap.entries()) {
  if (source.includes("{{")) continue;
  let entry = sharedExact.get(source);
  if (!entry) {
    entry = {};
    sharedExact.set(source, entry);
  }
  for (const locale of TARGET_LOCALES) {
    const translated = sharedCatalogs[locale].get(key);
    if (translated && !entry[locale]) {
      entry[locale] = translated;
    }
  }
}

const overrides = JSON.parse(fs.readFileSync(OVERRIDES_PATH, "utf8"));
const { staticSources, interpolatedSources } = extractIosTranslationSources();

// Include every static string referenced in iOS plus every curated override entry.
const allExactSources = new Set([...staticSources, ...Object.keys(overrides.exact ?? {})]);
const exactByLocale = Object.fromEntries(TARGET_LOCALES.map((loc) => [loc, {}]));
const missing = [];

for (const source of Array.from(allExactSources).sort()) {
  const overrideEntry = overrides.exact?.[source] ?? {};
  const sharedEntry = sharedExact.get(source) ?? {};
  for (const locale of TARGET_LOCALES) {
    const value = overrideEntry[locale] ?? sharedEntry[locale];
    if (value) {
      exactByLocale[locale][source] = value;
    } else if (/[\u3400-\u9fff]/.test(source)) {
      missing.push({ source, locale });
    }
  }
}

if (missing.length > 0) {
  console.error(`Missing ${missing.length} iOS exact translations:`);
  for (const item of missing.slice(0, 30)) {
    console.error(`  [${item.locale}] ${item.source}`);
  }
  process.exit(1);
}

const templates = (overrides.templates ?? []).map((entry) => {
  for (const locale of TARGET_LOCALES) {
    if (!entry.translations?.[locale]) {
      throw new Error(`Missing template translation [${locale}] for ${entry.pattern}`);
    }
  }
  return {
    pattern: entry.pattern,
    translations: Object.fromEntries(TARGET_LOCALES.map((loc) => [loc, entry.translations[loc]])),
  };
});

// Verify every interpolated Chinese string in Swift matches at least one template rule.
const compiledTemplates = templates.map((t) => new RegExp(t.pattern));
for (const interp of interpolatedSources) {
  if (!/[\u3400-\u9fff]/.test(interp)) continue;
  const sample = interp.replaceAll("${EXPR}", "SAMPLE");
  if (!compiledTemplates.some((rx) => rx.test(sample))) {
    console.error(`Missing template rule for interpolated iOS string: ${interp}`);
    process.exit(1);
  }
}

const catalog = {
  version: 1,
  locales: TARGET_LOCALES,
  exact: exactByLocale,
  templates,
};

const serialized = JSON.stringify(catalog, null, 2) + "\n";

if (process.argv.includes("--check")) {
  const existing = fs.existsSync(OUTPUT_PATH) ? fs.readFileSync(OUTPUT_PATH, "utf8") : "";
  if (existing !== serialized) {
    throw new Error("iOS locale catalog is out of date. Run bun scripts/sync-ios-locales.mjs");
  }
  console.log(`iOS locale catalog is up to date (${allExactSources.size} exact strings, ${templates.length} templates across ${TARGET_LOCALES.length} locales).`);
} else {
  fs.writeFileSync(OUTPUT_PATH, serialized, "utf8");
  console.log(`Generated ${path.relative(ROOT, OUTPUT_PATH)} (${allExactSources.size} exact strings, ${templates.length} templates across ${TARGET_LOCALES.length} locales).`);
}
