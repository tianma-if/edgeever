import { formatDesktopCopy } from "./desktop-copy.mjs";

const DEFAULT_WINDOWS_SIDECAR_PATH = "resources\\sidecar\\edgeever-sidecar.exe";
const BLOCKED_ERROR_CODES = new Set(["EPERM", "EACCES"]);

export const isWindowsSidecarBlockedError = (error, platform = process.platform) => {
  if (platform !== "win32" || !error) return false;
  if (error.sidecarMissing === true) return true;
  if (!BLOCKED_ERROR_CODES.has(error.code)) return false;
  if (typeof error.sidecarPath === "string" && error.sidecarPath.length > 0) return true;
  const message = String(error.message || "");
  return /edgeever-sidecar\.exe/i.test(message) || String(error.syscall || "").startsWith("spawn");
};

export const formatMainStartupFailure = ({
  error,
  copy,
  logPath,
  platform = process.platform,
}) => {
  const rawMessage = String(error?.message || error).slice(0, 2000);
  if (isWindowsSidecarBlockedError(error, platform)) {
    const sidecarPath = typeof error?.sidecarPath === "string" && error.sidecarPath.trim()
      ? error.sidecarPath.trim()
      : DEFAULT_WINDOWS_SIDECAR_PATH;
    const guidance = formatDesktopCopy(copy.sidecarBlockedDetail, { sidecarPath });
    return {
      message: copy.sidecarBlockedMessage,
      detail: `${guidance}\n\n${rawMessage}\n\n${logPath}`,
    };
  }
  return {
    message: copy.cannotStartMessage,
    detail: `${rawMessage}\n\n${logPath}`,
  };
};
