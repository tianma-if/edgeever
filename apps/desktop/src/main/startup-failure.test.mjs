import { describe, expect, test } from "bun:test";
import { desktopDialogCopy } from "./desktop-copy.mjs";
import { formatMainStartupFailure, isWindowsSidecarBlockedError } from "./startup-failure.mjs";

describe("main startup failure formatting", () => {
  test("detects Windows sidecar EPERM/EACCES and missing errors", () => {
    const eperm = Object.assign(new Error("spawn EPERM"), {
      code: "EPERM",
      syscall: "spawn",
      sidecarPath: "C:\\Program Files\\EdgeEver\\resources\\sidecar\\edgeever-sidecar.exe",
    });
    const missing = Object.assign(new Error("EdgeEver sidecar is unavailable"), {
      sidecarMissing: true,
      sidecarPath: "C:\\Program Files\\EdgeEver\\resources\\sidecar\\edgeever-sidecar.exe",
    });

    expect(isWindowsSidecarBlockedError(eperm, "win32")).toBe(true);
    expect(isWindowsSidecarBlockedError(missing, "win32")).toBe(true);
    expect(isWindowsSidecarBlockedError(eperm, "darwin")).toBe(false);
    expect(isWindowsSidecarBlockedError(Object.assign(new Error("EPERM"), { code: "EPERM" }), "win32")).toBe(false);
  });

  test("formats localized guidance for Windows sidecar blocks while keeping raw error and log path", () => {
    const copy = desktopDialogCopy("zh-CN");
    const eperm = Object.assign(new Error("spawn EPERM"), {
      code: "EPERM",
      sidecarPath: "D:\\EdgeEver\\resources\\sidecar\\edgeever-sidecar.exe",
    });

    const formatted = formatMainStartupFailure({
      error: eperm,
      copy,
      logPath: "C:\\Users\\dev\\AppData\\Roaming\\EdgeEver\\desktop.log",
      platform: "win32",
    });

    expect(formatted.message).toBe(copy.sidecarBlockedMessage);
    expect(formatted.detail).toContain("D:\\EdgeEver\\resources\\sidecar\\edgeever-sidecar.exe");
    expect(formatted.detail).toContain("EDGE_EVER_SIDECAR_PATH");
    expect(formatted.detail).toContain("spawn EPERM");
    expect(formatted.detail).toContain("C:\\Users\\dev\\AppData\\Roaming\\EdgeEver\\desktop.log");
  });

  test("keeps generic startup failure formatting for unrelated errors", () => {
    const copy = desktopDialogCopy("en-US");
    const formatted = formatMainStartupFailure({
      error: new Error("Port bind failed"),
      copy,
      logPath: "/tmp/desktop.log",
      platform: "win32",
    });

    expect(formatted).toEqual({
      message: copy.cannotStartMessage,
      detail: "Port bind failed\n\n/tmp/desktop.log",
    });
  });
});
