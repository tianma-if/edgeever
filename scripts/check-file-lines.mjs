import { execFileSync } from "node:child_process";
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_MAX_LINES = 1000;
export const DEFAULT_GRACE_LINES = 50;

const SOURCE_FILE_PATTERN = /\.(?:ts|tsx|js|jsx|mjs|cjs|swift|rs)$/;

const EXEMPT_PATTERNS = [
  /\.d\.m?ts$/,
  /(?:^|\/)(?:dist|build|vendor|node_modules|\.git|\.astro|\.wrangler)\//,
  /(?:^|\/)(?:tests|__tests__)\//,
  /\.(?:test|spec)\.[^/]+$/,
  /Tests\.swift$/,
  /(?:^|\/)i18n\//,
  /(?:^|\/)i18n\.[^/]+$/,
  /(?:^|\/)mobile-locale\.tsx$/,
  /(?:^|\/)[^/]+[-.]styles\.[^/]+$/,
  /^apps\/site\/src\/data\//,
  /^apps\/api\/src\/demo-seed-data\.ts$/,
  /^packages\/shared\/src\/poster-design-catalog\.ts$/,
];

const WALK_IGNORED_DIRS = new Set([
  ".git",
  ".astro",
  ".wrangler",
  "node_modules",
  "dist",
  "build",
  "target",
  "vendor",
]);

export const normalizeRelPath = (filePath) => filePath.replaceAll("\\", "/");

export const isTargetSourceFile = (filePath) => {
  const relPath = normalizeRelPath(filePath);
  if (!SOURCE_FILE_PATTERN.test(relPath)) return false;
  return !EXEMPT_PATTERNS.some((pattern) => pattern.test(relPath));
};

export const countLines = (content) => {
  if (!content) return 0;
  const normalized = content.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n").length;
  return normalized.endsWith("\n") ? lines - 1 : lines;
};

const walkFiles = (rootDir, currentDir = rootDir, result = []) => {
  for (const entry of readdirSync(currentDir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (WALK_IGNORED_DIRS.has(entry.name)) continue;
      walkFiles(rootDir, join(currentDir, entry.name), result);
      continue;
    }
    if (!entry.isFile()) continue;
    const relPath = normalizeRelPath(relative(rootDir, join(currentDir, entry.name)));
    if (isTargetSourceFile(relPath)) {
      result.push(relPath);
    }
  }
  return result;
};

export const listCandidateFiles = (repoRoot) => {
  if (existsSync(resolve(repoRoot, ".git"))) {
    try {
      const output = execFileSync(
        "git",
        ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
        {
          cwd: repoRoot,
          encoding: "utf8",
          maxBuffer: 32 * 1024 * 1024,
        },
      );
      return output
        .split("\0")
        .filter(Boolean)
        .map(normalizeRelPath)
        .filter((relPath) => isTargetSourceFile(relPath))
        .filter((relPath) => {
          const absPath = resolve(repoRoot, relPath);
          return existsSync(absPath) && statSync(absPath).isFile();
        })
        .sort();
    } catch {
      // Fall back to filesystem traversal when git is unavailable.
    }
  }
  return walkFiles(repoRoot).sort();
};

export const collectFileLineCounts = (repoRoot, files = listCandidateFiles(repoRoot)) => {
  const counts = new Map();
  for (const relPath of files) {
    const content = readFileSync(resolve(repoRoot, relPath), "utf8");
    counts.set(relPath, countLines(content));
  }
  return counts;
};

export const readBaseline = (baselinePath) => {
  const raw = JSON.parse(readFileSync(baselinePath, "utf8"));
  const maxLines = Number.isInteger(raw.maxLines) && raw.maxLines > 0
    ? raw.maxLines
    : DEFAULT_MAX_LINES;
  const graceLines = Number.isInteger(raw.graceLines) && raw.graceLines >= 0
    ? raw.graceLines
    : DEFAULT_GRACE_LINES;
  const files = raw.files && typeof raw.files === "object" && !Array.isArray(raw.files)
    ? raw.files
    : {};
  return { maxLines, graceLines, files };
};

export const evaluateFileLines = ({ counts, baseline, strict = false }) => {
  const maxLines = baseline.maxLines ?? DEFAULT_MAX_LINES;
  const graceLines = strict ? 0 : (baseline.graceLines ?? DEFAULT_GRACE_LINES);
  const baselineFiles = baseline.files ?? {};

  const violations = [];
  const ratchetable = [];
  const stale = [];
  const candidates = [];

  for (const [file, lines] of counts.entries()) {
    if (lines > maxLines) {
      candidates.push({ file, lines, baseline: baselineFiles[file] ?? null });
    }
    if (Object.hasOwn(baselineFiles, file)) {
      const recorded = baselineFiles[file];
      const limit = recorded + graceLines;
      if (lines > limit) {
        violations.push({
          type: "baseline-exceeded",
          file,
          lines,
          baseline: recorded,
          limit,
          excess: lines - limit,
        });
      } else if (lines < recorded) {
        ratchetable.push({
          file,
          baseline: recorded,
          lines,
          saved: recorded - lines,
          removed: lines <= maxLines,
        });
      }
    } else if (lines > maxLines) {
      violations.push({
        type: "new-over-limit",
        file,
        lines,
        limit: maxLines,
        excess: lines - maxLines,
      });
    }
  }

  for (const file of Object.keys(baselineFiles).sort()) {
    if (!counts.has(file)) {
      stale.push({ file, baseline: baselineFiles[file] });
    }
  }

  violations.sort((a, b) => b.excess - a.excess || a.file.localeCompare(b.file));
  ratchetable.sort((a, b) => b.saved - a.saved || a.file.localeCompare(b.file));
  candidates.sort((a, b) => b.lines - a.lines || a.file.localeCompare(b.file));

  return {
    ok: violations.length === 0,
    maxLines,
    graceLines,
    scannedCount: counts.size,
    baselineCount: Object.keys(baselineFiles).length,
    violations,
    ratchetable,
    stale,
    candidates,
  };
};

export const computeRatchetBaseline = ({ counts, baseline }) => {
  const maxLines = baseline.maxLines ?? DEFAULT_MAX_LINES;
  const graceLines = baseline.graceLines ?? DEFAULT_GRACE_LINES;
  const nextFiles = {};
  for (const file of Object.keys(baseline.files ?? {}).sort()) {
    const current = counts.get(file);
    if (current === undefined || current <= maxLines) continue;
    nextFiles[file] = Math.min(baseline.files[file], current);
  }
  return { maxLines, graceLines, files: nextFiles };
};

export const computeUpdatedBaseline = ({
  counts,
  maxLines = DEFAULT_MAX_LINES,
  graceLines = DEFAULT_GRACE_LINES,
}) => {
  const nextFiles = {};
  for (const file of [...counts.keys()].sort()) {
    const lines = counts.get(file);
    if (lines > maxLines) {
      nextFiles[file] = lines;
    }
  }
  return { maxLines, graceLines, files: nextFiles };
};

export const formatBaselineJson = (baseline) => `${JSON.stringify(baseline, null, 2)}\n`;

const parseArgs = (argv) => {
  const flags = {
    ratchet: false,
    update: false,
    strict: false,
    json: false,
    top: 10,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--ratchet") flags.ratchet = true;
    else if (arg === "--update") flags.update = true;
    else if (arg === "--strict") flags.strict = true;
    else if (arg === "--json") flags.json = true;
    else if (arg === "--top" && argv[i + 1]) {
      const parsed = Number.parseInt(argv[i + 1], 10);
      if (Number.isInteger(parsed) && parsed > 0) flags.top = parsed;
      i += 1;
    }
  }
  return flags;
};

const runCli = () => {
  const flags = parseArgs(process.argv.slice(2));
  const scriptDir = resolve(fileURLToPath(new URL(".", import.meta.url)));
  const repoRoot = resolve(scriptDir, "..");
  const baselinePath = resolve(scriptDir, "file-lines-baseline.json");

  const counts = collectFileLineCounts(repoRoot);

  if (flags.update) {
    const existing = existsSync(baselinePath)
      ? readBaseline(baselinePath)
      : { maxLines: DEFAULT_MAX_LINES, graceLines: DEFAULT_GRACE_LINES, files: {} };
    const updated = computeUpdatedBaseline({
      counts,
      maxLines: existing.maxLines,
      graceLines: existing.graceLines,
    });
    writeFileSync(baselinePath, formatBaselineJson(updated), "utf8");
    console.log(
      `Updated ${normalizeRelPath(relative(repoRoot, baselinePath))}: ` +
        `${Object.keys(updated.files).length} files > ${updated.maxLines} lines (grace +${updated.graceLines}).`,
    );
    return;
  }

  let baseline = readBaseline(baselinePath);
  let ratchetedSummary = null;

  if (flags.ratchet) {
    const beforeJson = formatBaselineJson(baseline);
    const tightened = computeRatchetBaseline({ counts, baseline });
    const afterJson = formatBaselineJson(tightened);
    if (beforeJson !== afterJson) {
      writeFileSync(baselinePath, afterJson, "utf8");
      ratchetedSummary = {
        beforeCount: Object.keys(baseline.files).length,
        afterCount: Object.keys(tightened.files).length,
      };
    }
    baseline = tightened;
  }

  const result = evaluateFileLines({ counts, baseline, strict: flags.strict });

  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          ...result,
          topCandidates: result.candidates.slice(0, flags.top),
          ratcheted: ratchetedSummary,
        },
        null,
        2,
      ),
    );
    if (!result.ok) process.exit(1);
    return;
  }

  if (ratchetedSummary) {
    console.log(
      `Ratcheted baseline: ${ratchetedSummary.beforeCount} -> ${ratchetedSummary.afterCount} legacy files.`,
    );
  }

  if (!result.ok) {
    console.error(
      `File line-count check failed (${result.violations.length} violation(s), ` +
        `limit=${result.maxLines}, legacy grace=+${result.graceLines}):`,
    );
    for (const v of result.violations) {
      if (v.type === "new-over-limit") {
        console.error(`  - ${v.file}: ${v.lines} lines (limit ${v.limit}, +${v.excess})`);
      } else {
        console.error(
          `  - ${v.file}: ${v.lines} lines (baseline ${v.baseline}, limit ${v.limit}, +${v.excess})`,
        );
      }
    }
    console.error(
      "Extract independent logic into a sibling module instead of growing files over the limit.",
    );
    process.exit(1);
  }

  console.log(
    `OK: scanned ${result.scannedCount} files, ${result.baselineCount} legacy >${result.maxLines}-line ` +
      `files within budget (grace +${result.graceLines}).`,
  );

  if (result.candidates.length > 0) {
    const topList = result.candidates.slice(0, flags.top);
    console.log(`Top ${topList.length} refactor candidates:`);
    for (const item of topList) {
      console.log(`  ${String(item.lines).padStart(5, " ")}  ${item.file}`);
    }
  }

  if (result.ratchetable.length > 0 || result.stale.length > 0) {
    console.log(
      `Hint: ${result.ratchetable.length} baseline file(s) shrank and ${result.stale.length} entry(s) are stale; ` +
        "run `bun run check:file-lines -- --ratchet` to tighten.",
    );
  }
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
