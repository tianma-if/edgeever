import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { desktopDialogCopy } from "./desktop-copy.mjs";

export const WINDOWS_SHARE_MENU_KEY = "HKCU\\Software\\Classes\\*\\shell\\EdgeEver";
export const WINDOWS_SHARE_SUPPORTED_EXTENSIONS = [
  ".md",
  ".markdown",
  ".txt",
  ".pdf",
  ".zip",
  ".docx",
  ".xlsx",
  ".xls",
  ".pptx",
  ".csv",
  ".json",
  ".jpg",
  ".jpeg",
  ".png",
  ".gif",
  ".webp",
  ".heic",
  ".mp4",
  ".mov",
  ".m4v",
  ".webm",
  ".mp3",
  ".m4a",
  ".wav",
];

export const windowsShareMenuLabel = (locale) => desktopDialogCopy(locale).shareMenuLabel;

export const windowsShareCommand = (exePath) => `"${exePath}" --share-file "%1"`;

export const windowsApplicationName = (exePath) => {
  const name = typeof exePath === "string" ? exePath.split(/[\\/]/).pop() : "";
  return name && /\.exe$/i.test(name) ? name : "EdgeEver.exe";
};

export const windowsApplicationsKey = (exePath) =>
  `HKCU\\Software\\Classes\\Applications\\${windowsApplicationName(exePath)}`;

export const windowsSendToShortcutPath = (sendToDir) =>
  sendToDir ? join(sendToDir, "EdgeEver.lnk") : null;

export const shareFilePathsFromCommandLine = (commandLine) => {
  if (!Array.isArray(commandLine)) return [];
  const paths = [];
  for (let index = 0; index < commandLine.length; index += 1) {
    if (commandLine[index] !== "--share-file") continue;
    while (index + 1 < commandLine.length) {
      const filePath = commandLine[index + 1];
      if (typeof filePath !== "string" || !filePath || filePath.startsWith("-")) break;
      paths.push(filePath);
      index += 1;
    }
  }
  return paths;
};

export const windowsShareRegPath = (systemRoot = process.env.SystemRoot || "C:\\Windows") =>
  join(systemRoot, "System32", "reg.exe");

export const windowsShareMenuCommands = (exePath, locale) => {
  const label = windowsShareMenuLabel(locale);
  const command = windowsShareCommand(exePath);
  const appKey = windowsApplicationsKey(exePath);
  return [
    ["add", WINDOWS_SHARE_MENU_KEY, "/ve", "/d", label, "/f"],
    ["add", WINDOWS_SHARE_MENU_KEY, "/v", "Icon", "/d", `"${exePath}",0`, "/f"],
    ["add", WINDOWS_SHARE_MENU_KEY, "/v", "MultiSelectModel", "/d", "Document", "/f"],
    ["add", `${WINDOWS_SHARE_MENU_KEY}\\command`, "/ve", "/d", command, "/f"],
    ["add", appKey, "/v", "FriendlyAppName", "/d", "EdgeEver", "/f"],
    ["add", `${appKey}\\shell\\open\\command`, "/ve", "/d", command, "/f"],
    ...WINDOWS_SHARE_SUPPORTED_EXTENSIONS.map((ext) => [
      "add",
      `${appKey}\\SupportedTypes`,
      "/v",
      ext,
      "/d",
      "",
      "/f",
    ]),
  ];
};

const runReg = (execFile, regPath, args) => new Promise((resolve, reject) => {
  execFile(regPath, args, { timeout: 10_000, windowsHide: true }, (error) => {
    if (error) reject(error);
    else resolve();
  });
});

// Windows 11 keeps classic "*" verbs under "Show more options". Registering
// Applications\EdgeEver.exe\SupportedTypes and a SendTo shortcut surfaces
// EdgeEver in "Open with" and "Send to" without altering the NSIS installer.
export const registerWindowsShareMenu = async ({
  platform,
  packaged,
  exePath,
  locale,
  execFile,
  regPath = windowsShareRegPath(),
  sendToDir = process.env.APPDATA ? join(process.env.APPDATA, "Microsoft", "Windows", "SendTo") : null,
  writeShortcutLink,
}) => {
  if (platform !== "win32" || !packaged || typeof exePath !== "string" || !exePath) {
    return { registered: false, sendToRegistered: false };
  }
  for (const args of windowsShareMenuCommands(exePath, locale)) {
    await runReg(execFile, regPath, args);
  }
  let sendToRegistered = false;
  const shortcutPath = windowsSendToShortcutPath(sendToDir);
  if (shortcutPath && typeof writeShortcutLink === "function") {
    try {
      await mkdir(sendToDir, { recursive: true });
      sendToRegistered = writeShortcutLink(shortcutPath, "create", {
        target: exePath,
        args: "--share-file",
        description: windowsShareMenuLabel(locale),
      }) !== false;
    } catch {
      sendToRegistered = false;
    }
  }
  return { registered: true, sendToRegistered };
};
