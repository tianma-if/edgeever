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
  });
});
