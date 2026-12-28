import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { release as operatingSystemRelease } from "node:os";
import { join } from "node:path";

const TELEMETRY_ENDPOINT = "https://cloud.edgeever.org/v1/ping";
const TELEMETRY_APP_ID = "edgeever";
const TELEMETRY_TIMEOUT_MS = 8_000;
const TELEMETRY_INTERVAL_MS = 6 * 60 * 60 * 1_000;

const OPAQUE_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const VERSION_RE = /^[a-zA-Z0-9._+-]{1,32}$/;
const OS_VERSION_RE = /^[a-zA-Z0-9._-]{1,24}$/;
const NUMERIC_MULTI_PART_RE = /^\d+(?:\.\d+){2,}$/;
const LOCALE_RE = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,4})?$/;

const utcDay = (now = new Date()) => now.toISOString().slice(0, 10);

export const normalizeDesktopLocale = (raw) => {
  if (!raw || typeof raw !== "string") return "unknown";
  const parts = raw.trim().replaceAll("_", "-").split("-").filter(Boolean);
  if (parts.length === 0) return "unknown";
  const lang = parts[0].toLowerCase();
  if (!/^[a-z]{2,3}$/.test(lang)) return "unknown";
  let region = "";
  for (let i = 1; i < parts.length; i += 1) {
    if (/^[a-zA-Z]{2}$/.test(parts[i]) || /^\d{3}$/.test(parts[i])) {
      region = parts[i].toUpperCase();
      break;
    }
  }
  if (!region && parts.length >= 2) {
    const script = parts[1].toLowerCase();
    if (lang === "zh" && script === "hans") region = "CN";
    if (lang === "zh" && script === "hant") region = "TW";
  }
  const candidate = region ? `${lang}-${region}` : lang;
  return LOCALE_RE.test(candidate) ? candidate : "unknown";
};

export const normalizeDesktopOsVersion = ({
  platform = process.platform,
  systemVersion = "",
  osRelease = "",
  linuxOsReleaseText = "",
} = {}) => {
  const cleanCoarse = (value) => {
    const normalized = String(value ?? "")
      .trim()
      .toLowerCase()
      .replaceAll("_", ".")
      .replace(/\s+/g, "-")
      .replace(/[^a-z0-9._-]/g, "");
    if (!normalized) return "unknown";
    if (NUMERIC_MULTI_PART_RE.test(normalized)) {
      const [major, minor] = normalized.split(".");
      const truncated = `${major}.${minor}`;
      return OS_VERSION_RE.test(truncated) ? truncated : "unknown";
    }
    const clipped = normalized.slice(0, 24);
    return OS_VERSION_RE.test(clipped) ? clipped : "unknown";
  };

  if (platform === "win32") {
    const raw = systemVersion || osRelease;
    const match = String(raw).trim().match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
    if (match) {
      const major = Number(match[1]);
      const minor = Number(match[2] ?? "0");
      const build = Number(match[3] ?? "0");
      if (major === 10) return build >= 22_000 ? "11" : "10";
      if (major === 6 && minor === 3) return "8.1";
      if (major === 6 && minor === 2) return "8";
      if (major === 6 && minor === 1) return "7";
    }
    return cleanCoarse(raw);
  }

  if (platform === "linux" && linuxOsReleaseText) {
    const idMatch = linuxOsReleaseText.match(/^ID=["']?([a-zA-Z0-9._-]+)["']?$/m);
    const verMatch = linuxOsReleaseText.match(/^VERSION_ID=["']?([a-zA-Z0-9._-]+)["']?$/m);
    const distro = idMatch?.[1]?.toLowerCase() ?? "";
    const ver = verMatch?.[1] ?? "";
    if (distro) {
      return cleanCoarse(ver ? `${distro}-${ver}` : distro);
    }
  }

  return cleanCoarse(systemVersion || osRelease);
};

const mapDesktopOs = (platform) => {
  if (platform === "darwin") return "macos";
  if (platform === "win32") return "windows";
  if (platform === "linux") return "linux";
  return "other";
};

const mapDesktopArch = (arch, runningUnderARM64Translation = false) => {
  if (runningUnderARM64Translation) return "arm64";
  if (arch === "arm64") return "arm64";
  if (arch === "x64") return "x64";
  if (arch === "ia32") return "x86";
  if (arch === "arm") return "arm";
  return "unknown";
};

const isOfficialCloudHost = (hostname) => {
  const host = String(hostname ?? "").trim().toLowerCase().replace(/\.$/, "");
  return host === "app.edgeever.app" || host.endsWith(".edgeever.app");
};

const isPrivateOrLanHost = (hostname) => {
  const host = String(hostname ?? "").trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host) return false;
  if (
    host === "localhost" ||
    host === "::1" ||
    host === "0.0.0.0" ||
    host.endsWith(".local") ||
    host.endsWith(".lan") ||
    host.endsWith(".home") ||
    host.endsWith(".home.arpa") ||
    host.endsWith(".internal") ||
    host.endsWith(".localdomain") ||
    host.endsWith(".ts.net") ||
    !host.includes(".")
  ) {
    return true;
  }
  if (host.includes(":")) {
    return /^(?:fc|fd|fe[89ab])/i.test(host);
  }
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
};

export const classifyDesktopTarget = (baseUrl) => {
  const raw = String(baseUrl ?? "").trim();
  if (!raw) return { deployment: "local", inferredRuntime: "local", origin: null };
  let parsed;
  try {
    parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return { deployment: "unknown", inferredRuntime: "unknown", origin: null };
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) return { deployment: "unknown", inferredRuntime: "unknown", origin: null };
  if (isOfficialCloudHost(hostname)) {
    return { deployment: "cloud", inferredRuntime: "cloud", origin: parsed.origin };
  }
  if (isPrivateOrLanHost(hostname)) {
    return { deployment: "self_hosted_lan", inferredRuntime: "unknown", origin: parsed.origin };
  }
  return {
    deployment: "self_hosted",
    inferredRuntime: hostname.endsWith(".workers.dev") ? "cloudflare" : "unknown",
    origin: parsed.origin,
  };
};

const SELF_HOSTED_RUNTIMES = new Set(["cloudflare", "docker", "node", "bun", "binary", "kubernetes", "other"]);

const isUnifiedCloudOrigin = (origin) => {
  try {
    return new URL(origin).hostname.toLowerCase().replace(/\.$/, "") === "app.edgeever.app";
  } catch {
    return false;
  }
};

const probeDesktopServerTelemetry = async (origin, fetchImpl, extraHeaders = {}) => {
  if (!origin || typeof fetchImpl !== "function") {
    return { instanceId: null, runtime: "unknown", serverVersion: "unknown" };
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3_000);
  timeout.unref?.();
  try {
    const response = await fetchImpl(`${origin}/api/health`, {
      method: "GET",
      headers: { Accept: "application/json", ...extraHeaders },
      signal: controller.signal,
    });
    if (!response.ok) return { instanceId: null, runtime: "unknown", serverVersion: "unknown" };
    const body = await response.json();
    const explicit = typeof body?.deploymentRuntime === "string"
      ? body.deploymentRuntime.trim().toLowerCase()
      : "";
    let runtime = "unknown";
    if (SELF_HOSTED_RUNTIMES.has(explicit)) {
      runtime = explicit;
    } else {
      const rt = typeof body?.runtime === "string" ? body.runtime.trim().toLowerCase() : "";
      if (rt === "cloudflare-workers" || rt === "cloudflare") {
        runtime = "cloudflare";
      } else if (rt === "self-hosted-bun") {
        const img = typeof body?.containerImageSource === "string" ? body.containerImageSource.trim().toLowerCase() : "";
        runtime = img && img !== "unknown" ? "docker" : "bun";
      }
    }
    const rawId = typeof body?.telemetryInstanceId === "string" ? body.telemetryInstanceId.trim() : "";
    const instanceId = OPAQUE_ID_RE.test(rawId) ? rawId : null;
    const rawServerVer = typeof body?.serverVersion === "string" ? body.serverVersion.trim().replace(/^v(?=\d)/i, "") : "";
    const serverVersion = VERSION_RE.test(rawServerVer) ? rawServerVer : "unknown";
    return { instanceId, runtime, serverVersion };
  } catch {
    return { instanceId: null, runtime: "unknown", serverVersion: "unknown" };
  } finally {
    clearTimeout(timeout);
  }
};

const postTelemetryPayload = async (endpoint, payload, fetchImpl) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TELEMETRY_TIMEOUT_MS);
  timeout.unref?.();
  try {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    return response.ok || response.status === 202;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
};

export const createDesktopTelemetryReporter = ({
  app,
  getConfiguredApiBaseUrl = () => "",
  getRequestHeadersForOrigin = null,
  fetchImpl = globalThis.fetch,
  platform = process.platform,
  arch = process.arch,
  getSystemVersion = () => process.getSystemVersion?.() || "",
  getOsRelease = operatingSystemRelease,
  readLinuxOsRelease = async () =>
    platform === "linux" ? await readFile("/etc/os-release", "utf8").catch(() => "") : "",
  endpoint = TELEMETRY_ENDPOINT,
  now = () => new Date(),
  onlyWhenPackaged = true,
} = {}) => {
  let inFlight = null;
  let timer = null;

  const statePath = () => join(app.getPath("userData"), "telemetry-state.json");

  const readState = async () => {
    try {
      const parsed = JSON.parse(await readFile(statePath(), "utf8"));
      if (parsed && typeof parsed === "object") {
        return {
          installId: OPAQUE_ID_RE.test(parsed.installId) ? parsed.installId : "",
          lastSentDay: typeof parsed.lastSentDay === "string" ? parsed.lastSentDay : "",
          lastFingerprint: typeof parsed.lastFingerprint === "string" ? parsed.lastFingerprint : "",
          lastDeployment: typeof parsed.lastDeployment === "string" ? parsed.lastDeployment : "",
          lastServerRuntime: typeof parsed.lastServerRuntime === "string" ? parsed.lastServerRuntime : "",
          lastInstanceOrigin: typeof parsed.lastInstanceOrigin === "string" ? parsed.lastInstanceOrigin : "",
          lastInstanceId: OPAQUE_ID_RE.test(parsed.lastInstanceId) ? parsed.lastInstanceId : "",
          lastServerVersion: typeof parsed.lastServerVersion === "string" ? parsed.lastServerVersion : "",
          lastInstanceSentDay: typeof parsed.lastInstanceSentDay === "string" ? parsed.lastInstanceSentDay : "",
          lastInstanceFingerprint: typeof parsed.lastInstanceFingerprint === "string" ? parsed.lastInstanceFingerprint : "",
        };
      }
    } catch {
      // First run or unreadable state file.
    }
    return {
      installId: "",
      lastSentDay: "",
      lastFingerprint: "",
      lastDeployment: "",
      lastServerRuntime: "",
      lastInstanceOrigin: "",
      lastInstanceId: "",
      lastServerVersion: "",
      lastInstanceSentDay: "",
      lastInstanceFingerprint: "",
    };
  };

  const writeState = async (state) => {
    try {
      await writeFile(statePath(), `${JSON.stringify(state)}\n`, "utf8");
    } catch {
      // Telemetry persistence must never interrupt desktop startup.
    }
  };

  const report = async () => {
    if (onlyWhenPackaged && !app?.isPackaged) return false;
    if (typeof fetchImpl !== "function") return false;
    if (inFlight) return inFlight;

    inFlight = (async () => {
      const state = await readState();
      const installId = state.installId || `desk_${randomUUID().replaceAll("-", "")}`;
      if (!state.installId) {
        await writeState({ ...state, installId });
      }

      const configuredBaseUrl = await Promise.resolve(getConfiguredApiBaseUrl?.()).catch(() => "");
      const target = classifyDesktopTarget(configuredBaseUrl);
      const sameOriginCache = Boolean(
        target.origin &&
          state.lastInstanceOrigin &&
          state.lastInstanceOrigin === target.origin,
      );
      let serverRuntime = target.inferredRuntime;
      let probedInstanceId = null;
      let probedServerVersion = "unknown";
      if (
        target.origin &&
        (target.deployment === "cloud" ||
          target.deployment === "self_hosted" ||
          target.deployment === "self_hosted_lan")
      ) {
        let extraHeaders = {};
        if (target.deployment === "cloud" && typeof getRequestHeadersForOrigin === "function") {
          extraHeaders =
            (await Promise.resolve(getRequestHeadersForOrigin(target.origin)).catch(() => ({}))) ||
            {};
        }
        const hasAuthHeaders = Object.keys(extraHeaders).some((k) => {
          const lower = k.toLowerCase();
          return (lower === "authorization" || lower === "cookie") && Boolean(extraHeaders[k]);
        });
        const shouldProbe =
          target.deployment !== "cloud" ||
          !isUnifiedCloudOrigin(target.origin) ||
          hasAuthHeaders;
        if (shouldProbe) {
          const probed = await probeDesktopServerTelemetry(target.origin, fetchImpl, extraHeaders);
          if (target.deployment !== "cloud") {
            if (probed.runtime !== "unknown") {
              serverRuntime = probed.runtime;
            } else if (
              serverRuntime === "unknown" &&
              state.lastDeployment === target.deployment &&
              state.lastServerRuntime
            ) {
              serverRuntime = state.lastServerRuntime;
            }
          }
          probedInstanceId = probed.instanceId;
          probedServerVersion = probed.serverVersion;
        }
      }

      const resolvedInstanceId =
        target.deployment === "local"
          ? ""
          : probedInstanceId ||
            (sameOriginCache || (!state.lastInstanceOrigin && state.lastDeployment === target.deployment)
              ? state.lastInstanceId
              : "");

      const linuxOsReleaseText = await readLinuxOsRelease();
      const rawVersion = String(app.getVersion?.() ?? "").trim().replace(/^v(?=\d)/i, "");
      const payload = {
        kind: "install",
        app_id: TELEMETRY_APP_ID,
        install_id: installId,
        client: "desktop",
        os: mapDesktopOs(platform),
        os_version: normalizeDesktopOsVersion({
          platform,
          systemVersion: getSystemVersion(),
          osRelease: getOsRelease(),
          linuxOsReleaseText,
        }),
        arch: mapDesktopArch(arch, app.runningUnderARM64Translation === true),
        app_version: VERSION_RE.test(rawVersion) ? rawVersion : "unknown",
        locale: normalizeDesktopLocale(app.getLocale?.()),
        deployment: target.deployment,
        server_runtime: serverRuntime,
        ...(resolvedInstanceId ? { instance_id: resolvedInstanceId } : {}),
      };

      const today = utcDay(now());
      const fingerprint = [
        payload.client,
        payload.os,
        payload.os_version,
        payload.arch,
        payload.app_version,
        payload.locale,
        payload.deployment,
        payload.server_runtime,
        payload.instance_id ?? "",
      ].join("|");

      const nextState = {
        ...state,
        installId,
        lastDeployment: payload.deployment,
        ...(serverRuntime !== "unknown" ? { lastServerRuntime: serverRuntime } : {}),
        ...(target.origin ? { lastInstanceOrigin: target.origin } : {}),
        ...(resolvedInstanceId ? { lastInstanceId: resolvedInstanceId } : {}),
        ...(probedServerVersion !== "unknown" ? { lastServerVersion: probedServerVersion } : {}),
      };

      let installSent = false;
      if (state.lastSentDay !== today || state.lastFingerprint !== fingerprint) {
        installSent = await postTelemetryPayload(endpoint, payload, fetchImpl);
        if (installSent) {
          nextState.lastSentDay = today;
          nextState.lastFingerprint = fingerprint;
        }
      }

      let instanceSent = false;
      if (target.deployment === "self_hosted" || target.deployment === "self_hosted_lan") {
        const relayInstanceId = resolvedInstanceId;
        const relayRuntime = SELF_HOSTED_RUNTIMES.has(serverRuntime)
          ? serverRuntime
          : SELF_HOSTED_RUNTIMES.has(nextState.lastServerRuntime)
            ? nextState.lastServerRuntime
            : "";
        const relayServerVersion =
          probedServerVersion !== "unknown"
            ? probedServerVersion
            : nextState.lastServerVersion || "unknown";

        if (relayInstanceId && relayRuntime) {
          const instancePayload = {
            kind: "instance",
            app_id: TELEMETRY_APP_ID,
            instance_id: relayInstanceId,
            runtime: relayRuntime,
            server_version: relayServerVersion,
            active_users_30d: 0,
            total_users: 0,
          };
          const instFp = [
            instancePayload.runtime,
            instancePayload.server_version,
            "0",
            "0",
          ].join("|");
          if (state.lastInstanceSentDay !== today || state.lastInstanceFingerprint !== instFp) {
            instanceSent = await postTelemetryPayload(endpoint, instancePayload, fetchImpl);
            if (instanceSent) {
              nextState.lastInstanceSentDay = today;
              nextState.lastInstanceFingerprint = instFp;
            }
          }
        }
      }

      if (installSent || instanceSent || serverRuntime !== "unknown" || probedInstanceId) {
        await writeState(nextState);
      }
      return installSent || instanceSent;
    })().finally(() => {
      inFlight = null;
    });

    return inFlight;
  };

  const start = () => {
    void report();
    if (!timer) {
      timer = setInterval(() => {
        void report();
      }, TELEMETRY_INTERVAL_MS);
      timer.unref?.();
    }
  };

  const stop = () => {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  };

  return { report, start, stop };
};
