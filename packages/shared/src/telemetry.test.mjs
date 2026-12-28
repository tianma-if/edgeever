import { describe, expect, test } from "bun:test";
import {
  buildInstallPingPayload,
  buildInstancePingPayload,
  classifyDeploymentTarget,
  computeTelemetryFingerprint,
  normalizeTelemetryLocale,
  normalizeTelemetryOsVersion,
  normalizeWindowsVersion,
  parseBrowserOsAndVersion,
  parseServerRuntimeFromHealthPayload,
  sendTelemetryPing,
  shouldSendDailyTelemetry,
} from "./telemetry.ts";

describe("shared zero-PII telemetry helpers", () => {
  test("normalizes locales, OS versions, and Windows builds", () => {
    expect(normalizeTelemetryLocale("zh_Hans_CN")).toBe("zh-CN");
    expect(normalizeTelemetryLocale("zh-Hant")).toBe("zh-TW");
    expect(normalizeTelemetryLocale("en_US")).toBe("en-US");
    expect(normalizeTelemetryLocale("ja")).toBe("ja");
    expect(normalizeTelemetryLocale("invalid locale!")).toBe("unknown");

    expect(normalizeTelemetryOsVersion("15.3.2")).toBe("15.3");
    expect(normalizeTelemetryOsVersion("Ubuntu 24.04")).toBe("ubuntu-24.04");
    expect(normalizeWindowsVersion("10.0.22631")).toBe("11");
    expect(normalizeWindowsVersion("10.0.19045")).toBe("10");
  });

  test("parses browser OS, coarse OS version, and arch", () => {
    expect(
      parseBrowserOsAndVersion("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", {
        platform: "macOS",
        platformVersion: "15.3.1",
        architecture: "arm",
        bitness: "64",
      }),
    ).toEqual({ os: "macos", osVersion: "15.3", arch: "arm64" });

    expect(
      parseBrowserOsAndVersion("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", {
        platform: "Windows",
        platformVersion: "15.0.0",
        architecture: "x86",
        bitness: "64",
      }),
    ).toEqual({ os: "windows", osVersion: "11", arch: "x64" });

    expect(
      parseBrowserOsAndVersion("Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X)"),
    ).toEqual({ os: "ios", osVersion: "18.2", arch: "arm64" });

    expect(
      parseBrowserOsAndVersion("Mozilla/5.0 (Linux; Android 15; Pixel 9)"),
    ).toEqual({ os: "android", osVersion: "15", arch: "unknown" });
  });

  test("classifies cloud, public self-hosted, LAN self-hosted, local, and health runtimes", () => {
    expect(classifyDeploymentTarget("https://app.edgeever.app")).toMatchObject({
      deployment: "cloud",
      inferredRuntime: "cloud",
    });
    expect(classifyDeploymentTarget("https://alice.edgeever.app")).toMatchObject({
      deployment: "cloud",
      inferredRuntime: "cloud",
    });
    expect(classifyDeploymentTarget("https://notes.mycompany.com")).toMatchObject({
      deployment: "self_hosted",
      inferredRuntime: "unknown",
    });
    expect(classifyDeploymentTarget("https://my-notes.alice.workers.dev")).toMatchObject({
      deployment: "self_hosted",
      inferredRuntime: "cloudflare",
    });
    expect(classifyDeploymentTarget("http://192.168.1.50:8787")).toMatchObject({
      deployment: "self_hosted_lan",
      inferredRuntime: "unknown",
    });
    expect(classifyDeploymentTarget("http://100.88.12.5:8787")).toMatchObject({
      deployment: "self_hosted_lan",
      inferredRuntime: "unknown",
    });
    expect(classifyDeploymentTarget("http://nas.local:8787")).toMatchObject({
      deployment: "self_hosted_lan",
      inferredRuntime: "unknown",
    });
    expect(classifyDeploymentTarget("")).toMatchObject({
      deployment: "local",
      inferredRuntime: "local",
    });

    expect(parseServerRuntimeFromHealthPayload({ deploymentRuntime: "docker", runtime: "self-hosted-bun" })).toBe("docker");
    expect(parseServerRuntimeFromHealthPayload({ runtime: "cloudflare-workers" })).toBe("cloudflare");
    expect(parseServerRuntimeFromHealthPayload({ runtime: "self-hosted-bun", containerImageSource: "official-ghcr" })).toBe("docker");
  });

  test("builds strict whitelist payloads and enforces daily dedup", async () => {
    const install = buildInstallPingPayload({
      installId: "desk_12345678",
      client: "desktop",
      os: "macos",
      osVersion: "15.3.2",
      arch: "arm64",
      appVersion: "v2.73.0",
      locale: "zh_CN",
      deployment: "self_hosted_lan",
      serverRuntime: "docker",
      instanceId: "srv_lan_0001",
    });
    expect(install).toEqual({
      kind: "install",
      app_id: "edgeever",
      install_id: "desk_12345678",
      client: "desktop",
      os: "macos",
      os_version: "15.3",
      arch: "arm64",
      app_version: "2.73.0",
      locale: "zh-CN",
      deployment: "self_hosted_lan",
      server_runtime: "docker",
      instance_id: "srv_lan_0001",
    });

    const localInstall = buildInstallPingPayload({
      installId: "desk_local_01",
      client: "desktop",
      os: "macos",
      deployment: "local",
      serverRuntime: "local",
      instanceId: "srv_ignored_01",
    });
    expect(localInstall.instance_id).toBeUndefined();

    const fp = computeTelemetryFingerprint(install);
    expect(shouldSendDailyTelemetry({ lastSentDay: "2026-12-23", lastFingerprint: fp }, fp, "2026-12-23")).toBe(false);
    expect(shouldSendDailyTelemetry({ lastSentDay: "2026-12-22", lastFingerprint: fp }, fp, "2026-12-23")).toBe(true);

    const instance = buildInstancePingPayload({
      instanceId: "srv_12345678",
      runtime: "cloudflare",
      serverVersion: "2.73.0",
      activeUsers30d: 4,
      totalUsers: 2,
    });
    expect(instance.total_users).toBe(4);

    let sentUrl = "";
    const ok = await sendTelemetryPing(install, {
      fetchImpl: async (url) => {
        sentUrl = String(url);
        return new Response(JSON.stringify({ ok: true }), { status: 202 });
      },
    });
    expect(ok).toBe(true);
    expect(sentUrl).toBe("https://cloud.edgeever.org/v1/ping");
  });
});
