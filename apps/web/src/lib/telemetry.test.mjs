import { describe, expect, test } from "bun:test";
import { reportWebTelemetry } from "./telemetry.ts";

describe("web telemetry reporter", () => {
  test("reports once per UTC day and skips webdriver", async () => {
    const map = new Map();
    const storage = {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => {
        map.set(k, v);
      },
    };
    const sent = [];
    const fetchImpl = async (url, init) => {
      if (String(url).endsWith("/api/health")) {
        return new Response(
          JSON.stringify({
            ok: true,
            runtime: "self-hosted-bun",
            deploymentRuntime: "docker",
            serverVersion: "2.73.0",
            telemetryInstanceId: "srv_lan_docker_01",
          }),
          { status: 200 },
        );
      }
      sent.push(JSON.parse(String(init?.body ?? "{}")));
      return new Response(JSON.stringify({ ok: true }), { status: 202 });
    };

    const ok = await reportWebTelemetry({
      skipDesktopCheck: true,
      appVersion: "2.73.0",
      locale: "zh-CN",
      originUrl: "http://192.168.1.20:8787",
      storage,
      navigatorObj: {
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        language: "zh-CN",
        webdriver: false,
        userAgentData: {
          platform: "macOS",
          getHighEntropyValues: async () => ({
            platform: "macOS",
            platformVersion: "15.3.0",
            architecture: "arm",
            bitness: "64",
          }),
        },
      },
      fetchImpl,
      now: new Date("2026-12-23T10:00:00Z"),
    });
    expect(ok).toBe(true);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({
      kind: "install",
      app_id: "edgeever",
      client: "web",
      os: "macos",
      os_version: "15.3",
      arch: "arm64",
      app_version: "2.73.0",
      locale: "zh-CN",
      deployment: "self_hosted_lan",
      server_runtime: "docker",
      instance_id: "srv_lan_docker_01",
    });
    expect(sent[1]).toEqual({
      kind: "instance",
      app_id: "edgeever",
      instance_id: "srv_lan_docker_01",
      runtime: "docker",
      server_version: "2.73.0",
      active_users_30d: 0,
      total_users: 0,
    });

    const second = await reportWebTelemetry({
      skipDesktopCheck: true,
      appVersion: "2.73.0",
      locale: "zh-CN",
      originUrl: "http://192.168.1.20:8787",
      storage,
      navigatorObj: {
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        language: "zh-CN",
        webdriver: false,
        userAgentData: {
          platform: "macOS",
          getHighEntropyValues: async () => ({
            platform: "macOS",
            platformVersion: "15.3.0",
            architecture: "arm",
            bitness: "64",
          }),
        },
      },
      fetchImpl,
      now: new Date("2026-12-23T15:00:00Z"),
    });
    expect(second).toBe(false);
    expect(sent).toHaveLength(2);

    const bot = await reportWebTelemetry({
      skipDesktopCheck: true,
      storage,
      navigatorObj: { webdriver: true },
      fetchImpl,
      now: new Date("2026-12-24T10:00:00Z"),
    });
    expect(bot).toBe(false);
  });

  test("attaches SaaS tenant instance_id on app.edgeever.app without relaying self-hosted instance ping", async () => {
    const map = new Map();
    const storage = {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => {
        map.set(k, v);
      },
    };
    const sent = [];
    let sawIncludeCredentials = false;
    const fetchImpl = async (url, init) => {
      if (String(url) === "https://app.edgeever.app/api/health") {
        sawIncludeCredentials = init?.credentials === "include";
        return new Response(
          JSON.stringify({
            ok: true,
            runtime: "cloudflare-workers",
            deploymentRuntime: "cloudflare",
            serverVersion: "2.74.0",
            telemetryInstanceId: "srv_saas_web_01",
          }),
          { status: 200 },
        );
      }
      sent.push(JSON.parse(String(init?.body ?? "{}")));
      return new Response(JSON.stringify({ ok: true }), { status: 202 });
    };

    const ok = await reportWebTelemetry({
      skipDesktopCheck: true,
      appVersion: "2.74.0",
      locale: "en-US",
      originUrl: "https://app.edgeever.app",
      storage,
      navigatorObj: {
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        language: "en-US",
        webdriver: false,
      },
      fetchImpl,
      now: new Date("2026-12-24T10:00:00Z"),
    });
    expect(ok).toBe(true);
    expect(sawIncludeCredentials).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      kind: "install",
      client: "web",
      deployment: "cloud",
      server_runtime: "cloud",
      instance_id: "srv_saas_web_01",
    });
  });
});
