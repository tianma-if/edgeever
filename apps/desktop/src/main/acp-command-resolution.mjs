import { accessSync, constants as fsConstants, existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RequestError } from "@agentclientprotocol/sdk";
import { normalizeAntigravityMode } from "./acp-path-store.mjs";
import { resolveCodeBuddyCli } from "./codebuddy-cli.mjs";
import { resolveDeepSeekHarnessCli } from "./deepseek-harness-cli.mjs";

export const ADAPTERS = {
  codex: { id: "codex", label: "Codex" },
  claudeCode: { id: "claudeCode", label: "Claude Code" },
  antigravity: { id: "antigravity", label: "Antigravity" },
  openClaw: { id: "openClaw", label: "OpenClaw" },
  openCode: { id: "openCode", label: "OpenCode" },
  hermesAgent: { id: "hermesAgent", label: "Hermes Agent" },
  grokBuild: { id: "grokBuild", label: "Grok Build" },
  deepseekHarness: { id: "deepseekHarness", label: "DeepSeek Harness" },
  piAgent: { id: "piAgent", label: "pi agent" },
  workbuddyCn: { id: "workbuddyCn", label: "WorkBuddy 中国版" },
  workbuddyIntl: { id: "workbuddyIntl", label: "WorkBuddy International" },
  codebuddy: { id: "codebuddy", label: "CodeBuddy" },
};

const AUTH_REQUIRED_CODE = -32000;

export const adapterShell = (id) => ({ ...ADAPTERS[id] });
export const accountCheckFor = (id) => (id === "codebuddy" ? "codebuddy" : id === "workbuddyCn" || id === "workbuddyIntl");

export const adapterFromResolution = (id, resolution) => {
  const adapter = adapterShell(id);
  if (!resolution.ok && resolution.state === "failed") {
    return { ...adapter, state: "failed", detail: resolution.detail || "connection_failed" };
  }
  if (!resolution.ok) return { ...adapter, state: "not_installed", ...(resolution.detail ? { detail: resolution.detail } : {}) };
  return adapter;
};

export const failureFields = (failure) => (
  failure.state === "failed"
    ? { state: "failed", detail: failure.detail || "connection_failed" }
    : { state: failure.state }
);

export const promptFailureMessage = (failure) => {
  if (failure.state === "not_installed") return "not_installed";
  if (failure.state === "needs_login") return "needs_login";
  return failure.detail || "connection_failed";
};

export function isAuthRequiredError(error) {
  if (!error) return false;
  const message = error instanceof Error ? error.message : String(error?.message ?? error);
  if (/auth/i.test(message)) return true;
  return error instanceof RequestError && error.code === AUTH_REQUIRED_CODE;
}

export function sanitizeFailureDetail(error) {
  const message = error instanceof Error ? error.message : String(error?.message ?? error ?? "");
  let text = message.replace(/\s+/g, " ").trim();
  text = text.replace(/https?:\/\/[^\s"']+/gi, "[url]");
  const home = homedir();
  if (home && home !== "/" && home !== "\\") text = text.split(home).join("[path]");
  text = text.replace(/~\/[^\s]+/g, "[path]");
  text = text.replace(/(?:\/[\w.+@-]+){2,}/g, "[path]");
  text = text.replace(/[A-Za-z]:\\(?:[^\\/:*?"<>|\r\n]+\\)*[^\\/:*?"<>|\r\n]*/g, "[path]");
  text = text.replace(/\b(?:[A-Za-z0-9_]*(?:key|token|secret|password|credential)[A-Za-z0-9_]*)=[^\s]+/gi, "[redacted]");
  text = text.replace(/\b(?:bearer|authorization)\s+[^\s]+/gi, "[redacted]");
  text = text.replace(/(["']?[\w-]*(?:key|token|secret|password|credential|authorization)[\w-]*["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s,}]+)/gi, "$1[redacted]");
  text = text.replace(/\b(?:sk-ant-|sk-)[A-Za-z0-9_-]+/g, "[redacted]");
  text = text.replace(/\s+/g, " ").trim();
  if (!text || text === "[path]" || text === "[redacted]") return "connection_failed";
  return text.slice(0, 160);
}

export function classifyAcpFailure(error) {
  if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return { state: "not_installed" };
  if (error?.code === "TIMEOUT" || error?.message === "connection_timeout") {
    return { state: "failed", detail: "connection_timeout" };
  }
  if (isAuthRequiredError(error)) return { state: "needs_login" };
  return { state: "failed", detail: sanitizeFailureDetail(error) };
}

export function promptResultFailure(result) {
  if (result?.stopReason !== "refusal") return null;
  const rawError = result?._meta?.["codebuddy.ai/errorMessage"];
  if (typeof rawError === "string" && rawError.length <= 4_096) {
    try {
      const error = JSON.parse(rawError);
      if (error?.data?.category === "auth" || isAuthRequiredError(error)) return "needs_login";
    } catch { /* The agent may return an unstructured refusal. */ }
  }
  return "agent_refused";
}

export const codexBasenames = (platform = process.platform) => (
  platform === "win32" ? ["codex-acp", "codex-acp.exe"] : ["codex-acp"]
);

const slashRejected = (value) => value.includes("/") || value.includes("\\") || value.includes("\0");

const findOnPath = (names, { access, pathEnv, delimiter, sep }) => {
  for (const dir of String(pathEnv ?? "").split(delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      if (slashRejected(name)) continue;
      const candidate = dir.endsWith("/") || dir.endsWith("\\") ? `${dir}${name}` : `${dir}${sep}${name}`;
      try {
        access(candidate, fsConstants.X_OK);
        return candidate;
      } catch {
        // Try the next PATH entry.
      }
    }
  }
  return null;
};

export function detectInstalledAgentApps({
  platform = process.platform,
  pathEnv = process.env.PATH ?? "",
  home = homedir(),
  env = process.env,
  access = accessSync,
  exists = existsSync,
} = {}) {
  const lookup = (names) => !!findOnPath(names, {
    access,
    pathEnv,
    delimiter: platform === "win32" ? ";" : ":",
    sep: platform === "win32" ? "\\" : "/",
  });
  const candidates = (id) => {
    if (platform === "darwin") return id === "codex"
      ? ["/Applications/Codex.app", path.join(home, "Applications", "Codex.app"), "/Applications/ChatGPT.app/Contents/Resources/codex"]
      : ["/Applications/Antigravity.app", path.join(home, "Applications", "Antigravity.app")];
    if (platform === "win32") return id === "codex"
      ? [env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Programs", "Codex", "Codex.exe")]
      : [env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Programs", "Antigravity", "Antigravity.exe"), env.PROGRAMFILES && path.join(env.PROGRAMFILES, "Antigravity", "Antigravity.exe")];
    return [];
  };
  return ["codex", "antigravity", "piAgent"].filter((id) => {
    if (id === "piAgent") return lookup(platform === "win32" ? ["pi.exe"] : ["pi"])
      || (platform !== "win32" && [path.join(home, ".local", "bin", "pi"), ...(platform === "darwin" ? ["/opt/homebrew/bin/pi", "/usr/local/bin/pi"] : [])].some((candidate) => exists(candidate)));
    const names = platform === "win32" ? [`${id}.exe`, id] : [id];
    return lookup(names) || candidates(id).some((candidate) => candidate && exists(candidate));
  });
}

export const resolutionDeps = (deps = {}) => {
  const platform = deps.platform ?? process.platform;
  return {
    platform,
    home: deps.home ?? homedir(),
    env: deps.env ?? process.env,
    executablePath: deps.executablePath ?? process.execPath,
    access: deps.accessSync ?? accessSync,
    realpath: deps.realpathSync ?? realpathSync,
    stat: deps.statSync ?? statSync,
    exists: deps.existsSync ?? existsSync,
    readFile: deps.readFileSync ?? ((file) => readFileSync(file, "utf8")),
    readdir: deps.readdirSync ?? ((dir) => readdirSync(dir)),
    pathEnv: deps.pathEnv ?? process.env.PATH ?? "",
    delimiter: deps.delimiter ?? (platform === "win32" ? ";" : ":"),
    sep: deps.sep ?? (platform === "win32" ? "\\" : "/"),
  };
};

// Dock, Finder, and Start Menu launches give the desktop process a minimal PATH.
// Agents then fail user MCP configs whose command is a bare `npx` or `npm`.
const desktopToolDirectories = (platform, home, env) => {
  const join = platform === "win32" ? path.win32.join : path.posix.join;
  const volta = join(home, ".volta", "bin");
  const asdf = join(home, ".asdf", "shims");
  const mise = join(home, ".local", "share", "mise", "shims");
  const fnm = join(home, ".fnm", "aliases", "default", "bin");
  if (platform === "win32") {
    return [
      env.APPDATA && join(env.APPDATA, "npm"),
      env.LOCALAPPDATA && join(env.LOCALAPPDATA, "Volta", "bin"),
      volta,
      env.PROGRAMFILES && join(env.PROGRAMFILES, "nodejs"),
      env.LOCALAPPDATA && join(env.LOCALAPPDATA, "fnm", "aliases", "default", "bin"),
    ].filter(Boolean);
  }
  return [
    join(home, ".local", "bin"),
    platform === "darwin" ? "/opt/homebrew/bin" : null,
    "/usr/local/bin",
    volta,
    asdf,
    fnm,
    platform === "darwin"
      ? join(home, "Library", "Application Support", "fnm", "aliases", "default", "bin")
      : join(home, ".local", "share", "fnm", "aliases", "default", "bin"),
    mise,
  ].filter(Boolean);
};

const NVM_VERSION = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/;
const NVM_ALIAS_NAME = /^(?!.*\.\.)[A-Za-z0-9._*-]+(?:\/[A-Za-z0-9._*-]+)?$/;

const compareNodeVersions = (a, b) => {
  const [, ...x] = /^v(\d+)\.(\d+)\.(\d+)/.exec(a) ?? [];
  const [, ...y] = /^v(\d+)\.(\d+)\.(\d+)/.exec(b) ?? [];
  for (let index = 0; index < 3; index += 1) {
    const diff = Number(x[index] ?? -1) - Number(y[index] ?? -1);
    if (diff) return diff;
  }
  return 0;
};

// Resolves nvm's default alias like `nvm use default` does for the common
// forms: an exact or partial version (v22.14.0, 22, v22.14), node/stable,
// lts/* and named aliases stored under ~/.nvm/alias, followed a few levels deep.
export function nvmDefaultVersion(home, { readFile, readdir }) {
  const nvmDir = path.posix.join(home, ".nvm");
  let installed;
  const installedVersions = () => {
    if (installed) return installed;
    try {
      installed = readdir(path.posix.join(nvmDir, "versions", "node"))
        .filter((name) => /^v\d+\.\d+\.\d+$/.test(name))
        .sort(compareNodeVersions);
    } catch {
      installed = [];
    }
    return installed;
  };
  const resolve = (value, depth) => {
    const name = String(value ?? "").trim();
    if (!name || depth > 5 || name === "system" || name.startsWith("iojs")) return null;
    if (/^v\d+\.\d+\.\d+(?:-[A-Za-z0-9.]+)?$/.test(name)) return name;
    const version = NVM_VERSION.exec(name);
    if (version) {
      const parts = version.slice(1).filter((part) => part !== undefined);
      return installedVersions().filter((candidate) => (
        candidate.slice(1).split(".").slice(0, parts.length).join(".") === parts.join(".")
      )).at(-1) ?? null;
    }
    if (name === "node" || name === "stable") return installedVersions().at(-1) ?? null;
    if (!NVM_ALIAS_NAME.test(name)) return null;
    try {
      return resolve(readFile(path.posix.join(nvmDir, "alias", ...name.split("/"))), depth + 1);
    } catch {
      return null;
    }
  };
  return resolve("default", 0);
}

const nvmDefaultBin = (home, exists, readFile, readdir) => {
  const version = nvmDefaultVersion(home, { readFile, readdir });
  if (!version) return null;
  const bin = path.posix.join(home, ".nvm", "versions", "node", version, "bin");
  try {
    return exists(bin) ? bin : null;
  } catch {
    return null;
  }
};

export function desktopToolPath({
  platform = process.platform,
  home = homedir(),
  pathEnv = "",
  env = {},
  exists = existsSync,
  readFile = (file) => readFileSync(file, "utf8"),
  readdir = (dir) => readdirSync(dir),
} = {}) {
  const delimiter = platform === "win32" ? ";" : ":";
  const current = String(pathEnv).split(delimiter).filter(Boolean);
  const seen = new Set(platform === "win32" ? current.map((dir) => dir.toLowerCase()) : current);
  const extras = [];
  const add = (dir) => {
    if (!dir) return;
    const key = platform === "win32" ? dir.toLowerCase() : dir;
    if (seen.has(key)) return;
    let present = false;
    try { present = exists(dir) === true; } catch { present = false; }
    if (!present) return;
    extras.push(dir);
    seen.add(key);
  };
  for (const dir of desktopToolDirectories(platform, home, env)) add(dir);
  if (platform !== "win32") add(nvmDefaultBin(home, exists, readFile, readdir));
  return [...extras, ...current].join(delimiter);
}

export function localExecutable(name, deps) {
  const executable = deps.platform === "win32" ? `${name}.exe` : name;
  const candidates = [findOnPath([executable], deps)];
  if (deps.platform !== "win32") candidates.push(path.join(deps.home, ".local", "bin", name));
  if (deps.platform === "darwin") candidates.push(`/opt/homebrew/bin/${name}`, `/usr/local/bin/${name}`);
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const actual = deps.realpath(candidate);
      if (deps.stat(actual).isFile()) { deps.access(actual, fsConstants.X_OK); return actual; }
    } catch { /* Try another installation. */ }
  }
  return null;
}

function resolveLocalAcpCli(name, args, deps) {
  const executable = localExecutable(name, deps);
  if (!executable) return { ok: false, state: "not_installed" };
  return {
    ok: true,
    command: /\.[cm]?js$/i.test(executable)
      ? { command: deps.executablePath, args: [executable, ...args], env: { ELECTRON_RUN_AS_NODE: "1" } }
      : { command: executable, args },
  };
}

function resolveAgentCli(name, args, deps, explicit = null) {
  const result = explicit ? { ok: true, command: explicit } : resolveLocalAcpCli(name, args, deps);
  if (!result.ok || deps.platform === "win32") return result;
  // Desktop launchers may omit the directories containing node or agent shims.
  const paths = [path.join(deps.home, ".local", "bin"), ...(deps.platform === "darwin" ? ["/opt/homebrew/bin", "/usr/local/bin"] : []), deps.pathEnv];
  return { ...result, command: { ...result.command, env: { ...result.command.env, PATH: paths.join(":") } } };
}

// opencode serves ACP through its own binary (`opencode acp`). When the
// generic PATH lookup misses, probe the documented installation locations
// (https://opencode.ai/v2/docs): the official installer's ~/.opencode/bin,
// the bun/pnpm/mise global bins, Homebrew's Linux prefix, and the Windows
// npm package's real executable, because its PATH shims (.cmd/.ps1) cannot
// spawn without a shell.
function resolveOpenCode(deps) {
  if (deps.platform !== "win32") {
    const viaPath = resolveAgentCli("opencode", ["acp"], deps);
    if (viaPath.ok) return viaPath;
    // GUI launches do not source shell rc files, so installs that only add
    // themselves to PATH through rc files are invisible to the generic lookup.
    const executable = "opencode";
    const candidates = [
      path.join(deps.home, ".opencode", "bin", executable), // curl -fsSL https://opencode.ai/v2/install | bash
      path.join(deps.home, ".bun", "bin", executable), // bun install -g
      ...(deps.platform === "darwin"
        ? [path.join(deps.home, "Library", "pnpm", executable)] // pnpm setup's macOS PNPM_HOME
        : [path.join(deps.home, ".local", "share", "pnpm", executable), "/home/linuxbrew/.linuxbrew/bin/opencode"]), // pnpm on Linux + brew (Linux)
      path.join(deps.home, ".local", "share", "mise", "shims", executable), // mise
    ];
    for (const candidate of candidates) {
      try {
        const actual = deps.realpath(candidate);
        if (deps.stat(actual).isFile()) {
          deps.access(actual, fsConstants.X_OK);
          // Launch the probed path, not its realpath: mise shims are symlinks
          // to the mise binary and dispatch on argv[0], so resolving the link
          // would run "mise acp" instead of "opencode acp".
          return resolveAgentCli("opencode", ["acp"], deps, { command: candidate, args: ["acp"] });
        }
      } catch { /* Try another installation. */ }
    }
    return viaPath;
  }
  // The win32 branch runs with host-independent joins so the Windows path
  // layout resolves identically on every host (the suite runs on Linux CI).
  const join = path.win32.join;
  const name = "opencode.exe";
  const packageCandidates = (dirs) => dirs.filter(Boolean).map((dir) => join(dir, "node_modules", "@opencode", "cli", "bin", name));
  const candidates = [
    findOnPath([name], deps),
    join(deps.home, ".opencode", "bin", name),
    join(deps.home, ".bun", "bin", name), // bun install -g hard-links the real .exe
    // Scoop, Chocolatey, and winget portable links spawn real .exe shims or
    // links without a shell (unlike npm's .cmd/.ps1 shims).
    join(deps.home, "scoop", "shims", name), // scoop (per-user install)
    deps.env.SCOOP && join(deps.env.SCOOP, "shims", name), // scoop (custom root)
    deps.env.SCOOP_GLOBAL && join(deps.env.SCOOP_GLOBAL, "shims", name), // scoop (custom global root)
    deps.env.ProgramData && join(deps.env.ProgramData, "scoop", "shims", name), // scoop (global install)
    deps.env.ProgramData && join(deps.env.ProgramData, "chocolatey", "bin", name), // chocolatey
    deps.env.LOCALAPPDATA && join(deps.env.LOCALAPPDATA, "Microsoft", "WinGet", "Links", name), // winget portable (Anomaly.OpenCode)
    ...packageCandidates(desktopToolDirectories("win32", deps.home, deps.env)),
    ...packageCandidates(String(deps.pathEnv).split(deps.delimiter)),
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const actual = deps.realpath(candidate);
      if (deps.stat(actual).isFile()) { deps.access(actual, fsConstants.X_OK); return { ok: true, command: { command: actual, args: ["acp"] } }; }
    } catch { /* Try another installation. */ }
  }
  return { ok: false, state: "not_installed" };
}

export function withPiPath(command, deps) {
  if (deps.platform === "win32" || findOnPath(["pi"], deps)) return command;
  const candidates = [path.join(deps.home, ".local", "bin", "pi"), ...(deps.platform === "darwin" ? ["/opt/homebrew/bin/pi", "/usr/local/bin/pi"] : [])];
  for (const candidate of candidates) {
    try {
      const actual = deps.realpath(candidate);
      if (!deps.stat(actual).isFile()) continue;
      deps.access(actual, fsConstants.X_OK);
      return { ...command, env: { ...command.env, PATH: `${path.dirname(candidate)}:${deps.pathEnv}` } };
    } catch { /* Try another installation. */ }
  }
  return command;
}

// WorkBuddy 5.8+ ships only dist/codebuddy-lite-wb.mjs. That bundle loads only
// with CODEBUDDY_FORCE_LITE_WB_BUNDLE, and its bare --acp runs a one-shot print
// session; stdio ACP is served only alongside --serve, whose gateway stays on loopback.
function isWorkBuddyLiteBundle(bundledCli, deps) {
  const dist = path.resolve(path.dirname(bundledCli), "../dist");
  return deps.exists(path.join(dist, "codebuddy-lite-wb.mjs")) && !deps.exists(path.join(dist, "codebuddy.js"));
}

function workBuddyCommand(executablePath, bundledCli, id, nativeBootstrap = false, liteBundle = false) {
  const edition = id === "workbuddyCn" ? { CODEBUDDY_INTERNET_ENVIRONMENT: "internal" } : {};
  const acpArgs = liteBundle ? ["--acp", "--serve", "--acp-transport", "stdio", "--host", "127.0.0.1"] : ["--acp"];
  const bundleEnv = liteBundle ? { CODEBUDDY_FORCE_LITE_WB_BUNDLE: "1", SERVER__HOST: "127.0.0.1" } : {};
  return bundledCli
    ? { command: executablePath, args: [...(nativeBootstrap ? [fileURLToPath(new URL("./workbuddy-launch.cjs", import.meta.url))] : []), bundledCli, ...acpArgs], env: { ...edition, ...bundleEnv, ELECTRON_RUN_AS_NODE: "1" }, ...(id === "workbuddyIntl" ? { unsetEnv: ["CODEBUDDY_INTERNET_ENVIRONMENT"] } : {}) }
    : { command: executablePath, args: ["--acp"], env: edition, ...(id === "workbuddyIntl" ? { unsetEnv: ["CODEBUDDY_INTERNET_ENVIRONMENT"] } : {}) };
}

function resolveWorkBuddy(id, deps) {
  const homeApplications = path.join(deps.home, "Applications");
  const macApps = id === "workbuddyCn" ? ["WorkBuddy.app", "WorkBuddy AI.app"] : ["WorkBuddy AI.app", "WorkBuddy.app"];
  const candidates = deps.platform === "darwin"
    ? macApps.flatMap((name) => [path.join("/Applications", name), path.join(homeApplications, name)])
      .map((app) => path.join(app, "Contents", "Resources", "app.asar.unpacked", "cli", "bin", "codebuddy"))
    : deps.platform === "win32"
      ? [deps.env.LOCALAPPDATA && path.join(deps.env.LOCALAPPDATA, "Programs", "WorkBuddy"), deps.env.LOCALAPPDATA && path.join(deps.env.LOCALAPPDATA, "WorkBuddy"), deps.env.PROGRAMFILES && path.join(deps.env.PROGRAMFILES, "WorkBuddy")]
        .filter(Boolean).map((folder) => path.join(folder, "resources", "app.asar.unpacked", "cli", "bin", "codebuddy"))
      : [];
  for (const candidate of candidates) {
    try {
      const actual = deps.realpath(candidate);
      if (!deps.stat(actual).isFile()) continue;
      deps.access(actual, fsConstants.R_OK);
      const liteBundle = isWorkBuddyLiteBundle(actual, deps);
      if (deps.platform === "darwin") {
        const executable = path.resolve(path.dirname(actual), "../../../../MacOS/Electron");
        if (deps.exists(executable)) {
          return { ok: true, command: workBuddyCommand(executable, actual, id, true, liteBundle) };
        }
      }
      return { ok: true, command: workBuddyCommand(deps.executablePath, actual, id, false, liteBundle) };
    } catch { /* Try another installed WorkBuddy application. */ }
  }
  const external = findOnPath(deps.platform === "win32" ? ["codebuddy.exe"] : ["codebuddy"], deps);
  return external
    ? { ok: true, command: workBuddyCommand(external, null, id) }
    : { ok: false, state: "not_installed" };
}

function resolveGrok(configured, deps) {
  const executable = deps.platform === "win32" ? "grok.exe" : "grok";
  const explicit = typeof configured === "string" && configured.trim() ? configured.trim() : null;
  if (explicit && (explicit.includes("\0") || !path.isAbsolute(explicit) || explicit.split(/[/\\]/).includes(".."))) {
    return { ok: false, state: "failed", detail: "invalid_path" };
  }
  const candidates = explicit ? [explicit] : [
    findOnPath([executable], deps),
    path.join(deps.home, ".grok", "bin", executable),
    ...(deps.platform === "darwin" ? [`/opt/homebrew/bin/${executable}`, `/usr/local/bin/${executable}`] : []),
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const actual = deps.realpath(candidate);
      if (!deps.stat(actual).isFile()) continue;
      deps.access(actual, fsConstants.X_OK);
      return { ok: true, command: { command: actual, args: ["agent", "stdio"] } };
    } catch { /* Try another installed Grok binary. */ }
  }
  return { ok: false, state: explicit ? "failed" : "not_installed", ...(explicit ? { detail: "invalid_path" } : {}) };
}

function resolveCodex(configured, deps) {
  const allowed = codexBasenames(deps.platform);
  let names = allowed;
  if (typeof configured === "string" && configured.trim()) {
    const name = configured.trim();
    if (slashRejected(name) || !allowed.includes(name)) return { ok: false, state: "failed", detail: "invalid_path" };
    names = [name];
  }
  const command = findOnPath(names, deps);
  return command ? { ok: true, command } : { ok: false, state: "not_installed" };
}

function localAntigravityCli(deps) {
  const executable = deps.platform === "win32" ? "agy.exe" : "agy";
  const candidates = [
    findOnPath([executable], deps),
    path.join(deps.home, ".local", "bin", executable),
    ...(deps.platform === "darwin" ? ["/opt/homebrew/bin/agy", "/usr/local/bin/agy"] : []),
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const actual = deps.realpath(candidate);
      if (deps.stat(actual).isFile()) { deps.access(actual, fsConstants.X_OK); return actual; }
    } catch { /* Try another installation. */ }
  }
  return null;
}

function resolveAntigravity(configured, deps, launchMode = "standalone") {
  const mode = normalizeAntigravityMode(launchMode);
  if (typeof configured !== "string" || !configured.trim()) {
    if (mode !== "cli") return { ok: false, state: "not_installed" };
    const cli = localAntigravityCli(deps);
    return cli ? { ok: true, command: { command: cli, args: ["acp"] } } : { ok: false, state: "not_installed" };
  }
  const raw = configured.trim();
  const isAbsolutePath = deps.platform === "win32" ? path.win32.isAbsolute(raw) : path.isAbsolute(raw);
  if (raw.includes("\0") || !isAbsolutePath || raw.split(/[/\\]/).includes("..")) {
    return { ok: false, state: "failed", detail: "invalid_path" };
  }
  let resolvedPath;
  try {
    resolvedPath = deps.realpath(raw);
  } catch (error) {
    return error?.code === "ENOENT"
      ? { ok: false, state: "not_installed" }
      : { ok: false, state: "failed", detail: "invalid_path" };
  }
  let info;
  try {
    info = deps.stat(resolvedPath);
  } catch (error) {
    return error?.code === "ENOENT"
      ? { ok: false, state: "not_installed" }
      : { ok: false, state: "failed", detail: "invalid_path" };
  }
  if (typeof info?.isFile !== "function" || !info.isFile()) return { ok: false, state: "failed", detail: "invalid_path" };
  if (mode === "cli") {
    return { ok: true, command: { command: resolvedPath, args: ["acp"] } };
  }
  return { ok: true, command: resolvedPath };
}

export function resolveAcpCommand(input, deps = {}) {
  const resolved = resolutionDeps(deps);
  const id = input?.id;
  if (!Object.hasOwn(ADAPTERS, id)) return { ok: false, state: "failed", detail: "unknown_adapter" };
  if (id === "codex") return resolveCodex(input?.path, resolved);
  if (id === "claudeCode") return resolveAgentCli("claude-agent-acp", [], resolved);
  if (id === "antigravity") return resolveAntigravity(input?.path, resolved, input?.launchMode);
  if (id === "openClaw") return resolveAgentCli("openclaw", ["acp"], resolved);
  if (id === "openCode") return resolveOpenCode(resolved);
  if (id === "hermesAgent") return resolveAgentCli("hermes", ["acp"], resolved);
  if (id === "grokBuild") return resolveGrok(input?.path, resolved);
  if (id === "deepseekHarness") {
    return resolveDeepSeekHarnessCli(resolved, resolveLocalAcpCli, desktopToolDirectories("win32", resolved.home, resolved.env));
  }
  if (id === "codebuddy") {
    return resolveCodeBuddyCli({
      ...resolved,
      executableMode: fsConstants.X_OK,
      toolPath: desktopToolPath({ platform: resolved.platform, home: resolved.home, pathEnv: resolved.pathEnv, env: resolved.env, exists: resolved.exists, readFile: resolved.readFile, readdir: resolved.readdir }),
    });
  }
  if (id === "piAgent") {
    if (!localExecutable("pi", resolved)) return { ok: false, state: "not_installed" };
    const adapter = resolveLocalAcpCli("pi-acp", [], resolved);
    return adapter.ok ? { ...adapter, command: withPiPath(adapter.command, resolved) } : { ...adapter, detail: "adapter_missing" };
  }
  return resolveWorkBuddy(id, resolved);
}
