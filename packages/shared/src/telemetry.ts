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

export type TelemetryDeploymentType =
  | "cloud"
  | "self_hosted"
  | "self_hosted_lan"
  | "local"
  | "unknown";

export type TelemetryServerRuntimeType =
  | "cloud"
  | "docker"
  | "cloudflare"
  | "bun"
  | "node"
  | "binary"
  | "kubernetes"
  | "local"
  | "other"
  | "unknown";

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
  deployment: TelemetryDeploymentType;
  server_runtime: TelemetryServerRuntimeType;
  instance_id?: string;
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
  lastDeployment?: TelemetryDeploymentType;
  lastServerRuntime?: TelemetryServerRuntimeType;
  lastInstanceOrigin?: string;
  lastInstanceId?: string;
  lastServerVersion?: string;
  lastInstanceSentDay?: string;
  lastInstanceFingerprint?: string;
}

export interface ProbedServerTelemetry {
  instanceId: string | null;
  runtime: TelemetryServerRuntimeType;
  serverVersion: string;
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

export function isOfficialCloudHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "");
  return host === "app.edgeever.app" || host.endsWith(".edgeever.app");
}

export function isUnifiedCloudOrigin(originOrUrl?: string | null): boolean {
  const raw = (originOrUrl ?? "").trim();
  if (!raw) return false;
  try {
    const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return parsed.hostname.toLowerCase().replace(/\.$/, "") === "app.edgeever.app";
  } catch {
    return false;
  }
}

export function isPrivateOrLanHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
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

  // IPv6 ULA (fc00::/7) and link-local (fe80::/10)
  if (host.includes(":")) {
    return /^(?:fc|fd|fe[89ab])/i.test(host);
  }

  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 169 && b === 254) return true;
    // RFC 6598 CGNAT / Tailscale 100.64.0.0/10
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  return false;
}

export function classifyDeploymentTarget(urlOrHost?: string | null): {
  deployment: TelemetryDeploymentType;
  inferredRuntime: TelemetryServerRuntimeType;
  origin: string | null;
} {
  const raw = (urlOrHost ?? "").trim();
  if (!raw) {
    return { deployment: "local", inferredRuntime: "local", origin: null };
  }

  let parsed: URL | null = null;
  try {
    parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return { deployment: "unknown", inferredRuntime: "unknown", origin: null };
  }

  const hostname = parsed.hostname.toLowerCase();
  if (!hostname) {
    return { deployment: "unknown", inferredRuntime: "unknown", origin: null };
  }

  if (isOfficialCloudHost(hostname)) {
    return { deployment: "cloud", inferredRuntime: "cloud", origin: parsed.origin };
  }

  if (isPrivateOrLanHost(hostname)) {
    return { deployment: "self_hosted_lan", inferredRuntime: "unknown", origin: parsed.origin };
  }

  const inferredRuntime: TelemetryServerRuntimeType = hostname.endsWith(".workers.dev")
    ? "cloudflare"
    : "unknown";
  return { deployment: "self_hosted", inferredRuntime, origin: parsed.origin };
}

export function parseServerRuntimeFromHealthPayload(body: unknown): TelemetryServerRuntimeType {
  if (!body || typeof body !== "object") return "unknown";
  const record = body as Record<string, unknown>;
  const explicit = typeof record.deploymentRuntime === "string"
    ? record.deploymentRuntime.trim().toLowerCase()
    : "";
  if (
    explicit === "docker" ||
    explicit === "cloudflare" ||
    explicit === "bun" ||
    explicit === "node" ||
    explicit === "binary" ||
    explicit === "kubernetes"
  ) {
    return explicit;
  }
  const runtime = typeof record.runtime === "string" ? record.runtime.trim().toLowerCase() : "";
  if (runtime === "cloudflare-workers" || runtime === "cloudflare") return "cloudflare";
  if (runtime === "self-hosted-bun") {
    const imgSource = typeof record.containerImageSource === "string"
      ? record.containerImageSource.trim().toLowerCase()
      : "";
    if (imgSource && imgSource !== "unknown") return "docker";
    return "bun";
  }
  return "unknown";
}

export function parseServerTelemetryFromHealthPayload(body: unknown): ProbedServerTelemetry {
  if (!body || typeof body !== "object") {
    return { instanceId: null, runtime: "unknown", serverVersion: "unknown" };
  }
  const record = body as Record<string, unknown>;
  const runtime = parseServerRuntimeFromHealthPayload(body);
  const rawInstanceId = typeof record.telemetryInstanceId === "string"
    ? record.telemetryInstanceId.trim()
    : "";
  const instanceId = isValidTelemetryId(rawInstanceId) ? rawInstanceId : null;
  const serverVersion = normalizeTelemetryAppVersion(
    typeof record.serverVersion === "string" ? record.serverVersion : undefined,
  );
  return { instanceId, runtime, serverVersion };
}

export async function probeServerTelemetryFromHealth(
  originOrUrl: string,
  options?: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    authToken?: string | null;
    credentials?: RequestCredentials;
    headers?: Record<string, string>;
  },
): Promise<ProbedServerTelemetry> {
  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== "function") {
    return { instanceId: null, runtime: "unknown", serverVersion: "unknown" };
  }

  let healthUrl: string;
  try {
    const parsed = new URL(/^https?:\/\//i.test(originOrUrl) ? originOrUrl : `https://${originOrUrl}`);
    healthUrl = `${parsed.origin}/api/health`;
  } catch {
    return { instanceId: null, runtime: "unknown", serverVersion: "unknown" };
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : undefined;
  const timeoutMs = options?.timeoutMs ?? 3_000;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
  if (timer && typeof (timer as unknown as { unref?: () => void }).unref === "function") {
    (timer as unknown as { unref: () => void }).unref();
  }

  const headers: Record<string, string> = {
    Accept: "application/json",
    ...options?.headers,
  };
  const token = options?.authToken?.trim();
  if (token && !headers.Authorization && !headers.authorization) {
    headers.Authorization = `Bearer ${token}`;
  }

  try {
    const response = await fetchFn(healthUrl, {
      method: "GET",
      headers,
      ...(options?.credentials ? { credentials: options.credentials } : {}),
      signal: controller?.signal,
    });
    if (!response.ok) {
      return { instanceId: null, runtime: "unknown", serverVersion: "unknown" };
    }
    const json = await response.json();
    return parseServerTelemetryFromHealthPayload(json);
  } catch {
    return { instanceId: null, runtime: "unknown", serverVersion: "unknown" };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function probeServerRuntimeFromHealth(
  originOrUrl: string,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<TelemetryServerRuntimeType> {
  const probed = await probeServerTelemetryFromHealth(originOrUrl, options);
  return probed.runtime;
}

const SELF_HOSTED_RUNTIME_SET = new Set<string>([
  "cloudflare",
  "docker",
  "node",
  "bun",
  "binary",
  "kubernetes",
  "other",
]);

export function toInstanceRuntime(runtime?: TelemetryServerRuntimeType | null): TelemetryRuntimeType | null {
  if (!runtime || !SELF_HOSTED_RUNTIME_SET.has(runtime)) return null;
  return runtime as TelemetryRuntimeType;
}

/**
 * Relays a zero-PII self-hosted `kind: "instance"` heartbeat on behalf of the
 * connected self-hosted server so the server itself makes ZERO outbound requests.
 * Also covers air-gapped / LAN servers when the client later comes online.
 */
export async function relaySelfHostedInstanceTelemetry(input: {
  state: PersistedTelemetryState;
  deployment: TelemetryDeploymentType;
  instanceId?: string | null;
  serverRuntime?: TelemetryServerRuntimeType | null;
  serverVersion?: string | null;
  todayUtc: string;
  fetchImpl?: typeof fetch;
  endpoint?: string;
}): Promise<{
  sent: boolean;
  nextState: PersistedTelemetryState;
}> {
  const isSelfHosted =
    input.deployment === "self_hosted" || input.deployment === "self_hosted_lan";
  if (!isSelfHosted) {
    return { sent: false, nextState: input.state };
  }

  const instanceId = isValidTelemetryId(input.instanceId)
    ? input.instanceId
    : isValidTelemetryId(input.state.lastInstanceId)
      ? input.state.lastInstanceId
      : "";
  const resolvedRuntime = toInstanceRuntime(input.serverRuntime ?? input.state.lastServerRuntime);
  const serverVersion =
    input.serverVersion && input.serverVersion !== "unknown"
      ? normalizeTelemetryAppVersion(input.serverVersion)
      : input.state.lastServerVersion || "unknown";

  const nextState: PersistedTelemetryState = {
    ...input.state,
    ...(instanceId ? { lastInstanceId: instanceId } : {}),
    ...(serverVersion !== "unknown" ? { lastServerVersion: serverVersion } : {}),
  };

  if (!instanceId || !resolvedRuntime) {
    return { sent: false, nextState };
  }

  const payload = buildInstancePingPayload({
    instanceId,
    runtime: resolvedRuntime,
    serverVersion,
    activeUsers30d: 0,
    totalUsers: 0,
  });
  const fingerprint = computeTelemetryFingerprint(payload);
  if (
    input.state.lastInstanceSentDay === input.todayUtc &&
    input.state.lastInstanceFingerprint === fingerprint
  ) {
    return { sent: false, nextState };
  }

  const ok = await sendTelemetryPing(payload, {
    fetchImpl: input.fetchImpl,
    endpoint: input.endpoint,
  });
  if (!ok) {
    return { sent: false, nextState };
  }

  return {
    sent: true,
    nextState: {
      ...nextState,
      lastInstanceSentDay: input.todayUtc,
      lastInstanceFingerprint: fingerprint,
    },
  };
}

export function buildInstallPingPayload(input: {
  installId: string;
  client: TelemetryClientType;
  os: TelemetryOsType;
  osVersion?: string | null;
  arch?: TelemetryArchType | null;
  appVersion?: string | null;
  locale?: string | null;
  deployment?: TelemetryDeploymentType | null;
  serverRuntime?: TelemetryServerRuntimeType | null;
  instanceId?: string | null;
  appId?: string;
}): TelemetryInstallPingPayload {
  const deployment = input.deployment ?? "unknown";
  const instanceId =
    deployment !== "local" && isValidTelemetryId(input.instanceId)
      ? input.instanceId
      : undefined;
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
    deployment,
    server_runtime: input.serverRuntime ?? "unknown",
    ...(instanceId ? { instance_id: instanceId } : {}),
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
      payload.deployment,
      payload.server_runtime,
      payload.instance_id ?? "",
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
