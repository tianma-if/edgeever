export const TELEMETRY_ENDPOINT = "https://cloud.edgeever.org/v1/ping";
export const TELEMETRY_APP_ID = "edgeever";
export const TELEMETRY_REQUEST_TIMEOUT_MS = 8_000;

export type TelemetryClientType =
  | "desktop"
  | "ios"
  | "android"
  | "web"
  | "extension"
  | "cli"
  | "other";

export type TelemetryOsType =
  | "macos"
  | "windows"
  | "linux"
  | "ios"
  | "android"
  | "web"
  | "other";

export type TelemetryArchType =
  | "arm64"
  | "x64"
  | "arm"
  | "x86"
  | "universal"
  | "wasm"
  | "unknown";

export type TelemetryRuntimeType =
  | "cloudflare"
  | "docker"
  | "node"
  | "bun"
  | "binary"
  | "kubernetes"
  | "other";

export interface TelemetryInstallPingPayload {
  kind: "install";
  app_id: string;
  install_id: string;
  client: TelemetryClientType;
  os: TelemetryOsType;
  os_version: string;
  arch: TelemetryArchType;
  app_version: string;
  locale: string;
}

export interface TelemetryInstancePingPayload {
  kind: "instance";
  app_id: string;
  instance_id: string;
  runtime: TelemetryRuntimeType;
  server_version: string;
  active_users_30d: number;
  total_users: number;
}

export type TelemetryPingPayload =
  | TelemetryInstallPingPayload
  | TelemetryInstancePingPayload;

export interface PersistedTelemetryState {
  installId: string;
  lastSentDay: string;
  lastFingerprint: string;
}

export interface BrowserUserAgentDataLike {
  platform?: string;
  platformVersion?: string;
  architecture?: string;
  bitness?: string;
}

const OPAQUE_ID_RE = /^[a-zA-Z0-9_-]{8,64}$/;
const VERSION_RE = /^[a-zA-Z0-9._+-]{1,32}$/;
const OS_VERSION_RE = /^[a-zA-Z0-9._-]{1,24}$/;
const NUMERIC_MULTI_PART_RE = /^\d+(?:\.\d+){2,}$/;
const LOCALE_RE = /^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,4})?$/;

export function utcTelemetryDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function isValidTelemetryId(value: unknown): value is string {
  return typeof value === "string" && OPAQUE_ID_RE.test(value);
}

export function createAnonymousTelemetryId(prefix = "ee"): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 12) || "ee";
  let randomHex = "";
  if (typeof globalThis.crypto?.randomUUID === "function") {
    randomHex = globalThis.crypto.randomUUID().replaceAll("-", "");
  } else if (typeof globalThis.crypto?.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    randomHex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  } else {
    randomHex = `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  }
  return `${safePrefix}_${randomHex}`.slice(0, 48);
}

export function normalizeTelemetryLocale(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "unknown";
  const cleaned = raw.trim().replaceAll("_", "-");
  if (!cleaned) return "unknown";

  const parts = cleaned.split("-").filter(Boolean);
  if (parts.length === 0) return "unknown";

  const lang = parts[0]!.toLowerCase();
  if (!/^[a-z]{2,3}$/.test(lang)) return "unknown";

  // Collapse BCP-47 script tags like zh-Hans-CN -> zh-CN, zh-Hant-TW -> zh-TW
  let region = "";
  for (let i = 1; i < parts.length; i += 1) {
    const part = parts[i]!;
    if (/^[a-zA-Z]{2}$/.test(part) || /^\d{3}$/.test(part)) {
      region = part.toUpperCase();
      break;
    }
  }
  if (!region && parts.length >= 2) {
    const script = parts[1]!.toLowerCase();
    if (lang === "zh" && script === "hans") region = "CN";
    if (lang === "zh" && script === "hant") region = "TW";
  }

  const candidate = region ? `${lang}-${region}` : lang;
  return LOCALE_RE.test(candidate) ? candidate : "unknown";
}

export function normalizeTelemetryAppVersion(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "unknown";
  const trimmed = raw.trim().replace(/^v(?=\d)/i, "");
  return VERSION_RE.test(trimmed) ? trimmed : "unknown";
}

export function normalizeTelemetryOsVersion(raw?: string | null): string {
  if (!raw || typeof raw !== "string") return "unknown";
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replaceAll("_", ".")
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9._-]/g, "");
  if (!cleaned) return "unknown";
  if (NUMERIC_MULTI_PART_RE.test(cleaned)) {
    const [major, minor] = cleaned.split(".");
    const truncated = `${major}.${minor}`;
    return OS_VERSION_RE.test(truncated) ? truncated : "unknown";
  }
  const clipped = cleaned.slice(0, 24);
  return OS_VERSION_RE.test(clipped) ? clipped : "unknown";
}

export function normalizeWindowsVersion(version?: string | null): string {
  if (!version || typeof version !== "string") return "unknown";
  const match = version.trim().match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!match) return normalizeTelemetryOsVersion(version);
  const major = Number(match[1]);
  const minor = Number(match[2] ?? "0");
  const build = Number(match[3] ?? "0");
  if (major === 10) {
    return build >= 22_000 ? "11" : "10";
  }
  if (major === 6) {
    if (minor === 3) return "8.1";
    if (minor === 2) return "8";
    if (minor === 1) return "7";
  }
  return normalizeTelemetryOsVersion(version);
}

export function normalizeTelemetryArch(raw?: string | null, bitness?: string | null): TelemetryArchType {
  const value = (raw ?? "").trim().toLowerCase();
  if (!value) return "unknown";
  if (value === "arm64" || value === "aarch64") return "arm64";
  if (value === "x64" || value === "x86_64" || value === "x86-64" || value === "amd64") return "x64";
  if (value === "arm") return bitness === "32" ? "arm" : "arm64";
  if (value === "x86" || value === "x86-32" || value === "ia32" || value === "i386") {
    return bitness === "64" ? "x64" : "x86";
  }
  if (value === "universal" || value === "wasm") return value;
  return "unknown";
}

export function parseBrowserOsAndVersion(
  userAgent?: string | null,
  uaData?: BrowserUserAgentDataLike | null,
): { os: TelemetryOsType; osVersion: string; arch: TelemetryArchType } {
  const ua = userAgent ?? "";
  const platform = (uaData?.platform ?? "").trim().toLowerCase();
  const platformVersion = (uaData?.platformVersion ?? "").trim();
  const arch = normalizeTelemetryArch(uaData?.architecture, uaData?.bitness);

  // 1. iOS (check before macOS because iOS UA contains "like Mac OS X")
  if (platform === "ios" || /iPhone|iPad|iPod/i.test(ua)) {
    const match = ua.match(/OS (\d+)[_.](\d+)/i);
    const osVersion = platformVersion
      ? normalizeTelemetryOsVersion(platformVersion)
      : match
        ? normalizeTelemetryOsVersion(`${match[1]}.${match[2]}`)
        : "unknown";
    return { os: "ios", osVersion, arch: arch === "unknown" ? "arm64" : arch };
  }

  // 2. Android (check before Linux because Android UA contains "Linux")
  if (platform === "android" || /Android/i.test(ua)) {
    const match = ua.match(/Android\s+(\d+(?:\.\d+)?)/i);
    const osVersion = platformVersion
      ? normalizeTelemetryOsVersion(platformVersion)
      : match
        ? normalizeTelemetryOsVersion(match[1])
        : "unknown";
    return { os: "android", osVersion, arch };
  }

  // 3. Windows
  if (platform === "windows" || /Windows/i.test(ua)) {
    let osVersion = "unknown";
    if (platformVersion) {
      const major = Number(platformVersion.split(".")[0]);
      if (Number.isFinite(major)) {
        if (major >= 13) osVersion = "11";
        else if (major >= 1) osVersion = "10";
        else osVersion = "8.1";
      }
    } else {
      const ntMatch = ua.match(/Windows NT (\d+\.\d+)/i);
      if (ntMatch) {
        osVersion = normalizeWindowsVersion(ntMatch[1]);
      }
    }
    return { os: "windows", osVersion, arch };
  }

  // 4. macOS
  if (platform === "macos" || platform === "macintosh" || /Mac OS X|Macintosh/i.test(ua)) {
    let osVersion = "unknown";
    if (platformVersion) {
      osVersion = normalizeTelemetryOsVersion(platformVersion);
    } else {
      const macMatch = ua.match(/Mac OS X (\d+)[_.](\d+)/i);
      if (macMatch) {
        osVersion = normalizeTelemetryOsVersion(`${macMatch[1]}.${macMatch[2]}`);
      }
    }
    return { os: "macos", osVersion, arch };
  }

  // 5. Linux / ChromeOS
  if (platform === "linux" || platform === "chrome os" || /Linux|CrOS/i.test(ua)) {
    let osVersion = "unknown";
    if (platform === "chrome os" || /CrOS/i.test(ua)) {
      osVersion = "chromeos";
    } else if (/Ubuntu/i.test(ua)) {
      osVersion = "ubuntu";
    } else if (/Fedora/i.test(ua)) {
      osVersion = "fedora";
    } else if (platformVersion) {
      osVersion = normalizeTelemetryOsVersion(platformVersion);
    }
    return { os: "linux", osVersion, arch };
  }

  return { os: "web", osVersion: "unknown", arch };
}

export function buildInstallPingPayload(input: {
  installId: string;
  client: TelemetryClientType;
  os: TelemetryOsType;
  osVersion?: string | null;
  arch?: TelemetryArchType | null;
  appVersion?: string | null;
  locale?: string | null;
  appId?: string;
}): TelemetryInstallPingPayload {
  return {
    kind: "install",
    app_id: input.appId || TELEMETRY_APP_ID,
    install_id: isValidTelemetryId(input.installId)
      ? input.installId
      : createAnonymousTelemetryId(input.client),
    client: input.client,
    os: input.os,
    os_version: normalizeTelemetryOsVersion(input.osVersion),
    arch: input.arch ?? "unknown",
    app_version: normalizeTelemetryAppVersion(input.appVersion),
    locale: normalizeTelemetryLocale(input.locale),
  };
}

export function buildInstancePingPayload(input: {
  instanceId: string;
  runtime: TelemetryRuntimeType;
  serverVersion?: string | null;
  activeUsers30d?: number;
  totalUsers?: number;
  appId?: string;
}): TelemetryInstancePingPayload {
  const active = Math.max(0, Math.min(10_000_000, Math.trunc(input.activeUsers30d ?? 0)));
  const total = Math.max(active, Math.min(10_000_000, Math.trunc(input.totalUsers ?? 0)));
  return {
    kind: "instance",
    app_id: input.appId || TELEMETRY_APP_ID,
    instance_id: isValidTelemetryId(input.instanceId)
      ? input.instanceId
      : createAnonymousTelemetryId("srv"),
    runtime: input.runtime,
    server_version: normalizeTelemetryAppVersion(input.serverVersion),
    active_users_30d: active,
    total_users: total,
  };
}

export function computeTelemetryFingerprint(payload: TelemetryPingPayload): string {
  if (payload.kind === "install") {
    return [
      payload.client,
      payload.os,
      payload.os_version,
      payload.arch,
      payload.app_version,
      payload.locale,
    ].join("|");
  }
  return [
    payload.runtime,
    payload.server_version,
    String(payload.active_users_30d),
    String(payload.total_users),
  ].join("|");
}

export function shouldSendDailyTelemetry(
  state: Pick<PersistedTelemetryState, "lastSentDay" | "lastFingerprint"> | null | undefined,
  fingerprint: string,
  todayUtc: string,
): boolean {
  if (!state) return true;
  return state.lastSentDay !== todayUtc || state.lastFingerprint !== fingerprint;
}

export async function sendTelemetryPing(
  payload: TelemetryPingPayload,
  options?: {
    endpoint?: string;
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
  },
): Promise<boolean> {
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") return false;

  const controller = typeof AbortController !== "undefined" ? new AbortController() : undefined;
  const timeoutMs = options?.timeoutMs ?? TELEMETRY_REQUEST_TIMEOUT_MS;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
  if (timer && typeof (timer as unknown as { unref?: () => void }).unref === "function") {
    (timer as unknown as { unref: () => void }).unref();
  }

  try {
    const response = await fetchFn(options?.endpoint ?? TELEMETRY_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
      signal: controller?.signal,
    });
    return response.ok || response.status === 202;
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
