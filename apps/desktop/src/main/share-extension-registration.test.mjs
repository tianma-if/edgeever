import { describe, expect, test } from "bun:test";
import { claimMacShareExtensionSetup, macShareExtensionPath, macShareExtensionSettingsUrl, macShareExtensionStatus, registerMacShareExtension } from "./share-extension-registration.mjs";

const executable = "/Applications/EdgeEver.app/Contents/MacOS/EdgeEver";
const macApp = {
  platform: "darwin",
  packaged: true,
  executablePath: executable,
  exists: () => true,
};

describe("macOS share extension registration", () => {
  test("points at the PlugIns copy next to the packaged executable", () => {
    expect(macShareExtensionPath(executable)).toBe(
      "/Applications/EdgeEver.app/Contents/PlugIns/EdgeEverShare.appex",
    );
  });

  test("registers the bundled extension without changing the user's election", async () => {
    const calls = [];
    const result = await registerMacShareExtension({
      ...macApp,
      execFile: (_command, args, _options, callback) => {
        calls.push(args);
        callback(null);
      },
    });
    expect(result).toBe(true);
    expect(calls).toEqual([
      ["-a", "/Applications/EdgeEver.app/Contents/PlugIns/EdgeEverShare.appex"],
    ]);
  });

  test.each([
    ["explicitly enabled", "+    org.edgeever.desktop.share(2.34.1)\n", "enabled"],
    ["explicitly disabled", "-    org.edgeever.desktop.share(2.34.1)\n", "check-settings"],
    ["default election", "     org.edgeever.desktop.share(2.34.1)\n", "check-settings"],
    ["not discovered", "", "check-settings"],
  ])("reads the extension status when %s", async (_label, output, expected) => {
    const result = await macShareExtensionStatus({
      ...macApp,
      execFile: (command, args, _options, callback) => {
        expect(command).toBe("/usr/bin/pluginkit");
        expect(args).toEqual(["-m", "-i", "org.edgeever.desktop.share"]);
        callback(null, output);
      },
    });
    expect(result).toBe(expected);
  });

  test.each([
    { platform: "win32" },
    { packaged: false },
    { exists: () => false },
  ])("skips the registry when the bundled extension cannot be used (%o)", async (overrides) => {
    const options = { ...macApp, ...overrides, execFile: () => { throw new Error("should not run"); } };
    expect(await registerMacShareExtension(options)).toBe(false);
    expect(await macShareExtensionStatus(options)).toBe("unavailable");
  });

  test("opens the Sharing section for the installed macOS version", () => {
    expect(macShareExtensionSettingsUrl("13.7.8")).toBe("x-apple.systempreferences:com.apple.ExtensionsPreferences?Sharing");
    expect(macShareExtensionSettingsUrl("14.8.3")).toBe("x-apple.systempreferences:com.apple.ExtensionsPreferences?Sharing");
    expect(macShareExtensionSettingsUrl("15.7.3")).toBe("x-apple.systempreferences:com.apple.ExtensionsPreferences?extensionPointIdentifier=com.apple.share-services");
    expect(macShareExtensionSettingsUrl("27.3")).toBe("x-apple.systempreferences:com.apple.ExtensionsPreferences?extensionPointIdentifier=com.apple.share-services");
  });

  test.each([
    "+    org.edgeever.desktop.share(2.34.1)\n",
    "-    org.edgeever.desktop.share(2.34.1)\n",
    "",
  ])("does not offer setup for a recorded choice or unknown extension (%j)", async (output) => {
    const options = {
      ...macApp,
      exists: (path) => path === macShareExtensionPath(executable),
      execFile: (_command, _args, _options, callback) => callback(null, output),
    };
    expect(await claimMacShareExtensionSetup(options, {
      markerPath: "/data/wechat-share-setup-shown",
      writeFile: () => { throw new Error("should not write a marker"); },
      canShow: () => true,
    })).toBe(false);
  });

  test("offers setup only once, when the window can show it", async () => {
    const markerPath = "/data/wechat-share-setup-shown";
    let markerExists = false;
    let inForeground = false;
    const options = {
      ...macApp,
      exists: (path) => path === markerPath ? markerExists : true,
      execFile: (_command, _args, _options, callback) => callback(null, "     org.edgeever.desktop.share(2.34.1)\n"),
    };
    const marker = {
      markerPath,
      canShow: () => inForeground,
      writeFile: async (path, _content, flags) => {
        expect(path).toBe(markerPath);
        expect(flags.flag).toBe("wx");
        if (markerExists) throw Object.assign(new Error("marker already exists"), { code: "EEXIST" });
        markerExists = true;
      },
    };
    expect(await claimMacShareExtensionSetup(options, marker)).toBe(false);
    expect(markerExists).toBe(false);
    inForeground = true;
    const offers = await Promise.all([
      claimMacShareExtensionSetup(options, marker),
      claimMacShareExtensionSetup(options, marker),
    ]);
    expect(offers.filter(Boolean)).toHaveLength(1);
    expect(await claimMacShareExtensionSetup(options, marker)).toBe(false);
  });
});
