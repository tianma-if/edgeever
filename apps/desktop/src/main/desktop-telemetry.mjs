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

export const createDesktopTelemetryReporter = ({
  app,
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
        };
      }
    } catch {
      // First run or unreadable state file.
    }
    return { installId: "", lastSentDay: "", lastFingerprint: "" };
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
      };

      const today = utcDay(now());
      const fingerprint = [
        payload.client,
        payload.os,
        payload.os_version,
        payload.arch,
        payload.app_version,
        payload.locale,
      ].join("|");

      if (state.lastSentDay === today && state.lastFingerprint === fingerprint) {
        return false;
      }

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
        if (response.ok || response.status === 202) {
          await writeState({ installId, lastSentDay: today, lastFingerprint: fingerprint });
          return true;
        }
        return false;
      } catch {
        return false;
      } finally {
        clearTimeout(timeout);
      }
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
