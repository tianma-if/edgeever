import { execFileSync } from "node:child_process";

const PROXY_ENV_KEYS = ["HTTP_PROXY", "http_proxy", "HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"];
const NO_PROXY_ENV_KEYS = ["NO_PROXY", "no_proxy"];
const DEFAULT_LOOPBACK_NO_PROXY = ["localhost", "127.0.0.1", "::1"];
const SAFE_NO_PROXY_TOKEN = /^[A-Za-z0-9.*:_/[\]-]+$/;
const EXEC_OPTIONS = { encoding: "utf8", timeout: 2_000, maxBuffer: 64 * 1024, stdio: ["ignore", "pipe", "ignore"] };

const defaultReadMacProxy = () => execFileSync("/usr/sbin/scutil", ["--proxy"], EXEC_OPTIONS);
const defaultReadLinuxProxy = () => execFileSync("gsettings", ["list-recursively", "org.gnome.system.proxy"], EXEC_OPTIONS);

const httpProxyOrigin = (host, rawPort) => {
  const trimmedHost = typeof host === "string" ? host.trim() : "";
  const port = Number(rawPort);
  if (!trimmedHost || !Number.isInteger(port) || port < 1 || port > 65535) return null;
  const bracketed = trimmedHost.includes(":") && !trimmedHost.startsWith("[") ? `[${trimmedHost}]` : trimmedHost;
  try {
    const url = new URL(`http://${bracketed}:${port}`);
    return url.username || url.password || url.pathname !== "/" || url.search || url.hash ? null : url.origin;
  } catch {
    return null;
  }
};

const macProxyUrl = (settings, prefix) => (
  settings[`${prefix}Enable`] === "1" ? httpProxyOrigin(settings[`${prefix}Proxy`], settings[`${prefix}Port`]) : null
);

const unquoteGSettingsString = (raw) => {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (
    trimmed.length >= 2
    && ((trimmed.startsWith("'") && trimmed.endsWith("'")) || (trimmed.startsWith("\"") && trimmed.endsWith("\"")))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
};

const parseGSettingsNoProxy = (raw) => {
  const entries = [];
  const add = (value) => {
    const trimmed = typeof value === "string" ? value.trim() : "";
    if (!trimmed || !SAFE_NO_PROXY_TOKEN.test(trimmed) || entries.includes(trimmed)) return;
    entries.push(trimmed);
  };
  if (typeof raw === "string") {
    const bracketMatch = raw.match(/\[(.*)\]/);
    if (bracketMatch) {
      for (const match of bracketMatch[1].matchAll(/'([^']*)'|"([^"]*)"/g)) {
        add(match[1] ?? match[2]);
      }
    }
  }
  for (const host of DEFAULT_LOOPBACK_NO_PROXY) add(host);
  return entries.join(",");
};

function readMacProxyEnv(readProxy = defaultReadMacProxy) {
  let output;
  try { output = readProxy(); } catch { return null; }
  if (typeof output !== "string") return null;
  const settings = Object.fromEntries([...output.matchAll(/^\s*(\w+)\s*:\s*([^\r\n]+)\s*$/gm)].map((match) => [match[1], match[2].trim()]));
  // The Antigravity ACP binary lacks python-socks. An HTTP proxy supplied in
  // the environment takes precedence over macOS's system SOCKS proxy.
  if (settings.SOCKSEnable !== "1") return null;
  const http = macProxyUrl(settings, "HTTP");
  const https = macProxyUrl(settings, "HTTPS");
  if (!http && !https) return null;
  return { ...(http ? { HTTP_PROXY: http } : {}), ...(https ? { HTTPS_PROXY: https } : {}) };
}

function readLinuxProxyEnv(env, readLinuxProxy = defaultReadLinuxProxy) {
  let output;
  try { output = readLinuxProxy(); } catch { return null; }
  if (typeof output !== "string") return null;
  const settings = new Map();
  for (const line of output.split(/\r?\n/)) {
    const match = line.match(/^\s*([a-z0-9.-]+)\s+([a-z0-9-]+)\s+(.+?)\s*$/);
    if (match) settings.set(`${match[1]} ${match[2]}`, match[3]);
  }
  if (unquoteGSettingsString(settings.get("org.gnome.system.proxy mode")) !== "manual") return null;
  // On Linux, Chromium/Electron read GNOME proxy settings directly while the
  // bundled Python ACP server only checks environment variables. Never read
  // proxy passwords or emit an unauthenticated URL when HTTP auth is enabled.
  const useHttpAuth = settings.get("org.gnome.system.proxy.http use-authentication") === "true";
  const http = useHttpAuth
    ? null
    : httpProxyOrigin(
      unquoteGSettingsString(settings.get("org.gnome.system.proxy.http host")),
      settings.get("org.gnome.system.proxy.http port"),
    );
  const useSameProxy = settings.get("org.gnome.system.proxy use-same-proxy") === "true";
  const https = useSameProxy
    ? http
    : httpProxyOrigin(
      unquoteGSettingsString(settings.get("org.gnome.system.proxy.https host")),
      settings.get("org.gnome.system.proxy.https port"),
    );
  if (!http && !https) return null;
  const noProxy = NO_PROXY_ENV_KEYS.some((key) => env[key])
    ? null
    : parseGSettingsNoProxy(settings.get("org.gnome.system.proxy ignore-hosts"));
  return {
    ...(http ? { HTTP_PROXY: http } : {}),
    ...(https ? { HTTPS_PROXY: https } : {}),
    ...(noProxy ? { NO_PROXY: noProxy } : {}),
  };
}

export function antigravityProxyEnv({ platform = process.platform, env = process.env, readProxy, readLinuxProxy } = {}) {
  if (PROXY_ENV_KEYS.some((key) => env[key])) return null;
  if (platform === "darwin") return readMacProxyEnv(readProxy);
  if (platform === "linux") return readLinuxProxyEnv(env, readLinuxProxy);
  return null;
}

export function withAntigravityProxy(command, options) {
  const proxyEnv = antigravityProxyEnv(options);
  if (!proxyEnv) return command;
  const spec = typeof command === "string" ? { command, args: [] } : command;
  return { ...spec, env: { ...spec.env, ...proxyEnv } };
}
