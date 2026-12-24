import { describe, expect, test } from "bun:test";
import { reportExtensionTelemetry } from "./telemetry.ts";

describe("extension telemetry reporter", () => {
  test("reports extension install metadata and dedupes within UTC day", async () => {
    const store = { instanceUrl: "https://app.edgeever.app" };
    const sent = [];
    const chromeApi = {
      storage: {
        local: {
          get: async (keys) => {
            const out = {};
            for (const key of keys) {
              if (key in store) out[key] = store[key];
            }
            return out;
          },
          set: async (values) => {
            Object.assign(store, values);
          },
        },
      },
      runtime: {
        getManifest: () => ({ version: "2.73.0" }),
        getPlatformInfo: async () => ({ os: "mac", arch: "arm64" }),
      },
      i18n: {
        getUILanguage: () => "zh-CN",
      },
    };
    const fetchImpl = async (_url, init) => {
      sent.push(JSON.parse(String(init?.body ?? "{}")));
      return new Response(JSON.stringify({ ok: true }), { status: 202 });
    };

    const ok = await reportExtensionTelemetry({
      chromeApi,
      navigatorObj: {
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        language: "zh-CN",
        userAgentData: {
          platform: "macOS",
          getHighEntropyValues: async () => ({
            platform: "macOS",
            platformVersion: "15.2.0",
            architecture: "arm",
            bitness: "64",
          }),
        },
      },
      fetchImpl,
      now: new Date("2026-12-23T08:00:00Z"),
    });
    expect(ok).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      kind: "install",
      app_id: "edgeever",
      client: "extension",
      os: "macos",
      os_version: "15.2",
      arch: "arm64",
      app_version: "2.73.0",
      locale: "zh-CN",
      deployment: "cloud",
      server_runtime: "cloud",
    });

    const dup = await reportExtensionTelemetry({
      chromeApi,
      navigatorObj: {
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        language: "zh-CN",
        userAgentData: {
          platform: "macOS",
          getHighEntropyValues: async () => ({
            platform: "macOS",
            platformVersion: "15.2.0",
            architecture: "arm",
            bitness: "64",
          }),
        },
      },
      fetchImpl,
      now: new Date("2026-12-23T18:00:00Z"),
    });
    expect(dup).toBe(false);
    expect(sent).toHaveLength(1);

    // Once signed in with a cloud token, extension probes /api/health and attaches instance_id.
    store.token = "cloud_ext_token_1";
    let sawBearer = "";
    const authedOk = await reportExtensionTelemetry({
      chromeApi,
      navigatorObj: {
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        language: "zh-CN",
        userAgentData: {
          platform: "macOS",
          platformVersion: "15.2.0",
          architecture: "arm",
          bitness: "64",
        },
      },
      fetchImpl: async (url, init) => {
        if (String(url) === "https://app.edgeever.app/api/health") {
          sawBearer = String(init?.headers?.Authorization ?? "");
          return new Response(
            JSON.stringify({
              ok: true,
              runtime: "cloudflare-workers",
              deploymentRuntime: "cloudflare",
              telemetryInstanceId: "srv_saas_ext_01",
            }),
            { status: 200 },
          );
        }
        sent.push(JSON.parse(String(init?.body ?? "{}")));
        return new Response(JSON.stringify({ ok: true }), { status: 202 });
      },
      now: new Date("2026-12-23T19:00:00Z"),
    });
    expect(authedOk).toBe(true);
    expect(sawBearer).toBe("Bearer cloud_ext_token_1");
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({
      kind: "install",
      client: "extension",
      deployment: "cloud",
      server_runtime: "cloud",
      instance_id: "srv_saas_ext_01",
    });
  });
});
