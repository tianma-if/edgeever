export const DEFAULT_DESKTOP_PROXY_BYPASS_RULES = "localhost,127.0.0.1,<local>,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16";

const DESKTOP_PROXY_MODES = new Set(["system", "custom", "direct"]);

const DESKTOP_PROXY_HOST_PATTERN = /^[A-Za-z0-9][A-Za-z0-9.-]*$/;

// Accepts "host:port" (treated as an HTTP proxy for all schemes), with optional
// "http://", "https://", or "socks5://" prefixes. The "https://" and "socks5://"
// prefixes are kept in the resulting rule so Chromium treats the proxy itself as
// a TLS or SOCKS5 endpoint instead of plain HTTP. Credentials ("user:pass@host")
// are rejected on purpose: the desktop never stores proxy secrets in plain text.
export const normalizeDesktopProxyAddress = (value) => {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw || /\s|@/.test(raw)) return null;
  let scheme = "";
  let rest = raw;
  const schemeMatch = /^(https?|socks5):\/\//i.exec(raw);
  if (schemeMatch) {
    scheme = schemeMatch[1].toLowerCase();
    rest = raw.slice(schemeMatch[0].length);
  }
  if (!rest || /[/@]/.test(rest)) return null;
  const separator = rest.lastIndexOf(":");
  if (separator <= 0) return null;
  const host = rest.slice(0, separator);
  const port = rest.slice(separator + 1);
  if (!DESKTOP_PROXY_HOST_PATTERN.test(host)) return null;
  if (!/^\d{1,5}$/.test(port)) return null;
  const portNumber = Number(port);
  if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) return null;
  if (scheme === "socks5") return `socks5://${host}:${portNumber}`;
  if (scheme === "https") return `https://${host}:${portNumber}`;
  return `${host}:${portNumber}`;
};

// Comma-separated Electron proxyBypassRules. Only trims and drops empties; the
// rule syntax (host patterns, "<local>", CIDR ranges) is left to the user.
export const normalizeDesktopProxyBypassRules = (value) => {
  if (typeof value !== "string") return null;
  return value.split(",").map((rule) => rule.trim()).filter(Boolean).join(",");
};

// Stored preferences must fall back to "system" (today's behavior) whenever any
// field is unusable, so a broken file can never leave the desktop without a
// proxy configuration.
export const parseDesktopProxyPreference = (raw) => {
  const fallback = { mode: "system", address: "", bypassRules: DEFAULT_DESKTOP_PROXY_BYPASS_RULES };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fallback;
  const { mode } = raw;
  if (!DESKTOP_PROXY_MODES.has(mode)) return fallback;
  if (mode !== "custom") {
    // Draft fields typed for a custom proxy stay stored in the other modes so
    // switching back does not lose what the user entered. They are inert here.
    return {
      mode,
      address: normalizeDesktopProxyAddress(raw.address) ?? "",
      bypassRules: normalizeDesktopProxyBypassRules(raw.bypassRules) ?? DEFAULT_DESKTOP_PROXY_BYPASS_RULES,
    };
  }
  const address = normalizeDesktopProxyAddress(raw.address);
  if (!address) return fallback;
  const bypassRules = normalizeDesktopProxyBypassRules(raw.bypassRules);
  if (bypassRules === null) return fallback;
  return { mode, address, bypassRules };
};

export const normalizeDesktopProxyPatch = (patch) => {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return null;
  const { mode } = patch;
  if (!DESKTOP_PROXY_MODES.has(mode)) return null;
  if (mode !== "custom") {
    return {
      mode,
      address: normalizeDesktopProxyAddress(patch.address) ?? "",
      bypassRules: normalizeDesktopProxyBypassRules(patch.bypassRules) ?? DEFAULT_DESKTOP_PROXY_BYPASS_RULES,
    };
  }
  const address = normalizeDesktopProxyAddress(patch.address);
  if (!address) return null;
  const bypassRules = normalizeDesktopProxyBypassRules(patch.bypassRules);
  if (bypassRules === null) return null;
  return { mode, address, bypassRules };
};

// The exact object handed to session.setProxy().
export const desktopProxyConfig = (preference) => {
  if (!preference || preference.mode === "system") return { mode: "system" };
  if (preference.mode === "direct") return { mode: "direct" };
  return {
    mode: "fixed_servers",
    proxyRules: normalizeDesktopProxyAddress(preference.address) ?? "",
    proxyBypassRules: normalizeDesktopProxyBypassRules(preference.bypassRules) ?? "",
  };
};

export const createDesktopProxyController = ({
  preferencePath,
  readFile,
  writeFile,
  rename,
  unlink,
  applyProxy,
}) => {
  let saved = parseDesktopProxyPreference(null);
  let chain = Promise.resolve();

  const state = (error) => ({
    ...saved,
    ...(error ? { error } : {}),
  });

  const enqueue = (task) => {
    const run = chain.then(task, task);
    chain = run.then(() => {}, () => {});
    return run;
  };

  const persist = async (preference) => {
    const temporaryPath = `${preferencePath}.tmp`;
    await writeFile(temporaryPath, JSON.stringify(preference), { mode: 0o600 });
    try {
      await rename(temporaryPath, preferencePath);
    } catch (error) {
      await unlink(temporaryPath).catch(() => {});
      throw error;
    }
    saved = preference;
  };

  return {
    load() {
      return enqueue(async () => {
        try {
          saved = parseDesktopProxyPreference(JSON.parse(await readFile(preferencePath, "utf8")));
        } catch {
          saved = parseDesktopProxyPreference(null);
        }
        // Awaiting the session changes keeps load()/update() callers in sync
        // with Chromium: resolveProxy immediately after must observe the new
        // proxy, or the desktop would answer with a stale configuration.
        await applyProxy(desktopProxyConfig(saved));
        return state();
      });
    },
    current() {
      return state();
    },
    update(patch) {
      return enqueue(async () => {
        const normalized = normalizeDesktopProxyPatch(patch);
        if (!normalized) return state("invalid");
        try {
          await persist(normalized);
        } catch {
          return state("saveFailed");
        }
        await applyProxy(desktopProxyConfig(saved));
        return state();
      });
    },
  };
};
