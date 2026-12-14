import { appendFile, mkdir } from "node:fs/promises";
import { release as operatingSystemRelease } from "node:os";
import { join } from "node:path";
import { buildDesktopDiagnosticIssueUrl, normalizeDesktopDiagnostic } from "./desktop-diagnostics.mjs";
import { readDesktopDeviceModel } from "./desktop-device-model.mjs";
import { rotateDiagnosticLog } from "./diagnostic-log.mjs";
import { restrictDirectory, restrictFile } from "./file-permissions.mjs";

export const createDesktopDiagnosticsRuntime = ({
  app,
  shell,
  getDataDir,
  platform = process.platform,
  arch = process.arch,
  versions = process.versions,
  getSystemVersion = () => process.getSystemVersion?.() || "unknown",
  getOsRelease = operatingSystemRelease,
  readDeviceModel = readDesktopDeviceModel,
}) => {
  let cachedDesktopDeviceModel;

  const logPath = () => join(app.getPath("userData"), "logs", "desktop.log");

  const writeDiagnostic = async (event, details = {}) => {
    try {
      const path = logPath();
      await mkdir(join(app.getPath("userData"), "logs"), { recursive: true });
      await restrictDirectory(join(app.getPath("userData"), "logs"));
      await rotateDiagnosticLog(path);
      await appendFile(path, `${JSON.stringify({ at: new Date().toISOString(), event, ...details })}\n`);
      await restrictFile(path);
    } catch {
      // Diagnostics must never prevent the desktop app from starting or quitting.
    }
  };

  const desktopDeviceModel = () => {
    if (cachedDesktopDeviceModel === undefined) {
      cachedDesktopDeviceModel = readDeviceModel() || "unknown";
    }
    return cachedDesktopDeviceModel;
  };

  const runtimeSystemInfo = () => ({
    appVersion: app.getVersion(),
    autoUpdateSupported: true,
    platform,
    architecture: arch,
    runningUnderRosetta: platform === "darwin" && arch === "x64" && app.runningUnderARM64Translation === true,
    deviceModel: desktopDeviceModel(),
    osVersion: getSystemVersion(),
    osRelease: getOsRelease(),
    electron: versions.electron || "unknown",
    chrome: versions.chrome || "unknown",
    dataDir: getDataDir(),
  });

  const diagnosticSystemInfo = async () => {
    let gpu = "unknown";
    let gpuFeatures = "unknown";
    try {
      const gpuInfo = await app.getGPUInfo("basic");
      gpu = (gpuInfo.gpuDevice || []).map((device) => [
        device.active === true ? "active" : "inactive",
        device.deviceString,
        device.vendorId,
        device.deviceId,
        device.driverVendor,
        device.driverVersion,
      ].filter((value) => value !== undefined && value !== "").join(":"))
        .join(", ") || "unknown";
    } catch {
      // GPU diagnostics are useful but must never block issue reporting.
    }
    try {
      gpuFeatures = Object.entries(app.getGPUFeatureStatus()).map(([name, status]) => `${name}=${status}`).join(", ");
    } catch {
      // Some renderer failures can also make GPU feature inspection unavailable.
    }
    return {
      ...runtimeSystemInfo(),
      gpu,
      gpuFeatures,
    };
  };

  const openDiagnosticIssue = async (details) => {
    const diagnostic = normalizeDesktopDiagnostic(details);
    await writeDiagnostic("renderer.issue-opened", diagnostic);
    await shell.openExternal(buildDesktopDiagnosticIssueUrl({
      diagnostic,
      systemInfo: await diagnosticSystemInfo(),
    }));
  };

  return {
    logPath,
    writeDiagnostic,
    runtimeSystemInfo,
    diagnosticSystemInfo,
    openDiagnosticIssue,
  };
};
