import { dirname, join } from "node:path";

export const SHARE_EXTENSION_BUNDLE_ID = "org.edgeever.desktop.share";

export const macShareExtensionPath = (executablePath) =>
  join(dirname(executablePath), "..", "PlugIns", "EdgeEverShare.appex");

export const hasMacShareExtension = ({ platform, packaged, executablePath, exists }) =>
  platform === "darwin" && packaged && exists(macShareExtensionPath(executablePath));

// Make the bundled extension discoverable while leaving its election to the user.
export const registerMacShareExtension = async (options) => {
  if (!hasMacShareExtension(options)) return false;
  await runPluginkit(options.execFile, ["-a", macShareExtensionPath(options.executablePath)]);
  return true;
};

const macShareExtensionElection = async (options) => {
  if (!hasMacShareExtension(options)) return "unavailable";
  const output = await runPluginkit(options.execFile, ["-m", "-i", SHARE_EXTENSION_BUNDLE_ID]);
  const entry = output.split("\n").find((line) => line.includes(`${SHARE_EXTENSION_BUNDLE_ID}(`));
  if (!entry) return "unknown";
  if (entry.startsWith("+")) return "enabled";
  if (entry.startsWith("-")) return "disabled";
  return /^\s/.test(entry) ? "default" : "unknown";
};

export const macShareExtensionStatus = async (options) => {
  const election = await macShareExtensionElection(options);
  return election === "enabled" || election === "unavailable" ? election : "check-settings";
};

export const claimMacShareExtensionSetup = async (options, { markerPath, writeFile, canShow }) => {
  if (options.exists(markerPath) || await macShareExtensionElection(options) !== "default" || !canShow()) return false;

  try {
    await writeFile(markerPath, "", { flag: "wx", mode: 0o600 });
    return true;
  } catch (error) {
    if (error.code === "EEXIST") return false;
    throw error;
  }
};

export const macShareExtensionSettingsUrl = (systemVersion) => {
  const section = Number.parseInt(systemVersion, 10) >= 15
    ? "extensionPointIdentifier=com.apple.share-services"
    : "Sharing";
  return `x-apple.systempreferences:com.apple.ExtensionsPreferences?${section}`;
};

const runPluginkit = (execFile, args) => new Promise((resolve, reject) => {
  execFile("/usr/bin/pluginkit", args, { timeout: 10_000 }, (error, stdout) => {
    if (error) reject(error);
    else resolve(stdout);
  });
});
