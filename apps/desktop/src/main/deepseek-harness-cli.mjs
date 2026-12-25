import { constants as fsConstants } from "node:fs";
import path from "node:path";

const MAX_SHIM_BYTES = 32 * 1024;
const ACP_ARGS = ["--profile", "acp"];
const NPM_SHIM_TAIL_RE = /^endlocal\s*&\s*goto\s+#_undefined_#\s+2>\s*nul\s*\|\|\s*title\s+%comspec%\s*&\s*(.+)$/i;
const SHELL_META_RE = /[&|><^;\r\n]/;
const PLACEHOLDER_RE = /%(~dp0|~f0)|%([^%]+)%/gi;

const isRegularFile = (candidate, deps, { executable = false } = {}) => {
  try {
    if (!deps.stat(candidate).isFile()) return false;
    deps.access(candidate, executable ? fsConstants.X_OK : fsConstants.R_OK);
    return true;
  } catch {
    return false;
  }
};

const safeRealpath = (candidate, deps) => {
  try {
    return deps.realpath(candidate);
  } catch {
    return candidate;
  }
};

const findAllShimCandidates = (names, pathDirs, deps) => {
  const found = [];
  for (const dir of pathDirs) {
    for (const name of names) {
      const candidate = dir.endsWith("\\") || dir.endsWith("/")
        ? `${dir}${name}`
        : path.win32.join(dir, name);
      if (isRegularFile(candidate, deps)) found.push(candidate);
    }
  }
  return found;
};

const findNodeExecutable = (searchDirs, deps) => {
  for (const dir of searchDirs) {
    if (!dir) continue;
    const candidate = path.win32.join(dir, "node.exe");
    if (isRegularFile(candidate, deps, { executable: true })) {
      return safeRealpath(candidate, deps);
    }
  }
  return null;
};

const expandVariables = (value, vars) => {
  let unresolved = false;
  const expanded = value.replace(PLACEHOLDER_RE, (match, specialKey, varKey) => {
    const normalized = (specialKey ?? varKey).toLowerCase();
    if (vars.has(normalized)) return vars.get(normalized);
    unresolved = true;
    return match;
  });
  return { expanded, unresolved };
};

const tokenizeCommandLine = (line) => {
  const tokens = [];
  let current = "";
  let inQuotes = false;
  for (let index = 0; index < line.length; index += 1) {
    const ch = line[index];
    if (ch === "\"") {
      inQuotes = !inQuotes;
      continue;
    }
    if (!inQuotes && /\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = "";
      }
      continue;
    }
    current += ch;
  }
  if (inQuotes) return null;
  if (current) tokens.push(current);
  return tokens;
};

const stripOuterQuotes = (value) => (
  value.length >= 2 && value.startsWith("\"") && value.endsWith("\"")
    ? value.slice(1, -1)
    : value
);

const parseSetAssignment = (trimmed) => {
  if (!/^set\s+/i.test(trimmed)) return null;
  const rest = trimmed.slice(4).trim();
  const body = stripOuterQuotes(rest);
  const eq = body.indexOf("=");
  if (eq <= 0) return null;
  const key = body.slice(0, eq).trim();
  const rawValue = stripOuterQuotes(body.slice(eq + 1).trim());
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) return null;
  return { key, rawValue };
};

const applySetStatement = (trimmed, vars, state) => {
  const parsed = parseSetAssignment(trimmed);
  if (!parsed) return false;
  if (/^pathext$/i.test(parsed.key)) return true;
  const { expanded, unresolved } = expandVariables(parsed.rawValue, vars);
  if (unresolved) return true;
  const lower = parsed.key.toLowerCase();
  vars.set(lower, expanded);
  if (lower === "electron_run_as_node" && expanded.trim() === "1") {
    state.electronRunAsNode = true;
  }
  return true;
};

const buildSeededVars = (shimPath, shimDir, env = {}) => {
  const vars = new Map();
  for (const envKey of ["LOCALAPPDATA", "APPDATA", "ProgramFiles", "ProgramFiles(x86)", "USERPROFILE", "SystemRoot"]) {
    const val = env[envKey] ?? env[envKey.toUpperCase()] ?? env[envKey.toLowerCase()];
    if (typeof val === "string" && val) vars.set(envKey.toLowerCase(), val);
  }
  vars.set("~dp0", shimDir.endsWith("\\") ? shimDir : `${shimDir}\\`);
  vars.set("~f0", shimPath);
  return vars;
};

const extractInvocationSegment = (trimmed) => {
  const npmMatch = NPM_SHIM_TAIL_RE.exec(trimmed);
  const segment = npmMatch ? npmMatch[1].trim() : trimmed;
  if (!segment || SHELL_META_RE.test(segment)) return null;
  return /\s%\*$/.test(segment) ? segment : null;
};

/**
 * Parses a Windows `.cmd` / `.bat` shim for `dsh` into a direct non-shell
 * command plan (`DeepSeek Harness.exe` or `node.exe` + JS entrypoint),
 * avoiding `cmd.exe` while preserving `ELECTRON_RUN_AS_NODE=1` and fixed args.
 */
export function parseWindowsDshCmdShim(shimPath, deps, pathDirs = [], extraNodeDirs = []) {
  let content;
  try {
    content = deps.readFile(shimPath);
  } catch {
    return null;
  }
  if (typeof content !== "string" || content.length === 0 || content.length > MAX_SHIM_BYTES || content.includes("\0")) {
    return null;
  }
  const normalizedContent = content.charCodeAt(0) === 0xFEFF ? content.slice(1) : content;
  const shimDir = path.win32.dirname(shimPath);
  const vars = buildSeededVars(shimPath, shimDir, deps.env);
  const state = { electronRunAsNode: false };

  let blockMode = "normal"; // "normal" | "skip-then" | "take-then" | "skip-else" | "take-else"
  let invocationTokens = null;

  for (const rawLine of normalizedContent.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    if (blockMode === "skip-then" || blockMode === "take-then") {
      const elseMatch = /^\)\s*else\s*\($/i.exec(trimmed);
      if (elseMatch) {
        blockMode = blockMode === "skip-then" ? "take-else" : "skip-else";
        continue;
      }
      if (trimmed === ")") {
        blockMode = "normal";
        continue;
      }
      if (blockMode === "skip-then") continue;
    } else if (blockMode === "skip-else" || blockMode === "take-else") {
      if (trimmed === ")") {
        blockMode = "normal";
        continue;
      }
      if (blockMode === "skip-else") continue;
    }

    if (/^@?echo\s+off$/i.test(trimmed) || /^rem(?:\s|$)/i.test(trimmed) || trimmed.startsWith("::") || trimmed.startsWith(":")) {
      continue;
    }
    if (/^(?:setlocal|endlocal|goto\s+\S+|call\s+:\S+|exit\s+\/b(?:\s+\d+)?)$/i.test(trimmed)) {
      continue;
    }

    const ifExistMatch = /^if\s+exist\s+("[^"]+"|\S+)\s+\($/i.exec(trimmed);
    if (ifExistMatch) {
      const targetExpr = stripOuterQuotes(ifExistMatch[1]);
      const { expanded, unresolved } = expandVariables(targetExpr, vars);
      const exists = !unresolved && isRegularFile(path.win32.resolve(shimDir, expanded), deps);
      blockMode = exists ? "take-then" : "skip-then";
      continue;
    }

    if (applySetStatement(trimmed, vars, state)) continue;

    const segment = extractInvocationSegment(trimmed);
    if (!segment) continue;

    const rawTokens = tokenizeCommandLine(segment);
    if (!rawTokens || rawTokens.length < 3 || rawTokens.at(-1) !== "%*") continue;

    const expandedTokens = [];
    let hasUnresolved = false;
    for (const token of rawTokens.slice(0, -1)) {
      const { expanded, unresolved } = expandVariables(token, vars);
      if (unresolved) {
        hasUnresolved = true;
        break;
      }
      expandedTokens.push(expanded);
    }
    if (!hasUnresolved) {
      invocationTokens = expandedTokens;
      break;
    }
  }

  if (!invocationTokens || invocationTokens.length < 2) return null;

  const [exeToken, ...argTokens] = invocationTokens;
  let exeActual;
  if (/^node(?:\.exe)?$/i.test(exeToken)) {
    exeActual = findNodeExecutable([shimDir, ...pathDirs, ...extraNodeDirs], deps);
  } else {
    const resolvedExe = path.win32.resolve(shimDir, exeToken);
    if (/\.exe$/i.test(resolvedExe) && isRegularFile(resolvedExe, deps, { executable: true })) {
      exeActual = safeRealpath(resolvedExe, deps);
    }
  }
  if (!exeActual) return null;

  const entryIndex = argTokens.findIndex((token) => !token.startsWith("-") && /\.[cm]?js$/i.test(token));
  if (entryIndex === -1) return null;

  const resolvedEntry = path.win32.resolve(shimDir, argTokens[entryIndex]);
  if (!isRegularFile(resolvedEntry, deps)) return null;
  const entryActual = safeRealpath(resolvedEntry, deps);

  const finalArgs = [
    ...argTokens.slice(0, entryIndex),
    entryActual,
    ...argTokens.slice(entryIndex + 1),
    ...ACP_ARGS,
  ];
  const needsElectronRunAsNode = state.electronRunAsNode || !/(?:^|\\)node\.exe$/i.test(exeActual);
  return {
    ok: true,
    command: {
      command: exeActual,
      args: finalArgs,
      ...(needsElectronRunAsNode ? { env: { ELECTRON_RUN_AS_NODE: "1" } } : {}),
    },
  };
}

/**
 * Resolves DeepSeek Harness (`dsh`). On Windows, checks `dsh.exe` first and
 * then parses `dsh.cmd` / `dsh.bat` shims directly without spawning `cmd.exe`.
 */
export function resolveDeepSeekHarnessCli(deps, resolveLocalAcpCli, extraNodeDirs = []) {
  if (deps.platform !== "win32") {
    return resolveLocalAcpCli("dsh", ACP_ARGS, deps);
  }
  const directExe = resolveLocalAcpCli("dsh", ACP_ARGS, deps);
  if (directExe.ok) return directExe;

  const pathDirs = String(deps.pathEnv ?? "").split(deps.delimiter || ";").filter(Boolean);
  const shims = findAllShimCandidates(["dsh.cmd", "dsh.bat"], pathDirs, deps);
  if (shims.length === 0) return { ok: false, state: "not_installed" };

  for (const shim of shims) {
    const parsed = parseWindowsDshCmdShim(shim, deps, pathDirs, extraNodeDirs);
    if (parsed?.ok) return parsed;
  }
  return { ok: false, state: "failed", detail: "unsupported_cmd_shim" };
}
