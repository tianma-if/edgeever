import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "bun:test";
import {
  WINDOWS_SHARE_SUPPORTED_EXTENSIONS,
  registerWindowsShareMenu,
  shareFilePathsFromCommandLine,
  windowsApplicationsKey,
  windowsSendToShortcutPath,
  windowsShareCommand,
  windowsShareMenuCommands,
  windowsShareMenuLabel,
} from "./windows-share-menu.mjs";

const exePath = "C:\\Users\\Example\\AppData\\Local\\Programs\\EdgeEver\\EdgeEver.exe";

describe("Windows share menu", () => {
  test("names the verb in the desktop locale", () => {
    expect(windowsShareMenuLabel("zh-CN")).toBe("发送到 EdgeEver");
    expect(windowsShareMenuLabel("zh-TW")).toBe("傳送至 EdgeEver");
    expect(windowsShareMenuLabel("es-ES")).toBe("Enviar a EdgeEver");
    expect(windowsShareMenuLabel("de-DE")).toBe("An EdgeEver senden");
    expect(windowsShareMenuLabel("ja-JP")).toBe("EdgeEver に送る");
    expect(windowsShareMenuLabel("en-US")).toBe("Send to EdgeEver");
    expect(windowsShareMenuLabel("pl-PL")).toBe("Wyślij do EdgeEver");
    expect(windowsShareMenuLabel("ru-RU")).toBe("Отправить в EdgeEver");
  });

  test("passes one or more quoted paths after --share-file", () => {
    expect(windowsShareCommand(exePath)).toBe(`"${exePath}" --share-file "%1"`);
    expect(shareFilePathsFromCommandLine([
      exePath,
      "--share-file",
      "D:\\Notes\\功能梳理表.xlsx",
    ])).toEqual(["D:\\Notes\\功能梳理表.xlsx"]);
    expect(shareFilePathsFromCommandLine([
      exePath,
      "--share-file",
      "D:\\Notes\\a.pdf",
      "D:\\Notes\\b.png",
      "--other",
      "ignored",
    ])).toEqual(["D:\\Notes\\a.pdf", "D:\\Notes\\b.png"]);
    expect(shareFilePathsFromCommandLine(["--share-file"])).toEqual([]);
    expect(shareFilePathsFromCommandLine(["--share-file", "--flag"])).toEqual([]);
  });

  test("registers Explorer verb, SupportedTypes, and SendTo shortcut for packaged Windows app", async () => {
    const calls = [];
    const shortcutCalls = [];
    const sendToDir = mkdtempSync(join(tmpdir(), "edgeever-sendto-"));
    try {
      const result = await registerWindowsShareMenu({
        platform: "win32",
        packaged: true,
        exePath,
        locale: "zh-CN",
        regPath: "C:\\Windows\\System32\\reg.exe",
        sendToDir,
        writeShortcutLink: (shortcutPath, operation, options) => {
          shortcutCalls.push({ shortcutPath, operation, options });
          return true;
        },
        execFile: (command, args, _options, callback) => {
          calls.push({ command, args });
          callback(null);
        },
      });
      const expectedCommands = windowsShareMenuCommands(exePath, "zh-CN");
      expect(result).toEqual({ registered: true, sendToRegistered: true });
      expect(calls.map((call) => call.command)).toEqual(Array(expectedCommands.length).fill("C:\\Windows\\System32\\reg.exe"));
      expect(calls.map((call) => call.args)).toEqual(expectedCommands);
      expect(calls[2].args).toContain("Document");
      expect(calls[3].args.at(-2)).toBe(`"${exePath}" --share-file "%1"`);
      const appKey = windowsApplicationsKey(exePath);
      expect(expectedCommands).toContainEqual(["add", appKey, "/v", "FriendlyAppName", "/d", "EdgeEver", "/f"]);
      expect(expectedCommands).toContainEqual(["add", `${appKey}\\shell\\open\\command`, "/ve", "/d", `"${exePath}" --share-file "%1"`, "/f"]);
      for (const ext of WINDOWS_SHARE_SUPPORTED_EXTENSIONS) {
        expect(expectedCommands).toContainEqual(["add", `${appKey}\\SupportedTypes`, "/v", ext, "/d", "", "/f"]);
      }
      expect(shortcutCalls).toEqual([{
        shortcutPath: windowsSendToShortcutPath(sendToDir),
        operation: "create",
        options: {
          target: exePath,
          args: "--share-file",
          description: "发送到 EdgeEver",
        },
      }]);
    } finally {
      rmSync(sendToDir, { recursive: true, force: true });
    }
  });

  test("skips registration away from a packaged Windows app", async () => {
    const execFile = () => { throw new Error("should not run"); };
    expect(await registerWindowsShareMenu({
      platform: "darwin",
      packaged: true,
      exePath,
      locale: "zh-CN",
      execFile,
    })).toEqual({ registered: false, sendToRegistered: false });
    expect(await registerWindowsShareMenu({
      platform: "win32",
      packaged: false,
      exePath,
      locale: "zh-CN",
      execFile,
    })).toEqual({ registered: false, sendToRegistered: false });
  });

  test("installer adds the verb and uninstall removes it", () => {
    const installer = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "..", "nsis", "installer.nsh"), "utf8");
    expect(installer).toContain("Software\\Classes\\*\\shell\\EdgeEver");
    expect(installer).toContain("--share-file");
    expect(installer).toContain("MultiSelectModel");
    expect(installer).toContain("DeleteRegKey HKCU \"Software\\Classes\\*\\shell\\EdgeEver\"");
  });
});
