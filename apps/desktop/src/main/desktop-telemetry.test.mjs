import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createDesktopTelemetryReporter,
  normalizeDesktopLocale,
  normalizeDesktopOsVersion,
} from "./desktop-telemetry.mjs";

describe("desktop telemetry reporter", () => {
  test("normalizes OS versions across macOS, Windows, and Linux", () => {
    expect(normalizeDesktopOsVersion({ platform: "darwin", systemVersion: "15.3.2" })).toBe("15.3");
    expect(normalizeDesktopOsVersion({ platform: "win32", systemVersion: "10.0.22631" })).toBe("11");
    expect(normalizeDesktopOsVersion({ platform: "win32", systemVersion: "10.0.19045" })).toBe("10");
    expect(
      normalizeDesktopOsVersion({
        platform: "linux",
        linuxOsReleaseText: 'NAME="Ubuntu"\nID=ubuntu\nVERSION_ID="24.04"\n',
      }),
    ).toBe("ubuntu-24.04");
    expect(normalizeDesktopLocale("zh-Hans-CN")).toBe("zh-CN");
  });

  test("persists install_id, sends once per UTC day, and updates on version change", async () => {
    const dir = mkdtempSync(join(tmpdir(), "edgeever-desk-telemetry-"));
    try {
      let version = "2.73.0";
      const sent = [];
      const reporter = createDesktopTelemetryReporter({
        app: {
          isPackaged: true,
          getPath: () => dir,
          getVersion: () => version,
          getLocale: () => "zh-CN",
          runningUnderARM64Translation: false,
        },
        getConfiguredApiBaseUrl: () => "http://192.168.1.99:8787",
        platform: "darwin",
        arch: "arm64",
        getSystemVersion: () => "15.3.1",
        now: () => new Date("2026-12-23T12:00:00Z"),
        fetchImpl: async (url, init) => {
          if (String(url).endsWith("/api/health")) {
            return new Response(
              JSON.stringify({
                ok: true,
                deploymentRuntime: "docker",
                runtime: "self-hosted-bun",
                serverVersion: "2.73.0",
                telemetryInstanceId: "srv_desk_lan_01",
              }),
              { status: 200 },
            );
          }
          sent.push({ url, body: JSON.parse(init.body) });
          return new Response(JSON.stringify({ ok: true }), { status: 202 });
        },
      });

      expect(await reporter.report()).toBe(true);
      expect(sent).toHaveLength(2);
      expect(sent[0].url).toBe("https://cloud.edgeever.org/v1/ping");
      expect(sent[0].body).toMatchObject({
        kind: "install",
        app_id: "edgeever",
        client: "desktop",
        os: "macos",
        os_version: "15.3",
        arch: "arm64",
        app_version: "2.73.0",
        locale: "zh-CN",
        deployment: "self_hosted_lan",
        server_runtime: "docker",
        instance_id: "srv_desk_lan_01",
      });
      expect(sent[1].body).toEqual({
        kind: "instance",
        app_id: "edgeever",
        instance_id: "srv_desk_lan_01",
        runtime: "docker",
        server_version: "2.73.0",
        active_users_30d: 0,
        total_users: 0,
      });
      const firstInstallId = sent[0].body.install_id;

      // Second call same day with same metadata is deduped locally.
      expect(await reporter.report()).toBe(false);
      expect(sent).toHaveLength(2);

      // Upgrading app_version on the same day triggers an install update ping (instance stays deduped).
      version = "2.74.0";
      expect(await reporter.report()).toBe(true);
      expect(sent).toHaveLength(3);
      expect(sent[2].body.install_id).toBe(firstInstallId);
      expect(sent[2].body.app_version).toBe("2.74.0");
      expect(sent[2].body.instance_id).toBe("srv_desk_lan_01");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("attaches SaaS tenant instance_id with origin-bound auth headers without self-hosted relay", async () => {
    const dir = mkdtempSync(join(tmpdir(), "edgeever-desk-cloud-telemetry-"));
    try {
      const sent = [];
      let authHeaderSeen = "";
      const reporter = createDesktopTelemetryReporter({
        app: {
          isPackaged: true,
          getPath: () => dir,
          getVersion: () => "2.74.0",
          getLocale: () => "en-US",
          runningUnderARM64Translation: false,
        },
        getConfiguredApiBaseUrl: () => "https://app.edgeever.app",
        getRequestHeadersForOrigin: async () => ({ Authorization: "Bearer cloud_tok_123" }),
        platform: "darwin",
        arch: "arm64",
        getSystemVersion: () => "15.3.1",
        now: () => new Date("2026-12-24T12:00:00Z"),
        fetchImpl: async (url, init) => {
          if (String(url) === "https://app.edgeever.app/api/health") {
            authHeaderSeen = init?.headers?.Authorization ?? "";
            return new Response(
              JSON.stringify({
                ok: true,
                deploymentRuntime: "cloudflare",
                runtime: "cloudflare-workers",
                serverVersion: "2.74.0",
                telemetryInstanceId: "srv_saas_desk_01",
              }),
              { status: 200 },
            );
          }
          sent.push({ url, body: JSON.parse(init.body) });
          return new Response(JSON.stringify({ ok: true }), { status: 202 });
        },
      });

      expect(await reporter.report()).toBe(true);
      expect(authHeaderSeen).toBe("Bearer cloud_tok_123");
      expect(sent).toHaveLength(1);
      expect(sent[0].body).toMatchObject({
        kind: "install",
        client: "desktop",
        deployment: "cloud",
        server_runtime: "cloud",
        instance_id: "srv_saas_desk_01",
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
