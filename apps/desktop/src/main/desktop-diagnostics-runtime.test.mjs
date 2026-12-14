import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDesktopDiagnosticsRuntime } from "./desktop-diagnostics-runtime.mjs";

test("desktop diagnostics runtime writes log entries, collects system info, and opens issue links", async () => {
  const root = await mkdtemp(join(tmpdir(), "edgeever-diag-rt-"));
  const openedUrls = [];
  let deviceModelCalls = 0;

  try {
    const runtime = createDesktopDiagnosticsRuntime({
      app: {
        getPath: () => root,
        getVersion: () => "2.55.0",
        runningUnderARM64Translation: false,
        getGPUInfo: async () => ({
          gpuDevice: [{ active: true, deviceString: "Apple M3", vendorId: 0x106b }],
        }),
        getGPUFeatureStatus: () => ({ canvas: "enabled", webgl: "enabled" }),
      },
      shell: {
        openExternal: async (url) => openedUrls.push(url),
      },
      getDataDir: () => join(root, "data"),
      platform: "darwin",
      arch: "arm64",
      versions: { electron: "44.0.0", chrome: "136.0.0" },
      getSystemVersion: () => "15.2",
      getOsRelease: () => "24.2.0",
      readDeviceModel: () => {
        deviceModelCalls += 1;
        return "Mac15,3";
      },
    });

    const info = runtime.runtimeSystemInfo();
    expect(info).toMatchObject({
      appVersion: "2.55.0",
      autoUpdateSupported: true,
      platform: "darwin",
      architecture: "arm64",
      runningUnderRosetta: false,
      deviceModel: "Mac15,3",
      osVersion: "15.2",
      dataDir: join(root, "data"),
    });

    const diagInfo = await runtime.diagnosticSystemInfo();
    expect(deviceModelCalls).toBe(1);
    expect(diagInfo.gpu).toContain("active:Apple M3");
    expect(diagInfo.gpuFeatures).toContain("canvas=enabled");

    await runtime.openDiagnosticIssue({ kind: "renderer-error", message: "boom" });
    expect(openedUrls).toHaveLength(1);
    expect(openedUrls[0]).toContain("github.com");

    const logContent = await readFile(runtime.logPath(), "utf8");
    expect(logContent).toContain("renderer.issue-opened");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
